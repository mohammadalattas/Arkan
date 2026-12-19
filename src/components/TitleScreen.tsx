import React, { useState } from 'react';
import {
  Volume2,
  VolumeX,
  Trophy,
  Keyboard,
  Swords,
  Film,
  Megaphone,
  User,
  LogIn,
  LogOut,
  ShieldCheck,
  ShieldAlert,
  Box,
  Gamepad2,
  Menu,
  SlidersHorizontal,
  X,
  ChevronRight,
  Home,
} from 'lucide-react';
import {
  AI_DIFFICULTIES,
  AiDifficultyId,
  ARENAS,
  ArenaId,
  CHARACTERS,
  CharacterId,
  FIGHT_STYLES,
  FightStyleId,
  getAiDifficultyConfig,
  getCountryOption,
  getFightStyleConfig,
  getPlayerFreezeRemainingLabel,
  isPlayerAccountBlocked,
  isPlayerAdminFrozen,
  MATCH_MODES,
  MatchModeId,
  PlayerProfile,
} from '../game/types';

interface TitleScreenProps {
  selectedCharacter: CharacterId;
  selectedStyle: FightStyleId;
  selectedArena: ArenaId;
  selectedMode: MatchModeId;
  selectedDifficulty: AiDifficultyId;
  muted: boolean;
  isSignedIn: boolean;
  signedInEmail?: string | null;
  isAdmin: boolean;
  profile: PlayerProfile | null;
  profileLoading?: boolean;
  profileSyncError?: string | null;
  liveRoomCount: number;
  activeAdsCount: number;
  glbCount: number;
  isFrozen: boolean;
  subscriptionDueUsd: number;
  onSelectCharacter: (id: CharacterId) => void;
  onSelectStyle: (id: FightStyleId) => void;
  onSelectArena: (id: ArenaId) => void;
  onSelectMode: (id: MatchModeId) => void;
  onSelectDifficulty: (id: AiDifficultyId) => void;
  onStartMatch: () => void;
  onOpenMultiplayer: () => void;
  onOpenRankings: () => void;
  onOpenReplays: () => void;
  onOpenSponsors: () => void;
  onOpenBilling: () => void;
  onOpenGlbModels: () => void;
  onOpenProfile: () => void;
  onOpenAdmin: () => void;
  onRetryProfile?: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onToggleMute: () => void;
  onOpenControls: () => void;
  touchControlsEnabled: boolean;
  onToggleTouchControls: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  selectedCharacter,
  selectedStyle,
  selectedArena,
  selectedMode,
  selectedDifficulty,
  muted,
  isSignedIn,
  signedInEmail,
  isAdmin,
  profile,
  profileLoading,
  profileSyncError,
  liveRoomCount,
  activeAdsCount,
  glbCount,
  isFrozen,
  subscriptionDueUsd,
  onSelectCharacter,
  onSelectStyle,
  onSelectArena,
  onSelectMode,
  onSelectDifficulty,
  onStartMatch,
  onOpenMultiplayer,
  onOpenRankings,
  onOpenReplays,
  onOpenSponsors,
  onOpenBilling,
  onOpenGlbModels,
  onOpenProfile,
  onOpenAdmin,
  onRetryProfile,
  onSignIn,
  onSignOut,
  onToggleMute,
  onOpenControls,
  touchControlsEnabled,
  onToggleTouchControls,
}) => {
  const [mobileSetupTab, setMobileSetupTab] = useState<'fighter' | 'arena'>('fighter');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeChar = CHARACTERS.find((c) => c.id === selectedCharacter) ?? CHARACTERS[0];
  const activeStyle = getFightStyleConfig(selectedStyle);
  const activeArenaCfg = ARENAS.find((a) => a.id === selectedArena) ?? ARENAS[0];
  const activeModeCfg = MATCH_MODES.find((m) => m.id === selectedMode) ?? MATCH_MODES[0];
  const activeDiffCfg = getAiDifficultyConfig(selectedDifficulty);
  const userCountry = profile ? getCountryOption(profile.countryCode) : null;
  const isBlocked = isPlayerAccountBlocked(profile);
  const isAdminFrozen = isPlayerAdminFrozen(profile);
  const freezeRemaining = isAdminFrozen ? getPlayerFreezeRemainingLabel(profile) : null;
  const signedInLabel = signedInEmail ? signedInEmail.split('@')[0] : 'Account';

  // Dedicated Mobile-Friendly Interface when Mobile Mode is ON
  if (touchControlsEnabled) {
    return (
      <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between overflow-hidden">
        {/* Top & bottom readability scrims leaving central 3D fighter clear */}
        <div
          className="pointer-events-none fixed inset-x-0 top-0 h-24"
          style={{
            background:
              'linear-gradient(180deg, rgba(11,13,17,0.92) 0%, rgba(11,13,17,0.45) 65%, rgba(11,13,17,0) 100%)',
          }}
        />
        <div
          className="pointer-events-none fixed inset-x-0 bottom-0 h-64"
          style={{
            background:
              'linear-gradient(0deg, rgba(11,13,17,0.98) 0%, rgba(11,13,17,0.85) 62%, rgba(11,13,17,0) 100%)',
          }}
        />

        {/* Compact Mobile Top App Bar (zero overflow even on 320px width) */}
        <header
          className="relative z-10 pointer-events-auto flex items-center justify-between gap-1.5 px-2.5 pt-2 pb-1.5 shrink-0"
          style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <svg
              width="30"
              height="30"
              viewBox="0 0 44 44"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
              className="shrink-0"
            >
              <polygon
                points="22,2 41,12 41,32 22,42 3,32 3,12"
                fill="#151921"
                stroke="#F59E0B"
                strokeWidth="2.4"
              />
              <path
                d="M22 10L31 31H26.4L24.5 26.2H19.5L17.6 31H13L22 10ZM22 16.8L20.4 22.4H23.6L22 16.8Z"
                fill="#F8FAFC"
              />
              <rect x="15" y="34" width="14" height="2.4" fill="#EF4444" />
            </svg>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-wider text-white leading-none whitespace-nowrap">
              ARKAN
            </h1>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleTouchControls}
              className="min-h-[40px] px-2.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Gamepad2 className="w-3.5 h-3.5" />
              <span>Mobile</span>
            </button>

            {isSignedIn && profile ? (
              <button
                type="button"
                onClick={onOpenProfile}
                aria-label="Open fighter profile"
                className="min-h-[40px] px-2.5 rounded-xl bg-[#151A24]/95 border border-amber-400/40 text-[11px] font-semibold text-white flex items-center gap-1 cursor-pointer"
              >
                <span>{userCountry?.flag}</span>
                <span className="max-w-[68px] truncate hidden min-[400px]:inline">
                  {profile.displayName}
                </span>
                <User className="w-3.5 h-3.5 text-amber-400" />
              </button>
            ) : isSignedIn ? (
              <button
                type="button"
                onClick={onOpenProfile}
                aria-label="Open fighter profile"
                className="min-h-[40px] px-2.5 rounded-xl bg-[#151A24]/95 border border-amber-400/50 text-[11px] font-semibold text-amber-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <span className="max-w-[78px] truncate">{signedInLabel}</span>
                {profileSyncError ? (
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                ) : (
                  <User
                    className={`w-3.5 h-3.5 text-amber-400 ${profileLoading ? 'animate-pulse' : ''}`}
                  />
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                className="min-h-[40px] px-2.5 rounded-xl bg-white text-slate-950 text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign In
              </button>
            )}

            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              className="min-h-[40px] min-w-[40px] rounded-xl bg-[#151A24]/95 border border-white/14 text-slate-200 flex items-center justify-center cursor-pointer"
            >
              {muted ? (
                <VolumeX className="w-4 h-4 text-slate-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-amber-400" />
              )}
            </button>
          </div>
        </header>

        {/* Frozen / Blocked Account Mobile Alert */}
        {isFrozen && (
          <div className="relative z-10 pointer-events-auto px-3">
            <div className="mx-auto max-w-md flex items-center justify-between gap-2.5 rounded-2xl border border-red-500/60 bg-red-950/95 px-3.5 py-2.5 shadow-xl">
              <div className="flex items-center gap-2 text-xs text-red-100 min-w-0">
                <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
                <span className="truncate">
                  {isBlocked
                    ? 'Account blocked by Admin'
                    : isAdminFrozen
                      ? `Frozen by Admin${freezeRemaining ? ` (${freezeRemaining})` : ''}`
                      : `Account frozen ($${subscriptionDueUsd.toFixed(2)} due)`}
                </span>
              </div>
              {!isBlocked && !isAdminFrozen && (
                <button
                  type="button"
                  onClick={onOpenBilling}
                  className="min-h-[40px] px-3 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
                >
                  Pay Now
                </button>
              )}
            </div>
          </div>
        )}

        {/* Bottom Thumb-Zone Setup + Fixed Mobile Tab Bar */}
        <div className="relative z-10 pointer-events-auto flex flex-col shrink-0 max-h-[calc(100dvh-64px)]">
          {/* Compact Match Setup Sheet (scrolls safely on short landscape screens, never overflows) */}
          <div className="px-2.5 pb-2 min-h-0 flex flex-col">
            <div className="mx-auto w-full max-w-lg rounded-2xl bg-[#11151E]/95 border border-white/12 p-2.5 sm:p-3 shadow-2xl flex flex-col max-h-[calc(100dvh-140px)] overflow-hidden">
              {/* Tab Switcher + Active Summary */}
              <div className="flex items-center justify-between gap-2 mb-2 shrink-0 min-w-0">
                <div className="flex items-center gap-1 rounded-xl bg-[#0B0E14] p-0.5 border border-white/10 shrink-0">
                  <button
                    type="button"
                    onClick={() => setMobileSetupTab('fighter')}
                    className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      mobileSetupTab === 'fighter'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300'
                    }`}
                  >
                    Fighter
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileSetupTab('arena')}
                    className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                      mobileSetupTab === 'arena'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    Style &amp; Arena
                  </button>
                </div>

                <span className="text-[11px] text-slate-300 truncate text-right min-w-0 hidden min-[380px]:inline">
                  {activeStyle.shortName} · {activeArenaCfg.name} · {activeModeCfg.shortName} · {activeDiffCfg.shortName}
                </span>
              </div>

              <div className="overflow-y-auto no-scrollbar min-h-0 mb-2.5">
                {mobileSetupTab === 'fighter' ? (
                  <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                    {CHARACTERS.map((char) => {
                      const isSelected = char.id === selectedCharacter;
                      return (
                        <button
                          key={char.id}
                          type="button"
                          onClick={() => onSelectCharacter(char.id)}
                          className={`relative rounded-xl overflow-hidden border-2 text-left transition-transform active:scale-95 cursor-pointer ${
                            isSelected
                              ? 'border-amber-400 bg-[#1c222e]'
                              : 'border-white/10 bg-[#151922]'
                          }`}
                        >
                          <div className="aspect-[3/4] max-h-[116px] w-full bg-[#1a1f29] overflow-hidden">
                            <img
                              src={char.portraitUrl}
                              alt={`${char.name} — ${char.origin}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover object-top"
                            />
                          </div>
                          <div
                            className="absolute inset-x-0 bottom-0 px-1.5 py-1"
                            style={{
                              background:
                                'linear-gradient(0deg, rgba(11,13,17,0.96) 0%, rgba(11,13,17,0.65) 75%, rgba(11,13,17,0) 100%)',
                            }}
                          >
                            <div className="font-display text-xs sm:text-sm font-bold text-white leading-tight truncate">
                              {char.name}
                            </div>
                            <div className="text-[9px] sm:text-[10px] text-slate-300 truncate">
                              {char.origin}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div>
                      <div className="text-[11px] font-semibold text-slate-400 mb-1 truncate">
                        Fight Style · {activeStyle.stanceDesc}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {FIGHT_STYLES.map((style) => {
                          const active = style.id === selectedStyle;
                          return (
                            <button
                              key={style.id}
                              type="button"
                              onClick={() => onSelectStyle(style.id)}
                              className={`min-h-[40px] px-2.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer truncate ${
                                active
                                  ? 'bg-amber-500 text-slate-950 border-amber-300'
                                  : 'bg-[#181E2A] text-slate-200 border-white/10'
                              }`}
                            >
                              {style.id}. {style.shortName}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] font-semibold text-slate-400 mb-1">Arena</div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                        {ARENAS.map((arena) => {
                          const active = arena.id === selectedArena;
                          return (
                            <button
                              key={arena.id}
                              type="button"
                              onClick={() => onSelectArena(arena.id)}
                              className={`min-h-[40px] px-2.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer truncate ${
                                active
                                  ? 'bg-white text-slate-950 border-white'
                                  : arena.id === 'town'
                                    ? 'bg-emerald-950/60 text-emerald-200 border-emerald-500/35'
                                    : 'bg-[#181E2A] text-slate-200 border-white/10'
                              }`}
                            >
                              {arena.name}
                            </button>
                          );
                        })}
                      </div>
                      {selectedArena === 'town' && (
                        <p className="mt-1 text-[10px] text-emerald-300/90 leading-snug">
                          2 allied Dojos (West) fight together against 2 rival Dojos (East).
                        </p>
                      )}
                    </div>

                    <div>
                      <div className="text-[11px] font-semibold text-slate-400 mb-1">
                        Match Mode
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {MATCH_MODES.map((mode) => {
                          const active = mode.id === selectedMode;
                          return (
                            <button
                              key={mode.id}
                              type="button"
                              onClick={() => onSelectMode(mode.id)}
                              className={`min-h-[40px] px-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer truncate ${
                                active
                                  ? 'bg-red-600 text-white border-red-400'
                                  : 'bg-[#181E2A] text-slate-200 border-white/10'
                              }`}
                            >
                              {mode.shortName}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] font-semibold text-slate-400 mb-1">
                        vs Computer Difficulty
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {AI_DIFFICULTIES.map((diff) => {
                          const active = diff.id === selectedDifficulty;
                          const activeClass =
                            diff.id === 'hard'
                              ? 'bg-red-600 text-white border-red-400'
                              : diff.id === 'medium'
                                ? 'bg-amber-500 text-slate-950 border-amber-300'
                                : 'bg-emerald-500 text-slate-950 border-emerald-300';
                          return (
                            <button
                              key={diff.id}
                              type="button"
                              onClick={() => onSelectDifficulty(diff.id)}
                              className={`min-h-[40px] px-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer truncate ${
                                active ? activeClass : 'bg-[#181E2A] text-slate-200 border-white/10'
                              }`}
                            >
                              {diff.shortName}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Primary Thumb CTAs (46px tall, zero wrap) */}
              <div className="grid grid-cols-3 gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onStartMatch}
                  className={`col-span-2 min-h-[46px] px-2 rounded-xl active:scale-[0.98] font-display text-xl sm:text-2xl font-extrabold tracking-wider transition-transform cursor-pointer shadow-lg truncate whitespace-nowrap ${
                    isFrozen ? 'bg-red-600 text-white' : 'bg-amber-500 text-slate-950'
                  }`}
                >
                  {isBlocked
                    ? 'ACCOUNT BLOCKED'
                    : isAdminFrozen
                      ? 'ACCOUNT FROZEN'
                      : isFrozen
                        ? 'UNLOCK ACCOUNT'
                        : `FIGHT · ${activeChar.name.toUpperCase()}`}
                </button>
                <button
                  type="button"
                  onClick={onOpenMultiplayer}
                  className="min-h-[46px] px-2 rounded-xl bg-red-600 active:scale-[0.98] text-white text-xs font-bold flex items-center justify-center gap-1 transition-transform cursor-pointer whitespace-nowrap truncate"
                >
                  <Swords className="w-4 h-4 shrink-0" />
                  <span>PvP{liveRoomCount > 0 ? ` (${liveRoomCount})` : ''}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Mobile Fixed Bottom Navigation Bar (5 Ergonomic Thumb Tabs) */}
          <nav
            aria-label="Mobile navigation"
            className="w-full bg-[#0D1017]/98 border-t border-white/12 px-2 pt-1.5 pb-1.5"
            style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
          >
            <div className="mx-auto max-w-lg grid grid-cols-5 items-center">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className={`min-h-[48px] flex flex-col items-center justify-center rounded-xl cursor-pointer ${
                  !mobileMenuOpen ? 'text-amber-400' : 'text-slate-400'
                }`}
              >
                <Home className="w-5 h-5" />
                <span className="text-[10px] font-semibold mt-0.5">Fight</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenMultiplayer();
                }}
                className="min-h-[48px] flex flex-col items-center justify-center rounded-xl text-slate-300 active:text-white cursor-pointer"
              >
                <Swords className="w-5 h-5 text-red-400" />
                <span className="text-[10px] font-semibold mt-0.5">
                  PvP{liveRoomCount > 0 ? ` · ${liveRoomCount}` : ''}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenRankings();
                }}
                className="min-h-[48px] flex flex-col items-center justify-center rounded-xl text-slate-300 active:text-white cursor-pointer"
              >
                <Trophy className="w-5 h-5 text-amber-400" />
                <span className="text-[10px] font-semibold mt-0.5">Ranks</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenReplays();
                }}
                className="min-h-[48px] flex flex-col items-center justify-center rounded-xl text-slate-300 active:text-white cursor-pointer"
              >
                <Film className="w-5 h-5 text-sky-400" />
                <span className="text-[10px] font-semibold mt-0.5">Watch</span>
              </button>

              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                className={`min-h-[48px] flex flex-col items-center justify-center rounded-xl cursor-pointer ${
                  mobileMenuOpen ? 'text-amber-400' : 'text-slate-300'
                }`}
              >
                <Menu className="w-5 h-5" />
                <span className="text-[10px] font-semibold mt-0.5">Menu</span>
              </button>
            </div>
          </nav>
        </div>

        {/* Mobile Bottom Sheet Drawer ("Menu") */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-40 pointer-events-auto bg-black/70 flex items-end justify-center"
            onClick={() => setMobileMenuOpen(false)}
          >
            <div
              className="w-full max-w-lg rounded-t-3xl bg-[#11151E] border-t border-white/15 px-4 pt-3 pb-6 shadow-2xl max-h-[82dvh] overflow-y-auto"
              style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-10 h-1.5 rounded-full bg-white/20 mx-auto mb-3" />
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display text-2xl font-bold text-white tracking-wide">
                  Arena Menu
                </h2>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close menu"
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-white/8 text-slate-200 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="divide-y divide-white/8">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenSponsors();
                  }}
                  className="w-full min-h-[56px] flex items-center justify-between gap-3 py-2 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                      <Megaphone className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-white">
                        Sponsored Ads &amp; 20% Billing
                      </div>
                      <div className="text-xs text-slate-400">
                        {activeAdsCount} active billboards
                        {subscriptionDueUsd > 0 ? ` · $${subscriptionDueUsd.toFixed(2)} due` : ''}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-500" />
                </button>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenGlbModels();
                    }}
                    className="w-full min-h-[56px] flex items-center justify-between gap-3 py-2 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
                        <Box className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-white">3D Models (.GLB)</div>
                        <div className="text-xs text-slate-400">
                          {glbCount}/4 Meshy character models loaded
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-500" />
                  </button>
                )}

                {isSignedIn && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenProfile();
                    }}
                    className="w-full min-h-[56px] flex items-center justify-between gap-3 py-2 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center shrink-0">
                        <User className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-white">
                          Fighter Profile &amp; Entrance
                        </div>
                        <div className="text-xs text-slate-400">
                          {profile
                            ? `${userCountry?.flag} ${profile.displayName} · Flag, song & ad price`
                            : profileSyncError
                              ? `${signedInLabel} · Tap to retry cloud sync`
                              : `${signedInLabel} · Opening fighter profile`}
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-500" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenControls();
                  }}
                  className="w-full min-h-[56px] flex items-center justify-between gap-3 py-2 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-white/8 text-amber-400 flex items-center justify-center shrink-0">
                      <Keyboard className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-white">Combat Guide &amp; Rules</div>
                      <div className="text-xs text-slate-400">
                        Capture, limb breaks, headshots &amp; finishers
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-500" />
                </button>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenAdmin();
                    }}
                    className="w-full min-h-[56px] flex items-center justify-between gap-3 py-2 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
                        <ShieldCheck className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-amber-300">Admin Moderation</div>
                        <div className="text-xs text-slate-400">
                          Reports &amp; monthly subscription accounts
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-500" />
                  </button>
                )}

                {isSignedIn && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onSignOut();
                    }}
                    className="w-full min-h-[56px] flex items-center justify-between gap-3 py-2 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-red-500/15 text-red-400 flex items-center justify-center shrink-0">
                        <LogOut className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-red-300">Sign Out</div>
                        <div className="text-xs text-slate-400">Switch to spectator browsing</div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-500" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-4 md:p-6">
      {/* Top & bottom gradient scrims for crisp readability without covering central 3D arena */}
      <div
        className="pointer-events-none fixed inset-x-0 top-0 h-40"
        style={{
          background:
            'linear-gradient(180deg, rgba(11,13,17,0.92) 0%, rgba(11,13,17,0.5) 58%, rgba(11,13,17,0) 100%)',
        }}
      />
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 h-80"
        style={{
          background:
            'linear-gradient(0deg, rgba(11,13,17,0.97) 0%, rgba(11,13,17,0.82) 60%, rgba(11,13,17,0) 100%)',
        }}
      />

      {/* Top Navigation & Account Bar */}
      <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
        <div className="pointer-events-auto flex items-center gap-3">
          <svg
            width="42"
            height="42"
            viewBox="0 0 44 44"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            className="shrink-0"
          >
            <polygon
              points="22,2 41,12 41,32 22,42 3,32 3,12"
              fill="#151921"
              stroke="#F59E0B"
              strokeWidth="2.2"
            />
            <path
              d="M22 10L31 31H26.4L24.5 26.2H19.5L17.6 31H13L22 10ZM22 16.8L20.4 22.4H23.6L22 16.8Z"
              fill="#F8FAFC"
            />
            <rect x="15" y="34" width="14" height="2.4" fill="#EF4444" />
          </svg>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display text-3xl md:text-4xl font-extrabold tracking-wider text-white leading-none">
                ARKAN
              </h1>
              <span className="hidden sm:inline-block text-[10px] font-mono-nums font-bold uppercase tracking-[0.2em] text-amber-400 border border-amber-400/35 bg-amber-500/10 px-1.5 py-0.5 rounded-sm">
                CHAMPIONSHIP
              </span>
            </div>
            <p className="text-[11px] text-slate-300 mt-1 tracking-wide">
              3D Martial Arts Arena · PvP, Champions &amp; Spectator Replays
            </p>
          </div>
        </div>

        {/* Navigation + Auth Controls */}
        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={onOpenMultiplayer}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-bold text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <Swords className="w-3.5 h-3.5" />
            PvP Rooms
            {liveRoomCount > 0 && (
              <span className="rounded bg-black/35 px-1.5 py-0.5 font-mono-nums text-[10px]">
                {liveRoomCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenRankings}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#141820]/95 hover:bg-[#1E2430] border border-white/12 text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Trophy className="w-3.5 h-3.5 text-amber-400" />
            Champions
          </button>

          <button
            type="button"
            onClick={onOpenReplays}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#141820]/95 hover:bg-[#1E2430] border border-white/12 text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Film className="w-3.5 h-3.5 text-sky-400" />
            Watch Games
          </button>

          <button
            type="button"
            onClick={onOpenSponsors}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              isFrozen
                ? 'bg-red-950/90 hover:bg-red-900/90 border-red-500/60 text-red-100'
                : 'bg-[#141820]/95 hover:bg-[#1E2430] border-white/12 text-slate-200'
            }`}
          >
            <Megaphone className={`w-3.5 h-3.5 ${isFrozen ? 'text-red-400' : 'text-emerald-400'}`} />
            Ads{activeAdsCount > 0 ? ` (${activeAdsCount})` : ''}
            {subscriptionDueUsd > 0 && (
              <span
                className={`rounded px-1.5 py-0.5 font-mono-nums text-[10px] font-bold ${
                  isFrozen ? 'bg-red-600 text-white' : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                ${subscriptionDueUsd.toFixed(2)}
              </span>
            )}
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={onOpenGlbModels}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#141820]/95 hover:bg-[#1E2430] border border-white/12 text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Box className="w-3.5 h-3.5 text-amber-400" />
              3D Models
              {glbCount > 0 && (
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono-nums text-[10px] font-bold text-amber-300">
                  {glbCount}/4
                </span>
              )}
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-xs font-semibold text-amber-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Admin
            </button>
          )}

          {isSignedIn && profile ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onOpenProfile}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#141820]/95 hover:bg-[#1E2430] border border-amber-400/35 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{userCountry?.flag}</span>
                <span className="max-w-[110px] truncate">{profile.displayName}</span>
                <User className="w-3.5 h-3.5 text-amber-400" />
              </button>
              <button
                type="button"
                onClick={onSignOut}
                title="Sign out"
                aria-label="Sign out"
                className="p-2 rounded-lg bg-[#141820]/95 hover:bg-[#1E2430] border border-white/12 text-slate-300 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : isSignedIn ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onOpenProfile}
                title={
                  profileSyncError
                    ? `Profile sync issue — click to open profile & retry (${signedInEmail || 'Account'})`
                    : `Open fighter profile (${signedInEmail || 'Account'})`
                }
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#141820]/95 hover:bg-[#1E2430] border border-amber-400/45 text-xs font-semibold text-amber-200 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span className="max-w-[120px] truncate">{signedInLabel}</span>
                {profileSyncError ? (
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                ) : (
                  <User
                    className={`w-3.5 h-3.5 text-amber-400 ${profileLoading ? 'animate-pulse' : ''}`}
                  />
                )}
              </button>
              <button
                type="button"
                onClick={onSignOut}
                title="Sign out"
                aria-label="Sign out"
                className="p-2 rounded-lg bg-[#141820]/95 hover:bg-[#1E2430] border border-white/12 text-slate-300 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-slate-200 text-xs font-bold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogIn className="w-3.5 h-3.5" />
              Google Sign In
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTouchControls}
            title={touchControlsEnabled ? 'Mobile controls: ON' : 'Mobile controls: OFF'}
            className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              touchControlsEnabled
                ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                : 'bg-[#141820]/95 hover:bg-[#1E2430] border-white/12 text-slate-200'
            }`}
          >
            <Gamepad2 className="w-3.5 h-3.5" />
            Mobile {touchControlsEnabled ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={onOpenControls}
            title="Control keys"
            aria-label="Control keys"
            className="p-2 rounded-lg bg-[#141820]/95 hover:bg-[#1E2430] border border-white/12 text-slate-200 cursor-pointer"
          >
            <Keyboard className="w-4 h-4 text-amber-400" />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="p-2 rounded-lg bg-[#141820]/95 hover:bg-[#1E2430] border border-white/12 text-slate-200 cursor-pointer"
          >
            {muted ? (
              <VolumeX className="w-4 h-4 text-slate-400" />
            ) : (
              <Volume2 className="w-4 h-4 text-amber-400" />
            )}
          </button>
        </div>
      </div>

      {/* Account Frozen / Blocked Banner */}
      {isFrozen && (
        <div className="relative z-10 pointer-events-auto mx-auto w-full max-w-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/60 bg-red-950/95 px-4 py-2.5 shadow-2xl">
            <div className="flex items-center gap-2.5 text-xs text-red-100">
              <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
              <span>
                {isBlocked ? (
                  <>
                    <strong className="font-bold text-white">Account Blocked:</strong> An Admin has blocked this account from matches and ads.
                    {profile?.accountNote ? ` Reason: "${profile.accountNote}"` : ''}
                  </>
                ) : isAdminFrozen ? (
                  <>
                    <strong className="font-bold text-white">Account Frozen by Admin:</strong>{' '}
                    {freezeRemaining ? `${freezeRemaining}.` : 'Temporarily suspended until unfrozen.'}
                    {profile?.accountNote ? ` Reason: "${profile.accountNote}"` : ''}
                  </>
                ) : (
                  <>
                    <strong className="font-bold text-white">Account Frozen:</strong> Monthly 20% platform subscription
                    {subscriptionDueUsd > 0 ? ` ($${subscriptionDueUsd.toFixed(2)})` : ''} is overdue. Matches &amp; ads are paused until paid.
                  </>
                )}
              </span>
            </div>
            {!isBlocked && !isAdminFrozen && (
              <button
                type="button"
                onClick={onOpenBilling}
                className="rounded-lg bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
              >
                Pay Subscription
              </button>
            )}
          </div>
        </div>
      )}

      {/* Bottom Match Setup Console */}
      <div className="relative z-10 pointer-events-auto w-full max-w-6xl mx-auto">
        <div className="bg-[#0E1219]/94 border border-white/14 border-t-amber-400/35 rounded-xl p-4 md:p-5 shadow-2xl">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-end">
            {/* Fighter Selection (4 Portrait-Accurate 3D Fighters) */}
            <div className="lg:col-span-5">
              <div className="flex items-baseline justify-between mb-2">
                <span className="text-xs font-semibold text-slate-300 tracking-wide">
                  Choose Fighter
                </span>
                <span className="text-xs text-slate-400 truncate max-w-[260px]">
                  {activeChar.name} · {activeChar.origin}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-2.5">
                {CHARACTERS.map((char) => {
                  const isSelected = char.id === selectedCharacter;
                  return (
                    <button
                      key={char.id}
                      type="button"
                      onClick={() => onSelectCharacter(char.id)}
                      className={`group relative rounded-lg overflow-hidden border text-left transition-transform duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                        isSelected
                          ? 'border-amber-400 bg-[#1c222e] -translate-y-0.5'
                          : 'border-white/10 bg-[#151922] hover:border-white/25'
                      }`}
                    >
                      <div className="aspect-[3/4] w-full bg-[#1a1f29] overflow-hidden">
                        <img
                          src={char.portraitUrl}
                          alt={`${char.name} — ${char.origin} martial artist`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
                        />
                      </div>
                      <div
                        className="absolute inset-x-0 bottom-0 px-2 py-1.5"
                        style={{
                          background:
                            'linear-gradient(0deg, rgba(11,13,17,0.95) 0%, rgba(11,13,17,0.65) 70%, rgba(11,13,17,0) 100%)',
                        }}
                      >
                        <div className="font-display text-sm font-bold text-white leading-tight truncate">
                          {char.name}
                        </div>
                        <div className="text-[11px] text-slate-300 truncate">{char.origin}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Fight Style + Arena + Match Mode */}
            <div className="lg:col-span-5 flex flex-col gap-3">
              <div>
                <div className="flex items-baseline justify-between gap-2 mb-1.5">
                  <span className="text-xs font-semibold text-slate-300">
                    Realistic Fight Style{' '}
                    <span className="text-slate-500 font-normal">(Switch 1–4)</span>
                  </span>
                  <span className="text-[11px] text-amber-400 truncate max-w-[230px]">
                    {activeStyle.stanceDesc}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {FIGHT_STYLES.map((style) => {
                    const active = style.id === selectedStyle;
                    return (
                      <button
                        key={style.id}
                        type="button"
                        onClick={() => onSelectStyle(style.id)}
                        className={`px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap truncate ${
                          active
                            ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                            : 'bg-[#181d27] text-slate-300 border-white/10 hover:text-white hover:border-white/25'
                        }`}
                      >
                        {style.id}. {style.shortName}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-slate-300 mb-1.5">Arena</div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                  {ARENAS.map((arena) => {
                    const active = arena.id === selectedArena;
                    return (
                      <button
                        key={arena.id}
                        type="button"
                        onClick={() => onSelectArena(arena.id)}
                        title={arena.subtitle}
                        className={`px-2 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap truncate ${
                          active
                            ? 'bg-white text-slate-950 border-white font-semibold'
                            : arena.id === 'town'
                              ? 'bg-emerald-950/60 text-emerald-200 border-emerald-500/35 hover:text-white hover:border-emerald-400'
                              : 'bg-[#181d27] text-slate-300 border-white/10 hover:text-white hover:border-white/25'
                        }`}
                      >
                        {arena.name}
                      </button>
                    );
                  })}
                </div>
                {selectedArena === 'town' && (
                  <p className="mt-1 text-[11px] text-emerald-300/90 leading-snug">
                    2 allied Dojos (West) fight together against 2 rival Dojos (East) · switch units with T.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <div className="text-xs font-semibold text-slate-300 mb-1.5">Match Mode</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {MATCH_MODES.map((mode) => {
                      const active = mode.id === selectedMode;
                      return (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => onSelectMode(mode.id)}
                          className={`px-2 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap truncate ${
                            active
                              ? 'bg-red-600 text-white border-red-500 font-semibold'
                              : 'bg-[#181d27] text-slate-300 border-white/10 hover:text-white hover:border-white/25'
                          }`}
                        >
                          {mode.shortName}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="flex items-baseline justify-between gap-1 mb-1.5">
                    <span className="text-xs font-semibold text-slate-300">vs Computer</span>
                    <span className="text-[10px] text-slate-400 truncate max-w-[130px]">
                      {activeDiffCfg.name} AI
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {AI_DIFFICULTIES.map((diff) => {
                      const active = diff.id === selectedDifficulty;
                      const activeClass =
                        diff.id === 'hard'
                          ? 'bg-red-600 text-white border-red-500 font-semibold'
                          : diff.id === 'medium'
                            ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                            : 'bg-emerald-500 text-slate-950 border-emerald-400 font-semibold';
                      return (
                        <button
                          key={diff.id}
                          type="button"
                          onClick={() => onSelectDifficulty(diff.id)}
                          title={diff.description}
                          className={`px-2 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap truncate ${
                            active
                              ? activeClass
                              : 'bg-[#181d27] text-slate-300 border-white/10 hover:text-white hover:border-white/25'
                          }`}
                        >
                          {diff.shortName}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Primary CTAs */}
            <div className="lg:col-span-2 flex flex-col justify-end gap-2">
              <div className="text-[11px] text-slate-400 leading-relaxed hidden lg:block">
                {activeChar.bio}
              </div>
              <button
                type="button"
                onClick={onStartMatch}
                className={`w-full py-3 px-4 rounded-lg active:scale-[0.98] font-display text-2xl font-extrabold tracking-wider transition-all cursor-pointer whitespace-nowrap shadow-lg border ${
                  isFrozen
                    ? 'bg-red-600 hover:bg-red-500 border-red-400/60 text-white'
                    : 'bg-gradient-to-b from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 border-amber-300/70 text-slate-950'
                }`}
              >
                {isBlocked
                  ? 'ACCOUNT BLOCKED'
                  : isAdminFrozen
                    ? 'ACCOUNT FROZEN'
                    : isFrozen
                      ? 'UNLOCK ACCOUNT'
                      : 'FIGHT'}
              </button>
              <button
                type="button"
                onClick={onOpenMultiplayer}
                className="w-full py-2 px-3 rounded-lg bg-[#1A2130] hover:bg-[#242D40] border border-white/15 text-xs font-bold text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                Multiplayer PvP Lobby
              </button>
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-white/8 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>
              WASD Move · Mouse Aim · Q/E Punch · F Kick · Right-Click Strike · Shift Block · Shift+C Capture · V Break · Space Jump · R Stand · 1–4 Style
            </span>
            <span className="text-slate-400">
              {isSignedIn
                ? 'Matches auto-recorded · Sponsor Ads & 20% PayPal Platform Fee active'
                : 'Spectator mode — sign in to save rank, compete PvP & manage Sponsors'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
