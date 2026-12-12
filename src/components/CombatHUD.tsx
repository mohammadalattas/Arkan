import React, { useState } from 'react';
import {
  Volume2,
  VolumeX,
  Trophy,
  Keyboard,
  Pause,
  Play,
  ChevronDown,
  ChevronUp,
  Eye,
  Megaphone,
  Home,
  Gamepad2,
} from 'lucide-react';
import { MobileCameraHelperAction, TouchFightAction } from '../game/engine';
import {
  FIGHT_STYLES,
  FighterHUDState,
  FightStyleId,
  getCountryOption,
  getFightStyleConfig,
  MatchHUDState,
  MatchModeId,
} from '../game/types';
import { MobileFightControls } from './MobileFightControls';

interface CombatHUDProps {
  hud: MatchHUDState;
  mode: MatchModeId;
  muted: boolean;
  touchControlsEnabled: boolean;
  touchLookSensitivity: number;
  onCycleLookSensitivity: () => void;
  onToggleTouchControls: () => void;
  onTouchMove: (x: number, y: number) => void;
  onTouchLook: (dx: number, dy: number) => void;
  onTouchBlock: (held: boolean) => void;
  onTouchAction: (action: TouchFightAction) => void;
  onCameraHelper: (action: MobileCameraHelperAction) => void;
  onSelectStyle: (style: FightStyleId) => void;
  onToggleCamera: () => void;
  onToggleMute: () => void;
  onOpenControls: () => void;
  onOpenScoreboard: () => void;
  onOpenSponsors: () => void;
  onTogglePause: () => void;
  onExitSpectateOrReplay: () => void;
  onReplayTogglePause: () => void;
  onReplaySeek: (sec: number) => void;
  onReplaySpeed: (speed: number) => void;
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

const FighterHealthCard: React.FC<{
  fighter: FighterHUDState;
  alignRight?: boolean;
  compact?: boolean;
}> = ({ fighter, alignRight = false, compact = false }) => {
  const pct = Math.max(0, Math.min(100, (fighter.hp / fighter.maxHp) * 100));
  const styleCfg = getFightStyleConfig(fighter.style);
  const country = getCountryOption(fighter.countryCode || 'US');
  const barColor = fighter.isKO
    ? 'bg-slate-600'
    : pct <= 25
      ? 'bg-red-500'
      : fighter.isPlayer
        ? 'bg-amber-500'
        : fighter.team === 0
          ? 'bg-emerald-500'
          : 'bg-red-500';

  return (
    <div
      className={`flex items-center gap-1.5 sm:gap-2.5 bg-[#0E1117]/90 border border-white/12 rounded-lg min-w-0 ${
        compact ? 'px-1.5 py-1 sm:px-2.5 sm:py-1.5' : 'px-2 py-1 sm:px-3 sm:py-2'
      } ${alignRight ? 'flex-row-reverse text-right' : 'flex-row text-left'} ${
        fighter.isKO ? 'opacity-50' : ''
      }`}
    >
      <div
        className={`${
          compact ? 'w-9 h-9' : 'w-11 h-11'
        } hidden sm:block rounded-md overflow-hidden bg-[#1a1f29] border border-white/15 shrink-0`}
      >
        <img
          src={fighter.portraitUrl}
          alt={fighter.name}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-top"
        />
      </div>

      <div className="flex-1 min-w-0">
        <div
          className={`flex items-baseline justify-between gap-1 sm:gap-2 min-w-0 ${
            alignRight ? 'flex-row-reverse' : 'flex-row'
          }`}
        >
          <div className="flex items-center gap-1 sm:gap-1.5 min-w-0">
            <span className="text-xs sm:text-sm leading-none shrink-0" title={country.name}>
              {country.flag}
            </span>
            <span className="font-display text-sm sm:text-base font-bold text-white tracking-wide truncate">
              {fighter.name}
            </span>
            <span className="hidden sm:inline text-[11px] text-slate-400 truncate">
              {country.code} · {styleCfg.shortName}
            </span>
          </div>
          <span className="font-mono-nums text-[10px] sm:text-xs font-bold text-white shrink-0">
            {fighter.hp}/{fighter.maxHp}
          </span>
        </div>

        <div className="relative h-2 sm:h-2.5 w-full bg-slate-800 rounded-sm overflow-hidden mt-1">
          <div
            className={`h-full transition-transform duration-100 origin-left ${barColor}`}
            style={{
              width: '100%',
              transform: `scaleX(${pct / 100})`,
              transformOrigin: alignRight ? 'right' : 'left',
            }}
          />
          <div className="absolute inset-0 grid grid-cols-4 pointer-events-none">
            <div className="border-r border-black/35" />
            <div className="border-r border-black/35" />
            <div className="border-r border-black/35" />
            <div />
          </div>
        </div>

        <div
          className={`flex items-center gap-1.5 mt-0.5 sm:mt-1 text-[10px] sm:text-[11px] min-h-[14px] min-w-0 ${
            alignRight ? 'justify-end' : 'justify-start'
          }`}
        >
          {fighter.isKO ? (
            <span className="text-red-400 font-semibold truncate">KO</span>
          ) : fighter.isDowned ? (
            <span className="text-amber-400 font-semibold truncate">
              {fighter.isPlayer ? 'DOWNED · STAND' : 'DOWNED · STOMP'}
            </span>
          ) : fighter.headshotCount === 1 ? (
            <span className="text-amber-400 font-medium truncate">Headshot 1/2</span>
          ) : fighter.consecutiveHitsTaken > 0 ? (
            <span className="text-red-400 font-medium truncate">
              Streak {fighter.consecutiveHitsTaken}x (-
              {Math.min(64, Math.pow(2, fighter.consecutiveHitsTaken))})
            </span>
          ) : fighter.isBlocking ? (
            <span className="text-sky-400 font-medium truncate">Blocking</span>
          ) : fighter.isRunning ? (
            <span className="text-amber-300 font-medium truncate">Running</span>
          ) : (
            <span className="text-slate-500 truncate">Ready</span>
          )}
        </div>
      </div>
    </div>
  );
};

export const CombatHUD: React.FC<CombatHUDProps> = ({
  hud,
  mode,
  muted,
  touchControlsEnabled,
  touchLookSensitivity,
  onCycleLookSensitivity,
  onToggleTouchControls,
  onTouchMove,
  onTouchLook,
  onTouchBlock,
  onTouchAction,
  onCameraHelper,
  onSelectStyle,
  onToggleCamera,
  onToggleMute,
  onOpenControls,
  onOpenScoreboard,
  onOpenSponsors,
  onTogglePause,
  onExitSpectateOrReplay,
  onReplayTogglePause,
  onReplaySeek,
  onReplaySpeed,
}) => {
  const [dockCollapsed, setDockCollapsed] = useState(false);

  const isSpectating = hud.playMode === 'spectate_live';
  const isReplay = hud.playMode === 'replay';
  const isViewerOnly = isSpectating || isReplay;

  const player = hud.fighters.find((f) => f.isPlayer);
  const leftSide =
    mode === '1v1'
      ? hud.fighters.slice(0, 1)
      : mode === '2v2'
        ? hud.fighters.filter((f) => f.team === 0)
        : hud.fighters.slice(0, 2);
  const rightSide =
    mode === '1v1'
      ? hud.fighters.slice(1)
      : mode === '2v2'
        ? hud.fighters.filter((f) => f.team !== 0)
        : hud.fighters.slice(2);

  const isHead = hud.playerAimZone === 'head';
  const useCenterReticle = hud.cameraMode === 'fps' || touchControlsEnabled;

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none overflow-hidden">
      {/* Manual Multi-Touch Mobile Fight Pad (Active Fighter Only) */}
      {!isViewerOnly && touchControlsEnabled && (
        <MobileFightControls
          hud={hud}
          player={player}
          onMove={onTouchMove}
          onLook={onTouchLook}
          onBlockChange={onTouchBlock}
          onAction={onTouchAction}
          onCameraHelper={onCameraHelper}
        />
      )}

      {/* Top Perimeter Health Bars & Match Clock */}
      <div
        className="relative z-30 w-full px-2 pt-1.5 sm:px-6 sm:pt-4 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-1.5 sm:gap-5"
        style={{ paddingTop: 'max(0.375rem, env(safe-area-inset-top))' }}
      >
        <div className="flex flex-col gap-1 sm:gap-2 max-w-md min-w-0">
          {leftSide.map((f) => (
            <FighterHealthCard key={f.id} fighter={f} compact={leftSide.length > 1} />
          ))}
        </div>

        <div className="flex flex-col items-center bg-[#0E1117]/90 border border-white/12 rounded-lg px-2 py-1 sm:px-4 sm:py-1.5 shrink-0">
          <span className="font-mono-nums text-sm sm:text-xl font-bold text-white leading-none">
            {formatClock(hud.matchTime)}
          </span>
          <span className="text-[9px] sm:text-[10px] text-slate-300 mt-0.5 sm:mt-1 whitespace-nowrap">
            {isReplay
              ? 'REPLAY'
              : isSpectating
                ? 'LIVE'
                : hud.playMode === 'pvp'
                  ? `PvP · ${hud.cameraMode === 'fps' ? '1P' : '3P'}`
                  : `${mode === '1v1' ? '1v1' : mode === '2v2' ? '2v2' : 'FFA'} · ${
                      hud.cameraMode === 'fps' ? '1P' : '3P'
                    }`}
          </span>
        </div>

        <div className="flex flex-col gap-1 sm:gap-2 max-w-md justify-self-end w-full min-w-0">
          {rightSide.map((f) => (
            <FighterHealthCard key={f.id} fighter={f} alignRight compact={rightSide.length > 1} />
          ))}
        </div>
      </div>

      {/* Mobile Mode Single-Row Top Utility & Style Strip (zero wrap, zero overlap) */}
      {!isViewerOnly && touchControlsEnabled && (
        <div className="relative z-30 mt-1 px-2 sm:px-6 flex items-center justify-between gap-1 pointer-events-auto overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-0.5 sm:gap-1 rounded-xl bg-[#0E1117]/90 border border-white/12 p-0.5 sm:p-1 shrink-0">
            {FIGHT_STYLES.map((s) => {
              const active = player?.style === s.id;
              const compactCode =
                s.id === 1 ? 'MT' : s.id === 2 ? 'KF' : s.id === 3 ? 'CP' : 'KR';
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onSelectStyle(s.id)}
                  className={`min-h-[32px] sm:min-h-[34px] px-1.5 sm:px-2 rounded-lg text-[10px] sm:text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active ? 'bg-amber-500 text-slate-950' : 'text-slate-300'
                  }`}
                >
                  <span className="sm:hidden">
                    {s.id}·{compactCode}
                  </span>
                  <span className="hidden sm:inline">
                    {s.id}. {s.shortName.split(' ')[0]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-0.5 sm:gap-1 rounded-xl bg-[#0E1117]/90 border border-white/12 p-0.5 sm:p-1 shrink-0">
            <button
              type="button"
              onClick={onToggleCamera}
              aria-label="Toggle camera perspective"
              className="min-h-[32px] sm:min-h-[34px] px-1.5 sm:px-2 rounded-lg bg-[#181d27] text-[10px] sm:text-[11px] font-semibold text-slate-200 flex items-center gap-0.5 sm:gap-1 cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-amber-400" />
              {hud.cameraMode === 'fps' ? '1P' : '3P'}
            </button>
            <button
              type="button"
              onClick={onCycleLookSensitivity}
              aria-label="Cycle 360 aim swipe speed"
              title="360° Aim Swipe Speed"
              className="min-h-[32px] sm:min-h-[34px] px-1.5 sm:px-2 rounded-lg bg-[#181d27] text-[10px] sm:text-[11px] font-mono-nums font-bold text-sky-300 flex items-center cursor-pointer whitespace-nowrap"
            >
              {touchLookSensitivity}x
            </button>
            <button
              type="button"
              onClick={onToggleTouchControls}
              aria-label="Exit mobile mode"
              className="min-h-[32px] sm:min-h-[34px] px-1.5 sm:px-2 rounded-lg bg-amber-500 text-slate-950 text-[10px] sm:text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Gamepad2 className="w-3.5 h-3.5" />
              <span className="hidden min-[420px]:inline">ON</span>
            </button>
            <button
              type="button"
              onClick={onOpenScoreboard}
              aria-label="Scoreboard"
              className="min-h-[32px] min-w-[32px] sm:min-h-[34px] sm:min-w-[34px] rounded-lg bg-[#181d27] text-amber-400 flex items-center justify-center cursor-pointer"
            >
              <Trophy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              className="min-h-[32px] min-w-[32px] sm:min-h-[34px] sm:min-w-[34px] rounded-lg bg-[#181d27] text-slate-200 flex items-center justify-center cursor-pointer"
            >
              {muted ? (
                <VolumeX className="w-3.5 h-3.5 text-slate-400" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 text-amber-400" />
              )}
            </button>
            <button
              type="button"
              onClick={onTogglePause}
              aria-label="Pause game"
              className="min-h-[32px] min-w-[32px] sm:min-h-[34px] sm:min-w-[34px] rounded-lg bg-[#181d27] text-white flex items-center justify-center cursor-pointer"
            >
              <Pause className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Capture / Break 2.0-Second Urgent Banner */}
      {!isViewerOnly && hud.captureBanner && (
        <div className="fixed top-[104px] sm:top-28 left-1/2 -translate-x-1/2 z-30 w-full max-w-md px-3">
          <div
            className={`rounded-xl border px-3 py-2 sm:px-4 sm:py-3 text-center shadow-2xl ${
              hud.captureBanner.role === 'capturer'
                ? 'bg-[#121926]/95 border-amber-400'
                : 'bg-[#221014]/95 border-red-500'
            }`}
          >
            <div className="font-display text-lg sm:text-2xl font-extrabold tracking-wider text-white leading-tight">
              {hud.captureBanner.role === 'capturer'
                ? `${hud.captureBanner.limb.toUpperCase()} CAPTURED — BREAK NOW`
                : `YOUR ${hud.captureBanner.limb.toUpperCase()} CAPTURED — BLOCK`}
            </div>
            <div className="flex items-center justify-between text-[11px] sm:text-xs text-slate-300 mt-1 font-mono-nums">
              <span className="truncate">
                {hud.captureBanner.role === 'capturer'
                  ? `Instant KO on ${hud.captureBanner.otherName}`
                  : 'Press Block immediately to release'}
              </span>
              <span className="text-amber-400 font-bold shrink-0 ml-2">
                {hud.captureBanner.timeLeft.toFixed(2)}s
              </span>
            </div>
            <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden mt-1.5">
              <div
                className={
                  hud.captureBanner.role === 'capturer' ? 'h-full bg-amber-400' : 'h-full bg-red-500'
                }
                style={{ width: `${Math.max(0, (hud.captureBanner.timeLeft / 2) * 100)}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Grounded Recovery Prompt */}
      {!isViewerOnly && player && player.isDowned && !player.isKO && !hud.captureBanner && (
        <div className="fixed top-[104px] sm:top-32 left-1/2 -translate-x-1/2 z-30 max-w-[92vw] bg-[#1c1315]/92 border border-amber-500/70 rounded-lg px-3.5 py-2 sm:px-5 sm:py-2.5 text-center">
          <div className="font-display text-base sm:text-xl font-bold text-amber-400 tracking-wide leading-tight">
            {touchControlsEnabled
              ? 'KNOCKED DOWN — TAP STAND TO GET UP'
              : 'KNOCKED DOWN — PRESS [R] TO STAND UP'}
          </div>
          <div className="text-[11px] sm:text-xs text-slate-300 mt-0.5">
            {touchControlsEnabled
              ? 'Hold BLOCK to guard against jump stomps'
              : 'Hold [Shift] to block incoming jump stomps on your face or body'}
          </div>
        </div>
      )}

      {/* Floating 3D-Projected Hit / Damage / Streak Callouts */}
      {hud.callouts.map((c) => (
        <div
          key={c.id}
          className="fixed z-20 animate-hit-pop text-center pointer-events-none"
          style={{ left: `${c.screenX}px`, top: `${c.screenY}px` }}
        >
          <div
            className="font-display text-2xl md:text-3xl font-extrabold tracking-wide drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] whitespace-nowrap"
            style={{ color: c.color }}
          >
            {c.text}
          </div>
          {c.subtext && (
            <div className="text-[11px] font-semibold text-white bg-black/75 px-2 py-0.5 rounded mt-0.5 whitespace-nowrap">
              {c.subtext}
            </div>
          )}
        </div>
      ))}

      {/* Reticle (Active Fighter Only — centered in 1P and Mobile 360° 3P) */}
      {!isViewerOnly &&
        (useCenterReticle ? (
          <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-none flex flex-col items-center">
            <div className="relative flex items-center justify-center">
              {hud.offscreenThreatDir === 'left' && (
                <div className="absolute right-full mr-3 px-1.5 py-0.5 rounded bg-red-600/85 border border-red-300/60 text-[10px] font-mono-nums font-extrabold text-white whitespace-nowrap shadow">
                  ◀ ENEMY
                </div>
              )}
              {hud.offscreenThreatDir === 'right' && (
                <div className="absolute left-full ml-3 px-1.5 py-0.5 rounded bg-red-600/85 border border-red-300/60 text-[10px] font-mono-nums font-extrabold text-white whitespace-nowrap shadow">
                  ENEMY ▶
                </div>
              )}

              <svg width="36" height="36" viewBox="0 0 36 36" fill="none" aria-hidden="true">
                <line
                  x1="18"
                  y1="3"
                  x2="18"
                  y2="11"
                  stroke={isHead ? '#EF4444' : '#F59E0B'}
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <line
                  x1="18"
                  y1="25"
                  x2="18"
                  y2="33"
                  stroke={isHead ? '#EF4444' : '#F59E0B'}
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <line
                  x1="3"
                  y1="18"
                  x2="11"
                  y2="18"
                  stroke={isHead ? '#EF4444' : '#F59E0B'}
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <line
                  x1="25"
                  y1="18"
                  x2="33"
                  y2="18"
                  stroke={isHead ? '#EF4444' : '#F59E0B'}
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <circle cx="18" cy="18" r="2.2" fill={isHead ? '#EF4444' : '#F8FAFC'} />
              </svg>
            </div>
            <span
              className={`mt-1 text-[10px] font-mono-nums font-bold px-1.5 py-0.5 rounded bg-black/70 whitespace-nowrap ${
                isHead ? 'text-red-400' : 'text-amber-300'
              }`}
            >
              {hud.lockedTargetDowned && isHead
                ? touchControlsEnabled
                  ? 'FACE STOMP · JUMP'
                  : 'FACE STOMP [SPACE]'
                : isHead
                  ? 'HEADSHOT AIM'
                  : 'BODY AIM'}
            </span>
            {hud.offscreenThreatDir === 'behind' && (
              <span className="mt-1 px-1.5 py-0.5 rounded bg-red-600/85 border border-red-300/60 text-[10px] font-mono-nums font-extrabold text-white whitespace-nowrap shadow">
                ▼ ENEMY BEHIND
              </span>
            )}
          </div>
        ) : (
          hud.aimScreenX > 0 &&
          hud.aimScreenY > 0 && (
            <div
              className="fixed z-20 pointer-events-none -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${hud.aimScreenX}px`, top: `${hud.aimScreenY}px` }}
            >
              <div
                className={`w-7 h-7 rounded-full border-2 flex items-center justify-center ${
                  isHead ? 'border-red-500' : 'border-amber-400'
                }`}
              >
                <div
                  className={`w-1.5 h-1.5 rounded-full ${isHead ? 'bg-red-500' : 'bg-amber-400'}`}
                />
              </div>
              <div className="mt-1 text-center">
                <span
                  className={`text-[10px] font-mono-nums font-bold px-1.5 py-0.5 rounded bg-black/75 whitespace-nowrap ${
                    isHead ? 'text-red-400' : 'text-amber-300'
                  }`}
                >
                  {hud.lockedTargetDowned && isHead
                    ? 'FACE STOMP [SPACE]'
                    : isHead
                      ? 'HEAD'
                      : 'BODY'}
                </span>
              </div>
            </div>
          )
        ))}

      {/* Bottom Dock: Replay Controls, Live Spectator Bar, OR Fighter Control Bar */}
      {isReplay && hud.replayProgress ? (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 pointer-events-auto w-[92vw] max-w-2xl rounded-xl border border-sky-400/35 bg-[#0E1117]/95 px-4 py-3 shadow-2xl">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onReplayTogglePause}
              className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400 cursor-pointer"
            >
              {hud.replayProgress.paused ? (
                <>
                  <Play className="h-3.5 w-3.5" /> Play
                </>
              ) : (
                <>
                  <Pause className="h-3.5 w-3.5" /> Pause
                </>
              )}
            </button>

            <span className="font-mono-nums text-xs text-slate-300">
              {formatClock(hud.replayProgress.currentTime)} /{' '}
              {formatClock(hud.replayProgress.duration)}
            </span>

            <input
              type="range"
              min={0}
              max={Math.max(0.1, hud.replayProgress.duration)}
              step={0.1}
              value={hud.replayProgress.currentTime}
              onChange={(e) => onReplaySeek(Number(e.target.value))}
              className="flex-1 accent-sky-400 cursor-pointer"
            />

            <div className="flex items-center gap-1">
              {[0.5, 1, 2].map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => onReplaySpeed(spd)}
                  className={`rounded px-2 py-1 font-mono-nums text-[11px] font-semibold cursor-pointer ${
                    hud.replayProgress?.speed === spd
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-[#1A202C] text-slate-300 hover:text-white'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onExitSpectateOrReplay}
              className="flex items-center gap-1 rounded-lg border border-white/15 bg-[#1A202C] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#252D3D] cursor-pointer"
            >
              <Home className="h-3.5 w-3.5" /> Exit
            </button>
          </div>
        </div>
      ) : isSpectating ? (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 pointer-events-auto flex items-center gap-2 rounded-xl border border-sky-400/35 bg-[#0E1117]/95 px-4 py-2.5 shadow-2xl">
          <span className="text-xs font-semibold text-sky-300">Spectating Live PvP Arena</span>
          <div className="h-4 w-px bg-white/15" />
          <button
            type="button"
            onClick={onOpenSponsors}
            className="flex items-center gap-1.5 rounded-md bg-[#181D27] hover:bg-[#232A38] px-2.5 py-1.5 text-xs text-slate-200 cursor-pointer"
          >
            <Megaphone className="h-3.5 w-3.5 text-emerald-400" />
            Ads / Report
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="p-1.5 rounded-md bg-[#181D27] hover:bg-[#232A38] text-slate-200 cursor-pointer"
          >
            {muted ? (
              <VolumeX className="w-4 h-4 text-slate-400" />
            ) : (
              <Volume2 className="w-4 h-4 text-amber-400" />
            )}
          </button>
          <button
            type="button"
            onClick={onExitSpectateOrReplay}
            className="flex items-center gap-1.5 rounded-md bg-red-600 hover:bg-red-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
          >
            <Home className="h-3.5 w-3.5" /> Leave Arena
          </button>
        </div>
      ) : !touchControlsEnabled ? (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center pointer-events-auto max-w-[94vw]">
          {hud.cameraMode === 'fps' && !hud.pointerLocked && !dockCollapsed && (
            <div className="mb-1.5 text-[11px] text-slate-300 bg-[#0E1117]/88 border border-white/10 px-3 py-1 rounded-md">
              Click arena to lock 360° first-person look · Right-Click to strike
            </div>
          )}

          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="flex items-center gap-1 px-3 py-1 rounded-t-lg bg-[#0E1117]/92 border border-b-0 border-white/12 text-[11px] text-slate-400 hover:text-white cursor-pointer"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" /> Show Bar
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" /> Hide Bar
              </>
            )}
          </button>

          {!dockCollapsed && (
            <div className="flex flex-wrap items-center justify-center gap-2 bg-[#0E1117]/94 border border-white/12 rounded-xl px-3 py-2 shadow-xl">
              <div className="flex items-center gap-1">
                {FIGHT_STYLES.map((s) => {
                  const active = player?.style === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onSelectStyle(s.id)}
                      className={`rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        touchControlsEnabled
                          ? 'px-2 py-1.5 text-[11px]'
                          : 'px-2.5 py-1.5 text-xs'
                      } ${
                        active
                          ? 'bg-amber-500 text-slate-950 font-semibold'
                          : 'bg-[#181d27] text-slate-300 hover:text-white'
                      }`}
                    >
                      {touchControlsEnabled ? `${s.id}.${s.shortName.split(' ')[0]}` : `${s.id}. ${s.shortName}`}
                    </button>
                  );
                })}
              </div>

              <div className="h-5 w-px bg-white/12 hidden sm:block" />

              <div className="flex items-center gap-1 sm:gap-1.5">
                <button
                  type="button"
                  onClick={onToggleTouchControls}
                  title={touchControlsEnabled ? 'Turn off mobile controls' : 'Turn on mobile controls'}
                  className={`flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                    touchControlsEnabled
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'bg-[#181d27] hover:bg-[#232a38] text-slate-200'
                  }`}
                >
                  <Gamepad2 className="w-3.5 h-3.5" />
                  <span>Mobile</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleCamera}
                  className="flex items-center gap-1 px-2 py-1.5 rounded-md bg-[#181d27] hover:bg-[#232a38] text-xs text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <Eye className="w-3.5 h-3.5 text-amber-400" />
                  <span className="hidden sm:inline">
                    {hud.cameraMode === 'fps' ? '1st Person' : '3rd Person'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onOpenSponsors}
                  className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#181d27] hover:bg-[#232a38] text-xs text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <Megaphone className="w-3.5 h-3.5 text-emerald-400" />
                  Ads
                </button>
                <button
                  type="button"
                  onClick={onOpenControls}
                  className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#181d27] hover:bg-[#232a38] text-xs text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <Keyboard className="w-3.5 h-3.5 text-amber-400" />
                  Keys
                </button>
                <button
                  type="button"
                  onClick={onOpenScoreboard}
                  aria-label="Scoreboard"
                  className="flex items-center gap-1 px-2 py-1.5 rounded-md bg-[#181d27] hover:bg-[#232a38] text-xs text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <Trophy className="w-3.5 h-3.5 text-amber-400" />
                  <span className="hidden sm:inline">Score</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleMute}
                  aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                  className="p-1.5 rounded-md bg-[#181d27] hover:bg-[#232a38] text-slate-200 cursor-pointer"
                >
                  {muted ? (
                    <VolumeX className="w-4 h-4 text-slate-400" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-amber-400" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onTogglePause}
                  aria-label="Pause game"
                  className="p-1.5 rounded-md bg-[#181d27] hover:bg-[#232a38] text-slate-200 cursor-pointer"
                >
                  <Pause className="w-4 h-4 text-slate-200" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};
