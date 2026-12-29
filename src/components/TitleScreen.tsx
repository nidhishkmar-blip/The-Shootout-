import { ArrowRight, Trophy, Users } from 'lucide-react';
import { ShootoutStats } from '../game/types';

interface TitleScreenProps {
  heroImageSrc: string;
  stats: ShootoutStats;
  isSignedIn: boolean;
  onOpenMultiplayer: () => void;
  onStartSelect: () => void;
  onOpenPlayers: () => void;
}

export function TitleScreen({
  heroImageSrc,
  stats,
  isSignedIn,
  onOpenMultiplayer,
  onStartSelect,
  onOpenPlayers,
}: TitleScreenProps) {
  const conversion =
    stats.totalKicks > 0 ? Math.round((stats.totalGoals / stats.totalKicks) * 100) : 0;

  return (
    <div className="relative flex-1 flex flex-col justify-between overflow-hidden bg-[#0B1218]">
      {/* Full-bleed twilight stadium hero photograph */}
      <div className="absolute inset-0">
        <img
          src={heroImageSrc}
          alt="Football resting on the penalty spot in front of the floodlit goal at dusk"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-center opacity-75"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#0B1218] via-[#0B1218]/60 to-[#0B1218]/45"
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-[#0B1218]/90 via-[#0B1218]/45 to-transparent"
          aria-hidden="true"
        />
      </div>

      {/* Main focal hero */}
      <main className="relative z-10 flex-1 flex items-center w-full max-w-6xl mx-auto px-6 md:px-10 py-14">
        <div className="max-w-xl animate-fade-up">
          <p className="text-sm font-medium text-amber-300/90 tracking-wide mb-3">
            36 UEFA Champions League Clubs · Online &amp; Offline
          </p>
          <h1 className="font-display font-extrabold text-6xl sm:text-7xl md:text-8xl tracking-tight leading-[0.95] text-white [text-wrap:balance]">
            The Shootout
          </h1>
          <p className="mt-5 text-base sm:text-lg text-slate-200/90 leading-relaxed max-w-lg">
            Challenge a friend online in real-time penalty duels or play offline in Quick Match.
            Pick any club from the UEFA Champions League league phase, choose your 5 penalty
            takers, and defend the goal yourself.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onStartSelect}
              className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-lg bg-amber-500 text-slate-950 font-semibold text-sm sm:text-base hover:bg-amber-400 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 shadow-[0_8px_24px_rgba(245,158,11,0.28)]"
            >
              Quick Match
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onOpenMultiplayer}
              className="inline-flex items-center gap-2 px-6 py-3.5 rounded-lg border border-white/25 bg-white/10 text-white font-medium text-sm sm:text-base hover:bg-white/18 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 backdrop-blur-sm"
            >
              <Users className="w-4 h-4" />
              Multiplayer
            </button>
            <button
              type="button"
              onClick={onOpenPlayers}
              className="inline-flex items-center gap-2 px-5 py-3.5 rounded-lg border border-white/20 bg-[#0B1218]/65 text-slate-100 font-medium text-sm sm:text-base hover:bg-white/12 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 backdrop-blur-sm"
            >
              All Players
            </button>
          </div>
        </div>
      </main>

      {/* Bottom quiet rule / personal record strip */}
      <footer className="relative z-10 w-full max-w-6xl mx-auto px-6 md:px-10 pb-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-white/12 pt-5 text-sm text-slate-300">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>Swipe straight or curved to shoot</span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span>Choose Left, Stay, or Right to save as the goalkeeper</span>
          </div>

          {isSignedIn && (
            <div className="flex items-center gap-4 font-mono font-tabular text-xs sm:text-sm text-slate-200 whitespace-nowrap">
              <span className="inline-flex items-center gap-1.5 text-amber-300">
                <Trophy className="w-3.5 h-3.5" />
                {stats.wins}W – {stats.losses}L
              </span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>{stats.totalSaves} saves</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>{conversion}% scored</span>
            </div>
          )}
        </div>
      </footer>
    </div>
  );
}
