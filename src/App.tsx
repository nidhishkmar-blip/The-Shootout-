import { useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { LogIn, LogOut, Volume2, VolumeX } from 'lucide-react';
import { AuthModal } from './components/AuthModal';
import { MultiplayerLobby } from './components/MultiplayerLobby';
import { PlayersScreen } from './components/PlayersScreen';
import { ResultScreen } from './components/ResultScreen';
import { SelectScreen } from './components/SelectScreen';
import { ShootoutArena } from './components/ShootoutArena';
import { TitleScreen } from './components/TitleScreen';
import {
  EMPTY_CLOUD_STATS,
  clearCloudStats,
  loadUserCloudStats,
  saveCloudMatchResult,
  signOutAccount,
  subscribeToAuth,
} from './firebase';
import {
  MpClient,
  MpConnectionStatus,
  loadMpPlayerName,
  saveMpPlayerName,
} from './game/mpClient';
import { sound } from './game/sound';
import { TEAMS, getTeamById, resolveTeamWithTakers } from './game/teams';
import { GamePhase, MatchSummary, MpRoomState, MpSeat, ShootoutStats } from './game/types';

// Generated twilight stadium hero asset
const HERO_IMAGE_SRC = '/src/assets/images/shootout_title_hero_1798437400773.jpg';

function defaultTakerIds(teamId: string): string[] {
  return getTeamById(teamId).attackers.map((a) => a.id);
}

function getInitialRoomCodeFromUrl(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = (params.get('room') || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return code.length === 6 ? code : '';
  } catch {
    return '';
  }
}

export default function App() {
  const initialRoomCode = getInitialRoomCodeFromUrl();
  const [phase, setPhase] = useState<GamePhase>(initialRoomCode ? 'MULTIPLAYER_LOBBY' : 'TITLE');
  const [userTeamId, setUserTeamId] = useState<string>('rma');
  const [oppTeamId, setOppTeamId] = useState<string>('mci');
  const [userTakerIds, setUserTakerIds] = useState<string[]>(() => defaultTakerIds('rma'));
  const [matchKey, setMatchKey] = useState<number>(0);
  const [lastSummary, setLastSummary] = useState<MatchSummary | null>(null);
  const [stats, setStats] = useState<ShootoutStats>(EMPTY_CLOUD_STATS);
  const [muted, setMuted] = useState<boolean>(false);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);

  // Real-time multiplayer state
  const mpClientRef = useRef<MpClient | null>(null);
  const prevRoomStatusRef = useRef<MpRoomState['status'] | null>(null);
  const [mpConnected, setMpConnected] = useState<MpConnectionStatus>('DISCONNECTED');
  const [mpRoomState, setMpRoomState] = useState<MpRoomState | null>(null);
  const [mpPlayerName, setMpPlayerName] = useState<string>(() => loadMpPlayerName() || 'Player');
  const [mpError, setMpError] = useState<string | null>(null);
  const [isMpMatch, setIsMpMatch] = useState<boolean>(false);

  if (!mpClientRef.current) {
    mpClientRef.current = new MpClient();
  }

  useEffect(() => {
    const client = mpClientRef.current!;
    const unsubscribe = client.subscribe((ev) => {
      if (ev.type === 'connection') {
        setMpConnected(ev.status);
      } else if (ev.type === 'mp:error') {
        setMpError(ev.message);
      } else if (ev.type === 'room:state') {
        const prev = prevRoomStatusRef.current;
        prevRoomStatusRef.current = ev.state.status;
        setMpRoomState(ev.state);
        setMpError(null);

        if (ev.state.status === 'PLAYING' && prev !== 'PLAYING') {
          setIsMpMatch(true);
          setLastSummary(null);
          setMatchKey((k) => k + 1);
          setPhase('PLAYING');
        }
      }
    });

    if (initialRoomCode) {
      client.connect();
    }

    return () => {
      unsubscribe();
    };
  }, [initialRoomCode]);

  useEffect(() => {
    const unsubscribe = subscribeToAuth((user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        setAuthModalOpen(false);
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!firebaseUser) {
      setStats(EMPTY_CLOUD_STATS);
      return;
    }

    let cancelled = false;
    loadUserCloudStats(firebaseUser.uid)
      .then((cloudStats) => {
        if (!cancelled) {
          setStats(cloudStats);
        }
      })
      .catch((err) => {
        console.error('Failed to load user stats:', err);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser?.uid]);

  const baseUserTeam = getTeamById(userTeamId);
  const offlineUserTeam = resolveTeamWithTakers(baseUserTeam, userTakerIds);
  const offlineOppTeam = getTeamById(oppTeamId);

  // Resolve active match teams (either multiplayer room seats or offline selection)
  const yourSeat: MpSeat = mpRoomState?.yourSeat ?? 'P1';
  const oppSeat: MpSeat = yourSeat === 'P1' ? 'P2' : 'P1';
  const mpMe = mpRoomState ? mpRoomState.players[yourSeat] : null;
  const mpOpp = mpRoomState ? mpRoomState.players[oppSeat] : null;

  const activeUserTeam =
    isMpMatch && mpMe
      ? resolveTeamWithTakers(getTeamById(mpMe.teamId), mpMe.takerIds)
      : offlineUserTeam;
  const activeOppTeam =
    isMpMatch && mpOpp
      ? resolveTeamWithTakers(getTeamById(mpOpp.teamId), mpOpp.takerIds)
      : offlineOppTeam;

  const handleToggleMute = () => {
    sound.unlock();
    const next = sound.toggleMute();
    setMuted(next);
  };

  const selectUserTeam = (id: string) => {
    sound.unlock();
    sound.playClick();
    setUserTeamId(id);
    setUserTakerIds(defaultTakerIds(id));
  };

  const handleToggleUserTaker = (playerId: string) => {
    sound.unlock();
    sound.playClick();
    setUserTakerIds((prev) => {
      if (prev.includes(playerId)) {
        return prev.filter((id) => id !== playerId);
      }
      if (prev.length >= 5) return prev;
      return [...prev, playerId];
    });
  };

  const handleResetUserTakers = () => {
    sound.unlock();
    sound.playClick();
    setUserTakerIds(defaultTakerIds(userTeamId));
  };

  const handleClearUserTakers = () => {
    sound.unlock();
    sound.playClick();
    setUserTakerIds([]);
  };

  const pickRandomPair = () => {
    const firstIdx = Math.floor(Math.random() * TEAMS.length);
    let secondIdx = Math.floor(Math.random() * TEAMS.length);
    while (secondIdx === firstIdx && TEAMS.length > 1) {
      secondIdx = Math.floor(Math.random() * TEAMS.length);
    }
    return [TEAMS[firstIdx].id, TEAMS[secondIdx].id] as const;
  };

  const handleRandomize = () => {
    sound.unlock();
    sound.playClick();
    const [uId, oId] = pickRandomPair();
    setUserTeamId(uId);
    setUserTakerIds(defaultTakerIds(uId));
    setOppTeamId(oId);
  };

  const handleOpenMultiplayer = () => {
    sound.unlock();
    sound.playClick();
    setMpError(null);
    mpClientRef.current?.connect();
    setPhase('MULTIPLAYER_LOBBY');
  };

  const handleStartSelect = () => {
    sound.unlock();
    sound.playClick();
    setIsMpMatch(false);
    setPhase('SELECT');
  };

  const handleOpenPlayers = () => {
    sound.unlock();
    sound.playClick();
    setPhase('PLAYERS');
  };

  const handleStartShootout = () => {
    sound.unlock();
    sound.playClick();
    setIsMpMatch(false);
    if (userTakerIds.length !== 5) {
      setUserTakerIds(defaultTakerIds(userTeamId));
    }
    setLastSummary(null);
    setMatchKey((k) => k + 1);
    setPhase('PLAYING');
  };

  const handleMatchComplete = useCallback(
    (summary: MatchSummary) => {
      setLastSummary(summary);
      setPhase('RESULT');
      const uid = firebaseUser?.uid;
      if (!uid) return;
      saveCloudMatchResult(uid, summary)
        .then((updated) => {
          setStats(updated);
        })
        .catch((err) => {
          console.error('Failed to save match result:', err);
        });
    },
    [firebaseUser?.uid],
  );

  const handleClearHistory = () => {
    sound.unlock();
    sound.playClick();
    const uid = firebaseUser?.uid;
    if (!uid) return;
    clearCloudStats(uid)
      .then((cleared) => {
        setStats(cleared);
      })
      .catch((err) => {
        console.error('Failed to clear history:', err);
      });
  };

  const handleLeaveMpRoom = () => {
    sound.unlock();
    sound.playClick();
    mpClientRef.current?.leaveRoom();
    prevRoomStatusRef.current = null;
    setMpRoomState(null);
    setIsMpMatch(false);
    setMpError(null);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('room')) {
        url.searchParams.delete('room');
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // ignore history errors
    }
    setPhase('MULTIPLAYER_LOBBY');
  };

  const mpRematchLabel = mpMe?.wantsRematch
    ? 'Waiting for opponent...'
    : mpOpp?.wantsRematch
    ? 'Accept Rematch'
    : 'Rematch';

  return (
    <div className="min-h-screen flex flex-col bg-[#0B1218] text-slate-100">
      {/* Clean 3-zone top bar shown outside active full-screen shootout */}
      {phase !== 'PLAYING' && (
        <header className="relative z-30 py-2.5 md:py-0 md:h-14 px-4 sm:px-5 md:px-8 border-b border-white/10 bg-[#0B1218]/92 backdrop-blur-md flex flex-wrap md:flex-nowrap items-center justify-between gap-x-6 gap-y-2">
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

          <nav className="order-3 md:order-none w-full md:w-auto pt-2 md:pt-0 border-t border-white/8 md:border-t-0 flex items-center justify-between md:justify-center gap-3 sm:gap-6 text-xs sm:text-sm font-medium text-slate-300">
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
              onClick={handleStartSelect}
              className={`whitespace-nowrap shrink-0 hover:text-white transition-colors ${
                phase === 'SELECT' ? 'text-white underline underline-offset-8 decoration-amber-400' : ''
              }`}
            >
              Quick Match
            </button>
            <button
              type="button"
              onClick={handleOpenMultiplayer}
              className={`whitespace-nowrap shrink-0 hover:text-white transition-colors ${
                phase === 'MULTIPLAYER_LOBBY'
                  ? 'text-white underline underline-offset-8 decoration-amber-400'
                  : ''
              }`}
            >
              Multiplayer
            </button>
            <button
              type="button"
              onClick={handleOpenPlayers}
              className={`whitespace-nowrap shrink-0 hover:text-white transition-colors ${
                phase === 'PLAYERS' ? 'text-white underline underline-offset-8 decoration-amber-400' : ''
              }`}
            >
              Players
            </button>
          </nav>

          <div className="order-2 md:order-none flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={muted ? 'Unmute game sound' : 'Mute game sound'}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-md border border-white/15 bg-white/5 text-xs font-medium text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
            >
              {muted ? <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400" /> : <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-300" />}
              <span>{muted ? 'Sound Off' : 'Sound On'}</span>
            </button>

            {firebaseUser ? (
              <div className="inline-flex items-center gap-1.5">
                <span className="hidden lg:inline max-w-[130px] truncate text-xs text-slate-300 px-1.5">
                  {firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Signed In'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    sound.unlock();
                    sound.playClick();
                    void signOutAccount();
                  }}
                  aria-label="Sign out"
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md border border-white/15 bg-white/5 text-xs font-medium text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5 text-slate-300" />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  sound.unlock();
                  sound.playClick();
                  setAuthModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md border border-amber-400/40 bg-amber-500/15 text-xs font-medium text-amber-200 hover:bg-amber-500/25 transition-colors whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5 text-amber-300" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </header>
      )}

      {phase === 'TITLE' && (
        <TitleScreen
          heroImageSrc={HERO_IMAGE_SRC}
          stats={stats}
          isSignedIn={Boolean(firebaseUser)}
          onOpenMultiplayer={handleOpenMultiplayer}
          onStartSelect={handleStartSelect}
          onOpenPlayers={handleOpenPlayers}
        />
      )}

      {phase === 'MULTIPLAYER_LOBBY' && (
        <MultiplayerLobby
          connectionStatus={mpConnected}
          roomState={mpRoomState}
          playerName={mpPlayerName}
          initialRoomCode={initialRoomCode}
          errorMessage={mpError}
          onDismissError={() => setMpError(null)}
          onChangeName={(name) => {
            setMpPlayerName(name);
            saveMpPlayerName(name);
          }}
          onCreateRoom={(teamId, takerIds) => {
            sound.unlock();
            sound.playClick();
            setMpError(null);
            mpClientRef.current?.createRoom(mpPlayerName || 'Player 1', teamId, takerIds);
          }}
          onJoinRoom={(code, teamId, takerIds) => {
            sound.unlock();
            sound.playClick();
            setMpError(null);
            mpClientRef.current?.joinRoom(code, mpPlayerName || 'Player 2', teamId, takerIds);
          }}
          onUpdateSelection={(teamId, takerIds, ready) => {
            sound.unlock();
            sound.playClick();
            mpClientRef.current?.updateSelection(mpPlayerName || 'Player', teamId, takerIds, ready);
          }}
          onLeaveRoom={handleLeaveMpRoom}
          onGoOfflineQuickMatch={handleStartSelect}
        />
      )}

      {phase === 'SELECT' && (
        <SelectScreen
          userTeamId={userTeamId}
          oppTeamId={oppTeamId}
          userTakerIds={userTakerIds}
          onSelectUserTeam={selectUserTeam}
          onSelectOppTeam={(id) => {
            sound.unlock();
            sound.playClick();
            setOppTeamId(id);
          }}
          onToggleUserTaker={handleToggleUserTaker}
          onResetUserTakers={handleResetUserTakers}
          onClearUserTakers={handleClearUserTakers}
          onRandomize={handleRandomize}
          onStartShootout={handleStartShootout}
          onOpenPlayers={handleOpenPlayers}
        />
      )}

      {phase === 'PLAYERS' && (
        <PlayersScreen onGoToTeams={handleStartSelect} />
      )}

      {phase === 'PLAYING' && (
        <ShootoutArena
          key={matchKey}
          userTeam={activeUserTeam}
          oppTeam={activeOppTeam}
          muted={muted}
          onToggleMute={handleToggleMute}
          onComplete={handleMatchComplete}
          onChangeTeams={() => {
            if (isMpMatch) {
              handleLeaveMpRoom();
            } else {
              sound.unlock();
              sound.playClick();
              setPhase('SELECT');
            }
          }}
          mp={
            isMpMatch && mpRoomState && mpClientRef.current && mpMe && mpOpp
              ? {
                  client: mpClientRef.current,
                  roomState: mpRoomState,
                  yourSeat,
                  yourName: mpMe.name,
                  oppName: mpOpp.name,
                  oppConnected: mpOpp.connected,
                }
              : undefined
          }
        />
      )}

      {phase === 'RESULT' && lastSummary && (
        <ResultScreen
          userTeam={activeUserTeam}
          oppTeam={activeOppTeam}
          summary={lastSummary}
          stats={stats}
          isSignedIn={Boolean(firebaseUser)}
          onPlayAgain={() => {
            if (isMpMatch && mpClientRef.current) {
              sound.unlock();
              sound.playClick();
              mpClientRef.current.requestRematch();
            } else {
              handleStartShootout();
            }
          }}
          onChangeTeams={() => {
            if (isMpMatch) {
              handleLeaveMpRoom();
            } else {
              sound.unlock();
              sound.playClick();
              setPhase('SELECT');
            }
          }}
          onClearHistory={handleClearHistory}
          rematchLabel={isMpMatch ? mpRematchLabel : 'Rematch'}
          rematchDisabled={Boolean(isMpMatch && mpMe?.wantsRematch)}
          changeTeamsLabel={isMpMatch ? 'Leave Room' : 'Change Teams'}
          oppLabel={isMpMatch && mpOpp ? mpOpp.name : 'Opponent'}
        />
      )}

      <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
    </div>
  );
}
