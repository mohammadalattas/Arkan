import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { CombatHUD } from './components/CombatHUD';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GlbModelsModal } from './components/GlbModelsModal';
import {
  ControlsModal,
  GameOverModal,
  PauseModal,
  ScoreboardModal,
} from './components/Modals';
import {
  AdminModerationModal,
  ReportDraft,
  ReportModal,
} from './components/ModerationModals';
import { MultiplayerLobby } from './components/MultiplayerLobby';
import { ProfileModal } from './components/ProfileModal';
import { RankingsModal } from './components/RankingsModal';
import { ReplaysModal } from './components/ReplaysModal';
import { SponsorsModal } from './components/SponsorsModal';
import { TitleScreen } from './components/TitleScreen';
import {
  auth,
  isAdminUser,
  isFirestoreQuotaExceeded,
  isFirestoreWriteQuotaExceeded,
  resolvePendingRedirectSignIn,
  signInWithGoogle,
  signOutUser,
} from './firebase';
import { soundEngine } from './game/audio';
import { ArkanEngine, MatchEndSummary, TouchFightAction } from './game/engine';
import {
  getAllGlbMeta,
  GlbSlotMeta,
  hydrateStoredGlbs,
  subscribeGlbChanges,
  syncPendingGlbsToServer,
} from './game/glbLoader';
import {
  AiDifficultyId,
  ArenaId,
  CareerStats,
  CharacterId,
  DEFAULT_CAREER_STATS,
  FightStyleId,
  GamePhase,
  getCharacterConfig,
  GlbSlotId,
  getPlayerFreezeRemainingLabel,
  isPlayerAccountBlocked,
  isPlayerAccountFrozen,
  isPlayerAdminFrozen,
  MatchHUDState,
  MatchModeId,
  PlayerProfile,
  RecordedMatch,
  RoomState,
  RoomSummary,
  SponsoredAd,
} from './game/types';
import {
  checkUserIsAdmin,
  ensurePlayerProfileSafe,
  fetchActiveAds,
  getCachedPlayerProfile,
  recordPlayerMatchStats,
  saveRecordedMatch,
} from './services/firestoreService';
import { multiplayerClient } from './services/multiplayerClient';

const STORAGE_KEY = 'arkan_career_stats_v1';

function loadCareerStats(): CareerStats {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CAREER_STATS;
    return { ...DEFAULT_CAREER_STATS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_CAREER_STATS;
  }
}

function saveCareerStats(stats: CareerStats): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage quota issues
  }
}

const EMPTY_HUD: MatchHUDState = {
  playMode: 'solo',
  fighters: [],
  cameraMode: 'fps',
  pointerLocked: false,
  playerAimZone: 'body',
  aimScreenX: 0,
  aimScreenY: 0,
  lockedTargetName: null,
  lockedTargetDowned: false,
  matchTime: 0,
  crowdHype: 0.2,
  captureBanner: null,
  callouts: [],
  winnerText: null,
  winnerReason: null,
  playerWon: null,
};

function ArkanAppInner() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ArkanEngine | null>(null);

  // Auth & Cloud Profile
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileSyncError, setProfileSyncError] = useState<string | null>(null);
  const profileRef = useRef<PlayerProfile | null>(null);
  profileRef.current = profile;

  // Sponsored Ads
  const [activeAds, setActiveAds] = useState<SponsoredAd[]>([]);

  // Multiplayer WebSocket state
  const [wsConnected, setWsConnected] = useState(false);
  const [wsClientId, setWsClientId] = useState<string | null>(null);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [currentRoom, setCurrentRoom] = useState<RoomState | null>(null);
  const [localSeatIndex, setLocalSeatIndex] = useState(-1);
  const [isSpectator, setIsSpectator] = useState(false);

  const localSeatRef = useRef(localSeatIndex);
  localSeatRef.current = localSeatIndex;
  const isSpectatorRef = useRef(isSpectator);
  isSpectatorRef.current = isSpectator;
  const wsClientIdRef = useRef(wsClientId);
  wsClientIdRef.current = wsClientId;

  // Game & Match Setup state
  const [phase, setPhase] = useState<GamePhase>('title');
  const [selectedCharacter, setSelectedCharacter] = useState<CharacterId>('middle_eastern');
  const [selectedStyle, setSelectedStyle] = useState<FightStyleId>(1);
  const [selectedArena, setSelectedArena] = useState<ArenaId>('ring');
  const [selectedMode, setSelectedMode] = useState<MatchModeId>('1v1');
  const [selectedDifficulty, setSelectedDifficulty] = useState<AiDifficultyId>('easy');
  const [muted, setMuted] = useState(false);
  const [touchControlsEnabled, setTouchControlsEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const uaMobile = /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent || '',
    );
    const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const narrowMobile = window.innerWidth < 768;
    return uaMobile || coarsePointer || narrowMobile;
  });

  // Modals
  const [showControls, setShowControls] = useState(false);
  const [showScoreboard, setShowScoreboard] = useState(false);
  const [showMultiplayer, setShowMultiplayer] = useState(false);
  const [showRankings, setShowRankings] = useState(false);
  const [showReplays, setShowReplays] = useState(false);
  const [showSponsors, setShowSponsors] = useState(false);
  const [sponsorsInitialTab, setSponsorsInitialTab] = useState<
    'live' | 'create' | 'deals' | 'billing'
  >('live');
  const [sponsorTarget, setSponsorTarget] = useState<PlayerProfile | null>(null);
  const [showGlbModels, setShowGlbModels] = useState(false);
  const [glbMeta, setGlbMeta] = useState<Partial<Record<GlbSlotId, GlbSlotMeta>>>(() =>
    getAllGlbMeta(),
  );
  const [showProfile, setShowProfile] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);
  const [reportDraft, setReportDraft] = useState<ReportDraft | null>(null);

  // Inline Toast Banner (replaces window.alert)
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  const [hud, setHud] = useState<MatchHUDState>(EMPTY_HUD);
  const [career, setCareer] = useState<CareerStats>(() => loadCareerStats());
  const [matchResult, setMatchResult] = useState<{
    playerWon: boolean;
    winnerText: string;
    winnerReason: string;
    winnerCountryCode?: string;
    winnerFlagUrl?: string;
    winnerSongTitle?: string;
    recordedSaved?: boolean;
    isPvpOrSpectate?: boolean;
  } | null>(null);

  const phaseRef = useRef<GamePhase>(phase);
  phaseRef.current = phase;

  const refreshActiveAds = useCallback(async () => {
    try {
      const ads = await fetchActiveAds();
      setActiveAds(ads);
      engineRef.current?.setSponsoredAds(ads);
    } catch {
      // Non-blocking if offline
    }
  }, []);

  const refreshCurrentProfile = useCallback(async (showFeedback = false) => {
    const user = auth.currentUser;
    if (!user) return;
    setProfileLoading(true);
    try {
      const { profile: updated, syncError } = await ensurePlayerProfileSafe(user);
      if (auth.currentUser?.uid !== user.uid) return;
      setProfile(updated);
      setProfileSyncError(syncError);
      if (showFeedback) {
        if (syncError) {
          notify(syncError);
        } else {
          notify(`Synced fighter profile: ${updated.displayName}`);
        }
      }
    } finally {
      if (auth.currentUser?.uid === user.uid) {
        setProfileLoading(false);
      }
    }
  }, [notify]);

  // Hydrate shared server + IndexedDB .glb models & auto-publish any local uploads if Admin
  useEffect(() => {
    const unsub = subscribeGlbChanges(() => {
      setGlbMeta(getAllGlbMeta());
      engineRef.current?.refreshModels();
    });
    hydrateStoredGlbs()
      .then(async () => {
        setGlbMeta(getAllGlbMeta());
        engineRef.current?.refreshModels();
        const user = auth.currentUser;
        if (user && user.emailVerified) {
          const adminOk = isAdminUser(user) || (await checkUserIsAdmin(user).catch(() => false));
          if (adminOk) {
            const synced = await syncPendingGlbsToServer().catch(() => 0);
            if (synced > 0) {
              setGlbMeta(getAllGlbMeta());
              engineRef.current?.refreshModels();
              notify(`Synced ${synced} 3D model${synced > 1 ? 's' : ''} across the server for all players.`);
            }
          }
        }
      })
      .catch(() => {
        // Non-blocking if IndexedDB unavailable
      });
    return () => unsub();
  }, [notify]);

  // Complete any redirect-based Google Sign-In on mount
  useEffect(() => {
    resolvePendingRedirectSignIn().then(({ user, errorMessage }) => {
      if (errorMessage) {
        notify(errorMessage);
      } else if (user) {
        notify(`Welcome, ${user.displayName || 'Fighter'}!`);
      }
    });
  }, [notify]);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        // Immediately restore this user's cached profile (if any) while syncing from Firestore
        setProfile((prev) => (prev?.uid === user.uid ? prev : getCachedPlayerProfile(user.uid)));

        // Immediate check for root owner, then verify dynamic /adminEmails registry
        const rootAdmin = isAdminUser(user);
        setIsAdmin(rootAdmin);
        checkUserIsAdmin(user)
          .then(async (adminOk) => {
            if (auth.currentUser?.uid !== user.uid) return;
            setIsAdmin(adminOk);
            if (adminOk) {
              await hydrateStoredGlbs().catch(() => {});
              const synced = await syncPendingGlbsToServer().catch(() => 0);
              if (auth.currentUser?.uid !== user.uid) return;
              if (synced > 0) {
                setGlbMeta(getAllGlbMeta());
                engineRef.current?.refreshModels();
                notify(`Synced ${synced} 3D model${synced > 1 ? 's' : ''} across the server for all players.`);
              }
            }
          })
          .catch(() => {});
        setProfileLoading(true);
        setProfileSyncError(null);
        try {
          const { profile: p, syncError } = await ensurePlayerProfileSafe(user);
          if (auth.currentUser?.uid !== user.uid) return;
          setProfile(p);
          setProfileSyncError(syncError);
          if (syncError) {
            notify(syncError);
          } else if (isFirestoreQuotaExceeded()) {
            notify('Signed in with Google — PvP & arena ready (local cache active during Firebase free-tier limit).');
          }
        } finally {
          if (auth.currentUser?.uid === user.uid) {
            setProfileLoading(false);
          }
        }
      } else {
        setIsAdmin(false);
        setProfile(null);
        setProfileLoading(false);
        setProfileSyncError(null);
      }
    });
    return () => unsub();
  }, [notify]);

  // Initial load of active 3D arena sponsor billboards
  useEffect(() => {
    refreshActiveAds();
  }, [refreshActiveAds]);

  // Connect WebSocket PvP, Live Spectator & Shared 3D Model Sync client
  useEffect(() => {
    multiplayerClient.setCallbacks({
      onConnected: (cid) => {
        wsClientIdRef.current = cid;
        setWsConnected(true);
        setWsClientId(cid);
      },
      onDisconnected: () => {
        setWsConnected(false);
      },
      onGlbModelsUpdated: (models, deletedModels) => {
        hydrateStoredGlbs(models, deletedModels)
          .then(() => {
            setGlbMeta(getAllGlbMeta());
            engineRef.current?.refreshModels();
          })
          .catch(() => {});
      },
      onRoomsList: (list) => {
        setRooms(list);
      },
      onRoomJoined: (seatIndex, spectating, room) => {
        localSeatRef.current = seatIndex;
        isSpectatorRef.current = spectating;
        setLocalSeatIndex(seatIndex);
        setIsSpectator(spectating);
        setCurrentRoom(room);
      },
      onRoomState: (room) => {
        setCurrentRoom(room);
        engineRef.current?.syncPvpRoomState(room, wsClientIdRef.current);
      },
      onRoomClosed: (reason, finished) => {
        localSeatRef.current = -1;
        isSpectatorRef.current = false;
        setCurrentRoom(null);
        setLocalSeatIndex(-1);
        setIsSpectator(false);
        if (finished || phaseRef.current === 'gameover') {
          return;
        }
        notify(reason);
        if (phaseRef.current !== 'title') {
          setPhase('title');
          engineRef.current?.setPhase('title');
        }
      },
      onMatchStart: (room) => {
        const myCid = wsClientIdRef.current;
        const matchedSeat = myCid ? room.seats.find((s) => s.clientId === myCid) : undefined;
        const resolvedSeat = myCid ? (matchedSeat ? matchedSeat.seatIndex : -1) : localSeatRef.current;
        const resolvedSpectating = myCid ? !matchedSeat : isSpectatorRef.current;
        localSeatRef.current = resolvedSeat;
        isSpectatorRef.current = resolvedSpectating;
        setLocalSeatIndex(resolvedSeat);
        setIsSpectator(resolvedSpectating);

        setCurrentRoom(room);
        setShowMultiplayer(false);
        setShowControls(false);
        setShowScoreboard(false);
        setMatchResult(null);
        setSelectedArena(room.arena);
        setSelectedMode(room.mode);
        setPhase('playing');
        const isHost = Boolean(myCid && room.hostClientId === myCid);
        engineRef.current?.startPvpMatch(room, resolvedSeat, resolvedSpectating, isHost);
      },
      onPvpSnapshot: (fighters) => {
        engineRef.current?.applyPvpSnapshot(fighters);
      },
      onPvpEvent: (ev) => {
        engineRef.current?.applyPvpEvent(ev);
      },
      onMatchEnded: (winnerText, winnerReason) => {
        engineRef.current?.forceRemoteMatchEnd(winnerText, winnerReason);
      },
      onError: (msg) => {
        notify(msg);
      },
    });
    multiplayerClient.connect();
    return () => {
      multiplayerClient.disconnect();
    };
  }, [notify]);

  const handleTogglePause = useCallback(() => {
    setShowControls(false);
    setShowScoreboard(false);
    setPhase((prev) => {
      if (prev === 'playing') {
        engineRef.current?.setPhase('paused');
        return 'paused';
      }
      if (prev === 'paused') {
        engineRef.current?.setPhase('playing');
        return 'playing';
      }
      return prev;
    });
  }, []);

  const handleMatchEnd = useCallback(
    async (summary: MatchEndSummary) => {
      const winnerParticipant = summary.participants.find(
        (p) => p.name === summary.winnerName,
      );
      setMatchResult({
        playerWon: summary.playerWon,
        winnerText: summary.winnerText,
        winnerReason: summary.winnerReason,
        winnerCountryCode: summary.winnerCountry,
        winnerFlagUrl: summary.winnerFlagUrl,
        winnerSongTitle: winnerParticipant?.entranceSongTitle,
        recordedSaved: false,
        isPvpOrSpectate: summary.playMode !== 'solo',
      });
      setPhase('gameover');

      if (summary.playMode === 'solo' || summary.playMode === 'pvp') {
        setCareer((prev) => {
          const updated: CareerStats = {
            matchesPlayed: prev.matchesPlayed + 1,
            wins: prev.wins + (summary.playerWon ? 1 : 0),
            losses: prev.losses + (summary.playerWon ? 0 : 1),
            totalKOs: prev.totalKOs + summary.playerStats.kos,
            headshotKnockdowns: prev.headshotKnockdowns + summary.playerStats.headshotsLanded,
            limbBreaks: prev.limbBreaks + summary.playerStats.limbsBroken,
            faceStompFinishers: prev.faceStompFinishers + summary.playerStats.faceStompFinishers,
            highestStreakDamage: Math.max(
              prev.highestStreakDamage,
              summary.playerStats.highestStreakDamage,
            ),
          };
          saveCareerStats(updated);
          return updated;
        });

        const activeProfile = profileRef.current;
        if (activeProfile && !isFirestoreWriteQuotaExceeded()) {
          // Record cloud champion ranking points + save recorded spectator match
          try {
            const updatedProfile = await recordPlayerMatchStats(activeProfile.uid, {
              won: summary.playerWon,
              kos: summary.playerStats.kos,
              limbsBroken: summary.playerStats.limbsBroken,
              headshotsLanded: summary.playerStats.headshotsLanded,
              isPvp: summary.playMode === 'pvp',
            });
            if (updatedProfile) setProfile(updatedProfile);
          } catch {
            // Non-blocking
          }

          if (summary.replayFrames.length > 0 && !isFirestoreWriteQuotaExceeded()) {
            try {
              const savedId = await saveRecordedMatch({
                createdByUid: activeProfile.uid,
                arena: summary.arena,
                mode: summary.mode,
                isPvp: summary.playMode === 'pvp',
                winnerName: summary.winnerName,
                winnerCountry: summary.winnerCountry,
                winnerCharacter: summary.winnerCharacter,
                winnerFlagUrl: summary.winnerFlagUrl,
                durationSec: summary.durationSec,
                participants: summary.participants,
                replayFrames: summary.replayFrames,
              });
              if (savedId) {
                setMatchResult((prev) => (prev ? { ...prev, recordedSaved: true } : prev));
              }
            } catch {
              // Non-blocking
            }
          }
        }
      }
    },
    [],
  );

  // Mount isolated Three.js engine once
  useEffect(() => {
    if (!canvasHostRef.current) return;

    const engine = new ArkanEngine(canvasHostRef.current, {
      onHudUpdate: (nextHud) => setHud(nextHud),
      onMatchEnd: handleMatchEnd,
      onToggleControls: () => {
        setShowScoreboard(false);
        setShowControls((v) => !v);
      },
      onToggleScoreboard: () => {
        setShowControls(false);
        setShowScoreboard((v) => !v);
      },
      onTogglePause: handleTogglePause,
    });

    engineRef.current = engine;
    if (activeAds.length > 0) {
      engine.setSponsoredAds(activeAds);
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handleTogglePause, handleMatchEnd]);

  // Keep 3D title preview synced when user picks character, style, arena, mode, or difficulty
  useEffect(() => {
    if (phase === 'title') {
      engineRef.current?.previewConfig({
        playerCharacter: selectedCharacter,
        playerStyle: selectedStyle,
        arena: selectedArena,
        mode: selectedMode,
        difficulty: selectedDifficulty,
      });
    }
  }, [phase, selectedCharacter, selectedStyle, selectedArena, selectedMode, selectedDifficulty]);

  const anyModalOpen =
    showControls ||
    showScoreboard ||
    showMultiplayer ||
    showRankings ||
    showReplays ||
    showSponsors ||
    showGlbModels ||
    showProfile ||
    showAdmin ||
    Boolean(reportDraft);

  const openBillingModal = useCallback(() => {
    setSponsorTarget(null);
    setSponsorsInitialTab('billing');
    setShowSponsors(true);
  }, []);

  const handleStartMatch = useCallback(() => {
    const active = profileRef.current;
    if (isPlayerAccountFrozen(active)) {
      if (isPlayerAccountBlocked(active)) {
        notify(`Account blocked by Admin${active?.accountNote ? ` (${active.accountNote})` : ''}.`);
        return;
      }
      if (isPlayerAdminFrozen(active)) {
        const rem = getPlayerFreezeRemainingLabel(active);
        notify(`Account temporarily frozen by Admin${rem ? ` (${rem})` : ''}.`);
        return;
      }
      notify('Account frozen: pay your 20% monthly platform subscription to unlock matches.');
      openBillingModal();
      return;
    }
    if (currentRoom) {
      multiplayerClient.leaveRoom();
      setCurrentRoom(null);
      setLocalSeatIndex(-1);
      setIsSpectator(false);
    }
    setShowControls(false);
    setShowScoreboard(false);
    setMatchResult(null);
    setPhase('playing');
    engineRef.current?.startMatch(
      {
        playerCharacter: selectedCharacter,
        playerStyle: selectedStyle,
        arena: selectedArena,
        mode: selectedMode,
        difficulty: selectedDifficulty,
      },
      profileRef.current,
    );
  }, [
    currentRoom,
    selectedCharacter,
    selectedStyle,
    selectedArena,
    selectedMode,
    selectedDifficulty,
    notify,
    openBillingModal,
  ]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (phaseRef.current === 'title' && e.code === 'Enter' && !anyModalOpen) {
        e.preventDefault();
        handleStartMatch();
      } else if (e.code === 'Escape' && anyModalOpen) {
        setShowControls(false);
        setShowScoreboard(false);
        setShowRankings(false);
        setShowReplays(false);
        setShowSponsors(false);
        setShowGlbModels(false);
        setShowProfile(false);
        setShowAdmin(false);
        setReportDraft(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleStartMatch, anyModalOpen]);

  const handleGoogleSignIn = async () => {
    try {
      const user = await signInWithGoogle();
      if (user) {
        notify(`Welcome, ${user.displayName || 'Fighter'}!`);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Google sign-in was cancelled or blocked.');
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutUser();
      if (currentRoom) {
        multiplayerClient.leaveRoom();
        localSeatRef.current = -1;
        isSpectatorRef.current = false;
        setCurrentRoom(null);
        setLocalSeatIndex(-1);
        setIsSpectator(false);
      }
      notify('Signed out — browsing as Spectator.');
    } catch {
      notify('Could not sign out.');
    }
  };

  const handleSelectCharacter = (id: CharacterId) => {
    setSelectedCharacter(id);
    const charCfg = getCharacterConfig(id);
    setSelectedStyle(charCfg.defaultStyle);
  };

  const handleReturnToTitle = () => {
    if (currentRoom) {
      multiplayerClient.leaveRoom();
      localSeatRef.current = -1;
      isSpectatorRef.current = false;
      setCurrentRoom(null);
      setLocalSeatIndex(-1);
      setIsSpectator(false);
    }
    soundEngine.stopEntranceMusic();
    setShowControls(false);
    setShowScoreboard(false);
    setMatchResult(null);
    setPhase('title');
    engineRef.current?.setPhase('title');
  };

  const handleWatchReplay = (match: RecordedMatch) => {
    setShowReplays(false);
    setMatchResult(null);
    setSelectedArena(match.arena);
    setSelectedMode(match.mode);
    setPhase('playing');
    engineRef.current?.startReplay(match);
  };

  const handleToggleMute = () => {
    const next = soundEngine.toggleMute();
    setMuted(next);
  };

  const handleLiveStyleChange = (style: FightStyleId) => {
    setSelectedStyle(style);
    engineRef.current?.setPlayerStyle(style);
  };

  const handleToggleCamera = () => {
    engineRef.current?.toggleCameraMode();
  };

  // Keep Three.js 360° mobile camera mode synced
  useEffect(() => {
    engineRef.current?.setMobileMode(touchControlsEnabled);
  }, [touchControlsEnabled]);

  const handleToggleTouchControls = useCallback(() => {
    setTouchControlsEnabled((v) => !v);
  }, []);

  const handleTouchMove = useCallback((x: number, y: number) => {
    engineRef.current?.setTouchMove(x, y);
  }, []);

  const handleTouchLook = useCallback((dx: number, dy: number) => {
    engineRef.current?.applyTouchLook(dx, dy);
  }, []);

  const handleTouchBlock = useCallback((held: boolean) => {
    engineRef.current?.setTouchBlock(held);
  }, []);

  const handleTouchAutoAim = useCallback((active: boolean) => {
    engineRef.current?.setTouchAutoAim(active);
  }, []);

  const handleTouchAction = useCallback((action: TouchFightAction) => {
    engineRef.current?.triggerTouchAction(action);
  }, []);

  const isAccountFrozen = isPlayerAccountFrozen(profile);
  const subscriptionDueUsd = profile?.subscriptionDueUsd ?? 0;
  const glbCount = Object.keys(glbMeta).length;

  return (
    <div
      data-mobile-mode={touchControlsEnabled ? 'true' : 'false'}
      className="relative w-screen h-screen overflow-hidden bg-[#0B0D11]"
    >
      {/* Isolated WebGL Canvas Container */}
      <div
        ref={canvasHostRef}
        translate="no"
        className={`notranslate absolute inset-0 w-full h-full ${
          phase === 'playing' && (hud.playMode === 'solo' || hud.playMode === 'pvp')
            ? 'cursor-crosshair'
            : ''
        }`}
      />

      {/* Non-blocking Toast Banner */}
      {toast && (
        <div
          translate="no"
          className="notranslate fixed top-4 left-1/2 -translate-x-1/2 z-[60] max-w-md rounded-lg border border-amber-400/50 bg-[#121722] px-4 py-2.5 text-center text-xs font-semibold text-white shadow-2xl"
        >
          <span>{toast}</span>
        </div>
      )}

      {/* Title Screen & Live 3D Arena Match Setup */}
      {phase === 'title' && (
        <TitleScreen
          selectedCharacter={selectedCharacter}
          selectedStyle={selectedStyle}
          selectedArena={selectedArena}
          selectedMode={selectedMode}
          selectedDifficulty={selectedDifficulty}
          muted={muted}
          isSignedIn={Boolean(firebaseUser)}
          signedInEmail={firebaseUser?.email ?? null}
          isAdmin={isAdmin}
          profile={profile}
          profileLoading={profileLoading}
          profileSyncError={profileSyncError}
          liveRoomCount={rooms.length}
          activeAdsCount={activeAds.length}
          glbCount={glbCount}
          isFrozen={isAccountFrozen}
          subscriptionDueUsd={subscriptionDueUsd}
          onSelectCharacter={handleSelectCharacter}
          onSelectStyle={setSelectedStyle}
          onSelectArena={(arena) => {
            setSelectedArena(arena);
            if (arena === 'town') setSelectedMode('2v2');
          }}
          onSelectMode={setSelectedMode}
          onSelectDifficulty={setSelectedDifficulty}
          onStartMatch={handleStartMatch}
          onOpenMultiplayer={() => {
            multiplayerClient.requestRooms();
            setShowMultiplayer(true);
          }}
          onOpenRankings={() => setShowRankings(true)}
          onOpenReplays={() => setShowReplays(true)}
          onOpenSponsors={() => {
            setSponsorTarget(null);
            setSponsorsInitialTab('live');
            setShowSponsors(true);
          }}
          onOpenBilling={openBillingModal}
          onOpenGlbModels={() => {
            if (isAdmin) setShowGlbModels(true);
          }}
          onOpenProfile={() => setShowProfile(true)}
          onOpenAdmin={() => setShowAdmin(true)}
          onRetryProfile={async () => {
            await refreshCurrentProfile(true);
          }}
          onSignIn={handleGoogleSignIn}
          onSignOut={handleSignOut}
          onToggleMute={handleToggleMute}
          onOpenControls={() => setShowControls(true)}
          touchControlsEnabled={touchControlsEnabled}
          onToggleTouchControls={handleToggleTouchControls}
        />
      )}

      {/* Active Gameplay / Live Spectator / Replay HUD */}
      {(phase === 'playing' || phase === 'paused' || phase === 'gameover') && (
        <CombatHUD
          hud={hud}
          mode={selectedMode}
          muted={muted}
          touchControlsEnabled={touchControlsEnabled}
          onToggleTouchControls={handleToggleTouchControls}
          onTouchMove={handleTouchMove}
          onTouchLook={handleTouchLook}
          onTouchBlock={handleTouchBlock}
          onTouchAutoAim={handleTouchAutoAim}
          onTouchAction={handleTouchAction}
          onSelectStyle={handleLiveStyleChange}
          onToggleCamera={handleToggleCamera}
          onToggleMute={handleToggleMute}
          onOpenControls={() => setShowControls((v) => !v)}
          onOpenScoreboard={() => setShowScoreboard((v) => !v)}
          onOpenSponsors={() => {
            setSponsorTarget(null);
            setSponsorsInitialTab('live');
            setShowSponsors(true);
          }}
          onTogglePause={handleTogglePause}
          onExitSpectateOrReplay={handleReturnToTitle}
          onReplayTogglePause={() => engineRef.current?.toggleReplayPause()}
          onReplaySeek={(sec) => engineRef.current?.seekReplay(sec)}
          onReplaySpeed={(spd) => engineRef.current?.setReplaySpeed(spd)}
          onSwitchTownUnit={(unitId) => engineRef.current?.switchTownUnit(unitId)}
        />
      )}

      {/* Pause Modal */}
      {phase === 'paused' && !anyModalOpen && (
        <PauseModal
          onResume={handleTogglePause}
          onRestart={handleStartMatch}
          onOpenControls={() => setShowControls(true)}
          onReturnTitle={handleReturnToTitle}
        />
      )}

      {/* Match End / Victory / KO Modal */}
      {phase === 'gameover' && matchResult && !anyModalOpen && (
        <GameOverModal
          playerWon={matchResult.playerWon}
          winnerText={matchResult.winnerText}
          winnerReason={matchResult.winnerReason}
          winnerCountryCode={matchResult.winnerCountryCode}
          winnerFlagUrl={matchResult.winnerFlagUrl}
          winnerSongTitle={matchResult.winnerSongTitle}
          recordedSaved={matchResult.recordedSaved}
          isPvpOrSpectate={matchResult.isPvpOrSpectate}
          fighters={hud.fighters}
          onRematch={handleStartMatch}
          onOpenMultiplayer={() => {
            handleReturnToTitle();
            multiplayerClient.requestRooms();
            setShowMultiplayer(true);
          }}
          onReturnTitle={handleReturnToTitle}
        />
      )}

      {/* Multiplayer PvP Lobby & Waiting Room Selector */}
      {showMultiplayer && (
        <MultiplayerLobby
          connected={wsConnected}
          clientId={wsClientId}
          profile={profile}
          isSignedIn={Boolean(firebaseUser)}
          rooms={rooms}
          currentRoom={currentRoom}
          localSeatIndex={localSeatIndex}
          isSpectator={isSpectator}
          onSignIn={handleGoogleSignIn}
          onRefreshRooms={() => multiplayerClient.requestRooms()}
          onCreateRoom={(roomName, arena, mode) => {
            if (!profile) return;
            if (isPlayerAccountFrozen(profile)) {
              if (isPlayerAccountBlocked(profile)) {
                notify('Account blocked by Admin — cannot host PvP rooms.');
                return;
              }
              if (isPlayerAdminFrozen(profile)) {
                const rem = getPlayerFreezeRemainingLabel(profile);
                notify(`Account frozen by Admin${rem ? ` (${rem})` : ''} — cannot host PvP rooms.`);
                return;
              }
              notify('Account frozen: pay your 20% monthly platform subscription to host PvP rooms.');
              setShowMultiplayer(false);
              openBillingModal();
              return;
            }
            multiplayerClient.createRoom({ roomName, arena, mode, profile });
          }}
          onJoinRoom={(roomId) => {
            if (!profile) return;
            if (isPlayerAccountFrozen(profile)) {
              if (isPlayerAccountBlocked(profile)) {
                notify('Account blocked by Admin — cannot join PvP matches.');
                return;
              }
              if (isPlayerAdminFrozen(profile)) {
                const rem = getPlayerFreezeRemainingLabel(profile);
                notify(`Account frozen by Admin${rem ? ` (${rem})` : ''} — cannot join PvP matches.`);
                return;
              }
              notify('Account frozen: pay your 20% monthly platform subscription to join PvP matches.');
              setShowMultiplayer(false);
              openBillingModal();
              return;
            }
            multiplayerClient.joinRoom(roomId, profile);
          }}
          onSpectateRoom={(roomId) => multiplayerClient.spectateRoom(roomId)}
          onSelectSeatLoadout={(characterId, styleId) =>
            multiplayerClient.selectCharacterAndStyle(characterId, styleId)
          }
          onFillAI={() => multiplayerClient.fillEmptySeatsWithAI()}
          onLeaveRoom={() => {
            multiplayerClient.leaveRoom();
            localSeatRef.current = -1;
            isSpectatorRef.current = false;
            setCurrentRoom(null);
            setLocalSeatIndex(-1);
            setIsSpectator(false);
          }}
          onClose={() => setShowMultiplayer(false)}
        />
      )}

      {/* Global Champion Ranking Board */}
      {showRankings && (
        <RankingsModal
          currentUid={profile?.uid ?? null}
          onSponsorPlayer={(target) => {
            setShowRankings(false);
            setSponsorTarget(target);
            setSponsorsInitialTab('create');
            setShowSponsors(true);
          }}
          onReportTarget={(draft) => {
            setReportDraft(draft);
          }}
          onClose={() => setShowRankings(false)}
        />
      )}

      {/* Recorded Spectator Games */}
      {showReplays && (
        <ReplaysModal
          onWatchReplay={handleWatchReplay}
          onClose={() => setShowReplays(false)}
        />
      )}

      {/* Sponsored 3D Arena Billboards, 30-Day Lifecycle & 20% Monthly Subscription Billing */}
      {showSponsors && (
        <SponsorsModal
          currentProfile={profile}
          initialTargetPlayer={sponsorTarget}
          initialTab={sponsorsInitialTab}
          onSignIn={handleGoogleSignIn}
          onProfileUpdated={(updated) => setProfile(updated)}
          onAdsChanged={refreshActiveAds}
          onReportAd={(ad) =>
            setReportDraft({
              targetType: 'ad',
              targetId: ad.id,
              targetOwnerName: `${ad.brandName} (${ad.sponsorName})`,
              previewUrl: ad.imageUrl,
            })
          }
          onNotify={notify}
          onClose={() => setShowSponsors(false)}
        />
      )}

      {/* Meshy 3D Models (.GLB) Loader (Admin Only) */}
      {showGlbModels && isAdmin && (
        <GlbModelsModal
          isAdmin={isAdmin}
          glbMeta={glbMeta}
          onModelsChanged={() => {
            setGlbMeta(getAllGlbMeta());
            engineRef.current?.refreshModels();
          }}
          onNotify={notify}
          onClose={() => setShowGlbModels(false)}
        />
      )}

      {/* Player Profile: Country, Ad Price, Custom Flag & Entrance Audio */}
      {showProfile && (profile || firebaseUser) && (
        <ProfileModal
          key={`${firebaseUser?.uid || profile?.uid || 'guest'}_${profile ? 'loaded' : 'pending'}_${profileSyncError ? 'err' : 'ok'}`}
          profile={
            profile ?? {
              uid: firebaseUser!.uid,
              displayName:
                (firebaseUser!.displayName || firebaseUser!.email?.split('@')[0] || 'Arkan Fighter')
                  .trim()
                  .slice(0, 40) || 'Arkan Fighter',
              countryCode: 'US',
              countryName: 'United States',
              points: 0,
              wins: 0,
              losses: 0,
              kos: 0,
              limbsBroken: 0,
              headshotsLanded: 0,
              adSlotPriceUsd: 50,
              paymentLink: '',
              flagImageUrl: '',
              flagStatus: 'active',
              entranceSongUrl: '',
              entranceSongTitle: 'Arkan Arena Walkout',
              songStatus: 'active',
              subscriptionDueUsd: 0,
              subscriptionDueAt: null,
              subscriptionStatus: 'clear',
              subscriptionPaymentNote: '',
              accountStatus: 'active',
              frozenUntil: null,
              accountNote: '',
            }
          }
          signedInEmail={firebaseUser?.email ?? null}
          emailVerified={firebaseUser?.emailVerified}
          syncError={profileSyncError}
          onRetryLoad={() => refreshCurrentProfile(true)}
          onProfileUpdated={(updated) => {
            setProfile(updated);
            setProfileSyncError(null);
          }}
          onNotify={notify}
          onClose={() => setShowProfile(false)}
        />
      )}

      {/* Admin Moderation, Monthly Billing, PayPal Setup & Admin Team Desk */}
      {showAdmin && isAdmin && (
        <AdminModerationModal
          currentUserEmail={firebaseUser?.email ?? ''}
          currentUserUid={firebaseUser?.uid ?? ''}
          onModerationChanged={() => {
            refreshActiveAds();
            refreshCurrentProfile();
          }}
          onNotify={notify}
          onClose={() => setShowAdmin(false)}
        />
      )}

      {/* Content Report Modal (Ads, Flags, Entrance Audio) */}
      {reportDraft && (
        <ReportModal
          draft={reportDraft}
          currentProfile={profile}
          onSignIn={handleGoogleSignIn}
          onReported={refreshActiveAds}
          onNotify={notify}
          onClose={() => setReportDraft(null)}
        />
      )}

      {/* Controls Overlay (Tab) */}
      {showControls && (
        <ControlsModal
          defaultMode={touchControlsEnabled ? 'mobile' : 'pc'}
          onClose={() => setShowControls(false)}
        />
      )}

      {/* Scoreboard Overlay (P) */}
      {showScoreboard && (
        <ScoreboardModal
          fighters={hud.fighters}
          career={career}
          onClose={() => setShowScoreboard(false)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ArkanAppInner />
    </ErrorBoundary>
  );
}
