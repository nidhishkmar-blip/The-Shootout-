import { useState } from 'react';
import { ArrowRight, Check, Shuffle } from 'lucide-react';
import { ATTACKERS, GOALKEEPERS } from '../game/roster';
import { Attacker, AttackerRole, Goalkeeper } from '../game/types';
import { KitJersey } from './KitJersey';

interface SelectScreenProps {
  selectedAttackerId: string;
  selectedKeeperId: string;
  onSelectAttacker: (id: string) => void;
  onSelectKeeper: (id: string) => void;
  onRandomize: () => void;
  onStartShootout: () => void;
}

function MiniStat({
  label,
  value,
  highlight = false,
}: {
  label: string;
  value: number;
  highlight?: boolean;
}) {
  const tone =
    value >= 90
      ? 'text-emerald-300'
      : value >= 82
      ? 'text-slate-100'
      : value >= 70
      ? 'text-slate-300'
      : 'text-slate-400';

  return (
    <div className="flex flex-col items-center">
      <span className="text-[9px] font-medium text-slate-400 tracking-wide">
        {label}
      </span>
      <span
        className={`font-mono font-tabular text-xs font-bold leading-tight ${
          highlight && value >= 88 ? 'text-amber-300' : tone
        }`}
      >
        {value}
      </span>
    </div>
  );
}

export function SelectScreen({
  selectedAttackerId,
  selectedKeeperId,
  onSelectAttacker,
  onSelectKeeper,
  onRandomize,
  onStartShootout,
}: SelectScreenProps) {
  const [roleFilter, setRoleFilter] = useState<'All' | AttackerRole>('All');

  const visibleAttackers: Attacker[] =
    roleFilter === 'All'
      ? ATTACKERS
      : ATTACKERS.filter((a) => a.role === roleFilter);

  const selectedAttacker: Attacker =
    ATTACKERS.find((a) => a.id === selectedAttackerId) ?? ATTACKERS[0];
  const selectedKeeper: Goalkeeper =
    GOALKEEPERS.find((g) => g.id === selectedKeeperId) ?? GOALKEEPERS[0];

  return (
    <div className="flex-1 flex flex-col bg-[#0B1218]">
      <div className="w-full max-w-7xl mx-auto px-5 md:px-8 py-6 md:py-8 flex-1 flex flex-col gap-8">
        {/* Heading row */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <p className="text-xs font-medium text-amber-300/90 mb-1">
              Matchup Setup · Best of 5 Penalties
            </p>
            <h1 className="font-display font-bold text-3xl sm:text-4xl tracking-tight text-white">
              Choose Your Attacker &amp; Goalkeeper
            </h1>
          </div>

          <button
            type="button"
            onClick={onRandomize}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-white/15 bg-white/5 text-slate-200 text-sm font-medium hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Shuffle className="w-4 h-4" />
            Random Matchup
          </button>
        </div>

        {/* Two-column roster grid: 10 Outfield Players | 5 Goalkeepers */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: 10 Outfield Players */}
          <section className="lg:col-span-8 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-bold text-2xl text-white">
                  1. Pick an Attacker
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  10 players available · Shot speed, curl &amp; precision follow each player&apos;s ratings
                </p>
              </div>

              {/* Interactive role filter segmented control */}
              <div
                className="flex items-center gap-1 p-1 rounded-lg bg-white/6 border border-white/10"
                role="tablist"
                aria-label="Filter attackers by position"
              >
                {(['All', 'Striker', 'Midfielder'] as const).map((tab) => {
                  const active = roleFilter === tab;
                  const count =
                    tab === 'All'
                      ? ATTACKERS.length
                      : ATTACKERS.filter((a) => a.role === tab).length;
                  return (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setRoleFilter(tab)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-300 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      {tab} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {visibleAttackers.map((player) => {
                const isSelected = player.id === selectedAttackerId;
                return (
                  <button
                    key={player.id}
                    type="button"
                    onClick={() => onSelectAttacker(player.id)}
                    aria-pressed={isSelected}
                    className={`group text-left p-4 rounded-xl border transition-all duration-150 flex items-center gap-3.5 ${
                      isSelected
                        ? 'bg-[#16232F] border-amber-400 shadow-[0_0_0_1px_rgba(245,158,11,0.5)]'
                        : 'bg-[#111B24] border-white/10 hover:border-white/25 hover:bg-[#14202B]'
                    }`}
                  >
                    <KitJersey kit={player.kit} number={player.number} size="md" />

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm text-white truncate">
                              {player.name}
                            </span>
                            {isSelected && (
                              <span
                                className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-amber-400 text-slate-950 shrink-0"
                                aria-label="Selected"
                              >
                                <Check className="w-3 h-3 stroke-[3]" />
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5 truncate">
                            {player.club} · {player.position} · {player.foot} foot
                          </p>
                        </div>
                        <span className="font-display font-bold text-2xl leading-none text-amber-300 font-tabular shrink-0">
                          {player.ovr}
                        </span>
                      </div>

                      <div className="mt-2.5 pt-2 border-t border-white/8 grid grid-cols-6 gap-1">
                        <MiniStat label="PAC" value={player.stats.pac} />
                        <MiniStat label="SHO" value={player.stats.sho} highlight />
                        <MiniStat label="PAS" value={player.stats.pas} highlight />
                        <MiniStat label="DRI" value={player.stats.dri} />
                        <MiniStat label="DEF" value={player.stats.def} />
                        <MiniStat label="PHY" value={player.stats.phy} />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Right: 5 Goalkeepers */}
          <section className="lg:col-span-4 flex flex-col gap-4">
            <div className="pb-1">
              <h2 className="font-display font-bold text-2xl text-white">
                2. Pick a Goalkeeper
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                5 keepers · Dive reach, reflexes &amp; reading follow their stats
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3">
              {GOALKEEPERS.map((keeper) => {
                const isSelected = keeper.id === selectedKeeperId;
                return (
                  <button
                    key={keeper.id}
                    type="button"
                    onClick={() => onSelectKeeper(keeper.id)}
                    aria-pressed={isSelected}
                    className={`group text-left p-3.5 rounded-xl border transition-all duration-150 flex items-center gap-3.5 ${
                      isSelected
                        ? 'bg-[#16232F] border-emerald-400 shadow-[0_0_0_1px_rgba(16,185,129,0.5)]'
                        : 'bg-[#111B24] border-white/10 hover:border-white/25 hover:bg-[#14202B]'
                    }`}
                  >
                    <KitJersey kit={keeper.kit} number={keeper.number} isKeeper size="md" />

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm text-white truncate">
                              {keeper.name}
                            </span>
                            {isSelected && (
                              <span
                                className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-emerald-400 text-slate-950 shrink-0"
                                aria-label="Selected"
                              >
                                <Check className="w-3 h-3 stroke-[3]" />
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5 truncate">
                            {keeper.club} · GK
                          </p>
                        </div>
                        <span className="font-display font-bold text-2xl leading-none text-emerald-300 font-tabular shrink-0">
                          {keeper.ovr}
                        </span>
                      </div>

                      <div className="mt-2 pt-2 border-t border-white/8 grid grid-cols-6 gap-1">
                        <MiniStat label="DIV" value={keeper.stats.diving} highlight />
                        <MiniStat label="HAN" value={keeper.stats.handling} />
                        <MiniStat label="KIC" value={keeper.stats.kicking} />
                        <MiniStat label="REF" value={keeper.stats.reflexes} highlight />
                        <MiniStat label="SPD" value={keeper.stats.speed} />
                        <MiniStat label="POS" value={keeper.stats.positioning} highlight />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      {/* Clean sticky matchup launch bar */}
      <div className="sticky bottom-0 z-20 border-t border-white/12 bg-[#0D161E]/95 backdrop-blur-md">
        <div className="w-full max-w-7xl mx-auto px-5 md:px-8 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 md:gap-5 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <KitJersey kit={selectedAttacker.kit} number={selectedAttacker.number} size="sm" />
              <div className="min-w-0">
                <p className="font-semibold text-sm text-white truncate">
                  {selectedAttacker.name}
                </p>
                <p className="text-xs text-slate-400 truncate">
                  {selectedAttacker.club} · {selectedAttacker.ovr} OVR
                </p>
              </div>
            </div>

            <span className="font-display font-bold text-lg text-slate-500 shrink-0">
              vs
            </span>

            <div className="flex items-center gap-2.5 min-w-0">
              <KitJersey
                kit={selectedKeeper.kit}
                number={selectedKeeper.number}
                isKeeper
                size="sm"
              />
              <div className="min-w-0">
                <p className="font-semibold text-sm text-white truncate">
                  {selectedKeeper.name}
                </p>
                <p className="text-xs text-slate-400 truncate">
                  {selectedKeeper.club} · {selectedKeeper.ovr} OVR
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onStartShootout}
            className="inline-flex items-center justify-center gap-2 px-7 py-3 rounded-lg bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 shadow-[0_6px_20px_rgba(245,158,11,0.25)]"
          >
            Start Shootout
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
