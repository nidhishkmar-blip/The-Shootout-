export type GamePhase = 'TITLE' | 'SELECT' | 'PLAYERS' | 'MULTIPLAYER_LOBBY' | 'PLAYING' | 'RESULT';

export type AttackerPosition = 'ST' | 'CF' | 'LW' | 'RW' | 'CAM' | 'CM' | 'CDM' | 'LM' | 'RM' | 'CB' | 'RB' | 'LB' | 'RWB' | 'LWB';
export type SquadGroup = 'GK' | 'DF' | 'MF' | 'FW';
export type AttackerRole = 'Striker' | 'Midfielder';
export type PreferredFoot = 'Left' | 'Right';

export type KitPattern = 'solid' | 'stripes' | 'sash' | 'chevron' | 'hoops' | 'halves';

export interface KitStyle {
  primary: string;
  secondary: string;
  accent: string;
  shorts: string;
  socks: string;
  numberColor: string;
  pattern: KitPattern;
}

export interface AttackerStats {
  pac: number;
  sho: number;
  pas: number;
  dri: number;
  def: number;
  phy: number;
}

export interface GoalkeeperStats {
  diving: number;
  handling: number;
  kicking: number;
  reflexes: number;
  speed: number;
  positioning: number;
}

export type HairStyle =
  | 'buzzFade'
  | 'curlyFade'
  | 'yamalCurls'
  | 'blondeBun'
  | 'sidePart'
  | 'flow'
  | 'frenchCrop'
  | 'shortCrop'
  | 'braids'
  | 'bald'
  | 'ponytail'
  | 'headband';

export type BeardStyle = 'none' | 'stubble' | 'trimmed' | 'full' | 'chinstrap' | 'goatee';
export type PlayerBuild = 'slender' | 'athletic' | 'broad' | 'towering';

export interface PlayerAppearance {
  heightM: number;
  build: PlayerBuild;
  hairStyle: HairStyle;
  hairHighlight?: string;
  beardStyle: BeardStyle;
  bootPrimary: string;
  bootAccent: string;
  captainArmband?: boolean;
  wristTape?: boolean;
}

export interface Attacker {
  id: string;
  name: string;
  shortName: string;
  club: string;
  number: number;
  position: AttackerPosition;
  role: AttackerRole;
  ovr: number;
  foot: PreferredFoot;
  skinTone: string;
  hairColor: string;
  kit: KitStyle;
  stats: AttackerStats;
  appearance: PlayerAppearance;
}

export interface Goalkeeper {
  id: string;
  name: string;
  shortName: string;
  club: string;
  number: number;
  ovr: number;
  skinTone: string;
  hairColor: string;
  kit: KitStyle;
  gloveColor: string;
  stats: GoalkeeperStats;
  appearance: PlayerAppearance;
}

export interface SquadPlayer {
  id: string;
  eaId: number | null;
  name: string;
  shortName: string;
  teamId: string;
  teamName: string;
  teamCode: string;
  teamLogoUrl: string;
  competitionId: CompetitionId;
  number: number;
  group: SquadGroup;
  position: string;
  ovr: number;
  foot: PreferredFoot;
  nat: string;
  cap: boolean;
  fromEa: boolean;
  isTopTaker: boolean;
  isStartingGk: boolean;
  kit: KitStyle;
  outfieldStats?: AttackerStats;
  gkStats?: GoalkeeperStats;
  skinTone: string;
  hairColor: string;
  appearance: PlayerAppearance;
}

export type CompetitionId =
  | 'premier-league'
  | 'laliga'
  | 'serie-a'
  | 'bundesliga'
  | 'ligue-1'
  | 'other-europe'
  | 'nations';

export interface Competition {
  id: CompetitionId;
  name: string;
  shortName: string;
  kind: 'league' | 'nations';
  accent: string;
}

export interface Team {
  id: string;
  name: string;
  shortName: string;
  code: string; // 3-letter broadcast code (e.g. RMA, MCI, ARS)
  competitionId: CompetitionId;
  country: string;
  logoUrl?: string;
  ovr: number; // Average of top 5 attackers + starting goalkeeper
  crestPrimary: string;
  crestSecondary: string;
  crestAccent: string;
  kit: KitStyle;
  gkKit: KitStyle;
  attackers: Attacker[]; // Top 5 attackers (kicked in random order)
  goalkeeper: Goalkeeper; // Starting goalkeeper
  squad: SquadPlayer[]; // Full UEFA Champions League squad
}

export type ShotOutcomeType = 'GOAL' | 'SAVED' | 'POST' | 'MISSED';
export type TurnSide = 'USER' | 'OPP';
export type KeeperChoice = -1 | 0 | 1; // -1 = Left, 0 = Stay Center, 1 = Right

export interface KickRecord {
  kickNumber: number; // Overall turn index (1, 2, 3...)
  roundNumber: number; // Round within shootout (1..5, 6+ for sudden death)
  side: TurnSide; // Who kicked
  teamName: string;
  teamCode: string;
  attackerName: string;
  attackerNumber: number;
  keeperName: string;
  outcome: ShotOutcomeType;
  label: string;
  speedKmh: number;
  powerPct: number;
  curveAmount: number;
  targetX: number;
  targetY: number;
  keeperDiveDir: KeeperChoice;
  userSaved?: boolean;
}

export interface MatchSummary {
  id: string;
  playedAt: number;
  userTeamId: string;
  userTeamName: string;
  userTeamCode: string;
  oppTeamId: string;
  oppTeamName: string;
  oppTeamCode: string;
  firstShooter: TurnSide;
  userGoals: number;
  oppGoals: number;
  userSaves: number;
  roundsPlayed: number;
  winner: 'USER' | 'OPP' | 'DRAW';
  kicks: KickRecord[];
}

export interface ShootoutStats {
  totalMatches: number;
  wins: number;
  losses: number;
  totalGoals: number;
  totalKicks: number;
  totalSaves: number;
  bestScore: number;
  perfectShootouts: number;
  history: MatchSummary[];
}

export type KickStep =
  | 'SWIPE'          // User attacks: drag straight or curved
  | 'DEFEND_CHOICE'  // User defends: choose Left / Stay / Right before opponent strikes
  | 'RUNUP'          // Attacker running up to the spot
  | 'FLIGHT'         // Ball traveling along curve to goal
  | 'RESULT'         // Outcome card pause
  | 'CELEBRATION';   // Winning team fireworks & teammate celebration

export interface CelebrationHudInfo {
  winningSide: TurnSide;
  winningTeamId: string;
  winningTeamName: string;
  winningTeamShortName: string;
  winningTeamCode: string;
  heroName: string;
  heroRole: 'SCORER' | 'KEEPER';
  reasonLabel: string;
}

export interface LiveHudSnapshot {
  turnNumber: number;
  roundNumber: number;
  totalRounds: number;
  isSuddenDeath: boolean;
  activeSide: TurnSide;
  firstShooter: TurnSide;
  userGoals: number;
  oppGoals: number;
  userKicks: KickRecord[];
  oppKicks: KickRecord[];
  currentAttacker: Attacker;
  currentKeeper: Goalkeeper;
  step: KickStep;
  lastKick: KickRecord | null;
  isSwiping: boolean;
  lastSwipeHint: 'straight' | 'curve-left' | 'curve-right' | null;
  defendChoice: KeeperChoice;
  defendCountdown: number; // 0..1 remaining time before opponent starts run-up
  userLockedChoice: boolean;
  mpWaitingLabel?: string | null;
  celebration?: CelebrationHudInfo | null;
}

export type MpSeat = 'P1' | 'P2';
export type MpRoomStatus = 'WAITING' | 'PLAYING' | 'FINISHED';

export interface MpPlayerInfo {
  seat: MpSeat;
  name: string;
  connected: boolean;
  teamId: string;
  takerIds: string[];
  ready: boolean;
  wantsRematch: boolean;
}

export interface MpTurnSnapshot {
  turnNumber: number;
  roundNumber: number;
  activeSeat: MpSeat;
  firstShooter: MpSeat;
  attackerId: string;
  keeperId: string;
  shooterTeamId: string;
  keeperTeamId: string;
  shotSubmitted: boolean;
  defenderLocked: boolean;
  defendDeadlineMs: number | null;
}

export interface MpResolvedShotData {
  finalX: number;
  finalY: number;
  controlX: number;
  controlY: number;
  controlZ: number;
  curveNormalized: number;
  power: number;
  speedKmh: number;
  flightDuration: number;
  outcome: ShotOutcomeType;
  label: string;
  keeperDiveDir: KeeperChoice;
  keeperTargetX: number;
  keeperTargetY: number;
  keeperDelay: number;
  postImpactType: 'none' | 'left' | 'right' | 'crossbar';
  postImpactX: number;
  postImpactY: number;
}

export interface MpKickRecordWire extends Omit<KickRecord, 'side' | 'userSaved'> {
  seat: MpSeat;
}

export interface MpRoomState {
  roomCode: string;
  yourSeat: MpSeat;
  status: MpRoomStatus;
  players: {
    P1: MpPlayerInfo;
    P2: MpPlayerInfo | null;
  };
  scores: {
    P1: number;
    P2: number;
  };
  saves: {
    P1: number;
    P2: number;
  };
  kicks: MpKickRecordWire[];
  turn: MpTurnSnapshot | null;
  winner: MpSeat | 'DRAW' | null;
}

export interface MpTurnResolvedEvent {
  roomCode: string;
  turnNumber: number;
  roundNumber: number;
  activeSeat: MpSeat;
  shotPlan: MpResolvedShotData;
  kickRecord: MpKickRecordWire;
  scores: { P1: number; P2: number };
  saves: { P1: number; P2: number };
  kicks: MpKickRecordWire[];
  isComplete: boolean;
  winner: MpSeat | 'DRAW' | null;
}

export interface MpSwipePayload {
  targetX: number;
  targetY: number;
  curveNormalized: number;
  power: number;
}

