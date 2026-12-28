export type GamePhase = 'TITLE' | 'SELECT' | 'PLAYING' | 'RESULT';

export type AttackerPosition = 'ST' | 'CF' | 'LW' | 'RW' | 'CAM' | 'CM' | 'CDM';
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
  | 'shortCrop';

export type BeardStyle = 'none' | 'stubble' | 'trimmed' | 'full' | 'chinstrap';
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

export type ShotOutcomeType = 'GOAL' | 'SAVED' | 'POST' | 'MISSED';

export interface KickRecord {
  kickNumber: number; // 1 to 5
  outcome: ShotOutcomeType;
  label: string; // e.g. "Top Right", "Bottom Left", "Crossbar", "Over the Bar"
  speedKmh: number;
  powerPct: number; // 0 to 100
  curveAmount: number; // -1 (left bend) to +1 (right bend), 0 = straight
  targetX: number; // normalized goal space (-1.2 to +1.2)
  targetY: number; // normalized goal space (0 to 1.25)
  keeperDiveDir: -1 | 0 | 1; // -1 left, 0 center, 1 right
}

export interface MatchSummary {
  id: string;
  playedAt: number;
  attackerId: string;
  attackerName: string;
  attackerNumber: number;
  keeperId: string;
  keeperName: string;
  goals: number;
  totalKicks: number;
  kicks: KickRecord[];
}

export interface ShootoutStats {
  totalMatches: number;
  totalGoals: number;
  totalKicks: number;
  bestScore: number;
  perfectShootouts: number;
  history: MatchSummary[];
}

export type KickStep = 'SWIPE' | 'RUNUP' | 'FLIGHT' | 'RESULT';

export interface LiveHudSnapshot {
  kickNumber: number; // 1 to 5
  totalKicks: number;
  goals: number;
  step: KickStep;
  lastKick: KickRecord | null;
  kicks: KickRecord[];
  isSwiping: boolean;
  lastSwipeHint: 'straight' | 'curve-left' | 'curve-right' | null;
}
