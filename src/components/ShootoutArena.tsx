import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Minus,
  Shield,
  Target,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ShootoutEngine } from '../game/engine';
import { TOTAL_KICKS } from '../game/roster';
import { MpClient, MpServerEvent } from '../game/mpClient';
import { getTeamById, squadPlayerToAttacker } from '../game/teams';
import {
  KeeperChoice,
  KickRecord,
  LiveHudSnapshot,
  MatchSummary,
  MpKickRecordWire,
  MpRoomState,
  MpSeat,
  Team,
  TurnSide,
} from '../game/types';
import { TeamCrest } from './TeamCrest';

export interface ShootoutMpConfig {
  client: MpClient;
  roomState: MpRoomState;
  yourSeat: MpSeat;
  yourName: string;
  oppName: string;
  oppConnected: boolean;
}

interface ShootoutArenaProps {
  userTeam: Team;
  oppTeam: Team;
  muted: boolean;
  onToggleMute: () => void;
  onComplete: (summary: MatchSummary) => void;
  onChangeTeams: () => void;
  mp?: ShootoutMpConfig;
}

function PenaltyDots({
  kicks,
  totalRounds,
  active,
  currentRound,
}: {
  kicks: KickRecord[];
  totalRounds: number;
  active: boolean;
  currentRound: number;
}) {
  const count = Math.max(totalRounds, kicks.length);
  return (
    <div className="flex items-center gap-1">
      {Array.from({ length: count }).map((_, idx) => {
        const rec = kicks[idx];
        const isCurrent = !rec && active && idx + 1 === currentRound;

        if (rec?.outcome === 'GOAL') {
          return (
            <span
              key={idx}
              title={`Round ${idx + 1}: Goal (${rec.attackerName})`}
              className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#22C55E] border border-[#86EFAC] flex items-center justify-center shadow-[0_0_6px_rgba(34,197,94,0.55)]"
            >
              <Check className="w-1.5 h-1.5 sm:w-2 sm:h-2 text-slate-950 stroke-[4]" />
            </span>
          );
        }
        if (rec?.outcome === 'SAVED') {
          return (
            <span
              key={idx}
              title={`Round ${idx + 1}: Saved (${rec.keeperName})`}
              className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#EF4444] border border-[#FCA5A5] flex items-center justify-center"
            >
              <X className="w-1.5 h-1.5 sm:w-2 sm:h-2 text-white stroke-[3.5]" />
            </span>
          );
        }
        if (rec?.outcome === 'POST' || rec?.outcome === 'MISSED') {
          return (
            <span
              key={idx}
              title={`Round ${idx + 1}: ${rec.label}`}
              className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#F59E0B] border border-[#FDE68A] flex items-center justify-center"
            >
              <Minus className="w-1.5 h-1.5 sm:w-2 sm:h-2 text-slate-950 stroke-[4]" />
            </span>
          );
        }
        return (
          <span
            key={idx}
            className={`w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full border ${
              isCurrent ? 'border-white bg-white/30' : 'border-slate-500/80 bg-transparent'
            }`}
          />
        );
      })}
    </div>
  );
}

export function ShootoutArena({
  userTeam,
  oppTeam,
  muted,
  onToggleMute,
  onComplete,
  onChangeTeams,
  mp,
}: ShootoutArenaProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<ShootoutEngine | null>(null);
  const firstShooter: TurnSide = mp?.roomState.turn
    ? mp.roomState.turn.firstShooter === mp.yourSeat
      ? 'USER'
      : 'OPP'
    : oppTeam.ovr > userTeam.ovr
    ? 'OPP'
    : 'USER';

  const [hud, setHud] = useState<LiveHudSnapshot>({
    turnNumber: 1,
    roundNumber: 1,
    totalRounds: TOTAL_KICKS,
    isSuddenDeath: false,
    activeSide: firstShooter,
    firstShooter,
    userGoals: 0,
    oppGoals: 0,
    userKicks: [],
    oppKicks: [],
    currentAttacker: firstShooter === 'USER' ? userTeam.attackers[0] : oppTeam.attackers[0],
    currentKeeper: firstShooter === 'USER' ? oppTeam.goalkeeper : userTeam.goalkeeper,
    step: firstShooter === 'USER' ? 'SWIPE' : 'DEFEND_CHOICE',
    lastKick: null,
    isSwiping: false,
    lastSwipeHint: null,
    defendChoice: 0,
    defendCountdown: 1,
    userLockedChoice: false,
    mpWaitingLabel: null,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const mapWireKick = (k: MpKickRecordWire, yourSeat: MpSeat): KickRecord => {
      const side: TurnSide = k.seat === yourSeat ? 'USER' : 'OPP';
      return {
        kickNumber: k.kickNumber,
        roundNumber: k.roundNumber,
        side,
        teamName: k.teamName,
        teamCode: k.teamCode,
        attackerName: k.attackerName,
        attackerNumber: k.attackerNumber,
        keeperName: k.keeperName,
        outcome: k.outcome,
        label: k.label,
        speedKmh: k.speedKmh,
        powerPct: k.powerPct,
        curveAmount: k.curveAmount,
        targetX: k.targetX,
        targetY: k.targetY,
        keeperDiveDir: k.keeperDiveDir,
        userSaved: side === 'OPP' && k.outcome === 'SAVED',
      };
    };

    const resolvePlayerById = (teamId: string, playerId: string) => {
      const t = getTeamById(teamId);
      const found = t.squad.find((p) => p.id === playerId) ?? t.squad[0];
      return squadPlayerToAttacker(found, t);
    };

    const engine = new ShootoutEngine(canvas, userTeam, oppTeam, {
      onHudUpdate: (snapshot) => {
        setHud(snapshot);
      },
      onMatchComplete: (summary) => {
        onComplete(summary);
      },
      multiplayer: mp
        ? {
            onSubmitShot: (turnNumber, swipe) => mp.client.submitShot(turnNumber, swipe),
            onKeeperChoice: (turnNumber, choice, locked) =>
              mp.client.sendKeeperChoice(turnNumber, choice, locked),
            onReadyNext: (turnNumber) => mp.client.sendReadyNext(turnNumber),
          }
        : undefined,
    });
    engineRef.current = engine;

    let unsubscribe: (() => void) | null = null;
    if (mp) {
      const pushTurnToEngine = (
        turn: NonNullable<MpRoomState['turn']>,
        scores: { P1: number; P2: number },
        saves: { P1: number; P2: number },
        kicksWire: MpKickRecordWire[]
      ) => {
        const oppSeat: MpSeat = mp.yourSeat === 'P1' ? 'P2' : 'P1';
        const allKicks = kicksWire.map((k) => mapWireKick(k, mp.yourSeat));
        const shooterTeam = getTeamById(turn.shooterTeamId);
        const keeperTeam = getTeamById(turn.keeperTeamId);
        const attacker = resolvePlayerById(shooterTeam.id, turn.attackerId);
        const keeper = keeperTeam.goalkeeper;
        engine.startRemoteTurn({
          turnNumber: turn.turnNumber,
          roundNumber: turn.roundNumber,
          activeSide: turn.activeSeat === mp.yourSeat ? 'USER' : 'OPP',
          firstShooter: turn.firstShooter === mp.yourSeat ? 'USER' : 'OPP',
          attacker,
          keeper,
          userGoals: scores[mp.yourSeat],
          oppGoals: scores[oppSeat],
          userSaves: saves[mp.yourSeat],
          userKicks: allKicks.filter((k) => k.side === 'USER'),
          oppKicks: allKicks.filter((k) => k.side === 'OPP'),
          allKicks,
          shotSubmitted: turn.shotSubmitted,
          defenderLocked: turn.defenderLocked,
          defendDeadlineMs: turn.defendDeadlineMs,
        });
      };

      if (mp.roomState.turn) {
        pushTurnToEngine(
          mp.roomState.turn,
          mp.roomState.scores,
          mp.roomState.saves,
          mp.roomState.kicks
        );
      }

      let latestKicks: MpKickRecordWire[] = mp.roomState.kicks;

      unsubscribe = mp.client.subscribe((ev: MpServerEvent) => {
        if (ev.type === 'room:state') {
          latestKicks = ev.state.kicks;
        } else if (ev.type === 'mp:turnStart') {
          pushTurnToEngine(ev.turn, ev.scores, ev.saves, latestKicks);
        } else if (ev.type === 'mp:opponentStatus') {
          engine.updateRemoteWaiting({
            turnNumber: ev.turnNumber,
            shotSubmitted: ev.shotSubmitted,
            defenderLocked: ev.defenderLocked,
            defendDeadlineMs: ev.defendDeadlineMs,
          });
        } else if (ev.type === 'mp:shotResolved') {
          latestKicks = ev.kicks;
          const oppSeat: MpSeat = mp.yourSeat === 'P1' ? 'P2' : 'P1';
          const mapped = ev.kicks.map((k) => mapWireKick(k, mp.yourSeat));
          const record = mapWireKick(ev.kickRecord, mp.yourSeat);
          const summaryIfComplete: MatchSummary | null =
            ev.isComplete && ev.winner
              ? {
                  id: `mp_${ev.roomCode}_${Date.now()}`,
                  playedAt: Date.now(),
                  userTeamId: userTeam.id,
                  userTeamName: userTeam.name,
                  userTeamCode: userTeam.code,
                  oppTeamId: oppTeam.id,
                  oppTeamName: oppTeam.name,
                  oppTeamCode: oppTeam.code,
                  firstShooter,
                  userGoals: ev.scores[mp.yourSeat],
                  oppGoals: ev.scores[oppSeat],
                  userSaves: ev.saves[mp.yourSeat],
                  roundsPlayed: Math.max(
                    mapped.filter((k) => k.side === 'USER').length,
                    mapped.filter((k) => k.side === 'OPP').length
                  ),
                  winner:
                    ev.winner === 'DRAW'
                      ? 'DRAW'
                      : ev.winner === mp.yourSeat
                      ? 'USER'
                      : 'OPP',
                  kicks: mapped,
                }
              : null;
          engine.applyRemoteShotResult({
            turnNumber: ev.turnNumber,
            shotPlan: ev.shotPlan,
            kickRecord: record,
            userGoals: ev.scores[mp.yourSeat],
            oppGoals: ev.scores[oppSeat],
            userSaves: ev.saves[mp.yourSeat],
            allKicks: mapped,
            summaryIfComplete,
          });
        }
      });
    }

    return () => {
      unsubscribe?.();
      engine.destroy();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userTeam.id, oppTeam.id, onComplete, mp?.roomState.roomCode, mp?.yourSeat]);

  const isDefending = hud.activeSide === 'OPP';
  const showDefendControls = isDefending && (hud.step === 'DEFEND_CHOICE' || hud.step === 'RUNUP');
  const lastOutcome = hud.step === 'RESULT' ? hud.lastKick : null;

  const chooseDive = (choice: KeeperChoice) => {
    engineRef.current?.setDefendChoice(choice, hud.step === 'DEFEND_CHOICE');
  };

  return (
    <div className="fixed inset-0 w-full h-full bg-[#1A2E1A] select-none overflow-hidden">
      {/* Full-screen interactive daylight stadium canvas (exact same broadcast display!) */}
      <canvas
        ref={canvasRef}
        className={`w-full h-full block touch-none ${
          isDefending ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
        }`}
        aria-label={
          isDefending
            ? 'Goalkeeper defense turn. Click left, center, or right of goal or use arrow keys.'
            : 'Penalty shootout pitch. Drag or swipe upward to shoot straight or in a curve.'
        }
      />

      {/* Top-Left Broadcast Scoreboard Overlay */}
      <div className="pointer-events-none absolute top-2.5 left-2.5 sm:top-4 sm:left-5 z-20 flex flex-col items-start">
        <div className="flex items-stretch rounded-md overflow-hidden shadow-[0_6px_18px_rgba(0,0,0,0.45)] border border-white/15">
          {/* User Team */}
          <div className="flex items-center gap-1.5 sm:gap-2 bg-[#14171A]/92 px-2 sm:px-3 py-1 sm:py-1.5 text-white">
            <TeamCrest team={userTeam} size="xs" />
            <span className="font-display font-bold text-sm sm:text-lg tracking-wide leading-none">
              {userTeam.code}
            </span>
          </div>

          {/* Live Score */}
          <div className="flex items-center justify-center bg-white px-2.5 sm:px-3.5 py-1 sm:py-1.5 text-[#0F172A] font-display font-extrabold text-base sm:text-xl leading-none font-tabular">
            {hud.userGoals} - {hud.oppGoals}
          </div>

          {/* Opponent Team */}
          <div className="flex items-center gap-1.5 sm:gap-2 bg-[#14171A]/92 px-2 sm:px-3 py-1 sm:py-1.5 text-white">
            <span className="font-display font-bold text-sm sm:text-lg tracking-wide leading-none">
              {oppTeam.code}
            </span>
            <TeamCrest team={oppTeam} size="xs" />
          </div>
        </div>

        {/* Dual Penalty Pips Strip */}
        <div className="mt-0.5 flex flex-col gap-0.5 sm:gap-1 bg-[#0F1317]/88 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-b-md shadow-[0_6px_14px_rgba(0,0,0,0.4)] border-x border-b border-white/10 min-w-[160px] sm:min-w-[186px]">
          <div className="flex items-center justify-between gap-2 sm:gap-3">
            <span className="font-display font-bold text-[9px] sm:text-[10px] tracking-[0.12em] text-amber-300 uppercase w-7 sm:w-8">
              {userTeam.code}
            </span>
            <PenaltyDots
              kicks={hud.userKicks}
              totalRounds={hud.totalRounds}
              active={hud.activeSide === 'USER'}
              currentRound={hud.roundNumber}
            />
          </div>
          <div className="flex items-center justify-between gap-2 sm:gap-3">
            <span className="font-display font-bold text-[9px] sm:text-[10px] tracking-[0.12em] text-sky-300 uppercase w-7 sm:w-8">
              {oppTeam.code}
            </span>
            <PenaltyDots
              kicks={hud.oppKicks}
              totalRounds={hud.totalRounds}
              active={hud.activeSide === 'OPP'}
              currentRound={hud.roundNumber}
            />
          </div>
          {hud.isSuddenDeath && (
            <p className="text-[9px] sm:text-[10px] font-display font-bold tracking-[0.16em] text-amber-400 uppercase text-center pt-0.5 border-t border-white/10">
              Sudden Death · Round {hud.roundNumber} / 11
            </p>
          )}
        </div>

        {/* Active Role & Matchup Tag */}
        <div className="mt-1 sm:mt-1.5 flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded bg-[#0F1317]/82 border border-white/10 text-[10px] sm:text-[11px] font-medium text-white shadow-md">
          {isDefending ? (
            <Shield className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-sky-300 shrink-0" />
          ) : (
            <Target className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-amber-300 shrink-0" />
          )}
          <span className={isDefending ? 'text-sky-300 font-bold' : 'text-amber-300 font-bold'}>
            {isDefending ? 'SAVE' : 'SHOOT'}
          </span>
          <span className="text-slate-400">·</span>
          <span className="truncate max-w-[115px] sm:max-w-[140px]">{hud.currentAttacker.shortName}</span>
          <span className="text-slate-500">vs</span>
          <span className="truncate max-w-[100px] sm:max-w-[120px] text-slate-200">{hud.currentKeeper.shortName}</span>
        </div>
      </div>

      {/* Top-Right Compact Utility Controls */}
      <div className="absolute top-2.5 right-2.5 sm:top-4 sm:right-5 z-20 flex items-center gap-2">
        <button
          type="button"
          onClick={onChangeTeams}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#11161C]/86 border border-white/20 text-white text-xs font-medium hover:bg-[#1A222B] transition-colors whitespace-nowrap shrink-0 backdrop-blur-sm"
          title={mp ? 'Leave room' : 'Change teams'}
        >
          <Users className="w-3.5 h-3.5 text-amber-300" />
          <span className="hidden sm:inline">{mp ? 'Leave' : 'Teams'}</span>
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

      {/* Minimal Bottom Prompt when Attacking */}
      {hud.step === 'SWIPE' && !hud.isSwiping && (
        <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-20 px-4 py-2 rounded-lg bg-[#0D1318]/80 border border-white/15 backdrop-blur-sm text-center w-[calc(100vw-24px)] max-w-md sm:w-auto sm:max-w-[92vw]">
          <p className="text-xs sm:text-sm font-medium text-white leading-snug sm:whitespace-nowrap">
            {hud.mpWaitingLabel ?? 'Drag straight to shoot straight · Curve your swipe to bend the ball'}
          </p>
        </div>
      )}

      {/* Opponent Disconnected Notice (Multiplayer) */}
      {mp && !mp.oppConnected && (
        <div className="pointer-events-none absolute top-14 right-3 sm:right-5 z-30 px-3 py-1.5 rounded-md bg-rose-950/90 border border-rose-400/40 text-xs font-medium text-rose-200 backdrop-blur-sm">
          {mp.oppName} disconnected — waiting to reconnect...
        </div>
      )}

      {/* User Goalkeeper Controls (Trackpad slide + Left / Stay / Right buttons) during Defending Turns */}
      {showDefendControls && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1.5 max-w-[94vw]">
          <div className="flex items-center gap-2 p-1.5 rounded-xl bg-[#0D1318]/90 border border-white/20 backdrop-blur-sm shadow-[0_10px_30px_rgba(0,0,0,0.5)]">
            <button
              type="button"
              onClick={() => chooseDive(-1)}
              className={`inline-flex items-center gap-1.5 px-4 sm:px-5 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                hud.defendChoice === -1
                  ? 'bg-emerald-400 text-slate-950 shadow-[0_0_12px_rgba(52,211,153,0.45)]'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              <ArrowLeft className="w-4 h-4" />
              Left
            </button>

            <button
              type="button"
              onClick={() => chooseDive(0)}
              className={`inline-flex items-center gap-1.5 px-4 sm:px-5 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                hud.defendChoice === 0
                  ? 'bg-emerald-400 text-slate-950 shadow-[0_0_12px_rgba(52,211,153,0.45)]'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              <Shield className="w-4 h-4" />
              Stay
            </button>

            <button
              type="button"
              onClick={() => chooseDive(1)}
              className={`inline-flex items-center gap-1.5 px-4 sm:px-5 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                hud.defendChoice === 1
                  ? 'bg-emerald-400 text-slate-950 shadow-[0_0_12px_rgba(52,211,153,0.45)]'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              Right
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {hud.step === 'DEFEND_CHOICE' && (
            <div className="w-48 h-1 rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full bg-sky-400 transition-all duration-75"
                style={{ width: `${Math.round(hud.defendCountdown * 100)}%` }}
              />
            </div>
          )}

          <p className="pointer-events-none px-3 py-1 rounded-md bg-[#0D1318]/78 border border-white/10 text-[11px] font-medium text-slate-100 text-center max-w-[90vw] sm:whitespace-nowrap backdrop-blur-sm">
            {hud.mpWaitingLabel ?? 'Move left or right on your trackpad · leave still to stay center'}
          </p>
        </div>
      )}

      {/* Result Readout Overlay */}
      {lastOutcome && (
        <div
          onClick={() => engineRef.current?.advanceFromResult()}
          className="absolute top-[25%] left-1/2 animate-outcome cursor-pointer z-30 px-7 py-4 rounded-xl bg-[#0D1318]/92 border border-white/25 shadow-[0_18px_45px_rgba(0,0,0,0.55)] text-center min-w-[250px] backdrop-blur-sm"
          role="status"
          aria-live="polite"
        >
          <p className="text-[11px] font-semibold tracking-wide text-slate-300 mb-1">
            {lastOutcome.teamName} · {lastOutcome.attackerName}
          </p>
          <p
            className={`font-display font-extrabold text-5xl tracking-tight leading-none ${
              lastOutcome.userSaved
                ? 'text-sky-400'
                : lastOutcome.outcome === 'GOAL'
                ? lastOutcome.side === 'USER'
                  ? 'text-emerald-400'
                  : 'text-rose-400'
                : lastOutcome.outcome === 'SAVED'
                ? 'text-rose-400'
                : 'text-amber-400'
            }`}
          >
            {lastOutcome.userSaved
              ? 'SAVED!'
              : lastOutcome.outcome === 'GOAL'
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
            Round {lastOutcome.roundNumber} · {lastOutcome.speedKmh} km/h
          </p>
          <p className="mt-2 text-[11px] text-amber-300/90">
            Tap or press Space to continue
          </p>
        </div>
      )}

      {/* Championship Celebration Banner (non-blocking so fireworks & running players remain in full view) */}
      {hud.step === 'CELEBRATION' && hud.celebration && (
        <div
          onClick={() => engineRef.current?.advanceFromCelebration()}
          className="absolute bottom-4 sm:bottom-6 left-1/2 -translate-x-1/2 cursor-pointer z-30 w-[calc(100vw-24px)] max-w-md px-4 sm:px-5 py-3 rounded-xl bg-[#0D1318]/86 border border-amber-400/45 shadow-[0_14px_38px_rgba(0,0,0,0.6)] backdrop-blur-md flex items-center gap-3.5"
          role="status"
          aria-live="polite"
        >
          <TeamCrest
            team={hud.celebration.winningSide === 'USER' ? userTeam : oppTeam}
            size="sm"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-amber-300">
              <Trophy className="w-3.5 h-3.5 shrink-0" />
              <span>Shootout Champions</span>
            </div>
            <p className="font-display font-extrabold text-xl sm:text-2xl tracking-tight text-white leading-tight truncate">
              {hud.celebration.winningTeamName} Win!
            </p>
            <p className="text-xs font-medium text-emerald-300 truncate">
              {hud.celebration.reasonLabel}
            </p>
          </div>
          <span className="shrink-0 px-2.5 py-1 rounded-md bg-white/10 border border-white/15 text-[11px] font-medium text-slate-200 whitespace-nowrap">
            Summary →
          </span>
        </div>
      )}
    </div>
  );
}
