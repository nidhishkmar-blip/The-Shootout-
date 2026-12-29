import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  GOAL_H,
  GOAL_HALF_W,
  MAX_SHOOTOUT_KICKS,
  buildShootoutOrderIds,
  clamp,
  evaluateShootoutResult,
  resolveSwipeShotPlan,
} from './src/game/penaltyMath.ts';
import type {
  Attacker,
  AttackerPosition,
  AttackerStats,
  Goalkeeper,
  GoalkeeperStats,
  KeeperChoice,
  MpKickRecordWire,
  MpPlayerInfo,
  MpRoomState,
  MpRoomStatus,
  MpSeat,
  MpSwipePayload,
  MpTurnResolvedEvent,
  MpTurnSnapshot,
  PlayerAppearance,
  PreferredFoot,
  SquadGroup,
} from './src/game/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const TOTAL_KICKS = 5;
const MAX_ROOMS = 500;
const ROOM_IDLE_TTL_MS = 2 * 60 * 60 * 1000;
const DEFEND_REACTION_WINDOW_MS = 3500;
const RESULT_AUTO_ADVANCE_MS = 2600;
const MAX_WS_PAYLOAD_BYTES = 8192;
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface RawPlayer {
  id: string;
  name: string;
  shortName: string;
  number: number;
  group: SquadGroup;
  position: string;
  ovr: number;
  foot: PreferredFoot;
  cap: boolean;
  stats: AttackerStats | GoalkeeperStats;
  look: {
    skin: string;
    hair: string;
    style: PlayerAppearance['hairStyle'];
    hl?: string;
    beard: PlayerAppearance['beardStyle'];
    h: number;
    build: PlayerAppearance['build'];
    boot: string;
    bootAcc: string;
  };
}

interface RawTeam {
  id: string;
  name: string;
  shortName: string;
  code: string;
  kit: Attacker['kit'];
  gkKit: Goalkeeper['kit'];
  goalkeeperId: string;
  topAttackerIds: string[];
  squad: RawPlayer[];
}

function isGkStats(stats: AttackerStats | GoalkeeperStats): stats is GoalkeeperStats {
  return 'diving' in stats;
}

const uclPath = path.resolve(__dirname, 'src/game/uclData.json');
const rawTeams: RawTeam[] = JSON.parse(fs.readFileSync(uclPath, 'utf8'));
const teamMap = new Map<string, RawTeam>();
for (const team of rawTeams) {
  teamMap.set(team.id, team);
}

const dummyAppearance = (raw: RawPlayer): PlayerAppearance => ({
  heightM: raw.look.h,
  build: raw.look.build,
  hairStyle: raw.look.style,
  hairHighlight: raw.look.hl,
  beardStyle: raw.look.beard,
  bootPrimary: raw.look.boot,
  bootAccent: raw.look.bootAcc,
  captainArmband: raw.cap,
});

function rawPlayerToAttacker(raw: RawPlayer, team: RawTeam): Attacker {
  const isGk = raw.group === 'GK' || isGkStats(raw.stats);
  let stats: AttackerStats;
  if (isGk && isGkStats(raw.stats)) {
    const g = raw.stats;
    stats = {
      pac: clamp(g.speed, 20, 85),
      sho: Math.round(clamp(g.kicking * 0.62, 24, 66)),
      pas: clamp(g.kicking, 25, 92),
      dri: Math.round(clamp(g.handling * 0.56, 24, 58)),
      def: Math.round(clamp(g.positioning * 0.52, 22, 55)),
      phy: Math.round(clamp((g.diving + g.positioning) * 0.44, 48, 86)),
    };
  } else if (!isGkStats(raw.stats)) {
    stats = { ...raw.stats };
  } else {
    stats = { pac: 60, sho: 55, pas: 60, dri: 60, def: 45, phy: 65 };
  }

  return {
    id: raw.id,
    name: raw.name,
    shortName: raw.shortName,
    club: team.name,
    number: raw.number,
    position: (isGk ? 'CDM' : raw.position) as AttackerPosition,
    role: raw.group === 'FW' ? 'Striker' : 'Midfielder',
    ovr: raw.ovr,
    foot: raw.foot,
    skinTone: raw.look.skin,
    hairColor: raw.look.hair,
    kit: isGk ? { ...team.gkKit } : { ...team.kit },
    stats,
    appearance: dummyAppearance(raw),
  };
}

function getTeamKeeper(team: RawTeam): Goalkeeper {
  const gkRaw =
    team.squad.find((p) => p.id === team.goalkeeperId) ??
    team.squad.find((p) => p.group === 'GK') ??
    team.squad[0];
  const s: GoalkeeperStats = isGkStats(gkRaw.stats)
    ? gkRaw.stats
    : {
        diving: gkRaw.ovr,
        handling: Math.max(50, gkRaw.ovr - 2),
        kicking: Math.max(50, gkRaw.ovr - 5),
        reflexes: gkRaw.ovr,
        speed: 45,
        positioning: Math.max(50, gkRaw.ovr - 1),
      };
  return {
    id: gkRaw.id,
    name: gkRaw.name,
    shortName: gkRaw.shortName,
    club: team.name,
    number: gkRaw.number,
    ovr: gkRaw.ovr,
    skinTone: gkRaw.look.skin,
    hairColor: gkRaw.look.hair,
    kit: { ...team.gkKit },
    gloveColor: '#0F172A',
    stats: { ...s },
    appearance: dummyAppearance(gkRaw),
  };
}

function computeResolvedTeamOvr(team: RawTeam, takerIds: string[]): number {
  const gk = getTeamKeeper(team);
  const chosen = takerIds
    .map((id) => team.squad.find((p) => p.id === id))
    .filter((p): p is RawPlayer => Boolean(p));
  if (chosen.length !== 5) return 80;
  return Math.round(([...chosen, gk].reduce((acc, p) => acc + p.ovr, 0)) / 6);
}

function buildServerShootoutOrder(team: RawTeam, chosenIds: string[]): string[] {
  const gk = getTeamKeeper(team);
  const candidates = team.squad.map((p) => {
    const isGk = p.group === 'GK' || isGkStats(p.stats);
    const shotScore = isGkStats(p.stats) ? p.stats.kicking * 0.62 : p.stats.sho;
    return { id: p.id, ovr: p.ovr, isGk, shotScore };
  });
  return buildShootoutOrderIds(candidates, chosenIds, gk.id, shuffleStrings);
}

function shuffleStrings(ids: string[]): string[] {
  const arr = [...ids];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function sanitizeName(input: unknown, fallback: string): string {
  if (typeof input !== 'string') return fallback;
  const cleaned = input.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 24);
  return cleaned.length > 0 ? cleaned : fallback;
}

function isValidClientId(input: unknown): input is string {
  return (
    typeof input === 'string' &&
    input.length >= 8 &&
    input.length <= 64 &&
    /^[a-zA-Z0-9_-]+$/.test(input)
  );
}

function normalizeRoomCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const code = input.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) return null;
  return code;
}

function validateTakers(teamId: string, takerIds: unknown): string[] | null {
  const team = teamMap.get(teamId);
  if (!team) return null;
  if (!Array.isArray(takerIds)) return [...team.topAttackerIds].slice(0, 5);
  if (takerIds.length !== 5) return null;
  const validSet = new Set(team.squad.map((p) => p.id));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of takerIds) {
    if (typeof id !== 'string' || !validSet.has(id) || seen.has(id)) return null;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function validateTeamId(input: unknown, fallback: string): string {
  if (typeof input === 'string' && teamMap.has(input)) return input;
  return fallback;
}

function validateKeeperChoice(input: unknown): KeeperChoice | null {
  if (input === -1 || input === 0 || input === 1) return input;
  return null;
}

function validateSwipe(input: unknown): MpSwipePayload | null {
  if (!input || typeof input !== 'object') return null;
  const obj = input as Record<string, unknown>;
  const { targetX, targetY, curveNormalized, power } = obj;
  if (
    typeof targetX !== 'number' || !Number.isFinite(targetX) ||
    typeof targetY !== 'number' || !Number.isFinite(targetY) ||
    typeof curveNormalized !== 'number' || !Number.isFinite(curveNormalized) ||
    typeof power !== 'number' || !Number.isFinite(power)
  ) {
    return null;
  }
  return {
    targetX: clamp(targetX, -GOAL_HALF_W - 1.35, GOAL_HALF_W + 1.35),
    targetY: clamp(targetY, 0.145, GOAL_H + 1.15),
    curveNormalized: clamp(curveNormalized, -1, 1),
    power: clamp(power, 0.14, 1.0),
  };
}

interface ConnectedSocket extends WebSocket {
  isAlive?: boolean;
  clientId?: string;
  roomCode?: string;
  seat?: MpSeat;
  msgCount?: number;
  msgWindowStart?: number;
}

interface SeatState {
  seat: MpSeat;
  clientId: string;
  name: string;
  teamId: string;
  takerIds: string[];
  ready: boolean;
  wantsRematch: boolean;
  socket: ConnectedSocket | null;
}

interface ActiveTurnState {
  turnNumber: number;
  roundNumber: number;
  activeSeat: MpSeat;
  attackerId: string;
  keeperId: string;
  shooterTeamId: string;
  keeperTeamId: string;
  submittedShot: MpSwipePayload | null;
  keeperChoice: KeeperChoice;
  defenderLocked: boolean;
  defendDeadlineMs: number | null;
  resolved: boolean;
  readyNext: Set<MpSeat>;
}

interface Room {
  code: string;
  createdAt: number;
  lastActiveAt: number;
  status: MpRoomStatus;
  players: {
    P1: SeatState;
    P2: SeatState | null;
  };
  firstShooter: MpSeat;
  orders: {
    P1: string[];
    P2: string[];
  };
  scores: { P1: number; P2: number };
  saves: { P1: number; P2: number };
  kicks: MpKickRecordWire[];
  turn: ActiveTurnState | null;
  winner: MpSeat | 'DRAW' | null;
  defendTimer: ReturnType<typeof setTimeout> | null;
  advanceTimer: ReturnType<typeof setTimeout> | null;
}

const rooms = new Map<string, Room>();

function clearRoomTimers(room: Room): void {
  if (room.defendTimer) {
    clearTimeout(room.defendTimer);
    room.defendTimer = null;
  }
  if (room.advanceTimer) {
    clearTimeout(room.advanceTimer);
    room.advanceTimer = null;
  }
}

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 40; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += ROOM_CHARS[crypto.randomInt(0, ROOM_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function sendJson(ws: WebSocket | null, payload: unknown): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(payload));
}

function toPlayerInfo(p: SeatState): MpPlayerInfo {
  return {
    seat: p.seat,
    name: p.name,
    connected: Boolean(p.socket && p.socket.readyState === WebSocket.OPEN),
    teamId: p.teamId,
    takerIds: [...p.takerIds],
    ready: p.ready,
    wantsRematch: p.wantsRematch,
  };
}

function toTurnSnapshot(room: Room): MpTurnSnapshot | null {
  if (!room.turn) return null;
  return {
    turnNumber: room.turn.turnNumber,
    roundNumber: room.turn.roundNumber,
    activeSeat: room.turn.activeSeat,
    firstShooter: room.firstShooter,
    attackerId: room.turn.attackerId,
    keeperId: room.turn.keeperId,
    shooterTeamId: room.turn.shooterTeamId,
    keeperTeamId: room.turn.keeperTeamId,
    shotSubmitted: Boolean(room.turn.submittedShot),
    defenderLocked: room.turn.defenderLocked,
    defendDeadlineMs: room.turn.defendDeadlineMs,
  };
}

function broadcastRoomState(room: Room): void {
  const sendToSeat = (seat: SeatState | null) => {
    if (!seat?.socket) return;
    const state: MpRoomState = {
      roomCode: room.code,
      yourSeat: seat.seat,
      status: room.status,
      players: {
        P1: toPlayerInfo(room.players.P1),
        P2: room.players.P2 ? toPlayerInfo(room.players.P2) : null,
      },
      scores: { ...room.scores },
      saves: { ...room.saves },
      kicks: room.kicks,
      turn: toTurnSnapshot(room),
      winner: room.winner,
    };
    sendJson(seat.socket, { type: 'room:state', state });
  };
  sendToSeat(room.players.P1);
  sendToSeat(room.players.P2);
}

function broadcastToRoom(room: Room, payload: unknown): void {
  sendJson(room.players.P1.socket, payload);
  if (room.players.P2) sendJson(room.players.P2.socket, payload);
}

function setupTurn(room: Room, turnNumber: number): void {
  clearRoomTimers(room);
  const p2 = room.players.P2;
  if (!p2) return;

  const roundNumber = Math.ceil(turnNumber / 2);
  const secondShooter: MpSeat = room.firstShooter === 'P1' ? 'P2' : 'P1';
  const activeSeat: MpSeat = turnNumber % 2 === 1 ? room.firstShooter : secondShooter;
  const keeperSeat: MpSeat = activeSeat === 'P1' ? 'P2' : 'P1';

  const shooterSeat = room.players[activeSeat]!;
  const defenderSeat = room.players[keeperSeat]!;
  const shooterTeam = teamMap.get(shooterSeat.teamId)!;
  const keeperTeam = teamMap.get(defenderSeat.teamId)!;
  const order = room.orders[activeSeat];
  const orderIdx = Math.min(roundNumber - 1, Math.max(0, order.length - 1));
  const attackerId = order[orderIdx] ?? shooterSeat.takerIds[0];
  const keeper = getTeamKeeper(keeperTeam);

  room.turn = {
    turnNumber,
    roundNumber,
    activeSeat,
    attackerId,
    keeperId: keeper.id,
    shooterTeamId: shooterTeam.id,
    keeperTeamId: keeperTeam.id,
    submittedShot: null,
    keeperChoice: 0,
    defenderLocked: false,
    defendDeadlineMs: null,
    resolved: false,
    readyNext: new Set<MpSeat>(),
  };

  room.lastActiveAt = Date.now();
  broadcastRoomState(room);
  broadcastToRoom(room, {
    type: 'mp:turnStart',
    turn: toTurnSnapshot(room),
    scores: { ...room.scores },
    saves: { ...room.saves },
  });
}

function startMatch(room: Room): void {
  if (!room.players.P2) return;
  clearRoomTimers(room);
  const p1 = room.players.P1;
  const p2 = room.players.P2;
  const p1Team = teamMap.get(p1.teamId)!;
  const p2Team = teamMap.get(p2.teamId)!;
  const p1Ovr = computeResolvedTeamOvr(p1Team, p1.takerIds);
  const p2Ovr = computeResolvedTeamOvr(p2Team, p2.takerIds);

  // Higher-OVR resolved team shoots first (ties go to P1)
  room.firstShooter = p2Ovr > p1Ovr ? 'P2' : 'P1';
  room.orders = {
    P1: buildServerShootoutOrder(p1Team, p1.takerIds),
    P2: buildServerShootoutOrder(p2Team, p2.takerIds),
  };
  room.scores = { P1: 0, P2: 0 };
  room.saves = { P1: 0, P2: 0 };
  room.kicks = [];
  room.winner = null;
  room.status = 'PLAYING';
  p1.wantsRematch = false;
  p2.wantsRematch = false;

  setupTurn(room, 1);
}

function resolveCurrentTurn(room: Room): void {
  const turn = room.turn;
  const p2 = room.players.P2;
  if (!turn || turn.resolved || !p2) return;
  turn.resolved = true;
  clearRoomTimers(room);

  const shooterSeat = room.players[turn.activeSeat]!;
  const keeperSeatId: MpSeat = turn.activeSeat === 'P1' ? 'P2' : 'P1';
  const keeperSeat = room.players[keeperSeatId]!;

  const shooterTeam = teamMap.get(shooterSeat.teamId)!;
  const keeperTeam = teamMap.get(keeperSeat.teamId)!;
  const attackerRaw =
    shooterTeam.squad.find((p) => p.id === turn.attackerId) ?? shooterTeam.squad[0];
  const attacker = rawPlayerToAttacker(attackerRaw, shooterTeam);
  const keeper = getTeamKeeper(keeperTeam);

  // Fallback gentle center shot only if someone somehow timed out without swiping
  const swipe: MpSwipePayload = turn.submittedShot ?? {
    targetX: 0,
    targetY: 1.0,
    curveNormalized: 0,
    power: 0.45,
  };

  // Authoritative resolution strictly driven by shooter & keeper EA stats!
  const shotPlan = resolveSwipeShotPlan({
    attacker,
    keeper,
    roundNumber: turn.roundNumber,
    swipe,
    manualKeeperChoice: turn.keeperChoice,
  });

  if (shotPlan.outcome === 'GOAL') {
    room.scores[turn.activeSeat] += 1;
  } else if (shotPlan.outcome === 'SAVED') {
    room.saves[keeperSeatId] += 1;
  }

  const kickRecord: MpKickRecordWire = {
    kickNumber: turn.turnNumber,
    roundNumber: turn.roundNumber,
    seat: turn.activeSeat,
    teamName: shooterTeam.shortName,
    teamCode: shooterTeam.code,
    attackerName: attacker.name,
    attackerNumber: attacker.number,
    keeperName: keeper.name,
    outcome: shotPlan.outcome,
    label: shotPlan.label,
    speedKmh: shotPlan.speedKmh,
    powerPct: Math.round(shotPlan.power * 100),
    curveAmount: Number(shotPlan.curveNormalized.toFixed(2)),
    targetX: shotPlan.finalX / GOAL_HALF_W,
    targetY: shotPlan.finalY / GOAL_H,
    keeperDiveDir: shotPlan.keeperDiveDir,
  };
  room.kicks.push(kickRecord);

  const p1Taken = room.kicks.filter((k) => k.seat === 'P1').length;
  const p2Taken = room.kicks.filter((k) => k.seat === 'P2').length;
  const result = evaluateShootoutResult({
    aGoals: room.scores.P1,
    bGoals: room.scores.P2,
    aTaken: p1Taken,
    bTaken: p2Taken,
    regRounds: TOTAL_KICKS,
    maxRounds: MAX_SHOOTOUT_KICKS,
  });
  const isComplete = result.isComplete;

  let winner: MpSeat | 'DRAW' | null = null;
  if (isComplete && result.winner) {
    winner = result.winner === 'A' ? 'P1' : result.winner === 'B' ? 'P2' : 'DRAW';
    room.winner = winner;
    room.status = 'FINISHED';
  }

  room.lastActiveAt = Date.now();
  const payload: MpTurnResolvedEvent & { type: 'mp:shotResolved' } = {
    type: 'mp:shotResolved',
    roomCode: room.code,
    turnNumber: turn.turnNumber,
    roundNumber: turn.roundNumber,
    activeSeat: turn.activeSeat,
    shotPlan,
    kickRecord,
    scores: { ...room.scores },
    saves: { ...room.saves },
    kicks: room.kicks,
    isComplete,
    winner,
  };
  broadcastToRoom(room, payload);

  // Schedule automatic next-turn progression so neither player ever gets stuck waiting
  if (!isComplete) {
    const expectedTurn = turn.turnNumber;
    const totalAnimMs =
      Math.round((shotPlan.flightDuration + 0.72 + 0.6) * 1000) + RESULT_AUTO_ADVANCE_MS;
    room.advanceTimer = setTimeout(() => {
      if (room.status !== 'PLAYING' || !room.turn || room.turn.turnNumber !== expectedTurn) {
        return;
      }
      setupTurn(room, expectedTurn + 1);
    }, totalAnimMs);
  }
}

function handleDetachSocket(ws: ConnectedSocket): void {
  if (!ws.roomCode || !ws.seat) return;
  const room = rooms.get(ws.roomCode);
  if (!room) return;
  const seatState = room.players[ws.seat];
  if (seatState && seatState.socket === ws) {
    seatState.socket = null;
    if (room.status === 'WAITING') {
      seatState.ready = false;
    }
    room.lastActiveAt = Date.now();
    broadcastRoomState(room);
  }
}

const app = express();
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

const server = http.createServer(app);
const wss = new WebSocketServer({
  noServer: true,
  maxPayload: MAX_WS_PAYLOAD_BYTES,
});

server.on('upgrade', (req, socket, head) => {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  } catch {
    socket.destroy();
  }
});

wss.on('connection', (socket: WebSocket) => {
  const ws = socket as ConnectedSocket;
  ws.isAlive = true;
  ws.msgCount = 0;
  ws.msgWindowStart = Date.now();

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    const now = Date.now();
    if (!ws.msgWindowStart || now - ws.msgWindowStart > 1000) {
      ws.msgWindowStart = now;
      ws.msgCount = 0;
    }
    ws.msgCount = (ws.msgCount ?? 0) + 1;
    if (ws.msgCount > 45) {
      sendJson(ws, { type: 'mp:error', code: 'RATE_LIMIT', message: 'Too many messages.' });
      return;
    }

    let msg: Record<string, unknown>;
    try {
      const parsed = JSON.parse(raw.toString('utf8'));
      if (!parsed || typeof parsed !== 'object') return;
      msg = parsed as Record<string, unknown>;
    } catch {
      return;
    }

    const type = typeof msg.type === 'string' ? msg.type : '';

    if (type === 'room:create') {
      if (!isValidClientId(msg.clientId)) {
        sendJson(ws, { type: 'mp:error', code: 'BAD_CLIENT', message: 'Invalid session ID.' });
        return;
      }
      if (rooms.size >= MAX_ROOMS) {
        sendJson(ws, { type: 'mp:error', code: 'SERVER_FULL', message: 'Too many active rooms.' });
        return;
      }
      handleDetachSocket(ws);
      const teamId = validateTeamId(msg.teamId, 'rma');
      const takerIds = validateTakers(teamId, msg.takerIds);
      if (!takerIds) {
        sendJson(ws, { type: 'mp:error', code: 'BAD_TAKERS', message: 'Pick 5 valid players.' });
        return;
      }
      const code = generateRoomCode();
      const seatState: SeatState = {
        seat: 'P1',
        clientId: msg.clientId,
        name: sanitizeName(msg.name, 'Player 1'),
        teamId,
        takerIds,
        ready: false,
        wantsRematch: false,
        socket: ws,
      };
      const room: Room = {
        code,
        createdAt: now,
        lastActiveAt: now,
        status: 'WAITING',
        players: { P1: seatState, P2: null },
        firstShooter: 'P1',
        orders: { P1: [], P2: [] },
        scores: { P1: 0, P2: 0 },
        saves: { P1: 0, P2: 0 },
        kicks: [],
        turn: null,
        winner: null,
        defendTimer: null,
        advanceTimer: null,
      };
      rooms.set(code, room);
      ws.clientId = msg.clientId;
      ws.roomCode = code;
      ws.seat = 'P1';
      broadcastRoomState(room);
      return;
    }

    if (type === 'room:join') {
      if (!isValidClientId(msg.clientId)) {
        sendJson(ws, { type: 'mp:error', code: 'BAD_CLIENT', message: 'Invalid session ID.' });
        return;
      }
      const code = normalizeRoomCode(msg.roomCode);
      if (!code) {
        sendJson(ws, { type: 'mp:error', code: 'BAD_CODE', message: 'Enter a valid 6-character room code.' });
        return;
      }
      const room = rooms.get(code);
      if (!room) {
        sendJson(ws, { type: 'mp:error', code: 'NOT_FOUND', message: 'Room not found. Check the code and try again.' });
        return;
      }

      handleDetachSocket(ws);
      room.lastActiveAt = now;

      // Reconnect existing seat cleanly via matching clientId
      if (room.players.P1.clientId === msg.clientId) {
        room.players.P1.socket = ws;
        room.players.P1.name = sanitizeName(msg.name, room.players.P1.name);
        ws.clientId = msg.clientId;
        ws.roomCode = code;
        ws.seat = 'P1';
        broadcastRoomState(room);
        return;
      }
      if (room.players.P2?.clientId === msg.clientId) {
        room.players.P2.socket = ws;
        room.players.P2.name = sanitizeName(msg.name, room.players.P2.name);
        ws.clientId = msg.clientId;
        ws.roomCode = code;
        ws.seat = 'P2';
        broadcastRoomState(room);
        return;
      }

      if (room.players.P2) {
        sendJson(ws, { type: 'mp:error', code: 'ROOM_FULL', message: 'That room already has two players.' });
        return;
      }

      const defaultTeam = room.players.P1.teamId === 'mci' ? 'rma' : 'mci';
      const teamId = validateTeamId(msg.teamId, defaultTeam);
      const takerIds = validateTakers(teamId, msg.takerIds);
      if (!takerIds) {
        sendJson(ws, { type: 'mp:error', code: 'BAD_TAKERS', message: 'Pick 5 valid players.' });
        return;
      }
      room.players.P2 = {
        seat: 'P2',
        clientId: msg.clientId,
        name: sanitizeName(msg.name, 'Player 2'),
        teamId,
        takerIds,
        ready: false,
        wantsRematch: false,
        socket: ws,
      };
      ws.clientId = msg.clientId;
      ws.roomCode = code;
      ws.seat = 'P2';
      broadcastRoomState(room);
      return;
    }

    if (!ws.roomCode || !ws.seat) {
      return;
    }
    const room = rooms.get(ws.roomCode);
    if (!room) {
      sendJson(ws, { type: 'mp:error', code: 'NOT_FOUND', message: 'Room expired.' });
      return;
    }
    const me = room.players[ws.seat];
    if (!me || me.socket !== ws) return;
    room.lastActiveAt = now;

    if (type === 'room:leave') {
      handleDetachSocket(ws);
      ws.roomCode = undefined;
      ws.seat = undefined;
      if (room.status === 'WAITING' && me.seat === 'P2') {
        room.players.P2 = null;
        room.players.P1.ready = false;
        broadcastRoomState(room);
      } else if (room.status === 'WAITING' && me.seat === 'P1' && room.players.P2) {
        // Promote P2 to host cleanly if P1 leaves lobby
        const promoted = room.players.P2;
        promoted.seat = 'P1';
        promoted.ready = false;
        if (promoted.socket) promoted.socket.seat = 'P1';
        room.players.P1 = promoted;
        room.players.P2 = null;
        broadcastRoomState(room);
      } else if (!room.players.P1.socket && !room.players.P2?.socket) {
        clearRoomTimers(room);
        rooms.delete(room.code);
      }
      return;
    }

    if (type === 'room:updateSelection') {
      if (room.status !== 'WAITING') return;
      if (typeof msg.name === 'string') {
        me.name = sanitizeName(msg.name, me.name);
      }
      const nextTeamId = validateTeamId(msg.teamId, me.teamId);
      const nextTakers = validateTakers(nextTeamId, msg.takerIds);
      if (!nextTakers) {
        sendJson(ws, { type: 'mp:error', code: 'BAD_TAKERS', message: 'Select 5 valid players.' });
        return;
      }
      const changedSquad = nextTeamId !== me.teamId || nextTakers.join(',') !== me.takerIds.join(',');
      me.teamId = nextTeamId;
      me.takerIds = nextTakers;
      if (typeof msg.ready === 'boolean') {
        me.ready = msg.ready;
      } else if (changedSquad) {
        me.ready = false;
      }
      broadcastRoomState(room);

      if (
        room.players.P2 &&
        room.players.P1.ready &&
        room.players.P2.ready &&
        room.players.P1.socket &&
        room.players.P2.socket
      ) {
        startMatch(room);
      }
      return;
    }

    if (type === 'mp:keeperChoice') {
      const turn = room.turn;
      if (room.status !== 'PLAYING' || !turn || turn.resolved) return;
      if (msg.turnNumber !== turn.turnNumber) return;
      const keeperSeat: MpSeat = turn.activeSeat === 'P1' ? 'P2' : 'P1';
      if (me.seat !== keeperSeat) return;

      const choice = validateKeeperChoice(msg.choice);
      if (choice === null) return;
      const locked = Boolean(msg.locked);

      turn.keeperChoice = choice;
      if (locked) turn.defenderLocked = true;

      // Send exact choice ONLY to the defender to prevent cheating
      sendJson(me.socket, {
        type: 'mp:keeperAck',
        turnNumber: turn.turnNumber,
        choice,
        locked: turn.defenderLocked,
      });

      if (locked) {
        sendJson(room.players[turn.activeSeat]?.socket ?? null, {
          type: 'mp:opponentStatus',
          turnNumber: turn.turnNumber,
          shotSubmitted: Boolean(turn.submittedShot),
          defenderLocked: true,
          defendDeadlineMs: turn.defendDeadlineMs,
        });
      }

      if (turn.submittedShot && turn.defenderLocked) {
        resolveCurrentTurn(room);
      }
      return;
    }

    if (type === 'mp:submitShot') {
      const turn = room.turn;
      if (room.status !== 'PLAYING' || !turn || turn.resolved) return;
      if (msg.turnNumber !== turn.turnNumber) return;
      if (me.seat !== turn.activeSeat) return;
      if (turn.submittedShot) return; // idempotent

      const swipe = validateSwipe(msg.swipe);
      if (!swipe) return;
      turn.submittedShot = swipe;

      if (turn.defenderLocked) {
        resolveCurrentTurn(room);
        return;
      }

      // Give the defending player a crisp real-time reaction window before locking their current position
      turn.defendDeadlineMs = Date.now() + DEFEND_REACTION_WINDOW_MS;
      broadcastToRoom(room, {
        type: 'mp:opponentStatus',
        turnNumber: turn.turnNumber,
        shotSubmitted: true,
        defenderLocked: false,
        defendDeadlineMs: turn.defendDeadlineMs,
      });
      const expectedTurn = turn.turnNumber;
      room.defendTimer = setTimeout(() => {
        if (
          room.status !== 'PLAYING' ||
          !room.turn ||
          room.turn.turnNumber !== expectedTurn ||
          room.turn.resolved
        ) {
          return;
        }
        resolveCurrentTurn(room);
      }, DEFEND_REACTION_WINDOW_MS);
      return;
    }

    if (type === 'mp:readyNext') {
      const turn = room.turn;
      if (room.status !== 'PLAYING' || !turn || !turn.resolved) return;
      if (msg.turnNumber !== turn.turnNumber) return;
      turn.readyNext.add(me.seat);
      if (turn.readyNext.size >= 2) {
        setupTurn(room, turn.turnNumber + 1);
      }
      return;
    }

    if (type === 'match:rematch') {
      if (room.status !== 'FINISHED' || !room.players.P2) return;
      me.wantsRematch = true;
      broadcastRoomState(room);
      if (room.players.P1.wantsRematch && room.players.P2.wantsRematch) {
        startMatch(room);
      }
      return;
    }
  });

  ws.on('close', () => {
    handleDetachSocket(ws);
  });
});

// Keep stale sockets closed and clean expired idle rooms
const heartbeatInterval = setInterval(() => {
  const now = Date.now();
  for (const client of wss.clients) {
    const ws = client as ConnectedSocket;
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
  for (const [code, room] of rooms.entries()) {
    const bothDisconnected = !room.players.P1.socket && !room.players.P2?.socket;
    if (now - room.lastActiveAt > ROOM_IDLE_TTL_MS || (bothDisconnected && now - room.lastActiveAt > 10 * 60 * 1000)) {
      clearRoomTimers(room);
      rooms.delete(code);
    }
  }
}, 30000);

wss.on('close', () => clearInterval(heartbeatInterval));

async function bootstrap(): Promise<void> {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: {
          server,
        },
        watch: process.env.DISABLE_HMR === 'true' ? null : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api|\/ws).*/, (_req, res) => {
      const indexHtml = path.resolve(distDir, 'index.html');
      if (indexHtml.startsWith(distDir + path.sep) && fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`The Shootout server listening on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
