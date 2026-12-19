import React, { useEffect, useState } from 'react';
import {
  X,
  Users,
  Plus,
  Eye,
  Swords,
  Check,
  Bot,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Clock,
} from 'lucide-react';
import {
  ARENAS,
  ArenaId,
  CHARACTERS,
  CharacterId,
  FIGHT_STYLES,
  FightStyleId,
  getArenaConfig,
  getCharacterConfig,
  getCountryOption,
  getFightStyleConfig,
  MATCH_MODES,
  MatchModeId,
  PlayerProfile,
  RoomState,
  RoomSummary,
} from '../game/types';
import { multiplayerClient } from '../services/multiplayerClient';

interface MultiplayerLobbyProps {
  connected: boolean;
  clientId: string | null;
  profile: PlayerProfile | null;
  isSignedIn: boolean;
  rooms: RoomSummary[];
  currentRoom: RoomState | null;
  localSeatIndex: number;
  isSpectator: boolean;
  onSignIn: () => void;
  onRefreshRooms: () => void;
  onCreateRoom: (roomName: string, arena: ArenaId, mode: MatchModeId) => void;
  onJoinRoom: (roomId: string) => void;
  onSpectateRoom: (roomId: string) => void;
  onSelectSeatLoadout: (characterId?: CharacterId | null, styleId?: FightStyleId) => void;
  onFillAI: () => void;
  onLeaveRoom: () => void;
  onClose: () => void;
}

export const MultiplayerLobby: React.FC<MultiplayerLobbyProps> = ({
  connected,
  clientId,
  profile,
  isSignedIn,
  rooms,
  currentRoom,
  localSeatIndex,
  isSpectator,
  onSignIn,
  onRefreshRooms,
  onCreateRoom,
  onJoinRoom,
  onSpectateRoom,
  onSelectSeatLoadout,
  onFillAI,
  onLeaveRoom,
  onClose,
}) => {
  const [roomName, setRoomName] = useState(
    profile ? `${profile.displayName}'s Arena` : 'Arkan Championship Ring',
  );
  const [arena, setArena] = useState<ArenaId>('ring');
  const [mode, setMode] = useState<MatchModeId>('1v1');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!currentRoom || currentRoom.status !== 'countdown') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 120);
    return () => clearInterval(id);
  }, [currentRoom]);

  const mySeat =
    currentRoom && localSeatIndex >= 0
      ? currentRoom.seats.find((s) => s.seatIndex === localSeatIndex) ?? null
      : null;

  const isHost = Boolean(currentRoom && clientId && currentRoom.hostClientId === clientId);
  const takenCharacters = new Map<CharacterId, string>();
  if (currentRoom) {
    for (const s of currentRoom.seats) {
      if (s.characterId) {
        takenCharacters.set(s.characterId, s.displayName);
      }
    }
  }

  const readyCount = currentRoom
    ? currentRoom.seats.filter((s) => s.characterId !== null && s.styleId !== null).length
    : 0;
  const countdownSec =
    currentRoom?.countdownEndsAt && currentRoom.status === 'countdown'
      ? Math.max(1, Math.ceil((currentRoom.countdownEndsAt - nowMs) / 1000))
      : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-white/14 bg-[#11151C] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <Swords className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold tracking-wide text-white">
                {currentRoom ? `Waiting Room — ${currentRoom.roomName}` : 'Multiplayer PvP Arenas'}
              </h2>
              <p className="text-xs text-slate-400">
                {currentRoom
                  ? 'Pick from remaining unclaimed fighters & style — match launches automatically when everyone is locked in'
                  : 'Create or join a live PvP arena, or watch live matches as a spectator'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!currentRoom && (
              <button
                type="button"
                onClick={onRefreshRooms}
                className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#181D27] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#222938] cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5 text-amber-400" />
                Refresh
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (currentRoom) onLeaveRoom();
                onClose();
              }}
              aria-label="Close multiplayer lobby"
              className="rounded-lg bg-[#1A202C] p-2 text-slate-300 hover:bg-[#252D3D] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {!connected && (
            <div className="mb-4 flex items-center gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
              {multiplayerClient.isMissingExternalWsConfig() ? (
                <span>
                  Live PvP needs a hosted WebSocket server. Deploy <code>server.ts</code> to Render,
                  Railway, or Cloud Run and set <code>VITE_WS_URL</code> (e.g.{' '}
                  <code>wss://your-service.onrender.com/ws</code>) in your GitHub Repository Secrets.
                </span>
              ) : (
                <span>Connecting to live PvP matchmaking server…</span>
              )}
            </div>
          )}

          {/* VIEW A: WAITING ROOM SELECTOR */}
          {currentRoom ? (
            <div className="space-y-5">
              {/* Countdown / Launch Status Banner */}
              <div
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3.5 ${
                  countdownSec !== null
                    ? 'border-amber-400 bg-amber-500/15'
                    : 'border-white/12 bg-[#161B25]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Clock
                    className={`h-5 w-5 ${countdownSec !== null ? 'text-amber-400' : 'text-slate-400'}`}
                  />
                  <div>
                    <div className="font-display text-lg font-bold tracking-wide text-white">
                      {countdownSec !== null
                        ? `ALL FIGHTERS READY — LAUNCHING IN ${countdownSec}…`
                        : `Waiting for Fighter Selections (${readyCount}/${currentRoom.maxPlayers} Locked In)`}
                    </div>
                    <div className="text-xs text-slate-300">
                      {getArenaConfig(currentRoom.arena).name} ·{' '}
                      {currentRoom.mode === '1v1'
                        ? '1 vs 1 Duel'
                        : currentRoom.mode === '2v2'
                          ? '2 vs 2 Ring Brawl'
                          : '4-Way FFA'}{' '}
                      · {currentRoom.spectatorCount} Spectator
                      {currentRoom.spectatorCount === 1 ? '' : 's'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {isHost && currentRoom.seats.some((s) => s.clientId === null && !s.isAI) && (
                    <button
                      type="button"
                      onClick={onFillAI}
                      className="flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 cursor-pointer"
                    >
                      <Bot className="h-4 w-4" />
                      Fill Empty Seats with AI
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onLeaveRoom}
                    className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#1E2431] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#2A3244] cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Leave Room
                  </button>
                </div>
              </div>

              {/* Seated Players Roster */}
              <div>
                <h3 className="mb-2.5 text-xs font-semibold tracking-wide text-amber-400">
                  Seated Fighters (
                  {currentRoom.seats.filter((s) => s.clientId !== null || s.isAI).length}/
                  {currentRoom.maxPlayers})
                </h3>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  {Array.from({ length: currentRoom.maxPlayers }).map((_, idx) => {
                    const seat = currentRoom.seats.find((s) => s.seatIndex === idx);
                    if (!seat || (seat.clientId === null && !seat.isAI)) {
                      return (
                        <div
                          key={idx}
                          className="flex h-24 flex-col items-center justify-center rounded-lg border border-dashed border-white/14 bg-[#141923] text-center"
                        >
                          <Users className="h-4 w-4 text-slate-500" />
                          <span className="mt-1 text-xs text-slate-400">Open Fighter Slot</span>
                        </div>
                      );
                    }
                    const country = getCountryOption(seat.countryCode);
                    const charCfg = seat.characterId ? getCharacterConfig(seat.characterId) : null;
                    const styleCfg = seat.styleId ? getFightStyleConfig(seat.styleId) : null;
                    const locked = Boolean(seat.characterId && seat.styleId);
                    const isMine = seat.seatIndex === localSeatIndex;
                    return (
                      <div
                        key={idx}
                        className={`rounded-lg border p-3 ${
                          isMine
                            ? 'border-amber-400 bg-[#1B2230]'
                            : locked
                              ? 'border-emerald-500/45 bg-[#151D22]'
                              : 'border-white/12 bg-[#161B25]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 truncate">
                            <span className="text-base">{country.flag}</span>
                            <span className="truncate text-sm font-semibold text-white">
                              {seat.displayName}
                            </span>
                          </div>
                          {locked ? (
                            <span className="flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                              <Check className="h-3 w-3" /> READY
                            </span>
                          ) : (
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                              PICKING
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-400">
                          {currentRoom.mode === '2v2'
                            ? seat.team === 0
                              ? 'Team Alpha'
                              : 'Team Bravo'
                            : `Seat #${idx + 1}`}{' '}
                          · {country.name}
                          {seat.isAI ? ' · AI' : ''}
                        </div>
                        <div className="mt-2 flex items-center justify-between border-t border-white/8 pt-2 text-xs">
                          <span className={charCfg ? 'font-semibold text-white' : 'text-slate-500'}>
                            {charCfg ? `${charCfg.name} (${charCfg.origin})` : 'No fighter yet'}
                          </span>
                          <span className={styleCfg ? 'text-amber-400 font-medium' : 'text-slate-500'}>
                            {styleCfg ? styleCfg.shortName : '—'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Fighter & Style Picker (Only for seated human players) */}
              {!isSpectator && mySeat ? (
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  {/* Remaining Characters */}
                  <div className="lg:col-span-7">
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="text-xs font-semibold tracking-wide text-amber-400">
                        1. Choose Your Remaining Fighter (Unique Per Match)
                      </h3>
                      <span className="text-[11px] text-slate-400">
                        {4 - takenCharacters.size} remaining available
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      {CHARACTERS.map((char) => {
                        const isMine = mySeat.characterId === char.id;
                        const claimedBy = takenCharacters.get(char.id);
                        const takenByOther = Boolean(claimedBy && !isMine);
                        return (
                          <button
                            key={char.id}
                            type="button"
                            disabled={takenByOther}
                            onClick={() =>
                              onSelectSeatLoadout(
                                char.id,
                                mySeat.styleId ?? char.defaultStyle,
                              )
                            }
                            className={`relative overflow-hidden rounded-lg border text-left transition-all ${
                              isMine
                                ? 'border-amber-400 bg-[#1E2533] ring-1 ring-amber-400 cursor-pointer'
                                : takenByOther
                                  ? 'border-white/8 bg-[#12161E] opacity-45 cursor-not-allowed'
                                  : 'border-white/12 bg-[#161B25] hover:border-white/30 cursor-pointer'
                            }`}
                          >
                            <div className="aspect-[3/4] w-full bg-[#191E28] overflow-hidden">
                              <img
                                src={char.portraitUrl}
                                alt={char.name}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover object-top"
                              />
                            </div>
                            {takenByOther && (
                              <div className="absolute inset-x-1 top-1.5 rounded bg-black/85 px-1.5 py-1 text-center text-[10px] font-semibold text-red-400">
                                Taken · {claimedBy}
                              </div>
                            )}
                            {isMine && (
                              <div className="absolute right-1.5 top-1.5 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-slate-950">
                                YOURS
                              </div>
                            )}
                            <div
                              className="absolute inset-x-0 bottom-0 px-2 py-1.5"
                              style={{
                                background:
                                  'linear-gradient(0deg, rgba(11,13,17,0.96) 0%, rgba(11,13,17,0.65) 70%, rgba(11,13,17,0) 100%)',
                              }}
                            >
                              <div className="font-display text-sm font-bold text-white">
                                {char.name}
                              </div>
                              <div className="text-[11px] text-slate-300">{char.origin}</div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Realistic Fighting Style Selection */}
                  <div className="lg:col-span-5">
                    <h3 className="mb-2 text-xs font-semibold tracking-wide text-amber-400">
                      2. Choose Realistic Fighting Style
                    </h3>
                    <div className="space-y-2">
                      {FIGHT_STYLES.map((style) => {
                        const active = mySeat.styleId === style.id;
                        return (
                          <button
                            key={style.id}
                            type="button"
                            onClick={() => onSelectSeatLoadout(undefined, style.id)}
                            className={`w-full rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                              active
                                ? 'border-amber-400 bg-amber-500/15'
                                : 'border-white/10 bg-[#161B25] hover:border-white/25'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-display text-base font-bold text-white">
                                {style.id}. {style.name}
                              </span>
                              {active && (
                                <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-slate-950">
                                  SELECTED
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-300">{style.specialty}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-4 text-center text-xs text-sky-200">
                  <Eye className="mx-auto mb-1.5 h-5 w-5 text-sky-400" />
                  You are in Spectator View. As soon as all fighters finish selecting their character and style, you will enter the live 3D arena camera automatically.
                </div>
              )}
            </div>
          ) : (
            /* VIEW B: ROOM BROWSER + CREATE ROOM */
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Create Room Panel */}
              <div className="lg:col-span-5">
                <div className="rounded-xl border border-white/12 bg-[#151A24] p-4">
                  <h3 className="font-display text-xl font-bold tracking-wide text-white">
                    Host New PvP Room
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Sign in with Google to host or join as a fighter. Spectators can watch any live match freely.
                  </p>

                  {!isSignedIn ? (
                    <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-center">
                      <p className="text-xs text-slate-200">
                        Sign in with your Google account to create or compete in ranked PvP rooms.
                      </p>
                      <button
                        type="button"
                        onClick={onSignIn}
                        className="mt-3 w-full rounded-lg bg-amber-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                      >
                        Sign in with Google to Compete
                      </button>
                    </div>
                  ) : (
                    <div className="mt-4 space-y-3.5">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-300">
                          Room Title
                        </label>
                        <input
                          type="text"
                          maxLength={48}
                          value={roomName}
                          onChange={(e) => setRoomName(e.target.value)}
                          placeholder="Arkan Championship Ring"
                          className="w-full rounded-lg border border-white/12 bg-[#0E1117] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-slate-300">
                          Arena Field
                        </label>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                          {ARENAS.map((a) => (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => {
                                setArena(a.id);
                                if (a.id === 'town') setMode('2v2');
                              }}
                              className={`rounded-lg border px-2 py-2 text-xs font-medium cursor-pointer truncate ${
                                arena === a.id
                                  ? 'border-white bg-white text-slate-950 font-semibold'
                                  : a.id === 'town'
                                    ? 'border-emerald-500/35 bg-emerald-950/60 text-emerald-200 hover:border-emerald-400'
                                    : 'border-white/10 bg-[#0E1117] text-slate-300 hover:border-white/25'
                              }`}
                            >
                              {a.name}
                            </button>
                          ))}
                        </div>
                        {arena === 'town' && (
                          <p className="mt-1 text-[10px] text-emerald-300/90 leading-snug">
                            2 allied Dojos fight together against 2 rival Dojos (West vs East).
                          </p>
                        )}
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-slate-300">
                          Match Mode
                        </label>
                        <div className="grid grid-cols-3 gap-1.5">
                          {MATCH_MODES.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => setMode(m.id)}
                              className={`rounded-lg border px-2 py-2 text-xs font-medium cursor-pointer ${
                                mode === m.id
                                  ? 'border-red-500 bg-red-600 text-white font-semibold'
                                  : 'border-white/10 bg-[#0E1117] text-slate-300 hover:border-white/25'
                              }`}
                            >
                              {m.shortName}
                            </button>
                          ))}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={!connected}
                        onClick={() => onCreateRoom(roomName, arena, mode)}
                        className="flex w-full items-center justify-center gap-2 rounded-lg bg-amber-500 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                      >
                        <Plus className="h-4 w-4" />
                        Create Waiting Room
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Active Rooms List */}
              <div className="lg:col-span-7">
                <div className="mb-2.5 flex items-center justify-between">
                  <h3 className="text-xs font-semibold tracking-wide text-amber-400">
                    Live Rooms ({rooms.length})
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    Spectators can watch any room without signing in
                  </span>
                </div>

                {rooms.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-white/10 bg-[#151A24] px-6 py-12 text-center">
                    <Users className="h-8 w-8 text-slate-500" />
                    <div className="mt-2 font-display text-lg font-bold text-white">
                      No Live PvP Rooms Yet
                    </div>
                    <p className="mt-1 max-w-sm text-xs text-slate-400">
                      Host a new room on the left to start a 1v1, 2v2, or 4-Way FFA match, or watch recorded matches from the Replays menu.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {rooms.map((r) => {
                      const canJoin =
                        r.status === 'waiting' && r.seatedCount < r.maxPlayers;
                      return (
                        <div
                          key={r.roomId}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/12 bg-[#151A24] p-3.5"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-display text-lg font-bold text-white truncate">
                                {r.roomName}
                              </span>
                              <span
                                className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                                  r.status === 'playing'
                                    ? 'bg-red-500/20 text-red-400'
                                    : r.status === 'countdown'
                                      ? 'bg-amber-500/20 text-amber-300'
                                      : 'bg-emerald-500/20 text-emerald-300'
                                }`}
                              >
                                {r.status === 'playing'
                                  ? 'LIVE'
                                  : r.status === 'countdown'
                                    ? 'STARTING'
                                    : 'WAITING'}
                              </span>
                            </div>
                            <div className="mt-1 text-xs text-slate-400">
                              Host: <span className="text-slate-200">{r.hostName}</span> ·{' '}
                              {getArenaConfig(r.arena).name} ·{' '}
                              {r.mode === '1v1' ? '1v1' : r.mode === '2v2' ? '2v2' : '4-Way FFA'} ·{' '}
                              <span className="font-mono-nums text-white">
                                {r.seatedCount}/{r.maxPlayers}
                              </span>{' '}
                              fighters ·{' '}
                              <span className="font-mono-nums">{r.spectatorCount}</span> watching
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onSpectateRoom(r.roomId)}
                              className="flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Spectate
                            </button>
                            {canJoin && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!isSignedIn) {
                                    onSignIn();
                                  } else {
                                    onJoinRoom(r.roomId);
                                  }
                                }}
                                className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                              >
                                <Swords className="h-3.5 w-3.5" />
                                {isSignedIn ? 'Join Fight' : 'Sign In to Join'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
