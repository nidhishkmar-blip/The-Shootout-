import { useEffect, useRef, useState } from 'react';
import { Check, Minus, Users, Volume2, VolumeX, X } from 'lucide-react';
import { ShootoutEngine } from '../game/engine';
import { TOTAL_KICKS } from '../game/roster';
import { Attacker, Goalkeeper, KickRecord, LiveHudSnapshot } from '../game/types';

interface ShootoutArenaProps {
  attacker: Attacker;
  keeper: Goalkeeper;
  muted: boolean;
  onToggleMute: () => void;
  onComplete: (kicks: KickRecord[]) => void;
  onChangePlayers: () => void;
}

const INITIAL_HUD: LiveHudSnapshot = {
  kickNumber: 1,
  totalKicks: TOTAL_KICKS,
  goals: 0,
  step: 'SWIPE',
  lastKick: null,
  kicks: [],
  isSwiping: false,
  lastSwipeHint: null,
};

function shortCode(fullName: string): string {
  const parts = fullName.trim().split(' ');
  const last = parts[parts.length - 1] ?? fullName;
  return last.slice(0, 3).toUpperCase();
}

export function ShootoutArena({
  attacker,
  keeper,
  muted,
  onToggleMute,
  onComplete,
  onChangePlayers,
}: ShootoutArenaProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<ShootoutEngine | null>(null);
  const [hud, setHud] = useState<LiveHudSnapshot>(INITIAL_HUD);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new ShootoutEngine(canvas, attacker, keeper, {
      onHudUpdate: (snapshot) => {
        setHud(snapshot);
      },
      onMatchComplete: (kicks) => {
        onComplete(kicks);
      },
    });
    engineRef.current = engine;

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [attacker, keeper, onComplete]);

  const lastOutcome = hud.step === 'RESULT' ? hud.lastKick : null;

  return (
    <div className="relative w-full h-screen bg-[#1A2E1A] select-none overflow-hidden">
      {/* Full-screen interactive daylight stadium canvas */}
      <canvas
        ref={canvasRef}
        className="w-full h-full block touch-none cursor-grab active:cursor-grabbing"
        aria-label="Penalty shootout pitch. Drag or swipe upward to shoot straight or in a curve."
      />

      {/* Top-Left Broadcast Scoreboard Overlay (matching reference screenshot) */}
      <div className="pointer-events-none fixed top-3 left-3 sm:top-4 sm:left-5 z-20 flex flex-col items-start">
        <div className="flex items-stretch rounded-md overflow-hidden shadow-[0_6px_18px_rgba(0,0,0,0.45)] border border-white/15">
          {/* Attacker badge & code */}
          <div className="flex items-center gap-2 bg-[#14171A]/92 px-2.5 sm:px-3 py-1.5 text-white">
            <span
              className="w-4 h-4 rounded-full border border-white/40 shrink-0 flex items-center justify-center font-display font-extrabold text-[9px] leading-none"
              style={{ backgroundColor: attacker.kit.primary, color: attacker.kit.numberColor }}
              aria-hidden="true"
            >
              {attacker.number}
            </span>
            <span className="font-display font-bold text-base sm:text-lg tracking-wide leading-none">
              {shortCode(attacker.name)}
            </span>
          </div>

          {/* Center Score Box: Goals / 5 */}
          <div className="flex items-center justify-center bg-white px-3 sm:px-3.5 py-1.5 text-[#0F172A] font-display font-extrabold text-lg sm:text-xl leading-none font-tabular">
            {hud.goals} - {hud.totalKicks}
          </div>

          {/* Keeper badge & code */}
          <div className="flex items-center gap-2 bg-[#14171A]/92 px-2.5 sm:px-3 py-1.5 text-white">
            <span className="font-display font-bold text-base sm:text-lg tracking-wide leading-none">
              {shortCode(keeper.name)}
            </span>
            <span
              className="w-4 h-4 rounded-full border border-white/40 shrink-0 flex items-center justify-center font-display font-extrabold text-[9px] leading-none"
              style={{ backgroundColor: keeper.kit.primary, color: keeper.kit.numberColor }}
              aria-hidden="true"
            >
              {keeper.number}
            </span>
          </div>
        </div>

        {/* Penalties strip with 5 dot pips directly beneath scoreboard */}
        <div
          className="mt-0.5 flex items-center gap-2.5 bg-[#0F1317]/88 px-3 py-1.5 rounded-b-md shadow-[0_6px_14px_rgba(0,0,0,0.4)] border-x border-b border-white/10"
          aria-label={`Penalty progress: ${hud.goals} scored out of ${hud.kicks.length} taken`}
        >
          <span className="font-display font-bold text-[11px] tracking-[0.14em] text-slate-200 uppercase">
            Penalties
          </span>
          <div className="flex items-center gap-1.5">
            {Array.from({ length: hud.totalKicks }).map((_, idx) => {
              const rec = hud.kicks[idx];
              const isCurrent = !rec && idx + 1 === hud.kickNumber;

              if (rec?.outcome === 'GOAL') {
                return (
                  <span
                    key={idx}
                    title={`Kick ${idx + 1}: Goal`}
                    className="w-3.5 h-3.5 rounded-full bg-[#22C55E] border border-[#86EFAC] flex items-center justify-center shadow-[0_0_8px_rgba(34,197,94,0.6)]"
                  >
                    <Check className="w-2.5 h-2.5 text-slate-950 stroke-[3.5]" />
                  </span>
                );
              }
              if (rec?.outcome === 'SAVED') {
                return (
                  <span
                    key={idx}
                    title={`Kick ${idx + 1}: Saved`}
                    className="w-3.5 h-3.5 rounded-full bg-[#EF4444] border border-[#FCA5A5] flex items-center justify-center"
                  >
                    <X className="w-2.5 h-2.5 text-white stroke-[3]" />
                  </span>
                );
              }
              if (rec?.outcome === 'POST' || rec?.outcome === 'MISSED') {
                return (
                  <span
                    key={idx}
                    title={`Kick ${idx + 1}: ${rec.label}`}
                    className="w-3.5 h-3.5 rounded-full bg-[#F59E0B] border border-[#FDE68A] flex items-center justify-center"
                  >
                    <Minus className="w-2.5 h-2.5 text-slate-950 stroke-[3.5]" />
                  </span>
                );
              }
              return (
                <span
                  key={idx}
                  className={`w-3.5 h-3.5 rounded-full border-2 ${
                    isCurrent
                      ? 'border-white bg-white/25'
                      : 'border-slate-500/80 bg-transparent'
                  }`}
                />
              );
            })}
          </div>
        </div>
      </div>

      {/* Top-Right Compact Utility Controls */}
      <div className="fixed top-3 right-3 sm:top-4 sm:right-5 z-20 flex items-center gap-2">
        <button
          type="button"
          onClick={onChangePlayers}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#11161C]/86 border border-white/20 text-white text-xs font-medium hover:bg-[#1A222B] transition-colors whitespace-nowrap shrink-0 backdrop-blur-sm"
          title="Change attacker or goalkeeper"
        >
          <Users className="w-3.5 h-3.5 text-amber-300" />
          <span className="hidden sm:inline">Players</span>
        </button>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute game sound' : 'Mute game sound'}
          className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-[#11161C]/86 border border-white/20 text-white hover:bg-[#1A222B] transition-colors backdrop-blur-sm"
        >
          {muted ? (
            <VolumeX className="w-4 h-4 text-slate-400" />
          ) : (
            <Volume2 className="w-4 h-4 text-amber-300" />
          )}
        </button>
      </div>

      {/* Minimal bottom swipe prompt (stays out of the way while dragging) */}
      {hud.step === 'SWIPE' && !hud.isSwiping && (
        <div className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 z-20 px-4 py-2 rounded-lg bg-[#0D1318]/80 border border-white/15 backdrop-blur-sm text-center max-w-[92vw]">
          <p className="text-xs sm:text-sm font-medium text-white whitespace-nowrap">
            Drag straight to shoot straight · Curve your swipe to bend the ball
          </p>
        </div>
      )}

      {/* Result Readout Overlay */}
      {lastOutcome && (
        <div
          onClick={() => engineRef.current?.advanceFromResult()}
          className="fixed top-[26%] left-1/2 animate-outcome cursor-pointer z-30 px-7 py-4 rounded-xl bg-[#0D1318]/90 border border-white/25 shadow-[0_18px_45px_rgba(0,0,0,0.55)] text-center min-w-[240px] backdrop-blur-sm"
          role="status"
          aria-live="polite"
        >
          <p
            className={`font-display font-extrabold text-5xl tracking-tight leading-none ${
              lastOutcome.outcome === 'GOAL'
                ? 'text-emerald-400'
                : lastOutcome.outcome === 'SAVED'
                ? 'text-rose-400'
                : 'text-amber-400'
            }`}
          >
            {lastOutcome.outcome === 'GOAL'
              ? 'GOAL'
              : lastOutcome.outcome === 'SAVED'
              ? 'SAVED'
              : lastOutcome.outcome === 'POST'
              ? 'POST'
              : 'MISSED'}
          </p>
          <p className="mt-1.5 text-sm font-medium text-slate-100">
            {lastOutcome.label}
          </p>
          <p className="mt-1 font-mono font-tabular text-xs text-slate-300">
            Kick {lastOutcome.kickNumber} of {hud.totalKicks} · {lastOutcome.speedKmh} km/h
          </p>
          <p className="mt-2 text-[11px] text-amber-300/90">
            {hud.kickNumber >= hud.totalKicks
              ? 'Tap or press Space for final score'
              : 'Tap or press Space for next kick'}
          </p>
        </div>
      )}
    </div>
  );
}
