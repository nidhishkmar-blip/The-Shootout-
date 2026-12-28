import { useCallback, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { ResultScreen } from './components/ResultScreen';
import { SelectScreen } from './components/SelectScreen';
import { ShootoutArena } from './components/ShootoutArena';
import { TitleScreen } from './components/TitleScreen';
import {
  ATTACKERS,
  GOALKEEPERS,
  TOTAL_KICKS,
  getAttackerById,
  getGoalkeeperById,
} from './game/roster';
import { sound } from './game/sound';
import { clearStats, loadStats, saveMatchResult } from './game/storage';
import { GamePhase, KickRecord, ShootoutStats } from './game/types';

// Generated twilight stadium hero asset
const HERO_IMAGE_SRC = '/src/assets/images/shootout_title_hero_1798437400773.jpg';

export default function App() {
  const [phase, setPhase] = useState<GamePhase>('TITLE');
  const [attackerId, setAttackerId] = useState<string>(ATTACKERS[0].id);
  const [keeperId, setKeeperId] = useState<string>(GOALKEEPERS[0].id);
  const [matchKey, setMatchKey] = useState<number>(0);
  const [lastKicks, setLastKicks] = useState<KickRecord[]>([]);
  const [stats, setStats] = useState<ShootoutStats>(() => loadStats());
  const [muted, setMuted] = useState<boolean>(false);

  const selectedAttacker = getAttackerById(attackerId);
  const selectedKeeper = getGoalkeeperById(keeperId);

  const handleToggleMute = () => {
    sound.unlock();
    const next = sound.toggleMute();
    setMuted(next);
  };

  const handleRandomize = () => {
    sound.unlock();
    sound.playClick();
    const randAtk = ATTACKERS[Math.floor(Math.random() * ATTACKERS.length)];
    const randGk = GOALKEEPERS[Math.floor(Math.random() * GOALKEEPERS.length)];
    setAttackerId(randAtk.id);
    setKeeperId(randGk.id);
  };

  const handleStartSelect = () => {
    sound.unlock();
    sound.playClick();
    setPhase('SELECT');
  };

  const handleQuickPlay = () => {
    sound.unlock();
    sound.playClick();
    const randAtk = ATTACKERS[Math.floor(Math.random() * ATTACKERS.length)];
    const randGk = GOALKEEPERS[Math.floor(Math.random() * GOALKEEPERS.length)];
    setAttackerId(randAtk.id);
    setKeeperId(randGk.id);
    setLastKicks([]);
    setMatchKey((k) => k + 1);
    setPhase('PLAYING');
  };

  const handleStartShootout = () => {
    sound.unlock();
    sound.playClick();
    setLastKicks([]);
    setMatchKey((k) => k + 1);
    setPhase('PLAYING');
  };

  const handleMatchComplete = useCallback(
    (kicks: KickRecord[]) => {
      const goals = kicks.filter((k) => k.outcome === 'GOAL').length;
      setLastKicks(kicks);
      const updated = saveMatchResult({
        id: `${Date.now()}`,
        playedAt: Date.now(),
        attackerId: selectedAttacker.id,
        attackerName: selectedAttacker.name,
        attackerNumber: selectedAttacker.number,
        keeperId: selectedKeeper.id,
        keeperName: selectedKeeper.name,
        goals,
        totalKicks: TOTAL_KICKS,
        kicks,
      });
      setStats(updated);
      setPhase('RESULT');
    },
    [selectedAttacker, selectedKeeper]
  );

  const handleClearHistory = () => {
    sound.unlock();
    sound.playClick();
    setStats(clearStats());
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0B1218] text-slate-100">
      {/* Clean 3-zone top bar shown outside active full-screen shootout */}
      {phase !== 'PLAYING' && (
        <header className="relative z-30 h-14 px-5 md:px-8 border-b border-white/10 bg-[#0B1218]/92 backdrop-blur-md flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => {
              sound.unlock();
              sound.playClick();
              setPhase('TITLE');
            }}
            className="font-display font-extrabold text-xl sm:text-2xl tracking-tight text-white hover:text-amber-300 transition-colors whitespace-nowrap shrink-0"
          >
            The Shootout
          </button>

          <nav className="hidden sm:flex items-center gap-6 text-sm font-medium text-slate-300">
            <button
              type="button"
              onClick={() => {
                sound.unlock();
                sound.playClick();
                setPhase('TITLE');
              }}
              className={`whitespace-nowrap shrink-0 hover:text-white transition-colors ${
                phase === 'TITLE' ? 'text-white underline underline-offset-8 decoration-amber-400' : ''
              }`}
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => {
                sound.unlock();
                sound.playClick();
                setPhase('SELECT');
              }}
              className={`whitespace-nowrap shrink-0 hover:text-white transition-colors ${
                phase === 'SELECT' ? 'text-white underline underline-offset-8 decoration-amber-400' : ''
              }`}
            >
              Players
            </button>
            <button
              type="button"
              onClick={handleStartShootout}
              className="whitespace-nowrap shrink-0 hover:text-white transition-colors"
            >
              Shootout
            </button>
          </nav>

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? 'Unmute game sound' : 'Mute game sound'}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md border border-white/15 bg-white/5 text-xs font-medium text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
          >
            {muted ? <VolumeX className="w-4 h-4 text-slate-400" /> : <Volume2 className="w-4 h-4 text-amber-300" />}
            <span className="hidden sm:inline">{muted ? 'Sound Off' : 'Sound On'}</span>
          </button>
        </header>
      )}

      {phase === 'TITLE' && (
        <TitleScreen
          heroImageSrc={HERO_IMAGE_SRC}
          stats={stats}
          onStartSelect={handleStartSelect}
          onQuickPlay={handleQuickPlay}
        />
      )}

      {phase === 'SELECT' && (
        <SelectScreen
          selectedAttackerId={attackerId}
          selectedKeeperId={keeperId}
          onSelectAttacker={(id) => {
            sound.unlock();
            sound.playClick();
            setAttackerId(id);
          }}
          onSelectKeeper={(id) => {
            sound.unlock();
            sound.playClick();
            setKeeperId(id);
          }}
          onRandomize={handleRandomize}
          onStartShootout={handleStartShootout}
        />
      )}

      {phase === 'PLAYING' && (
        <ShootoutArena
          key={matchKey}
          attacker={selectedAttacker}
          keeper={selectedKeeper}
          muted={muted}
          onToggleMute={handleToggleMute}
          onComplete={handleMatchComplete}
          onChangePlayers={() => {
            sound.unlock();
            sound.playClick();
            setPhase('SELECT');
          }}
        />
      )}

      {phase === 'RESULT' && (
        <ResultScreen
          attacker={selectedAttacker}
          keeper={selectedKeeper}
          kicks={lastKicks}
          stats={stats}
          onPlayAgain={handleStartShootout}
          onChangePlayers={() => {
            sound.unlock();
            sound.playClick();
            setPhase('SELECT');
          }}
          onClearHistory={handleClearHistory}
        />
      )}
    </div>
  );
}
