import { Check, Minus, RotateCcw, Trash2, Users, X } from 'lucide-react';
import { Attacker, Goalkeeper, KickRecord, ShootoutStats } from '../game/types';
import { KitJersey } from './KitJersey';

interface ResultScreenProps {
  attacker: Attacker;
  keeper: Goalkeeper;
  kicks: KickRecord[];
  stats: ShootoutStats;
  onPlayAgain: () => void;
  onChangePlayers: () => void;
  onClearHistory: () => void;
}

function getHeadline(goals: number): string {
  switch (goals) {
    case 5:
      return 'Perfect Shootout';
    case 4:
      return 'Clinical Display';
    case 3:
      return 'Solid Finish';
    case 2:
      return 'Tough Contest';
    case 1:
      return 'Keeper on Top';
    default:
      return 'Complete Shutout';
  }
}

export function ResultScreen({
  attacker,
  keeper,
  kicks,
  stats,
  onPlayAgain,
  onChangePlayers,
  onClearHistory,
}: ResultScreenProps) {
  const goals = kicks.filter((k) => k.outcome === 'GOAL').length;
  const saved = kicks.filter((k) => k.outcome === 'SAVED').length;
  const missed = kicks.filter((k) => k.outcome === 'POST' || k.outcome === 'MISSED').length;
  const totalKicks = kicks.length || 5;
  const avgSpeed =
    kicks.length > 0
      ? Math.round(kicks.reduce((sum, k) => sum + k.speedKmh, 0) / kicks.length)
      : 0;

  return (
    <div className="flex-1 bg-[#0B1218] py-8 md:py-12 px-5 md:px-8">
      <div className="w-full max-w-4xl mx-auto flex flex-col gap-8 animate-fade-up">
        {/* Final Scoreboard Hero Card */}
        <section className="rounded-2xl bg-[#111B24] border border-white/12 p-6 sm:p-8 text-center">
          <p className="text-xs font-medium text-amber-300/90 mb-2">
            Full Time · Penalty Shootout Result
          </p>
          <h1 className="font-display font-extrabold text-4xl sm:text-5xl text-white tracking-tight">
            {getHeadline(goals)}
          </h1>

          {/* Score out of 5 */}
          <div className="mt-6 flex items-center justify-center gap-6 sm:gap-10">
            <div className="flex flex-col items-center gap-2 min-w-0">
              <KitJersey kit={attacker.kit} number={attacker.number} size="lg" />
              <p className="font-semibold text-sm sm:text-base text-white truncate max-w-[140px]">
                {attacker.name}
              </p>
              <p className="text-xs text-slate-400">
                {attacker.position} · #{attacker.number}
              </p>
            </div>

            <div className="flex flex-col items-center">
              <div className="font-display font-extrabold text-6xl sm:text-7xl leading-none font-tabular text-white">
                {goals}
                <span className="text-slate-500 text-4xl sm:text-5xl"> / {totalKicks}</span>
              </div>
              <p className="mt-2 text-xs text-slate-300 font-medium">Goals Scored</p>
            </div>

            <div className="flex flex-col items-center gap-2 min-w-0">
              <KitJersey kit={keeper.kit} number={keeper.number} isKeeper size="lg" />
              <p className="font-semibold text-sm sm:text-base text-white truncate max-w-[140px]">
                {keeper.name}
              </p>
              <p className="text-xs text-slate-400">Goalkeeper · #{keeper.number}</p>
            </div>
          </div>

          {/* Summary figures */}
          <div className="mt-7 pt-5 border-t border-white/10 grid grid-cols-3 gap-4 max-w-md mx-auto text-center">
            <div>
              <p className="font-mono font-tabular text-lg font-bold text-emerald-400">
                {goals}
              </p>
              <p className="text-xs text-slate-400">Scored</p>
            </div>
            <div>
              <p className="font-mono font-tabular text-lg font-bold text-rose-400">
                {saved}
              </p>
              <p className="text-xs text-slate-400">Saved</p>
            </div>
            <div>
              <p className="font-mono font-tabular text-lg font-bold text-amber-400">
                {missed}
              </p>
              <p className="text-xs text-slate-400">Post / Missed</p>
            </div>
          </div>

          {/* Primary actions */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onPlayAgain}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
              Play Again
            </button>
            <button
              type="button"
              onClick={onChangePlayers}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg border border-white/20 bg-white/6 text-white font-medium text-sm hover:bg-white/12 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              <Users className="w-4 h-4" />
              Change Players
            </button>
          </div>
        </section>

        {/* Kick-by-Kick Breakdown */}
        <section className="rounded-2xl bg-[#111B24] border border-white/10 overflow-hidden">
          <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
            <h2 className="font-display font-bold text-xl text-white">
              Kick Breakdown
            </h2>
            <span className="text-xs text-slate-400 font-mono font-tabular">
              Avg speed {avgSpeed} km/h
            </span>
          </div>

          <div className="divide-y divide-white/8">
            {kicks.map((k) => {
              const isGoal = k.outcome === 'GOAL';
              const isSaved = k.outcome === 'SAVED';
              return (
                <div
                  key={k.kickNumber}
                  className="px-5 py-3 flex items-center justify-between gap-4 text-sm"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono font-tabular text-xs text-slate-400 w-12 shrink-0">
                      Kick {k.kickNumber}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 font-semibold w-20 shrink-0 ${
                        isGoal
                          ? 'text-emerald-400'
                          : isSaved
                          ? 'text-rose-400'
                          : 'text-amber-400'
                      }`}
                    >
                      {isGoal ? (
                        <Check className="w-4 h-4" />
                      ) : isSaved ? (
                        <X className="w-4 h-4" />
                      ) : (
                        <Minus className="w-4 h-4" />
                      )}
                      {isGoal ? 'Goal' : isSaved ? 'Saved' : k.outcome === 'POST' ? 'Post' : 'Miss'}
                    </span>
                    <span className="text-slate-300 truncate">{k.label}</span>
                  </div>

                  <div className="font-mono font-tabular text-xs text-slate-400 whitespace-nowrap shrink-0">
                    {k.speedKmh} km/h · {k.powerPct}% power
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Saved Shootout History (localStorage) */}
        {stats.history.length > 0 && (
          <section className="rounded-2xl bg-[#111B24] border border-white/10 overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-bold text-xl text-white">
                  Recent Shootouts
                </h2>
                <p className="text-xs text-slate-400 font-mono font-tabular mt-0.5">
                  {stats.totalMatches} played · Best {stats.bestScore} / 5 ·{' '}
                  {stats.totalGoals} of {stats.totalKicks} scored
                </p>
              </div>
              <button
                type="button"
                onClick={onClearHistory}
                className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-rose-300 transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Reset History
              </button>
            </div>

            <div className="divide-y divide-white/8">
              {stats.history.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className="px-5 py-3 flex items-center justify-between gap-4 text-sm"
                >
                  <div className="flex items-center gap-2 min-w-0 truncate">
                    <span className="font-medium text-white truncate">
                      {item.attackerName}
                    </span>
                    <span className="text-slate-500 text-xs">vs</span>
                    <span className="text-slate-300 truncate">{item.keeperName}</span>
                  </div>
                  <span className="font-mono font-tabular font-semibold text-amber-300 whitespace-nowrap shrink-0">
                    {item.goals} / {item.totalKicks}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
