import React, { useEffect, useState } from 'react';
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
import { TouchFightAction } from '../game/engine';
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
  onToggleTouchControls: () => void;
  onTouchMove: (x: number, y: number) => void;
  onTouchLook: (dx: number, dy: number) => void;
  onTouchBlock: (held: boolean) => void;
  onTouchAutoAim: (active: boolean) => void;
  onTouchAction: (action: TouchFightAction) => void;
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
  onSwitchTownUnit?: (unitId?: string) => void;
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
  const [delayedPct, setDelayedPct] = useState(pct);

  useEffect(() => {
    if (pct >= delayedPct) {
      setDelayedPct(pct);
      return;
    }
    const timer = window.setTimeout(() => {
      setDelayedPct(pct);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [pct, delayedPct]);

  const styleCfg = getFightStyleConfig(fighter.style);
  const country = getCountryOption(fighter.countryCode || 'US');
  const barColor = fighter.isKO
    ? 'bg-slate-600'
    : pct <= 25
      ? 'bg-red-500'
      : fighter.isPlayer
        ? 'bg-gradient-to-r from-amber-500 to-amber-300'
        : fighter.team === 0
          ? 'bg-gradient-to-r from-emerald-500 to-emerald-400'
          : 'bg-gradient-to-r from-red-600 to-rose-400';

  return (
    <div
      className={`flex items-center gap-1.5 sm:gap-2.5 bg-[#0C0F15]/92 border rounded-lg min-w-0 shadow-lg ${
        fighter.isPlayer ? 'border-amber-400/35' : 'border-white/14'
      } ${compact ? 'px-1.5 py-1 sm:px-2.5 sm:py-1.5' : 'px-2 py-1 sm:px-3 sm:py-2'} ${
        alignRight ? 'flex-row-reverse text-right' : 'flex-row text-left'
      } ${fighter.isKO ? 'opacity-50' : ''}`}
    >
      <div
        className={`${
          compact ? 'w-7 h-7 sm:w-9 sm:h-9' : 'w-8 h-8 sm:w-11 sm:h-11'
        } rounded-md overflow-hidden bg-[#1a1f29] border ${
          fighter.isPlayer ? 'border-amber-400/50' : 'border-white/15'
        } shrink-0`}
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
          <span
            translate="no"
            className="notranslate font-mono-nums text-[10px] sm:text-xs font-bold text-white shrink-0"
          >
            {fighter.hp}/{fighter.maxHp}
          </span>
        </div>

        <div className="relative h-2 sm:h-2.5 w-full bg-slate-900 border border-white/10 rounded-sm overflow-hidden mt-1">
          <div
            className="absolute inset-0 h-full bg-white/75 transition-transform duration-500 ease-out"
            style={{
              width: '100%',
              transform: `scaleX(${delayedPct / 100})`,
              transformOrigin: alignRight ? 'right' : 'left',
            }}
          />
          <div
            className={`relative h-full transition-transform duration-100 ${barColor}`}
            style={{
              width: '100%',
              transform: `scaleX(${pct / 100})`,
              transformOrigin: alignRight ? 'right' : 'left',
            }}
          />
          <div className="absolute inset-0 grid grid-cols-4 pointer-events-none">
            <div className="border-r border-black/40" />
            <div className="border-r border-black/40" />
            <div className="border-r border-black/40" />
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
  onToggleTouchControls,
  onTouchMove,
  onTouchLook,
  onTouchBlock,
  onTouchAutoAim,
  onTouchAction,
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
  onSwitchTownUnit,
}) => {
  const [dockCollapsed, setDockCollapsed] = useState(false);

  const isSpectating = hud.playMode === 'spectate_live';
  const isReplay = hud.playMode === 'replay';
  const isViewerOnly = isSpectating || isReplay;

  const player = hud.fighters.find((f) => f.isPlayer);
  const topBarPool = hud.town
    ? hud.fighters.filter((f) => !f.role || f.role === 'master')
    : hud.fighters;
  const leftSide =
    mode === '1v1'
      ? topBarPool.slice(0, 1)
      : mode === '2v2'
        ? topBarPool.filter((f) => f.team === 0)
        : topBarPool.slice(0, 2);
  const rightSide =
    mode === '1v1'
      ? topBarPool.slice(1)
      : mode === '2v2'
        ? topBarPool.filter((f) => f.team !== 0)
        : topBarPool.slice(2);

  const isHead = hud.playerAimZone === 'head';
  const useCenterReticle = hud.cameraMode === 'fps' || touchControlsEnabled;
  const lowHpRatio =
    !isViewerOnly && player && !player.isKO && player.hp <= 25
      ? Math.max(0.18, ((25 - player.hp) / 25) * 0.42 + 0.18)
      : 0;

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none overflow-hidden">
      {/* Low-HP Peripheral Crimson Vignette */}
      {lowHpRatio > 0 && (
        <div
          className="fixed inset-0 z-10 pointer-events-none transition-opacity duration-300"
          style={{
            opacity: lowHpRatio,
            background:
              'radial-gradient(circle at 50% 50%, rgba(185,28,28,0) 52%, rgba(153,27,27,0.82) 100%)',
          }}
        />
      )}

      {/* Manual Multi-Touch Mobile Fight Pad (Active Fighter Only) */}
      {!isViewerOnly && touchControlsEnabled && (
        <MobileFightControls
          hud={hud}
          player={player}
          onMove={onTouchMove}
          onLook={onTouchLook}
          onBlockChange={onTouchBlock}
          onAutoAimChange={onTouchAutoAim}
          onAction={onTouchAction}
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

        <div
          translate="no"
          className="notranslate flex flex-col items-center bg-[#0E1117]/90 border border-white/12 rounded-lg px-2 py-1 sm:px-4 sm:py-1.5 shrink-0"
        >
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
                  : `${mode === '1v1' ? '1v1' : mode === '2v2' ? '2v2' : 'FFA'} · ${(hud.difficulty ?? 'medium').toUpperCase()} · ${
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

      {/* The Town Static Minimap (desktop only, crisp SVG with zero backdrop-blur or pulsing dots) */}
      {hud.town && !touchControlsEnabled && (
        <div className="fixed top-24 left-6 z-20 w-36 rounded-lg border border-white/14 bg-[#0C0F15]/92 p-2 shadow-xl">
          <div className="mb-1 flex items-center justify-between text-[9px] font-bold tracking-wider text-emerald-300">
            <span>{hud.town.isTeamWar ? '2v2 DOJOS' : 'THE TOWN'}</span>
            <span className="text-slate-300 font-mono-nums">
              {hud.town.isTeamWar
                ? `${hud.town.alliedMastersAlive}v${hud.town.enemyMastersAlive}`
                : `${hud.town.mastersAlive}M`}
            </span>
          </div>
          <svg viewBox="-32 -32 64 64" className="w-full h-32 rounded bg-[#182419] border border-white/10">
            <rect x="-8.5" y="-8.5" width="17" height="17" fill="#4b5563" rx="1" />
            <rect x="-2.8" y="-28" width="5.6" height="56" fill="#3f4652" />
            <rect x="-28" y="-2.8" width="56" height="5.6" fill="#3f4652" />
            {hud.town.isTeamWar && (
              <line
                x1="0"
                y1="-30"
                x2="0"
                y2="30"
                stroke="#f8fafc"
                strokeOpacity="0.35"
                strokeWidth="0.7"
                strokeDasharray="2 2"
              />
            )}
            {hud.town.corners.map((c) => (
              <g key={c.index}>
                <rect
                  x={c.dojoX - 4.4}
                  y={c.dojoZ - 4.4}
                  width="8.8"
                  height="8.8"
                  fill={c.colorHex}
                  fillOpacity="0.65"
                  stroke={
                    hud.town?.isTeamWar && c.team >= 0
                      ? c.isPlayerTeam
                        ? '#34D399'
                        : '#EF4444'
                      : '#f8fafc'
                  }
                  strokeWidth={hud.town?.isTeamWar ? '1.1' : '0.6'}
                />
                <rect
                  x={c.hospitalX - 3.6}
                  y={c.hospitalZ - 3.4}
                  width="7.2"
                  height="6.8"
                  fill="#0f766e"
                  stroke={
                    hud.town?.isTeamWar && c.team >= 0
                      ? c.isPlayerTeam
                        ? '#34D399'
                        : '#EF4444'
                      : '#10b981'
                  }
                  strokeWidth="0.6"
                />
              </g>
            ))}
            {hud.town.minimapUnits.map((u) => {
              if (u.isKO) return null;
              const r = u.role === 'master' ? 2.1 : u.role === 'healer' ? 1.5 : u.role === 'guard' ? 1.6 : 1.3;
              return (
                <circle
                  key={u.id}
                  cx={u.x}
                  cy={u.z}
                  r={r}
                  fill={
                    u.isControlled
                      ? '#F59E0B'
                      : u.role === 'healer'
                        ? '#10B981'
                        : u.isPlayerTeam
                          ? '#34D399'
                          : '#EF4444'
                  }
                  stroke={u.isControlled ? '#FFFFFF' : '#0B0D11'}
                  strokeWidth={u.isControlled ? 0.9 : 0.4}
                />
              );
            })}
          </svg>
        </div>
      )}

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
              className="min-h-[32px] sm:min-h-[34px] px-1.5 sm:px-2 rounded-lg bg-[#181d27] text-[10px] sm:text-[11px] font-semibold text-slate-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5 text-amber-400" />
              {hud.cameraMode === 'fps' ? '1P' : '3P'}
            </button>
            <button
              type="button"
              onClick={onToggleTouchControls}
              aria-label="Exit mobile mode"
              className="min-h-[32px] sm:min-h-[34px] px-1.5 sm:px-2 rounded-lg bg-amber-500 text-slate-950 text-[10px] sm:text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Gamepad2 className="w-3.5 h-3.5" />
              <span className="hidden min-[390px]:inline">ON</span>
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
              <span
                translate="no"
                className="notranslate text-amber-400 font-bold shrink-0 ml-2"
              >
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
              ? 'Hold BLOCK to guard or tap CATCH when an attacker strikes'
              : 'Hold [Shift] to block jump stomps or press [Shift+C] to catch'}
          </div>
        </div>
      )}

      {/* Floating 3D-Projected Hit / Damage / Streak Callouts */}
      <div translate="no" className="notranslate pointer-events-none">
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
      </div>

      {/* Reticle (Active Fighter Only — centered in 1P and Mobile 360° 3P) */}
      {!isViewerOnly &&
        (useCenterReticle ? (
          <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-none flex flex-col items-center">
            <svg width="44" height="44" viewBox="0 0 44 44" fill="none" aria-hidden="true">
              {/* Tactical Outer Corner Brackets */}
              <path
                d={isHead ? 'M9 14V9H14M30 9H35V14M35 30V35H30M14 35H9V30' : 'M7 13V7H13M31 7H37V13M37 31V37H31M13 37H7V31'}
                stroke={isHead ? '#EF4444' : '#94A3B8'}
                strokeWidth="1.5"
                strokeLinecap="square"
                strokeOpacity={isHead ? 0.95 : 0.65}
              />
              <line
                x1="22"
                y1="6"
                x2="22"
                y2="15"
                stroke={isHead ? '#EF4444' : '#F59E0B'}
                strokeWidth="2"
                strokeLinecap="round"
              />
              <line
                x1="22"
                y1="29"
                x2="22"
                y2="38"
                stroke={isHead ? '#EF4444' : '#F59E0B'}
                strokeWidth="2"
                strokeLinecap="round"
              />
              <line
                x1="6"
                y1="22"
                x2="15"
                y2="22"
                stroke={isHead ? '#EF4444' : '#F59E0B'}
                strokeWidth="2"
                strokeLinecap="round"
              />
              <line
                x1="29"
                y1="22"
                x2="38"
                y2="22"
                stroke={isHead ? '#EF4444' : '#F59E0B'}
                strokeWidth="2"
                strokeLinecap="round"
              />
              <circle cx="22" cy="22" r="2.2" fill={isHead ? '#EF4444' : '#F8FAFC'} />
            </svg>
            <span
              translate="no"
              className={`notranslate mt-1 text-[10px] font-mono-nums font-bold px-2 py-0.5 rounded border bg-black/75 tracking-wider whitespace-nowrap ${
                isHead ? 'text-red-400 border-red-500/40' : 'text-amber-300 border-amber-400/25'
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
                  translate="no"
                  className={`notranslate text-[10px] font-mono-nums font-bold px-1.5 py-0.5 rounded bg-black/75 whitespace-nowrap ${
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

            <span translate="no" className="notranslate font-mono-nums text-xs text-slate-300">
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

          {hud.town && !dockCollapsed && (
            <div className="mb-1.5 flex flex-wrap items-center justify-center gap-1.5 rounded-lg border border-emerald-500/35 bg-[#0C0F15]/95 px-2.5 py-1.5 shadow-lg">
              <span className="text-[10px] font-bold tracking-wider text-emerald-300 mr-1">
                [T] SWITCH:
              </span>
              {hud.town.playerCornerUnits.map((u) => {
                const pct = Math.max(0, Math.min(100, (u.hp / Math.max(1, u.maxHp)) * 100));
                return (
                  <button
                    key={u.id}
                    type="button"
                    disabled={!u.switchable || !onSwitchTownUnit}
                    onClick={() => onSwitchTownUnit?.(u.id)}
                    className={`flex flex-col min-w-[78px] rounded-md border px-2 py-1 text-left transition-colors ${
                      u.isKO
                        ? 'border-white/10 bg-[#141820] opacity-45 cursor-not-allowed'
                        : u.isControlled
                          ? 'border-amber-400 bg-amber-500/20 text-white cursor-pointer'
                          : u.switchable
                            ? 'border-white/15 bg-[#181d27] text-slate-200 hover:border-emerald-400 cursor-pointer'
                            : 'border-white/10 bg-[#12161E] text-slate-400 cursor-default'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] font-semibold leading-none">
                      <span className="truncate">{u.label}</span>
                      <span className="font-mono-nums">{u.isKO ? 'KO' : u.hp}</span>
                    </div>
                    <div className="mt-1 h-1 w-full rounded bg-black/50 overflow-hidden">
                      <div
                        className={`h-full ${
                          u.isKO ? 'bg-slate-600' : u.isHealing ? 'bg-emerald-400' : u.isControlled ? 'bg-amber-400' : 'bg-emerald-500'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
              {hud.town.isHealing && (
                <span className="rounded bg-emerald-500/20 border border-emerald-400/50 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                  +HP HEALING
                </span>
              )}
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
