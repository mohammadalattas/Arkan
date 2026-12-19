import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Crosshair,
  Footprints,
  Grab,
  Hand,
  RefreshCw,
  Shield,
  Square,
  Zap,
} from 'lucide-react';
import { TouchFightAction } from '../game/engine';
import { FighterHUDState, MatchHUDState } from '../game/types';

interface MobileFightControlsProps {
  hud: MatchHUDState;
  player: FighterHUDState | undefined;
  onMove: (x: number, y: number) => void;
  onLook: (dx: number, dy: number) => void;
  onBlockChange: (held: boolean) => void;
  onAutoAimChange: (active: boolean) => void;
  onAction: (action: TouchFightAction) => void;
}

type RadialOptionId =
  | 'block'
  | 'kick'
  | 'left_punch'
  | 'right_punch'
  | 'capture'
  | 'break'
  | 'jump';

const ARC_TARGETS: Array<{
  id: 'block' | 'kick' | 'left_punch' | 'right_punch';
  xPct: number;
  yPct: number;
  angleRad: number;
}> = [
  { id: 'block', xPct: 18, yPct: 80, angleRad: Math.PI }, // 180° (left)
  { id: 'kick', xPct: 26.3, yPct: 49, angleRad: (5 * Math.PI) / 6 }, // 150°
  { id: 'left_punch', xPct: 49, yPct: 26.3, angleRad: (2 * Math.PI) / 3 }, // 120°
  { id: 'right_punch', xPct: 80, yPct: 18, angleRad: Math.PI / 2 }, // 90° (up)
];

export const MobileFightControls: React.FC<MobileFightControlsProps> = ({
  hud,
  player,
  onMove,
  onLook,
  onBlockChange,
  onAutoAimChange,
  onAction,
}) => {
  // Left joystick tracking
  const joyBaseRef = useRef<HTMLDivElement | null>(null);
  const joyPointerIdRef = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const [joyActive, setJoyActive] = useState(false);

  // Full-screen manual 360° slide-to-look tracking
  const lookPointerIdRef = useRef<number | null>(null);
  const lookLastPosRef = useRef({ x: 0, y: 0 });

  // Direct hold-to-block tracking (without pressing AIM)
  const blockPointerIdRef = useRef<number | null>(null);
  const [blockPressed, setBlockPressed] = useState(false);

  // Corner AIM circle radial slide-to-attack tracking
  const radialPadRef = useRef<HTMLDivElement | null>(null);
  const aimCircleRef = useRef<HTMLButtonElement | null>(null);
  const optionBtnRefs = useRef<Record<RadialOptionId, HTMLButtonElement | null>>({
    block: null,
    kick: null,
    left_punch: null,
    right_punch: null,
    capture: null,
    break: null,
    jump: null,
  });
  const aimPointerIdRef = useRef<number | null>(null);
  const aimOriginRef = useRef({ x: 0, y: 0 });
  const aimBlockActiveRef = useRef(false);
  const [aimActive, setAimActive] = useState(false);
  const [aimDragOffset, setAimDragOffset] = useState({ x: 0, y: 0 });
  const [hoveredOption, setHoveredOption] = useState<RadialOptionId | null>(null);

  // Release virtual inputs safely if unmounted
  useEffect(() => {
    return () => {
      onMove(0, 0);
      onBlockChange(false);
      onAutoAimChange(false);
    };
  }, [onMove, onBlockChange, onAutoAimChange]);

  const updateJoystickFromClientPoint = (clientX: number, clientY: number) => {
    const base = joyBaseRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    const maxRadius = Math.max(28, rect.width * 0.35);
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    setKnobOffset({ x: dx, y: dy });
    onMove(dx / maxRadius, -dy / maxRadius);
  };

  const handleJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (joyPointerIdRef.current !== null) return;
    joyPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setJoyActive(true);
    updateJoystickFromClientPoint(e.clientX, e.clientY);
  };

  const handleJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (joyPointerIdRef.current !== e.pointerId) return;
    updateJoystickFromClientPoint(e.clientX, e.clientY);
  };

  const handleJoyEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (joyPointerIdRef.current !== e.pointerId) return;
    joyPointerIdRef.current = null;
    setJoyActive(false);
    setKnobOffset({ x: 0, y: 0 });
    onMove(0, 0);
  };

  // Drag anywhere in open arena to manually rotate 360° & aim head/body
  const handleLookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerIdRef.current !== null) return;
    lookPointerIdRef.current = e.pointerId;
    lookLastPosRef.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerIdRef.current !== e.pointerId) return;
    const dx = e.clientX - lookLastPosRef.current.x;
    const dy = e.clientY - lookLastPosRef.current.y;
    lookLastPosRef.current = { x: e.clientX, y: e.clientY };
    onLook(dx, dy);
  };

  const handleLookEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerIdRef.current !== e.pointerId) return;
    lookPointerIdRef.current = null;
  };

  // Hold-to-Block (auto-aims nearest target in Mobile Mode while staying free to move & swipe-look)
  const handleBlockDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    blockPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setBlockPressed(true);
    onBlockChange(true);
  };

  const handleBlockEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (blockPointerIdRef.current !== e.pointerId) return;
    blockPointerIdRef.current = null;
    setBlockPressed(false);
    onBlockChange(false);
  };

  // Resolve which attack option the user is sliding toward from the corner AIM circle
  const resolveHoveredOption = (clientX: number, clientY: number): RadialOptionId | null => {
    // 1. Direct bounding-box match (with generous 10px touch forgiveness) for ALL 7 buttons
    const order: RadialOptionId[] = [
      'capture',
      'break',
      'jump',
      'right_punch',
      'left_punch',
      'kick',
      'block',
    ];
    for (const id of order) {
      const el = optionBtnRefs.current[id];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const pad = 10;
      if (
        clientX >= r.left - pad &&
        clientX <= r.right + pad &&
        clientY >= r.top - pad &&
        clientY <= r.bottom + pad
      ) {
        return id;
      }
    }

    // 2. Directional radial sector fallback once slid >= 34px from the AIM circle center
    const dx = clientX - aimOriginRef.current.x;
    const dy = clientY - aimOriginRef.current.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 34) return null;

    // Screen-up is -dy; convert to math angle where left=PI, up=PI/2
    const angle = Math.atan2(-dy, dx);
    // Only snap when sliding into the arc fan (from slightly below left to slightly right of top)
    if (angle < Math.PI * 0.35 || angle > Math.PI * 1.12) {
      return null;
    }

    let bestId: 'block' | 'kick' | 'left_punch' | 'right_punch' = 'left_punch';
    let bestDiff = Infinity;
    for (const item of ARC_TARGETS) {
      const diff = Math.abs(angle - item.angleRad);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestId = item.id;
      }
    }
    return bestId;
  };

  // Press the corner AIM circle to lock onto nearest target, then slide to the attack option you want
  const handleAimCircleDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    if (aimPointerIdRef.current !== null) return;
    aimPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);

    const rect = e.currentTarget.getBoundingClientRect();
    aimOriginRef.current = {
      x: rect.left + rect.width * 0.5,
      y: rect.top + rect.height * 0.5,
    };
    aimBlockActiveRef.current = false;
    setAimActive(true);
    setAimDragOffset({ x: 0, y: 0 });
    setHoveredOption(null);
    onAutoAimChange(true);
  };

  const handleAimCircleMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (aimPointerIdRef.current !== e.pointerId) return;

    const rawDx = e.clientX - aimOriginRef.current.x;
    const rawDy = e.clientY - aimOriginRef.current.y;
    const dist = Math.hypot(rawDx, rawDy);
    const maxKnob = 22;
    const clampedDx = dist > maxKnob ? (rawDx / dist) * maxKnob : rawDx;
    const clampedDy = dist > maxKnob ? (rawDy / dist) * maxKnob : rawDy;
    setAimDragOffset({ x: clampedDx, y: clampedDy });

    const nextOption = resolveHoveredOption(e.clientX, e.clientY);
    setHoveredOption(nextOption);

    // Sliding onto BLOCK holds guard immediately while held on BLOCK
    if (nextOption === 'block' && !aimBlockActiveRef.current) {
      aimBlockActiveRef.current = true;
      onBlockChange(true);
    } else if (nextOption !== 'block' && aimBlockActiveRef.current) {
      aimBlockActiveRef.current = false;
      onBlockChange(false);
    }
  };

  const handleAimCircleEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (aimPointerIdRef.current !== e.pointerId) return;

    const finalOption = resolveHoveredOption(e.clientX, e.clientY);

    aimPointerIdRef.current = null;
    setAimActive(false);
    setAimDragOffset({ x: 0, y: 0 });
    setHoveredOption(null);

    if (aimBlockActiveRef.current) {
      aimBlockActiveRef.current = false;
      onBlockChange(false);
    }

    // Fire the selected attack option on release (if slid onto one), then release auto-aim
    if (finalOption && finalOption !== 'block') {
      onAction(finalOption);
    }
    onAutoAimChange(false);
  };

  const fireAction = (action: TouchFightAction) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    onAction(action);
  };

  const isCapturing = hud.captureBanner?.role === 'capturer';
  const isDowned = Boolean(player && player.isDowned && !player.isKO);

  // Connector beam endpoint inside the 100×100 radial SVG
  const activeArcTarget = ARC_TARGETS.find((t) => t.id === hoveredOption);

  return (
    <div
      translate="no"
      className="notranslate fixed inset-0 z-20 pointer-events-none select-none touch-none overflow-hidden"
    >
      {/* Full-viewport 360° manual slide-to-look layer behind buttons */}
      <div
        onPointerDown={handleLookDown}
        onPointerMove={handleLookMove}
        onPointerUp={handleLookEnd}
        onPointerCancel={handleLookEnd}
        aria-label="Slide anywhere to rotate 360 degrees"
        className="absolute inset-0 pointer-events-auto touch-none"
      />

      {/* LEFT THUMB ZONE: Compact non-overlapping movement + Run/Stop/Stand */}
      <div
        className="fixed left-2 sm:left-5 bottom-2.5 sm:bottom-5 z-30 pointer-events-auto flex flex-col items-start gap-1.5 sm:gap-2 touch-none"
        style={{
          paddingLeft: 'env(safe-area-inset-left, 0px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        {/* Manual utility row: RUN (B), STOP (S), STAND (R) */}
        <div className="flex items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onPointerDown={fireAction('run_toggle')}
            className={`min-h-[38px] sm:min-h-[44px] px-2 sm:px-2.5 rounded-xl border text-[10px] sm:text-[11px] font-bold tracking-wide transition-transform active:scale-95 touch-none cursor-pointer flex items-center justify-center gap-0.5 sm:gap-1 whitespace-nowrap ${
              player?.isRunning
                ? 'bg-amber-500 border-amber-300 text-slate-950'
                : 'bg-[#0E1117]/84 border-white/18 text-slate-200'
            }`}
          >
            <Zap className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            RUN
          </button>
          <button
            type="button"
            onPointerDown={fireAction('stop')}
            className="min-h-[38px] sm:min-h-[44px] px-2 sm:px-2.5 rounded-xl border bg-[#0E1117]/84 border-white/18 text-slate-200 text-[10px] sm:text-[11px] font-bold tracking-wide transition-transform active:scale-95 touch-none cursor-pointer flex items-center justify-center gap-0.5 sm:gap-1 whitespace-nowrap"
          >
            <Square className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
            STOP
          </button>
          <button
            type="button"
            onPointerDown={fireAction('stand')}
            aria-label="Stand up"
            className={`min-h-[38px] sm:min-h-[44px] px-2 sm:px-2.5 rounded-xl border text-[10px] sm:text-[11px] font-bold tracking-wide transition-transform active:scale-95 touch-none cursor-pointer flex items-center justify-center gap-0.5 sm:gap-1 whitespace-nowrap ${
              isDowned
                ? 'bg-amber-500 border-amber-200 text-slate-950'
                : 'bg-[#0E1117]/84 border-white/18 text-slate-200'
            }`}
          >
            <ArrowUp className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            STAND
          </button>
        </div>

        {/* Analog Movement Joystick (WASD) */}
        <div
          ref={joyBaseRef}
          onPointerDown={handleJoyDown}
          onPointerMove={handleJoyMove}
          onPointerUp={handleJoyEnd}
          onPointerCancel={handleJoyEnd}
          aria-label="Movement joystick"
          className={`relative w-[96px] h-[96px] sm:w-[120px] sm:h-[120px] rounded-full border-2 flex items-center justify-center touch-none transition-colors ${
            joyActive
              ? 'bg-[#0E1117]/80 border-amber-400/75'
              : 'bg-[#0E1117]/65 border-white/22'
          }`}
        >
          <span className="absolute top-2 text-[9px] font-bold text-slate-400 pointer-events-none">
            W
          </span>
          <span className="absolute bottom-2 text-[9px] font-bold text-slate-400 pointer-events-none">
            S
          </span>
          <span className="absolute left-2.5 text-[9px] font-bold text-slate-400 pointer-events-none">
            A
          </span>
          <span className="absolute right-2.5 text-[9px] font-bold text-slate-400 pointer-events-none">
            D
          </span>

          <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-full border border-white/10 pointer-events-none" />

          <div
            className={`absolute w-[40px] h-[40px] sm:w-[50px] sm:h-[50px] rounded-full border-2 shadow-lg pointer-events-none flex items-center justify-center ${
              joyActive
                ? 'bg-amber-500 border-amber-200 text-slate-950'
                : 'bg-[#1D2432]/92 border-white/35 text-white'
            }`}
            style={{
              transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
            }}
          >
            <div className="w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-full bg-current opacity-65" />
          </div>
        </div>
      </div>

      {/* RIGHT CORNER THUMB ZONE: Corner AIM Circle — Slide out to any attack option (or tap any attack directly without AIM) */}
      <div
        className="fixed right-2 sm:right-5 bottom-2.5 sm:bottom-5 z-30 pointer-events-auto flex flex-col items-end gap-1.5 sm:gap-2 touch-none"
        style={{
          paddingRight: 'env(safe-area-inset-right, 0px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        {/* Top Row: [SWAP], CATCH (C), BREAK (V), JUMP (Space) */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {hud.town && (
            <button
              type="button"
              onPointerDown={fireAction('switch_unit')}
              aria-label="Switch Town Unit (T)"
              className="w-[50px] h-[38px] sm:w-[58px] sm:h-[42px] rounded-xl border-2 border-emerald-400/75 bg-emerald-950/90 text-emerald-200 active:bg-emerald-500 active:text-slate-950 transition-transform active:scale-95 touch-none cursor-pointer flex flex-col items-center justify-center shadow-lg"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="text-[8px] sm:text-[9px] font-extrabold tracking-wide leading-none mt-0.5">
                SWAP
              </span>
            </button>
          )}
          <button
            ref={(el) => {
              optionBtnRefs.current.capture = el;
            }}
            type="button"
            onPointerDown={fireAction('capture')}
            aria-label="Capture limb (C)"
            className={`w-[50px] h-[38px] sm:w-[58px] sm:h-[42px] rounded-xl border-2 transition-transform active:scale-95 touch-none cursor-pointer flex flex-col items-center justify-center shadow-lg ${
              hoveredOption === 'capture'
                ? 'bg-emerald-400 border-white text-slate-950 scale-110'
                : 'bg-emerald-950/90 border-emerald-400/65 text-emerald-200 active:bg-emerald-500 active:text-slate-950'
            }`}
          >
            <Grab className="w-3.5 h-3.5" />
            <span className="text-[8px] sm:text-[9px] font-extrabold tracking-wide leading-none mt-0.5">
              CATCH
            </span>
          </button>

          <button
            ref={(el) => {
              optionBtnRefs.current.break = el;
            }}
            type="button"
            onPointerDown={fireAction('break')}
            aria-label="Break captured limb (V)"
            className={`w-[50px] h-[38px] sm:w-[58px] sm:h-[42px] rounded-xl border-2 transition-transform active:scale-95 touch-none cursor-pointer flex flex-col items-center justify-center shadow-lg ${
              hoveredOption === 'break'
                ? 'bg-amber-300 border-white text-slate-950 scale-110'
                : isCapturing
                  ? 'bg-amber-500 border-amber-200 text-slate-950'
                  : 'bg-[#1A161E]/90 border-amber-500/45 text-amber-200 active:bg-amber-500 active:text-slate-950'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span className="text-[8px] sm:text-[9px] font-extrabold tracking-wide leading-none mt-0.5">
              BREAK
            </span>
          </button>

          <button
            ref={(el) => {
              optionBtnRefs.current.jump = el;
            }}
            type="button"
            onPointerDown={fireAction('jump')}
            aria-label="Jump attack or jump back (Space)"
            className={`w-[50px] h-[38px] sm:w-[58px] sm:h-[42px] rounded-xl border-2 transition-transform active:scale-95 touch-none cursor-pointer flex flex-col items-center justify-center shadow-lg ${
              hoveredOption === 'jump'
                ? 'bg-amber-400 border-white text-slate-950 scale-110'
                : 'bg-[#141A26]/90 border-white/28 text-white active:bg-amber-500 active:text-slate-950'
            }`}
          >
            <ArrowUp className="w-3.5 h-3.5" />
            <span className="text-[8px] sm:text-[9px] font-extrabold tracking-wide leading-none mt-0.5">
              JUMP
            </span>
          </button>
        </div>

        {/* Radial Corner Hub: AIM Circle in Bottom-Right Corner surrounded by BLOCK · KICK · L PUNCH · R PUNCH */}
        <div
          ref={radialPadRef}
          className="relative w-[148px] h-[148px] sm:w-[190px] sm:h-[190px] touch-none"
        >
          {/* Quarter-circle guide rail & live slide-to-attack beam */}
          <svg
            viewBox="0 0 100 100"
            className="absolute inset-0 w-full h-full pointer-events-none"
            aria-hidden="true"
          >
            <path
              d="M 18 80 A 62 62 0 0 1 80 18"
              fill="none"
              stroke={aimActive ? 'rgba(56, 189, 248, 0.55)' : 'rgba(255, 255, 255, 0.14)'}
              strokeWidth={aimActive ? '2.2' : '1.4'}
              strokeDasharray="3 3"
            />
            {aimActive && activeArcTarget && (
              <line
                x1="80"
                y1="80"
                x2={activeArcTarget.xPct}
                y2={activeArcTarget.yPct}
                stroke="#38BDF8"
                strokeWidth="3"
                strokeLinecap="round"
              />
            )}
          </svg>

          {/* 180° (Left): BLOCK */}
          <button
            ref={(el) => {
              optionBtnRefs.current.block = el;
            }}
            type="button"
            onPointerDown={handleBlockDown}
            onPointerUp={handleBlockEnd}
            onPointerCancel={handleBlockEnd}
            aria-label="Hold to block and track nearest target (Shift)"
            style={{ left: '18%', top: '80%' }}
            className={`absolute -translate-x-1/2 -translate-y-1/2 w-[44px] h-[44px] sm:w-[54px] sm:h-[54px] rounded-full border-2 transition-transform touch-none cursor-pointer flex flex-col items-center justify-center shadow-lg ${
              hoveredOption === 'block' || blockPressed || player?.isBlocking
                ? 'bg-sky-400 border-white text-slate-950 scale-110'
                : 'bg-sky-950/90 border-sky-400/70 text-sky-200 active:scale-95'
            }`}
          >
            <Shield className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="text-[8px] sm:text-[9px] font-extrabold tracking-wide leading-none mt-0.5">
              BLOCK
            </span>
          </button>

          {/* 150° (Lower-Left-Up): KICK */}
          <button
            ref={(el) => {
              optionBtnRefs.current.kick = el;
            }}
            type="button"
            onPointerDown={fireAction('kick')}
            aria-label="Kick (F)"
            style={{ left: '26.3%', top: '49%' }}
            className={`absolute -translate-x-1/2 -translate-y-1/2 w-[44px] h-[44px] sm:w-[54px] sm:h-[54px] rounded-full border-2 transition-transform touch-none cursor-pointer flex flex-col items-center justify-center shadow-xl ${
              hoveredOption === 'kick'
                ? 'bg-red-400 border-white text-slate-950 scale-110'
                : 'bg-red-600/95 border-red-300/85 text-white active:scale-95 active:bg-red-400'
            }`}
          >
            <Footprints className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="text-[8px] sm:text-[9px] font-extrabold tracking-wide leading-none mt-0.5">
              KICK
            </span>
          </button>

          {/* 120° (Upper-Left): L PUNCH */}
          <button
            ref={(el) => {
              optionBtnRefs.current.left_punch = el;
            }}
            type="button"
            onPointerDown={fireAction('left_punch')}
            aria-label="Left hand punch (Q)"
            style={{ left: '49%', top: '26.3%' }}
            className={`absolute -translate-x-1/2 -translate-y-1/2 w-[44px] h-[44px] sm:w-[54px] sm:h-[54px] rounded-full border-2 transition-transform touch-none cursor-pointer flex flex-col items-center justify-center shadow-xl ${
              hoveredOption === 'left_punch'
                ? 'bg-amber-200 border-white text-slate-950 scale-110'
                : 'bg-amber-500/95 border-amber-200 text-slate-950 active:scale-95 active:bg-amber-300'
            }`}
          >
            <Hand className="w-3.5 h-3.5 sm:w-4 sm:h-4 -scale-x-100" />
            <span className="text-[8px] sm:text-[9px] font-extrabold leading-none mt-0.5">
              L PUNCH
            </span>
          </button>

          {/* 90° (Top): R PUNCH */}
          <button
            ref={(el) => {
              optionBtnRefs.current.right_punch = el;
            }}
            type="button"
            onPointerDown={fireAction('right_punch')}
            aria-label="Right hand punch (E)"
            style={{ left: '80%', top: '18%' }}
            className={`absolute -translate-x-1/2 -translate-y-1/2 w-[44px] h-[44px] sm:w-[54px] sm:h-[54px] rounded-full border-2 transition-transform touch-none cursor-pointer flex flex-col items-center justify-center shadow-xl ${
              hoveredOption === 'right_punch'
                ? 'bg-amber-200 border-white text-slate-950 scale-110'
                : 'bg-amber-500/95 border-amber-200 text-slate-950 active:scale-95 active:bg-amber-300'
            }`}
          >
            <Hand className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="text-[8px] sm:text-[9px] font-extrabold leading-none mt-0.5">
              R PUNCH
            </span>
          </button>

          {/* Corner Hub: Circular AIM Button — press to aim at nearest target, slide to any attack option */}
          <button
            ref={aimCircleRef}
            type="button"
            onPointerDown={handleAimCircleDown}
            onPointerMove={handleAimCircleMove}
            onPointerUp={handleAimCircleEnd}
            onPointerCancel={handleAimCircleEnd}
            aria-label="Press to aim at nearest target and slide to an attack option"
            style={{ left: '80%', top: '80%' }}
            className={`absolute -translate-x-1/2 -translate-y-1/2 w-[56px] h-[56px] sm:w-[70px] sm:h-[70px] rounded-full border-2 transition-colors touch-none cursor-pointer flex items-center justify-center shadow-2xl ${
              aimActive
                ? 'bg-sky-500/35 border-sky-300'
                : 'bg-[#0E1117]/90 border-sky-400/75'
            }`}
          >
            <div
              className={`w-[44px] h-[44px] sm:w-[54px] sm:h-[54px] rounded-full border-2 flex flex-col items-center justify-center pointer-events-none shadow-md ${
                aimActive
                  ? 'bg-sky-400 border-white text-slate-950'
                  : 'bg-[#152033] border-sky-400/60 text-sky-200'
              }`}
              style={{
                transform: `translate3d(${aimDragOffset.x}px, ${aimDragOffset.y}px, 0)`,
              }}
            >
              <Crosshair className="w-4 h-4 sm:w-5 sm:h-5" />
              <span className="text-[9px] sm:text-[10px] font-extrabold tracking-wide leading-none mt-0.5">
                AIM
              </span>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
};
