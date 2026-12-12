import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Crosshair,
  Footprints,
  Grab,
  Hand,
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

export const MobileFightControls: React.FC<MobileFightControlsProps> = ({
  hud,
  player,
  onMove,
  onLook,
  onBlockChange,
  onAutoAimChange,
  onAction,
}) => {
  // Joystick tracking
  const joyBaseRef = useRef<HTMLDivElement | null>(null);
  const joyPointerIdRef = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const [joyActive, setJoyActive] = useState(false);

  // Full-screen manual 360° slide-to-look tracking
  const lookPointerIdRef = useRef<number | null>(null);
  const lookLastPosRef = useRef({ x: 0, y: 0 });

  // Hold-to-block tracking
  const blockPointerIdRef = useRef<number | null>(null);
  const [blockPressed, setBlockPressed] = useState(false);

  // Press/Hold-to-Aim nearest target tracking (only aims while pressed)
  const aimPointerIdRef = useRef<number | null>(null);
  const [aimPressed, setAimPressed] = useState(false);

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
    // Normalized: x right positive, y forward positive (screen up is -dy)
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

  // Manual Hold-to-Block handlers (also releases capture when tapped)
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

  // Press/Hold AIM button: aims at nearest opponent only while pressed
  const handleAimDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    aimPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setAimPressed(true);
    onAutoAimChange(true);
  };

  const handleAimEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (aimPointerIdRef.current !== e.pointerId) return;
    aimPointerIdRef.current = null;
    setAimPressed(false);
    onAutoAimChange(false);
  };

  const fireAction = (action: TouchFightAction) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    onAction(action);
  };

  const isCapturing = hud.captureBanner?.role === 'capturer';
  const isDowned = Boolean(player && player.isDowned && !player.isKO);

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none touch-none overflow-hidden">
      {/* Full-viewport 360° manual slide-to-look layer behind buttons */}
      <div
        onPointerDown={handleLookDown}
        onPointerMove={handleLookMove}
        onPointerUp={handleLookEnd}
        onPointerCancel={handleLookEnd}
        aria-label="Slide anywhere to rotate 360 degrees"
        className="absolute inset-0 pointer-events-auto touch-none"
      />

      {/* LEFT THUMB ZONE: Compact non-overlapping movement + Run/Stop/Stand (max 140px on small phones) */}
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
          className={`relative w-[108px] h-[108px] sm:w-[126px] sm:h-[126px] rounded-full border-2 flex items-center justify-center touch-none transition-colors ${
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

          <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-full border border-white/10 pointer-events-none" />

          <div
            className={`absolute w-[44px] h-[44px] sm:w-[52px] sm:h-[52px] rounded-full border-2 shadow-lg pointer-events-none flex items-center justify-center ${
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

      {/* RIGHT THUMB ZONE: Single Press-to-Aim Button + 100% Manual Combat Controls */}
      <div
        className="fixed right-2 sm:right-5 bottom-2.5 sm:bottom-5 z-30 pointer-events-auto flex flex-col items-end gap-1.5 sm:gap-2 touch-none"
        style={{
          paddingRight: 'env(safe-area-inset-right, 0px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        {/* Dedicated Auto-Aim to Nearest Target Button (only aims when pressed) */}
        <button
          type="button"
          onPointerDown={handleAimDown}
          onPointerUp={handleAimEnd}
          onPointerCancel={handleAimEnd}
          aria-label="Aim at nearest target while pressed"
          className={`h-[34px] sm:h-[38px] px-3.5 sm:px-4 rounded-xl border-2 text-[10px] sm:text-[11px] font-extrabold tracking-wide transition-transform active:scale-95 touch-none cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap shadow-lg ${
            aimPressed
              ? 'bg-sky-400 border-white text-slate-950'
              : 'bg-[#0E1117]/90 border-sky-400/70 text-sky-200'
          }`}
        >
          <Crosshair className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          AIM TARGET
        </button>

        {/* Row 1: Manual CATCH (C), BREAK (V), JUMP (Space) */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onPointerDown={fireAction('capture')}
            aria-label="Capture limb (hold Block + Catch)"
            className="w-[48px] h-[44px] sm:w-[56px] sm:h-[48px] rounded-xl sm:rounded-2xl bg-emerald-950/88 border-2 border-emerald-400/65 text-emerald-200 active:scale-95 active:bg-emerald-500 active:text-slate-950 transition-transform touch-none cursor-pointer flex flex-col items-center justify-center shadow-lg"
          >
            <Grab className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="text-[8px] sm:text-[9px] font-extrabold tracking-wide leading-none mt-0.5">
              CATCH
            </span>
          </button>

          <button
            type="button"
            onPointerDown={fireAction('break')}
            aria-label="Break captured limb"
            className={`w-[48px] h-[44px] sm:w-[56px] sm:h-[48px] rounded-xl sm:rounded-2xl border-2 active:scale-95 transition-transform touch-none cursor-pointer flex flex-col items-center justify-center shadow-lg ${
              isCapturing
                ? 'bg-amber-500 border-amber-200 text-slate-950'
                : 'bg-[#1A161E]/88 border-amber-500/45 text-amber-200 active:bg-amber-500 active:text-slate-950'
            }`}
          >
            <Zap className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="text-[8px] sm:text-[9px] font-extrabold tracking-wide leading-none mt-0.5">
              BREAK
            </span>
          </button>

          <button
            type="button"
            onPointerDown={fireAction('jump')}
            aria-label="Big jump attack or jump back"
            className="w-[48px] h-[44px] sm:w-[56px] sm:h-[48px] rounded-xl sm:rounded-2xl border-2 bg-[#141A26]/88 border-white/25 text-white active:scale-95 active:bg-amber-500 active:text-slate-950 transition-transform touch-none cursor-pointer flex flex-col items-center justify-center shadow-lg"
          >
            <ArrowUp className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="text-[8px] sm:text-[9px] font-extrabold tracking-wide leading-none mt-0.5">
              JUMP
            </span>
          </button>
        </div>

        {/* Row 2: Manual Left Punch (Q) + Right Punch (E) */}
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onPointerDown={fireAction('left_punch')}
            aria-label="Left hand punch (Q)"
            className="w-[54px] h-[54px] sm:w-[62px] sm:h-[62px] rounded-full bg-amber-500/95 border-2 border-amber-200 text-slate-950 active:scale-95 active:bg-amber-300 transition-transform touch-none cursor-pointer flex flex-col items-center justify-center shadow-xl"
          >
            <Hand className="w-4 h-4 sm:w-5 sm:h-5 -scale-x-100" />
            <span className="text-[9px] sm:text-[10px] font-extrabold leading-none mt-0.5">
              L PUNCH
            </span>
          </button>

          <button
            type="button"
            onPointerDown={fireAction('right_punch')}
            aria-label="Right hand punch (E)"
            className="w-[54px] h-[54px] sm:w-[62px] sm:h-[62px] rounded-full bg-amber-500/95 border-2 border-amber-200 text-slate-950 active:scale-95 active:bg-amber-300 transition-transform touch-none cursor-pointer flex flex-col items-center justify-center shadow-xl"
          >
            <Hand className="w-4 h-4 sm:w-5 sm:h-5" />
            <span className="text-[9px] sm:text-[10px] font-extrabold leading-none mt-0.5">
              R PUNCH
            </span>
          </button>
        </div>

        {/* Row 3: Manual Hold Block (Shift) + Kick (F) */}
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onPointerDown={handleBlockDown}
            onPointerUp={handleBlockEnd}
            onPointerCancel={handleBlockEnd}
            aria-label="Hold to block (Shift)"
            className={`w-[64px] h-[48px] sm:w-[74px] sm:h-[56px] rounded-xl sm:rounded-2xl border-2 transition-transform active:scale-95 touch-none cursor-pointer flex flex-col items-center justify-center shadow-lg ${
              blockPressed || player?.isBlocking
                ? 'bg-sky-500 border-sky-200 text-slate-950'
                : 'bg-sky-950/88 border-sky-400/65 text-sky-200'
            }`}
          >
            <Shield className="w-4 h-4" />
            <span className="text-[9px] sm:text-[10px] font-extrabold tracking-wide leading-none mt-0.5">
              BLOCK
            </span>
          </button>

          <button
            type="button"
            onPointerDown={fireAction('kick')}
            aria-label="Kick (F)"
            className="w-[56px] h-[56px] sm:w-[64px] sm:h-[64px] rounded-full bg-red-600/95 border-2 border-red-300/85 text-white active:scale-95 active:bg-red-400 transition-transform touch-none cursor-pointer flex flex-col items-center justify-center shadow-xl"
          >
            <Footprints className="w-4 h-4 sm:w-5 sm:h-5" />
            <span className="text-[9px] sm:text-[10px] font-extrabold tracking-wide leading-none mt-0.5">
              KICK
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
