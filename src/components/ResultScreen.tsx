import { Check, Minus, RotateCcw, Trash2, Users, X } from 'lucide-react';
import { KickRecord, MatchSummary, ShootoutStats, Team } from '../game/types';
import { TeamCrest } from './TeamCrest';

interface ResultScreenProps {
  userTeam: Team;
  oppTeam: Team;
  summary: MatchSummary;
  stats: ShootoutStats;
  isSignedIn: boolean;
  onPlayAgain: () => void;
  onChangeTeams: () => void;
  onClearHistory: () => void;
  rematchLabel?: string;
  rematchDisabled?: boolean;
  changeTeamsLabel?: string;
  oppLabel?: string;
}

function getHeadline(summary: MatchSummary): string {
  if (summary.winner === 'USER') {
    return summary.roundsPlayed > 5 ? 'Sudden Death Victory!' : 'Shootout Winners!';
  }
  if (summary.winner === 'OPP') {
    return summary.roundsPlayed > 5 ? 'Heartbreak in Sudden Death' : 'Defeat on Penalties';
  }
  return 'Match Tied!';
}

function KickList({ title, team, kicks }: { title: string; team: Team; kicks: KickRecord[] }) {
  return (
    <section className="rounded-2xl bg-[#111B24] border border-white/10 overflow-hidden">
      <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <TeamCrest team={team} size="xs" />
          <h2 className="font-display font-bold text-lg text-white truncate">
            {title} · {team.shortName}
          </h2>
        </div>
        <span className="font-mono font-tabular text-xs text-slate-300">
          {kicks.filter((k) => k.outcome === 'GOAL').length} / {kicks.length}
        </span>
      </div>

      <div className="divide-y divide-white/8">
        {kicks.map((k) => {
          const isGoal = k.outcome === 'GOAL';
          const isSaved = k.outcome === 'SAVED';
          return (
            <div key={k.kickNumber} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="font-mono font-tabular text-[11px] text-slate-500 w-5 shrink-0">
                  #{k.roundNumber}
                </span>
                <span
                  className={`inline-flex items-center gap-1 font-semibold w-16 shrink-0 ${
                    isGoal ? 'text-emerald-400' : isSaved ? 'text-rose-400' : 'text-amber-400'
                  }`}
                >
                  {isGoal ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : isSaved ? (
                    <X className="w-3.5 h-3.5" />
                  ) : (
                    <Minus className="w-3.5 h-3.5" />
                  )}
                  {isGoal ? 'Goal' : isSaved ? 'Saved' : k.outcome === 'POST' ? 'Post' : 'Miss'}
                </span>
                <div className="min-w-0">
                  <p className="text-white font-medium truncate">{k.attackerName}</p>
                  <p className="text-[11px] text-slate-400 truncate">{k.label}</p>
                </div>
              </div>

              <span className="font-mono font-tabular text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                {k.speedKmh} km/h
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function ResultScreen({
  userTeam,
  oppTeam,
  summary,
  stats,
  isSignedIn,
  onPlayAgain,
  onChangeTeams,
  onClearHistory,
  rematchLabel = 'Rematch',
  rematchDisabled = false,
  changeTeamsLabel = 'Change Teams',
  oppLabel = 'Opponent',
}: ResultScreenProps) {
  const userKicks = summary.kicks.filter((k) => k.side === 'USER');
  const oppKicks = summary.kicks.filter((k) => k.side === 'OPP');
  const firstTeamName = summary.firstShooter === 'USER' ? userTeam.shortName : oppTeam.shortName;

  return (
    <div className="flex-1 bg-[#0B1218] py-8 md:py-10 px-4 sm:px-6 md:px-8">
      <div className="w-full max-w-5xl mx-auto flex flex-col gap-7 animate-fade-up">
        {/* Final Scoreboard Hero Card */}
        <section className="rounded-2xl bg-[#111B24] border border-white/12 p-6 sm:p-8 text-center">
          <p className="text-xs font-medium text-amber-300/90 mb-1.5">
            Full Time · {firstTeamName} kicked first · {summary.roundsPlayed} rounds
          </p>
          <h1
            className={`font-display font-extrabold text-4xl sm:text-5xl tracking-tight ${
              summary.winner === 'USER'
                ? 'text-emerald-300'
                : summary.winner === 'OPP'
                ? 'text-rose-300'
                : 'text-amber-300'
            }`}
          >
            {getHeadline(summary)}
          </h1>

          <div className="mt-6 flex items-center justify-center gap-6 sm:gap-12">
            <div className="flex flex-col items-center gap-2 min-w-0">
              <TeamCrest team={userTeam} size="lg" />
              <p className="font-semibold text-sm sm:text-base text-white truncate max-w-[150px]">
                {userTeam.name}
              </p>
              <p className="text-xs text-amber-300 font-mono font-tabular">
                {userTeam.ovr} OVR · You
              </p>
            </div>

            <div className="flex flex-col items-center">
              <div className="font-display font-extrabold text-6xl sm:text-7xl leading-none font-tabular text-white">
                {summary.userGoals}
                <span className="text-slate-500 mx-2">-</span>
                {summary.oppGoals}
              </div>
              <p className="mt-2 text-xs text-slate-300 font-medium">
                {summary.winner === 'DRAW'
                  ? `Tied after ${summary.roundsPlayed} rounds`
                  : `Penalties${summary.roundsPlayed > 5 ? ' (Sudden Death)' : ''}`}
              </p>
            </div>

            <div className="flex flex-col items-center gap-2 min-w-0">
              <TeamCrest team={oppTeam} size="lg" />
              <p className="font-semibold text-sm sm:text-base text-white truncate max-w-[150px]">
                {oppTeam.name}
              </p>
              <p className="text-xs text-sky-300 font-mono font-tabular">
                {oppTeam.ovr} OVR · {oppLabel}
              </p>
            </div>
          </div>

          <div className="mt-7 pt-5 border-t border-white/10 grid grid-cols-3 gap-4 max-w-md mx-auto text-center">
            <div>
              <p className="font-mono font-tabular text-lg font-bold text-emerald-400">
                {summary.userGoals}
              </p>
              <p className="text-xs text-slate-400">Your Goals</p>
            </div>
            <div>
              <p className="font-mono font-tabular text-lg font-bold text-sky-400">
                {summary.userSaves}
              </p>
              <p className="text-xs text-slate-400">Your Saves</p>
            </div>
            <div>
              <p className="font-mono font-tabular text-lg font-bold text-rose-400">
                {summary.oppGoals}
              </p>
              <p className="text-xs text-slate-400">Conceded</p>
            </div>
          </div>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={rematchDisabled}
              onClick={onPlayAgain}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-55 disabled:cursor-not-allowed active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
              {rematchLabel}
            </button>
            <button
              type="button"
              onClick={onChangeTeams}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg border border-white/20 bg-white/6 text-white font-medium text-sm hover:bg-white/12 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              <Users className="w-4 h-4" />
              {changeTeamsLabel}
            </button>
          </div>
        </section>

        {/* Dual Kick-by-Kick Breakdown */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <KickList title="Your Kicks" team={userTeam} kicks={userKicks} />
          <KickList title="Opponent Kicks" team={oppTeam} kicks={oppKicks} />
        </div>

        {/* Saved Shootout History */}
        {isSignedIn && stats.history.length > 0 && (
          <section className="rounded-2xl bg-[#111B24] border border-white/10 overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-bold text-xl text-white">
                  Recent Shootouts
                </h2>
                <p className="text-xs text-slate-400 font-mono font-tabular mt-0.5">
                  {stats.wins}W – {stats.losses}L · {stats.totalSaves} saves ·{' '}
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
                      {item.userTeamName}
                    </span>
                    <span className="text-slate-500 text-xs">vs</span>
                    <span className="text-slate-300 truncate">{item.oppTeamName}</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono font-tabular">
                    <span
                      className={`text-xs font-semibold ${
                        item.winner === 'USER'
                          ? 'text-emerald-400'
                          : item.winner === 'DRAW'
                          ? 'text-amber-300'
                          : 'text-rose-400'
                      }`}
                    >
                      {item.winner === 'USER' ? 'W' : item.winner === 'DRAW' ? 'T' : 'L'}
                    </span>
                    <span className="font-semibold text-amber-300">
                      {item.userGoals} - {item.oppGoals}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
