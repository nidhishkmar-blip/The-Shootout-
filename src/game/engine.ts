import { drawRealisticAttacker, drawRealisticGoalkeeper } from './playerRenderer';
import { TOTAL_KICKS } from './roster';
import { sound } from './sound';
import { buildShootoutOrder, squadPlayerToAttacker } from './teams';
import {
  BALL_RADIUS,
  GOAL_DEPTH,
  GOAL_H,
  GOAL_HALF_W,
  MAX_SHOOTOUT_KICKS,
  POST_RADIUS,
  SPOT_Z,
  clamp,
  computeShotSpeedKmh,
  describeShot,
  evaluateShootoutResult,
  evaluateShotOutcome,
  lerp,
  resolveSwipeShotPlan,
} from './penaltyMath';
import {
  Attacker,
  CelebrationHudInfo,
  Goalkeeper,
  KeeperChoice,
  KickRecord,
  KickStep,
  LiveHudSnapshot,
  MatchSummary,
  MpResolvedShotData,
  MpSwipePayload,
  ShotOutcomeType,
  Team,
  TurnSide,
} from './types';

const STADIUM_STANDS_SRC = '/src/assets/images/daylight_stadium_stands_1798441444068.jpg';

// Straight-on telephoto broadcast camera framing matching shootout.jpg
const CAM_Y = 1.48;
const CAM_Z = 22.0;
const CAM_TARGET_Y = 1.15;
// Positive pitch angle = looking slightly downward from CAM_Y toward CAM_TARGET_Y
const CAM_PITCH = Math.atan2(CAM_Y - CAM_TARGET_Y, CAM_Z);

interface Vec2 {
  x: number;
  y: number;
  t: number; // timestamp in ms
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Projected {
  sx: number;
  sy: number;
  scale: number;
  depth: number;
}

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: 'grass' | 'spark' | 'confetti';
}

interface TrailPoint {
  x: number;
  y: number;
  z: number;
  age: number;
}

interface CelebrationRunner {
  attacker: Attacker;
  x: number;
  y: number;
  z: number;
  targetX: number;
  targetZ: number;
  speed: number;
  arrived: boolean;
  phase: number;
  hopOffset: number;
  delay: number;
}

interface FireworkRocket {
  sx: number;
  sy: number;
  vx: number;
  vy: number;
  targetY: number;
  color: string;
  secondary: string;
  trail: { x: number; y: number }[];
  burstKind: 'starburst' | 'crackerCluster';
}

interface FireworkSpark {
  sx: number;
  sy: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  isCrackerFlash: boolean;
  secondaryPopTime?: number;
  hasPopped?: boolean;
}

interface CelebrationState {
  winningSide: TurnSide;
  winningTeam: Team;
  heroRole: 'SCORER' | 'KEEPER';
  heroName: string;
  heroX: number;
  heroZ: number;
  keeperZ: number;
  attackerX: number;
  attackerZ: number;
  runners: CelebrationRunner[];
  rockets: FireworkRocket[];
  sparks: FireworkSpark[];
  rocketCooldown: number;
  fountainCooldown: number;
  flashAlpha: number;
  pendingSummary: MatchSummary;
  hudInfo: CelebrationHudInfo;
}

interface ShotPlan {
  finalX: number;
  finalY: number;
  controlX: number; // Lateral Bezier control point in world meters
  controlY: number; // Vertical Bezier control point in world meters
  controlZ: number;
  curveNormalized: number; // -1 (curves left) to +1 (curves right)
  power: number; // 0..1
  speedKmh: number;
  flightDuration: number;
  outcome: ShotOutcomeType;
  label: string;
  keeperDiveDir: -1 | 0 | 1;
  keeperTargetX: number;
  keeperTargetY: number;
  keeperDelay: number;
  postImpactType: 'none' | 'left' | 'right' | 'crossbar';
  postImpactX: number;
  postImpactY: number;
  recordedSwipe: Vec2[];
}

export interface MultiplayerEngineConfig {
  onSubmitShot: (turnNumber: number, swipe: MpSwipePayload) => void;
  onKeeperChoice: (turnNumber: number, choice: KeeperChoice, locked: boolean) => void;
  onReadyNext: (turnNumber: number) => void;
}

interface EngineCallbacks {
  onHudUpdate: (snapshot: LiveHudSnapshot) => void;
  onMatchComplete: (summary: MatchSummary) => void;
  multiplayer?: MultiplayerEngineConfig;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function quadBezier3(p0: Vec3, p1: Vec3, p2: Vec3, t: number): Vec3 {
  const u = 1 - t;
  const uu = u * u;
  const tt = t * t;
  return {
    x: uu * p0.x + 2 * u * t * p1.x + tt * p2.x,
    y: uu * p0.y + 2 * u * t * p1.y + tt * p2.y,
    z: uu * p0.z + 2 * u * t * p1.z + tt * p2.z,
  };
}

// Deterministic pseudo-random for rich crowd rendering that never flickers
function seeded(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export class ShootoutEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private userTeam: Team;
  private oppTeam: Team;
  private userOrder: Attacker[];
  private oppOrder: Attacker[];
  private firstShooter: TurnSide;
  private attacker: Attacker;
  private keeper: Goalkeeper;
  private callbacks: EngineCallbacks;

  // Photorealistic daylight stadium stands backdrop (+ procedural cache fallback)
  private stadiumImg: HTMLImageElement | null = null;
  private stadiumReady = false;
  private crowdCache: HTMLCanvasElement | null = null;
  private crowdCacheW = 0;
  private crowdCacheH = 0;

  private rafId: number | null = null;
  private lastTime = 0;
  private width = 1280;
  private height = 720;
  private dpr = 1;
  private focal = 920;
  private horizonY = 305;
  private camZ = CAM_Z;
  private camY = CAM_Y;
  private camPitch = CAM_PITCH;
  private portraitT = 0;
  private resizeObserver: ResizeObserver | null = null;
  private postMountRafId: number | null = null;

  // Alternating match progress
  private turnNumber = 1; // 1, 2, 3...
  private roundNumber = 1; // 1..5 (6+ sudden death)
  private activeSide: TurnSide = 'USER';
  private userGoals = 0;
  private oppGoals = 0;
  private userSaves = 0;
  private allKicks: KickRecord[] = [];
  private userKicks: KickRecord[] = [];
  private oppKicks: KickRecord[] = [];
  private step: KickStep = 'SWIPE';
  private stepTimer = 0;
  private clock = 0;

  // Defending turn (user plays as goalkeeper: -1 Left, 0 Stay, +1 Right)
  private defendChoice: KeeperChoice = 0;
  private userLockedChoice = false;
  private defendCountdownDur = 3.0;
  private defendHoverZone: KeeperChoice | null = null;
  private defendLastX: number | null = null;
  private defendAccumDx = 0;

  // Direct Swipe / Gesture tracking (trackpad, mouse, touch)
  private isSwiping = false;
  private activePointerId: number | null = null;
  private swipePoints: Vec2[] = [];
  private lastSwipeHint: 'straight' | 'curve-left' | 'curve-right' | null = null;
  private fadeRibbonAlpha = 0;
  private fadeRibbonPoints: Vec2[] = [];

  // Active shot physics & animation
  private shot: ShotPlan | null = null;
  private ballPos: Vec3 = { x: 0, y: BALL_RADIUS, z: SPOT_Z };
  private ballVel: Vec3 = { x: 0, y: 0, z: 0 };
  private ballRot = 0;
  private ballSpin = 0;
  private hasPassedGoalLine = false;
  private impactTriggered = false;
  private trail: TrailPoint[] = [];

  // Attacker run-up animation (starts on foreground right just like reference)
  private attackerProgress = 0;

  // Goalkeeper animation
  private keeperX = 0;
  private keeperY = 0;
  private keeperDiveAmount = 0;
  private keeperDiveAngle = 0;
  private keeperSwayPhase = 0;

  // Net ripple & post shake
  private netImpactX = 0;
  private netImpactY = 1.2;
  private netRippleStrength = 0;
  private netRippleTime = 0;
  private postShake = 0;
  private screenShake = 0;

  private particles: Particle[] = [];
  private celebration: CelebrationState | null = null;
  private readonly celebrationDuration = 5.2;
  private destroyed = false;

  // Real-time multiplayer sync state
  private isMultiplayer = false;
  private mpWaitingLabel: string | null = null;
  private mpShotSubmitted = false;
  private mpDefendDeadlineMs: number | null = null;
  private mpLastSentChoice: KeeperChoice = 0;
  private mpLastSentLocked = false;
  private mpPendingSummary: MatchSummary | null = null;
  private mpPendingKickRecord: KickRecord | null = null;
  private mpPendingScores: { userGoals: number; oppGoals: number; userSaves: number } | null = null;
  private mpPendingAllKicks: KickRecord[] | null = null;
  private mpResultReadySent = false;

  constructor(
    canvas: HTMLCanvasElement,
    userTeam: Team,
    oppTeam: Team,
    callbacks: EngineCallbacks
  ) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = context;
    this.userTeam = userTeam;
    this.oppTeam = oppTeam;
    this.callbacks = callbacks;
    this.isMultiplayer = Boolean(callbacks.multiplayer);

    // Higher OVR team shoots first (ties go to user team)
    this.firstShooter = oppTeam.ovr > userTeam.ovr ? 'OPP' : 'USER';

    // Build unique up-to-11 shootout order:
    // 5 chosen takers (shuffled) + next 6 best eligible squad players (shuffled, max 1 GK total)
    this.userOrder = buildShootoutOrder(userTeam);
    this.oppOrder = buildShootoutOrder(oppTeam);

    this.attacker = this.userOrder[0];
    this.keeper = this.oppTeam.goalkeeper;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      this.stadiumImg = img;
      this.stadiumReady = true;
    };
    img.src = STADIUM_STANDS_SRC;

    this.resize();
    if (!this.isMultiplayer) {
      this.setupTurn(1);
    } else {
      this.pushHud();
    }
    this.attachEvents();
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  public destroy(): void {
    this.destroyed = true;
    sound.stopCelebration();
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.postMountRafId !== null) {
      cancelAnimationFrame(this.postMountRafId);
      this.postMountRafId = null;
    }
    this.detachEvents();
  }

  // Public user goalkeeper action: Left (-1), Stay (0), or Right (+1)
  public setDefendChoice(choice: KeeperChoice, lockAndStartRunup = true): void {
    if (this.activeSide !== 'OPP') return;
    if (this.step !== 'DEFEND_CHOICE' && this.step !== 'RUNUP') return;

    this.defendChoice = choice;
    this.defendHoverZone = choice;
    this.defendAccumDx = choice * 55;
    this.defendLastX = null;
    this.userLockedChoice = true;
    sound.playAimLock();

    if (this.isMultiplayer && this.callbacks.multiplayer) {
      const shouldLock = this.step === 'DEFEND_CHOICE' ? lockAndStartRunup : this.mpLastSentLocked;
      if (choice !== this.mpLastSentChoice || shouldLock !== this.mpLastSentLocked) {
        this.mpLastSentChoice = choice;
        this.mpLastSentLocked = shouldLock;
        this.callbacks.multiplayer.onKeeperChoice(this.turnNumber, choice, shouldLock);
      }
      if (shouldLock && !this.mpShotSubmitted) {
        this.mpWaitingLabel = 'Position locked · waiting for opponent shot...';
      }
      this.pushHud();
      return;
    }

    if (this.step === 'DEFEND_CHOICE' && lockAndStartRunup) {
      this.startAiOpponentRunup();
      return;
    }
    this.pushHud();
  }

  public startRemoteTurn(params: {
    turnNumber: number;
    roundNumber: number;
    activeSide: TurnSide;
    firstShooter: TurnSide;
    attacker: Attacker;
    keeper: Goalkeeper;
    userGoals: number;
    oppGoals: number;
    userSaves: number;
    userKicks: KickRecord[];
    oppKicks: KickRecord[];
    allKicks: KickRecord[];
    shotSubmitted: boolean;
    defenderLocked: boolean;
    defendDeadlineMs: number | null;
  }): void {
    this.turnNumber = params.turnNumber;
    this.roundNumber = params.roundNumber;
    this.activeSide = params.activeSide;
    this.firstShooter = params.firstShooter;
    this.attacker = params.attacker;
    this.keeper = params.keeper;
    this.userGoals = params.userGoals;
    this.oppGoals = params.oppGoals;
    this.userSaves = params.userSaves;
    this.userKicks = [...params.userKicks];
    this.oppKicks = [...params.oppKicks];
    this.allKicks = [...params.allKicks];

    this.step = params.activeSide === 'USER' ? 'SWIPE' : 'DEFEND_CHOICE';
    this.stepTimer = 0;
    this.defendChoice = 0;
    this.userLockedChoice = params.activeSide === 'OPP' && params.defenderLocked;
    this.defendHoverZone = null;
    this.defendLastX = null;
    this.defendAccumDx = 0;

    this.mpShotSubmitted = params.shotSubmitted;
    this.mpDefendDeadlineMs = params.defendDeadlineMs;
    this.mpLastSentChoice = 0;
    this.mpLastSentLocked = params.defenderLocked;
    this.mpPendingSummary = null;
    this.mpPendingKickRecord = null;
    this.mpPendingScores = null;
    this.mpPendingAllKicks = null;
    this.mpResultReadySent = false;

    if (params.activeSide === 'USER' && params.shotSubmitted) {
      this.mpWaitingLabel = 'Shot sent · waiting for opponent keeper...';
    } else if (params.activeSide === 'OPP' && params.defenderLocked && !params.shotSubmitted) {
      this.mpWaitingLabel = 'Position locked · waiting for opponent shot...';
    } else if (params.activeSide === 'OPP' && params.shotSubmitted && !params.defenderLocked) {
      this.mpWaitingLabel = 'Opponent struck · lock your dive!';
    } else {
      this.mpWaitingLabel = null;
    }

    this.isSwiping = false;
    this.activePointerId = null;
    this.swipePoints = [];
    this.fadeRibbonAlpha = 0;
    this.fadeRibbonPoints = [];
    this.lastSwipeHint = null;

    this.ballPos = { x: 0, y: BALL_RADIUS, z: SPOT_Z };
    this.ballVel = { x: 0, y: 0, z: 0 };
    this.ballSpin = 0;
    this.hasPassedGoalLine = false;
    this.impactTriggered = false;
    this.trail = [];
    this.shot = null;

    this.attackerProgress = 0;
    this.keeperX = 0;
    this.keeperY = 0;
    this.keeperDiveAmount = 0;
    this.keeperDiveAngle = 0;
    this.netRippleStrength = 0;
    this.postShake = 0;

    sound.playWhistle();
    this.pushHud();
  }

  public updateRemoteWaiting(params: {
    turnNumber: number;
    shotSubmitted: boolean;
    defenderLocked: boolean;
    defendDeadlineMs: number | null;
  }): void {
    if (params.turnNumber !== this.turnNumber) return;
    if (this.step !== 'SWIPE' && this.step !== 'DEFEND_CHOICE') return;
    this.mpShotSubmitted = params.shotSubmitted;
    this.mpDefendDeadlineMs = params.defendDeadlineMs;

    if (this.activeSide === 'USER') {
      if (params.shotSubmitted && !params.defenderLocked) {
        this.mpWaitingLabel = 'Shot sent · waiting for opponent keeper...';
      } else if (!params.shotSubmitted && params.defenderLocked) {
        this.mpWaitingLabel = 'Keeper is set · take your penalty!';
      }
    } else {
      if (params.shotSubmitted && !params.defenderLocked) {
        this.mpWaitingLabel = 'Opponent struck · lock your dive!';
      } else if (params.defenderLocked && !params.shotSubmitted) {
        this.mpWaitingLabel = 'Position locked · waiting for opponent shot...';
      }
    }
    this.pushHud();
  }

  public applyRemoteShotResult(params: {
    turnNumber: number;
    shotPlan: MpResolvedShotData;
    kickRecord: KickRecord;
    userGoals: number;
    oppGoals: number;
    userSaves: number;
    allKicks: KickRecord[];
    summaryIfComplete: MatchSummary | null;
  }): void {
    if (params.turnNumber !== this.turnNumber) return;
    this.mpWaitingLabel = null;
    this.mpDefendDeadlineMs = null;
    this.mpPendingKickRecord = params.kickRecord;
    this.mpPendingScores = {
      userGoals: params.userGoals,
      oppGoals: params.oppGoals,
      userSaves: params.userSaves,
    };
    this.mpPendingAllKicks = params.allKicks;
    this.mpPendingSummary = params.summaryIfComplete;
    this.mpResultReadySent = false;

    this.shot = {
      ...params.shotPlan,
      recordedSwipe: [],
    };
    this.ballSpin = params.shotPlan.curveNormalized;
    this.step = 'RUNUP';
    this.stepTimer = 0;
    this.attackerProgress = 0;
    this.hasPassedGoalLine = false;
    this.impactTriggered = false;
    this.pushHud();
  }

  private computeCompletedSummary(): MatchSummary | null {
    if (this.isMultiplayer && this.callbacks.multiplayer) {
      return this.mpPendingSummary;
    }

    const userTaken = this.userKicks.length;
    const oppTaken = this.oppKicks.length;
    const status = evaluateShootoutResult({
      aGoals: this.userGoals,
      bGoals: this.oppGoals,
      aTaken: userTaken,
      bTaken: oppTaken,
      regRounds: TOTAL_KICKS,
      maxRounds: MAX_SHOOTOUT_KICKS,
    });

    if (!status.isComplete || !status.winner) {
      return null;
    }

    const winner: 'USER' | 'OPP' | 'DRAW' =
      status.winner === 'A' ? 'USER' : status.winner === 'B' ? 'OPP' : 'DRAW';
    return {
      id: `${Date.now()}`,
      playedAt: Date.now(),
      userTeamId: this.userTeam.id,
      userTeamName: this.userTeam.name,
      userTeamCode: this.userTeam.code,
      oppTeamId: this.oppTeam.id,
      oppTeamName: this.oppTeam.name,
      oppTeamCode: this.oppTeam.code,
      firstShooter: this.firstShooter,
      userGoals: this.userGoals,
      oppGoals: this.oppGoals,
      userSaves: this.userSaves,
      roundsPlayed: Math.max(userTaken, oppTaken),
      winner,
      kicks: [...this.allKicks],
    };
  }

  public advanceFromCelebration(): void {
    if (this.step !== 'CELEBRATION' || !this.celebration) return;
    const summary = this.celebration.pendingSummary;
    this.celebration = null;
    this.mpPendingSummary = null;
    sound.stopCelebration();
    this.callbacks.onMatchComplete(summary);
  }

  public advanceFromResult(): void {
    if (this.step === 'CELEBRATION') {
      this.advanceFromCelebration();
      return;
    }
    if (this.step !== 'RESULT') return;

    if (this.isMultiplayer && this.callbacks.multiplayer) {
      if (this.mpPendingSummary) {
        const done = this.mpPendingSummary;
        this.mpPendingSummary = null;
        this.callbacks.onMatchComplete(done);
        return;
      }
      if (!this.mpResultReadySent) {
        this.mpResultReadySent = true;
        this.mpWaitingLabel = 'Waiting for next turn...';
        this.callbacks.multiplayer.onReadyNext(this.turnNumber);
        this.pushHud();
      }
      return;
    }

    const summary = this.computeCompletedSummary();
    if (summary) {
      this.callbacks.onMatchComplete(summary);
      return;
    }

    this.setupTurn(this.turnNumber + 1);
  }

  private setupTurn(turnNum: number): void {
    this.turnNumber = turnNum;
    this.roundNumber = Math.ceil(turnNum / 2);
    const secondShooter: TurnSide = this.firstShooter === 'USER' ? 'OPP' : 'USER';
    this.activeSide = turnNum % 2 === 1 ? this.firstShooter : secondShooter;

    // Select the next unique player in the 11-player shootout order (never repeating the chosen 5)
    const idx = this.roundNumber - 1;
    if (this.activeSide === 'USER') {
      this.attacker = this.userOrder[Math.min(idx, this.userOrder.length - 1)];
      this.keeper = this.oppTeam.goalkeeper;
      this.step = 'SWIPE';
    } else {
      this.attacker = this.oppOrder[Math.min(idx, this.oppOrder.length - 1)];
      this.keeper = this.userTeam.goalkeeper;
      this.step = 'DEFEND_CHOICE';
    }

    this.stepTimer = 0;
    this.defendChoice = 0;
    this.userLockedChoice = false;
    this.defendHoverZone = null;
    this.defendLastX = null;
    this.defendAccumDx = 0;

    this.isSwiping = false;
    this.activePointerId = null;
    this.swipePoints = [];
    this.fadeRibbonAlpha = 0;
    this.fadeRibbonPoints = [];
    this.lastSwipeHint = null;

    this.ballPos = { x: 0, y: BALL_RADIUS, z: SPOT_Z };
    this.ballVel = { x: 0, y: 0, z: 0 };
    this.ballSpin = 0;
    this.hasPassedGoalLine = false;
    this.impactTriggered = false;
    this.trail = [];
    this.shot = null;

    this.attackerProgress = 0;
    this.keeperX = 0;
    this.keeperY = 0;
    this.keeperDiveAmount = 0;
    this.keeperDiveAngle = 0;
    this.netRippleStrength = 0;
    this.postShake = 0;

    sound.playWhistle();
    this.pushHud();
  }

  private startAiOpponentRunup(): void {
    const plan = this.buildAiOpponentShotPlan(this.defendChoice);
    this.shot = plan;
    this.ballSpin = plan.curveNormalized;
    this.step = 'RUNUP';
    this.stepTimer = 0;
    this.attackerProgress = 0;
    this.pushHud();
  }

  // ===================== GESTURE / SWIPE ANALYSIS =====================

  private analyzeSwipe(points: Vec2[]): {
    valid: boolean;
    hint: 'straight' | 'curve-left' | 'curve-right';
    curveNormalized: number;
    targetX: number;
    targetY: number;
    power: number;
    speedKmh: number;
  } {
    if (points.length < 2) {
      return {
        valid: false,
        hint: 'straight',
        curveNormalized: 0,
        targetX: 0,
        targetY: 1,
        power: 0.4,
        speedKmh: 85,
      };
    }

    const start = points[0];
    const end = points[points.length - 1];
    const chordDx = end.x - start.x;
    const chordDy = start.y - end.y; // positive = swiped UP toward goal
    const chordLen = Math.hypot(chordDx, chordDy);

    // Require a deliberate upward/forward stroke (ignore tiny taps or pure downward drags)
    if (chordLen < 32 || chordDy < 18) {
      return {
        valid: false,
        hint: 'straight',
        curveNormalized: 0,
        targetX: 0,
        targetY: 1,
        power: 0.4,
        speedKmh: 85,
      };
    }

    // Total path length & swipe speed (px/sec)
    let pathLen = 0;
    for (let i = 1; i < points.length; i++) {
      pathLen += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }
    const elapsedSec = Math.max(0.06, (end.t - start.t) / 1000);
    const swipeSpeed = clamp(pathLen / elapsedSec, 120, 2600);

    // 1. Exact signed perpendicular bow from the straight chord line!
    // Unit normal pointing RIGHT of the upward chord vector (chordDx, -chordDy)
    const dirX = chordDx / chordLen;
    const dirY = (end.y - start.y) / chordLen; // screen coords (+Y down)
    const normRightX = -dirY; // when swiping up (dirY = -1), normRightX = +1 (right)
    const normRightY = dirX;

    let maxSignedDev = 0;
    let absMaxDev = 0;
    let signedArea = 0;

    for (let i = 1; i < points.length - 1; i++) {
      const px = points[i].x - start.x;
      const py = points[i].y - start.y;
      // Signed perpendicular offset in pixels (+ means bowed RIGHT, - means bowed LEFT)
      const dev = px * normRightX + py * normRightY;
      signedArea += dev;
      if (Math.abs(dev) > absMaxDev) {
        absMaxDev = Math.abs(dev);
        maxSignedDev = dev;
      }
    }

    // Deadzone so an almost-straight stroke shoots truly straight!
    const devRatio = absMaxDev / Math.max(70, chordLen);
    let curveNormalized = 0;
    if (devRatio > 0.065) {
      // Combine peak bow with average area sign so subtle wobbles don't flip curve side
      const sign = signedArea >= 0 ? 1 : -1;
      const strength = clamp((devRatio - 0.065) / 0.28, 0, 1);
      curveNormalized = sign * strength;
      // Blend toward peak bow if clean C-curve
      if (Math.sign(maxSignedDev) === sign) {
        curveNormalized = clamp(sign * Math.pow(strength, 0.88), -1, 1);
      }
    }

    const hint: 'straight' | 'curve-left' | 'curve-right' =
      curveNormalized > 0.14
        ? 'curve-right'
        : curveNormalized < -0.14
        ? 'curve-left'
        : 'straight';

    // 2. Horizontal goal target directly from user's chord angle & endpoint relative to goal!
    const pGoalLeft = this.project(-GOAL_HALF_W, 0, 0);
    const pGoalRight = this.project(GOAL_HALF_W, 0, 0);
    const goalPxWidth = Math.max(180, pGoalRight.sx - pGoalLeft.sx);

    // Angle component (slope of user's stroke) — works identically whether you start on the ball OR anywhere on trackpad!
    const angleRatio = chordDx / Math.max(85, chordDy * 0.92);
    // Slight blend with actual goal-screen landing X if the user explicitly dragged all the way into the goal mouth
    const startBall = this.project(0, BALL_RADIUS, SPOT_Z);
    const startedNearBall = Math.hypot(start.x - startBall.sx, start.y - startBall.sy) < 130;

    let targetX: number;
    if (startedNearBall && end.y < this.project(0, 0, 0).sy + 45) {
      // User literally drew from the ball into a specific spot on the goal net!
      const goalCenter = (pGoalLeft.sx + pGoalRight.sx) * 0.5;
      const directX = ((end.x - goalCenter) / (goalPxWidth * 0.5)) * GOAL_HALF_W;
      const angleX = angleRatio * GOAL_HALF_W * 1.15;
      targetX = lerp(angleX, directX, 0.72);
    } else {
      // Trackpad-style relative swipe anywhere on the screen: pure move angle!
      targetX = angleRatio * GOAL_HALF_W * 1.12;
    }

    // Clamp modestly outside posts so wild swipes can genuinely go wide!
    targetX = clamp(targetX, -GOAL_HALF_W - 1.35, GOAL_HALF_W + 1.35);

    // 3. Vertical height directly from swipe length & upward reach!
    const refHeight = Math.max(180, this.height * 0.42);
    const lengthNorm = clamp((chordLen - 45) / (refHeight * 0.85), 0, 1.38);
    const speedNorm = clamp((swipeSpeed - 220) / 1450, 0, 1);

    // Short slow swipe -> low roller, medium swipe -> mid/upper corner, very long fast swipe -> high/over bar
    const power = clamp(lengthNorm * 0.56 + speedNorm * 0.44, 0.14, 1.0);
    let targetY = 0.24 + lengthNorm * 1.98 + (speedNorm > 0.82 ? (speedNorm - 0.82) * 1.65 : 0);

    // If user drew directly into the goal from the ball, respect exact vertical aim height too!
    if (startedNearBall && end.y < this.project(0, 0, 0).sy + 18) {
      const pTop = this.project(0, GOAL_H, 0);
      const pBot = this.project(0, 0, 0);
      const directY = clamp(
        ((pBot.sy - end.y) / Math.max(60, pBot.sy - pTop.sy)) * GOAL_H,
        BALL_RADIUS,
        GOAL_H + 1.1
      );
      targetY = lerp(targetY, directY, 0.68);
    }

    targetY = clamp(targetY, BALL_RADIUS, GOAL_H + 1.15);

    // Shot speed (km/h) strictly driven by attacker's SHO (65%) and PHY (35%) ratings across the full player range (GK/DF -> ST)
    const speedKmh = computeShotSpeedKmh(this.attacker.stats, power);

    return {
      valid: true,
      hint,
      curveNormalized,
      targetX,
      targetY,
      power,
      speedKmh,
    };
  }

  private buildShotPlanFromSwipe(points: Vec2[]): ShotPlan | null {
    const res = this.analyzeSwipe(points);
    if (!res.valid) return null;

    const core = resolveSwipeShotPlan({
      attacker: this.attacker,
      keeper: this.keeper,
      roundNumber: this.roundNumber,
      swipe: {
        targetX: res.targetX,
        targetY: res.targetY,
        curveNormalized: res.curveNormalized,
        power: res.power,
      },
    });

    return {
      ...core,
      recordedSwipe: [...points],
    };
  }

  // (Offline shot plan logic delegates to shared penaltyMath.ts above)

  // AI Opponent penalty kick strictly driven by attacker's stats vs user's manual Left / Stay / Right dive
  private buildAiOpponentShotPlan(userDiveDir: KeeperChoice): ShotPlan {
    const atkStats = this.attacker.stats;
    const powerRating = atkStats.sho * 0.65 + atkStats.phy * 0.35;
    const precRating = atkStats.sho * 0.6 + atkStats.pas * 0.4;
    const curveRating = atkStats.pas * 0.55 + atkStats.dri * 0.45;
    const compRating = atkStats.sho * 0.45 + atkStats.dri * 0.3 + atkStats.pas * 0.25;

    // Pick intended corner/zone (realistic spread across Left, Center, Right)
    const r = Math.random();
    const aimedZone: KeeperChoice = r < 0.42 ? -1 : r < 0.84 ? 1 : 0;

    // Higher shooting/composure players tuck penalties tighter into corners
    const cornerQuality = clamp((precRating - 70) / 24, 0.25, 1.0);
    let finalX: number;
    let finalY: number;

    if (aimedZone === 0) {
      finalX = (Math.random() - 0.5) * 1.1;
      finalY = lerp(0.65, 1.75, Math.random());
    } else {
      const edgeOffset = lerp(1.6, 3.22, 0.35 + Math.random() * 0.65 * cornerQuality);
      finalX = aimedZone * edgeOffset;
      // Top corner vs low driven
      finalY =
        Math.random() < 0.48
          ? lerp(0.28, 0.92, Math.random())
          : lerp(1.38, 2.15, Math.random() * cornerQuality + 0.15);
    }

    // Small realistic miss/post probability inversely proportional to attacker rating
    const pressure = this.roundNumber >= 4 ? (this.roundNumber >= 5 ? 1.25 : 1.1) : 1.0;
    const missRisk = clamp((92 - compRating) / 140, 0.03, 0.14) * pressure;
    if (Math.random() < missRisk) {
      if (Math.random() < 0.55 && aimedZone !== 0) {
        finalX = aimedZone * (GOAL_HALF_W + 0.22 + Math.random() * 0.55);
      } else {
        finalY = GOAL_H + 0.2 + Math.random() * 0.55;
      }
    }

    // Realistic curve & speed driven by attacker attributes across full player range
    const curveMax = clamp((curveRating - 46) / 48, 0.12, 1.0);
    const curveNormalized =
      aimedZone === 0
        ? (Math.random() - 0.5) * 0.25
        : Number((aimedZone * (0.2 + Math.random() * 0.55) * curveMax).toFixed(2));
    const power = clamp(0.55 + Math.random() * 0.42, 0.45, 0.98);
    const maxSpeed = 96 + (powerRating - 70) * 1.45;
    const speedKmh = Math.round(lerp(66, clamp(maxSpeed, 72, 132), power));
    const flightDuration = clamp(12.2 / (speedKmh / 3.6) + 0.12, 0.4, 0.92);

    const curveMaxMeters = 1.2 + curveMax * 1.9;
    const controlX = lerp(0, finalX, 0.5) + curveNormalized * curveMaxMeters;
    const controlY = lerp(BALL_RADIUS, finalY, 0.56) + 0.24 + (1 - power) * 0.35;
    const controlZ = SPOT_Z * 0.52;

    const base = this.evaluateOutcome(
      finalX,
      finalY,
      curveNormalized,
      speedKmh,
      flightDuration,
      userDiveDir,
      true
    );

    return {
      finalX,
      finalY,
      controlX,
      controlY,
      controlZ,
      curveNormalized,
      power,
      speedKmh,
      flightDuration,
      outcome: base.outcome,
      label: base.label,
      keeperDiveDir: userDiveDir,
      keeperTargetX: base.keeperTargetX,
      keeperTargetY: base.keeperTargetY,
      keeperDelay: base.keeperDelay,
      postImpactType: base.postImpactType,
      postImpactX: base.postImpactX,
      postImpactY: base.postImpactY,
      recordedSwipe: [],
    };
  }

  private evaluateOutcome(
    finalX: number,
    finalY: number,
    curveNormalized: number,
    speedKmh: number,
    flightDuration: number,
    keeperDiveDir: KeeperChoice,
    isUserKeeper: boolean
  ) {
    return evaluateShotOutcome({
      keeperStats: this.keeper.stats,
      keeperShortName: this.keeper.shortName,
      finalX,
      finalY,
      curveNormalized,
      speedKmh,
      flightDuration,
      keeperDiveDir,
      isUserKeeper,
    });
  }

  private describeShot(x: number, y: number, curve: number): string {
    return describeShot(x, y, curve);
  }

  // ===================== PROJECTION & RESIZE =====================

  private project(x: number, y: number, z: number): Projected {
    const dx = x;
    const dy = y - this.camY;
    const fwd = this.camZ - z; // positive distance in front of camera
    const cosP = Math.cos(this.camPitch);
    const sinP = Math.sin(this.camPitch);
    // Rotate slightly downward: pitch > 0 tilts forward vector down so targetY projects to horizonY
    const ry = dy * cosP + fwd * sinP;
    const rz = fwd * cosP - dy * sinP;
    const safeDepth = Math.max(0.5, rz);
    const scale = this.focal / safeDepth;
    return {
      sx: this.width * 0.5 + dx * scale,
      sy: this.horizonY - ry * scale,
      scale,
      depth: safeDepth,
    };
  }

  public resize(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width));
    const h = Math.max(240, Math.round(rect.height));

    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = w;
    this.height = h;
    this.canvas.width = Math.floor(w * this.dpr);
    this.canvas.height = Math.floor(h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Smoothly zoom and frame portrait/mobile viewports while keeping desktop (aspect >= 1.05) unchanged
    const aspect = w / h;
    const portraitT = clamp((1.05 - aspect) / 0.35, 0, 1);
    this.portraitT = portraitT;

    const desktopFocal = Math.min(w * 1.62, h * 2.88);
    const desktopHorizonY = h * 0.425;
    const desktopCamZ = CAM_Z;
    const desktopCamY = CAM_Y;
    const desktopTargetY = CAM_TARGET_Y;

    const portraitFocal = w * 1.66;
    const portraitCamZ = 16.0;
    const portraitCamY = 1.56;
    const portraitTargetY = 0.92;
    const portraitPitch = Math.atan2(portraitCamY - portraitTargetY, portraitCamZ);

    // Anchor crossbar below the mobile scorecard on every phone height
    const dyBar = GOAL_H - portraitCamY;
    const ryBar = dyBar * Math.cos(portraitPitch) + portraitCamZ * Math.sin(portraitPitch);
    const rzBar = portraitCamZ * Math.cos(portraitPitch) - dyBar * Math.sin(portraitPitch);
    const barScale = portraitFocal / Math.max(0.5, rzBar);
    const targetBarY = clamp(h * 0.255, 130, h * 0.305);
    const portraitHorizonY = targetBarY + ryBar * barScale;

    this.focal = lerp(desktopFocal, portraitFocal, portraitT);
    this.horizonY = lerp(desktopHorizonY, portraitHorizonY, portraitT);
    this.camZ = lerp(desktopCamZ, portraitCamZ, portraitT);
    this.camY = lerp(desktopCamY, portraitCamY, portraitT);
    const targetY = lerp(desktopTargetY, portraitTargetY, portraitT);
    this.camPitch = Math.atan2(this.camY - targetY, this.camZ);

    this.buildCrowdCache();
  }

  // Build crisp daylight stadium stands + dense crowd onto an offscreen canvas once per resize
  private buildCrowdCache(): void {
    const w = this.width;
    const h = Math.max(120, Math.floor(this.project(0, 0, -2.2).sy + 14));
    const off = document.createElement('canvas');
    off.width = Math.floor(w * this.dpr);
    off.height = Math.floor(h * this.dpr);
    const c = off.getContext('2d');
    if (!c) return;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Concrete terraced stadium bowl background
    const baseGrad = c.createLinearGradient(0, 0, 0, h);
    baseGrad.addColorStop(0, '#9CA3AF');
    baseGrad.addColorStop(0.5, '#B2B8C0');
    baseGrad.addColorStop(1, '#717882');
    c.fillStyle = baseGrad;
    c.fillRect(0, 0, w, h);

    // Terraced seating steps (horizontal concrete rows)
    const rowH = Math.max(18, h / 11);
    for (let y = 0; y < h; y += rowH) {
      c.fillStyle = 'rgba(0, 0, 0, 0.22)';
      c.fillRect(0, y, w, 3);
      c.fillStyle = 'rgba(255, 255, 255, 0.14)';
      c.fillRect(0, y + 3, w, 2);
    }

    // Stairwell concrete aisles
    const aisleSpacing = Math.max(180, w / 5);
    for (let ax = aisleSpacing * 0.6; ax < w; ax += aisleSpacing) {
      c.fillStyle = 'rgba(203, 213, 225, 0.52)';
      c.fillRect(ax - 12, 0, 24, h);
      c.fillStyle = 'rgba(15, 23, 42, 0.18)';
      c.fillRect(ax - 12, 0, 3, h);
      c.fillRect(ax + 9, 0, 3, h);
    }

    // Dense colorful spectators matching sunny European matchday atmosphere
    const shirtColors = [
      '#1E293B', '#F8FAFC', '#DC2626', '#2563EB', '#16A34A',
      '#7C3AED', '#EA580C', '#FACC15', '#EC4899', '#0F766E',
      '#64748B', '#9333EA', '#84CC16', '#38BDF8', '#991B1B',
    ];
    const skinTones = ['#EBC4A6', '#D49E7A', '#B57C58', '#6B442A', '#F1D4BE'];

    let seedIdx = 1;
    const rows = Math.ceil(h / (rowH * 0.92));
    for (let r = 0; r < rows; r++) {
      const sy = r * rowH * 0.92 + 12;
      const stepX = Math.max(14, 18 - r * 0.25);
      const count = Math.ceil(w / stepX);
      for (let i = 0; i < count; i++) {
        const rand = seeded(seedIdx++);
        if (rand < 0.08) continue; // occasional empty concrete seat
        const sx = i * stepX + (seeded(seedIdx++) - 0.5) * 8;
        const sizeScale = 0.85 + r * 0.035;
        const bodyW = 10 * sizeScale;
        const bodyH = 18 * sizeScale;
        const color = shirtColors[Math.floor(seeded(seedIdx++) * shirtColors.length)];
        const skin = skinTones[Math.floor(seeded(seedIdx++) * skinTones.length)];
        const hair = seeded(seedIdx++) > 0.45 ? '#1C1917' : '#573B26';

        // Shoulders & torso
        c.fillStyle = color;
        c.beginPath();
        c.roundRect(sx - bodyW * 0.5, sy + 2, bodyW, bodyH, 3);
        c.fill();

        // Subtle torso highlight
        c.fillStyle = 'rgba(0,0,0,0.16)';
        c.fillRect(sx, sy + 3, bodyW * 0.5, bodyH - 2);

        // Head
        c.fillStyle = skin;
        c.beginPath();
        c.arc(sx, sy - 2, 3.6 * sizeScale, 0, Math.PI * 2);
        c.fill();

        // Hair cap
        c.fillStyle = hair;
        c.beginPath();
        c.arc(sx, sy - 3.2, 3.6 * sizeScale, Math.PI, Math.PI * 2);
        c.fill();
      }
    }

    // Occasional team banner hanging on upper rail
    const bannerX = w * 0.77;
    c.fillStyle = '#1E3A8A';
    c.fillRect(bannerX, h * 0.26, 46, 62);
    c.fillStyle = '#93C5FD';
    c.fillRect(bannerX + 4, h * 0.26 + 4, 38, 10);
    c.fillStyle = '#F8FAFC';
    c.font = '800 22px "Barlow Condensed", sans-serif';
    c.textAlign = 'center';
    c.fillText('94', bannerX + 23, h * 0.26 + 44);

    // Steel stadium stanchions & horizontal safety railing fence
    const fenceTop = h * 0.54;
    c.strokeStyle = 'rgba(226, 232, 240, 0.72)';
    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(0, fenceTop);
    c.lineTo(w, fenceTop);
    c.moveTo(0, fenceTop + 18);
    c.lineTo(w, fenceTop + 18);
    c.stroke();

    c.strokeStyle = 'rgba(100, 116, 139, 0.58)';
    c.lineWidth = 1;
    for (let x = 0; x < w; x += 12) {
      c.beginPath();
      c.moveTo(x, fenceTop);
      c.lineTo(x, h);
      c.stroke();
    }

    // Thick vertical structural barrier posts
    c.fillStyle = 'rgba(148, 163, 184, 0.78)';
    for (let x = w * 0.14; x < w; x += w * 0.24) {
      c.fillRect(x - 3, fenceTop - 6, 6, h - fenceTop + 6);
    }

    // Subtle sunlit top gradient for atmospheric depth
    const topLight = c.createLinearGradient(0, 0, 0, h);
    topLight.addColorStop(0, 'rgba(255, 252, 240, 0.12)');
    topLight.addColorStop(0.75, 'rgba(0, 0, 0, 0.04)');
    topLight.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
    c.fillStyle = topLight;
    c.fillRect(0, 0, w, h);

    this.crowdCache = off;
    this.crowdCacheW = w;
    this.crowdCacheH = h;
  }

  // ===================== POINTER, KEYBOARD & TRACKPAD EVENTS =====================

  private zoneFromScreenX(screenX: number): KeeperChoice {
    const leftEdge = this.width * 0.38;
    const rightEdge = this.width * 0.62;
    if (screenX < leftEdge) return -1;
    if (screenX > rightEdge) return 1;
    return 0;
  }

  private handlePointerDown = (e: PointerEvent): void => {
    sound.unlock();
    if (this.step === 'CELEBRATION' && this.stepTimer > 1.1) {
      this.advanceFromCelebration();
      return;
    }
    if (this.step === 'RESULT' && this.stepTimer > 0.4) {
      this.advanceFromResult();
      return;
    }

    const rect = this.canvas.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;

    // Defending turn: tap/click left, center, or right side of the goal to dive/stay!
    if (this.step === 'DEFEND_CHOICE') {
      const zone = this.zoneFromScreenX(lx);
      this.setDefendChoice(zone, true);
      return;
    }
    if (this.step === 'RUNUP' && this.activeSide === 'OPP') {
      const zone = this.zoneFromScreenX(lx);
      this.setDefendChoice(zone, false);
      return;
    }

    if (this.step !== 'SWIPE') return;
    if (this.isMultiplayer && this.mpShotSubmitted) return;

    this.canvas.setPointerCapture?.(e.pointerId);
    const pt: Vec2 = {
      x: lx,
      y: ly,
      t: performance.now(),
    };
    this.isSwiping = true;
    this.activePointerId = e.pointerId;
    this.swipePoints = [pt];
    this.lastSwipeHint = null;
    this.pushHud();
  };

  private applyDefendMotionDelta(dx: number): void {
    const threshold = 22;
    this.defendAccumDx = clamp(this.defendAccumDx + dx, -95, 95);
    const nextChoice: KeeperChoice =
      this.defendAccumDx <= -threshold
        ? -1
        : this.defendAccumDx >= threshold
        ? 1
        : 0;

    if (nextChoice !== this.defendChoice) {
      this.defendChoice = nextChoice;
      this.defendHoverZone = nextChoice;
      this.userLockedChoice = true;
      if (this.isMultiplayer && this.callbacks.multiplayer && nextChoice !== this.mpLastSentChoice) {
        this.mpLastSentChoice = nextChoice;
        this.callbacks.multiplayer.onKeeperChoice(this.turnNumber, nextChoice, this.mpLastSentLocked);
      }
      this.pushHud();
    }
  }

  private handleDefendTrackpadMove = (e: PointerEvent): void => {
    if (this.activeSide !== 'OPP') return;
    if (this.step !== 'DEFEND_CHOICE' && this.step !== 'RUNUP') return;

    if (this.defendLastX === null) {
      this.defendLastX = e.clientX;
      return;
    }
    const dx = e.clientX - this.defendLastX;
    this.defendLastX = e.clientX;
    if (Math.abs(dx) < 0.5) return;

    this.applyDefendMotionDelta(dx);
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.activeSide === 'OPP' && (this.step === 'DEFEND_CHOICE' || this.step === 'RUNUP')) {
      return;
    }

    const rect = this.canvas.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;

    if (!this.isSwiping || e.pointerId !== this.activePointerId) return;
    const pt: Vec2 = {
      x: lx,
      y: ly,
      t: performance.now(),
    };
    const prev = this.swipePoints[this.swipePoints.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 4) {
      this.swipePoints.push(pt);
      if (this.swipePoints.length >= 4) {
        const preview = this.analyzeSwipe(this.swipePoints);
        if (preview.valid && preview.hint !== this.lastSwipeHint) {
          this.lastSwipeHint = preview.hint;
          this.pushHud();
        }
      }
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (!this.isSwiping || e.pointerId !== this.activePointerId) return;
    this.canvas.releasePointerCapture?.(e.pointerId);
    this.isSwiping = false;
    this.activePointerId = null;

    if (this.isMultiplayer && this.callbacks.multiplayer) {
      const analyzed = this.analyzeSwipe(this.swipePoints);
      if (!analyzed.valid) {
        this.swipePoints = [];
        this.lastSwipeHint = null;
        this.pushHud();
        return;
      }
      this.fadeRibbonPoints = [...this.swipePoints];
      this.fadeRibbonAlpha = 1.0;
      this.swipePoints = [];
      this.mpShotSubmitted = true;
      this.mpWaitingLabel = 'Shot sent · waiting for opponent keeper...';
      sound.playAimLock();
      this.callbacks.multiplayer.onSubmitShot(this.turnNumber, {
        targetX: analyzed.targetX,
        targetY: analyzed.targetY,
        curveNormalized: analyzed.curveNormalized,
        power: analyzed.power,
      });
      this.pushHud();
      return;
    }

    const plan = this.buildShotPlanFromSwipe(this.swipePoints);
    if (!plan) {
      // Short/accidental tap: cancel cleanly so user can draw again
      this.swipePoints = [];
      this.lastSwipeHint = null;
      this.pushHud();
      return;
    }

    // Keep the drawn ribbon briefly glowing as attacker runs up and ball launches!
    this.fadeRibbonPoints = [...this.swipePoints];
    this.fadeRibbonAlpha = 1.0;
    this.swipePoints = [];
    this.shot = plan;
    this.ballSpin = plan.curveNormalized;
    this.step = 'RUNUP';
    this.stepTimer = 0;
    this.attackerProgress = 0;
    sound.playAimLock();
    this.pushHud();
  };

  private handlePointerCancel = (): void => {
    this.isSwiping = false;
    this.activePointerId = null;
    this.swipePoints = [];
    this.pushHud();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.step === 'CELEBRATION' && this.stepTimer > 1.1 && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      this.advanceFromCelebration();
      return;
    }
    if (this.step === 'RESULT' && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      this.advanceFromResult();
      return;
    }

    if (
      this.activeSide === 'OPP' &&
      (this.step === 'DEFEND_CHOICE' || this.step === 'RUNUP')
    ) {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        this.setDefendChoice(-1, this.step === 'DEFEND_CHOICE');
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        this.setDefendChoice(1, this.step === 'DEFEND_CHOICE');
      } else if (
        e.key === 'ArrowDown' ||
        e.key === 'ArrowUp' ||
        e.key === 's' ||
        e.key === 'S' ||
        e.key === 'w' ||
        e.key === 'W' ||
        e.key === ' '
      ) {
        e.preventDefault();
        this.setDefendChoice(0, this.step === 'DEFEND_CHOICE');
      }
    }
  };

  private handleResize = (): void => {
    this.resize();
  };

  private attachEvents(): void {
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointercancel', this.handlePointerCancel);
    window.addEventListener('pointermove', this.handleDefendTrackpadMove);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    window.visualViewport?.addEventListener('resize', this.handleResize);

    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this.resizeObserver = new ResizeObserver(() => {
        this.resize();
      });
      this.resizeObserver.observe(this.canvas.parentElement);
    }

    this.postMountRafId = requestAnimationFrame(() => {
      this.postMountRafId = null;
      if (!this.destroyed) {
        this.resize();
      }
    });
  }

  private detachEvents(): void {
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerCancel);
    window.removeEventListener('pointermove', this.handleDefendTrackpadMove);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
    window.visualViewport?.removeEventListener('resize', this.handleResize);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }

  // ===================== SIMULATION LOOP =====================

  private loop = (now: number): void => {
    if (this.destroyed) return;
    const parent = this.canvas.parentElement;
    if (parent) {
      const rect = parent.getBoundingClientRect();
      const pw = Math.max(320, Math.round(rect.width));
      const ph = Math.max(240, Math.round(rect.height));
      if (Math.abs(pw - this.width) > 1 || Math.abs(ph - this.height) > 1) {
        this.resize();
      }
    }
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.clock += dt;

    this.update(dt);
    this.render();
    this.rafId = requestAnimationFrame(this.loop);
  };

  private update(dt: number): void {
    this.stepTimer += dt;
    this.keeperSwayPhase += dt * 3.1;

    if (this.fadeRibbonAlpha > 0) {
      this.fadeRibbonAlpha = Math.max(0, this.fadeRibbonAlpha - dt * 1.15);
    }
    if (this.netRippleStrength > 0) {
      this.netRippleTime += dt;
      this.netRippleStrength = Math.max(0, this.netRippleStrength - dt * 0.9);
    }
    if (this.postShake > 0) {
      this.postShake = Math.max(0, this.postShake - dt * 3.5);
    }
    if (this.screenShake > 0) {
      this.screenShake = Math.max(0, this.screenShake - dt * 4.5);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 9.8 * dt * (p.kind === 'confetti' ? 0.28 : 0.78);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.02) {
        p.y = 0.02;
        p.vy *= -0.35;
        p.vx *= 0.7;
        p.vz *= 0.7;
      }
    }

    for (let i = this.trail.length - 1; i >= 0; i--) {
      this.trail[i].age += dt;
      if (this.trail[i].age > 0.42) {
        this.trail.splice(i, 1);
      }
    }

    if (this.step === 'SWIPE') {
      // Keeper stays ready and subtly rocks weight left/right
      this.keeperX = Math.sin(this.keeperSwayPhase) * 0.11;
      this.keeperY = Math.abs(Math.sin(this.keeperSwayPhase * 2)) * 0.035;
    } else if (this.step === 'DEFEND_CHOICE') {
      // User controls goalkeeper directly with trackpad/mouse pad horizontal motion:
      // slide left -> move left, slide right -> move right, do nothing -> stay still in center
      const targetX = this.defendChoice * 0.62;
      this.keeperX = lerp(this.keeperX, targetX, Math.min(1, dt * 11));
      this.keeperY =
        this.defendChoice === 0
          ? 0.008
          : Math.abs(Math.sin(this.keeperSwayPhase * 2)) * 0.025;

      if (this.isMultiplayer) {
        this.pushHud();
      } else if (this.stepTimer >= this.defendCountdownDur) {
        this.startAiOpponentRunup();
      } else {
        this.pushHud();
      }
    } else if (this.step === 'RUNUP' && this.shot) {
      // Run-up stride speed strictly reflects player's PAC (or GK speed) rating across full range
      const pacNorm = clamp((this.attacker.stats.pac - 30) / 68, 0, 1);
      const runDur = this.activeSide === 'OPP' ? lerp(0.84, 0.52, pacNorm) : lerp(0.72, 0.38, pacNorm);
      this.attackerProgress = this.stepTimer / runDur;

      if (this.activeSide === 'OPP' && !this.isMultiplayer) {
        // Offline user goalkeeper tracks live Left/Stay/Right trackpad or button choice during opponent run-up
        this.keeperX = lerp(this.keeperX, this.defendChoice * 0.68, Math.min(1, dt * 12));
      } else if (this.attackerProgress > 0.65) {
        this.keeperX = lerp(0, this.shot.keeperDiveDir * 0.2, (this.attackerProgress - 0.65) / 0.35);
      }

      if (this.stepTimer >= runDur) {
        // Offline mode: lock in user's latest Left/Stay/Right choice at exact moment of strike!
        if (!this.isMultiplayer && this.activeSide === 'OPP' && this.shot.keeperDiveDir !== this.defendChoice) {
          const updated = this.evaluateOutcome(
            this.shot.finalX,
            this.shot.finalY,
            this.shot.curveNormalized,
            this.shot.speedKmh,
            this.shot.flightDuration,
            this.defendChoice,
            true
          );
          this.shot = {
            ...this.shot,
            outcome: updated.outcome,
            label: updated.label,
            keeperDiveDir: this.defendChoice,
            keeperTargetX: updated.keeperTargetX,
            keeperTargetY: updated.keeperTargetY,
            keeperDelay: updated.keeperDelay,
            postImpactType: updated.postImpactType,
            postImpactX: updated.postImpactX,
            postImpactY: updated.postImpactY,
          };
        }

        this.step = 'FLIGHT';
        this.stepTimer = 0;
        sound.playKick(Math.round(this.shot.power * 100));
        this.spawnGrassBurst(0, 0.04, SPOT_Z);
        this.pushHud();
      }
    } else if (this.step === 'FLIGHT' && this.shot) {
      this.attackerProgress = 1 + this.stepTimer * 1.9;
      this.ballRot += dt * (12 + this.shot.power * 18 + Math.abs(this.ballSpin) * 14);

      if (this.stepTimer >= this.shot.keeperDelay) {
        const diveElapsed = this.stepTimer - this.shot.keeperDelay;
        const diveT = clamp(diveElapsed / 0.36, 0, 1);
        const eased = easeOutCubic(diveT);
        this.keeperX = lerp(0, this.shot.keeperTargetX, eased);
        this.keeperY =
          Math.sin(eased * Math.PI * 0.72) * Math.max(0.2, this.shot.keeperTargetY - 0.78);
        if (this.shot.keeperDiveDir !== 0) {
          this.keeperDiveAmount = eased;
          this.keeperDiveAngle = this.shot.keeperDiveDir * eased * (Math.PI * 0.43);
        } else {
          this.keeperDiveAmount = eased * 0.35;
          this.keeperDiveAngle = 0;
        }
      }

      if (!this.hasPassedGoalLine) {
        const t = clamp(this.stepTimer / this.shot.flightDuration, 0, 1);
        // EXACT 3D quadratic Bezier curve driven directly by user's trackpad/mouse swipe!
        const p0: Vec3 = { x: 0, y: BALL_RADIUS, z: SPOT_Z };
        const p1: Vec3 = {
          x: this.shot.controlX,
          y: this.shot.controlY,
          z: this.shot.controlZ,
        };
        const p2: Vec3 = { x: this.shot.finalX, y: this.shot.finalY, z: 0 };
        this.ballPos = quadBezier3(p0, p1, p2, t);
        this.trail.push({ ...this.ballPos, age: 0 });

        if (t >= 1) {
          this.hasPassedGoalLine = true;
          this.resolveGoalLineImpact();
        }
      } else {
        this.ballVel.y -= 9.8 * dt;
        this.ballPos.x += this.ballVel.x * dt;
        this.ballPos.y += this.ballVel.y * dt;
        this.ballPos.z += this.ballVel.z * dt;

        if (this.shot.outcome === 'GOAL') {
          if (this.ballPos.z < -GOAL_DEPTH + 0.16) {
            this.ballPos.z = -GOAL_DEPTH + 0.16;
            this.ballVel.z = Math.abs(this.ballVel.z) * 0.16;
            this.ballVel.x *= 0.45;
            this.ballVel.y *= 0.35;
          }
          if (Math.abs(this.ballPos.x) > GOAL_HALF_W - BALL_RADIUS) {
            this.ballPos.x = Math.sign(this.ballPos.x) * (GOAL_HALF_W - BALL_RADIUS);
            this.ballVel.x *= -0.35;
          }
        }

        if (this.ballPos.y < BALL_RADIUS) {
          this.ballPos.y = BALL_RADIUS;
          this.ballVel.y = Math.abs(this.ballVel.y) * 0.46;
          this.ballVel.x *= 0.8;
          this.ballVel.z *= 0.8;
        }
        this.trail.push({ ...this.ballPos, age: 0 });

        if (this.stepTimer >= this.shot.flightDuration + 0.58) {
          const completed = this.computeCompletedSummary();
          if (completed && completed.winner !== 'DRAW') {
            this.startVictoryCelebration(completed);
          } else {
            this.step = 'RESULT';
            this.stepTimer = 0;
            this.pushHud();
          }
        }
      }
    } else if (this.step === 'RESULT') {
      if (this.ballPos.y > BALL_RADIUS || Math.abs(this.ballVel.y) > 0.15) {
        this.ballVel.y -= 9.8 * dt;
        this.ballPos.x += this.ballVel.x * dt;
        this.ballPos.y += this.ballVel.y * dt;
        this.ballPos.z += this.ballVel.z * dt;
        if (this.ballPos.y < BALL_RADIUS) {
          this.ballPos.y = BALL_RADIUS;
          this.ballVel.y *= -0.45;
          this.ballVel.x *= 0.8;
          this.ballVel.z *= 0.8;
        }
      }

      if (this.stepTimer >= 1.95) {
        this.advanceFromResult();
      }
    } else if (this.step === 'CELEBRATION' && this.celebration) {
      this.updateCelebration(dt);
    }
  }

  private resolveGoalLineImpact(): void {
    if (!this.shot || this.impactTriggered) return;
    this.impactTriggered = true;
    const s = this.shot;
    const speedMs = s.speedKmh / 3.6;

    if (s.outcome === 'GOAL') {
      if (this.activeSide === 'USER') {
        this.userGoals += 1;
      } else {
        this.oppGoals += 1;
      }
      if (s.postImpactType !== 'none') {
        sound.playPostClang();
        this.postShake = 0.7;
        this.spawnSparks(s.postImpactX, s.postImpactY, 0);
      }
      sound.playNetSwish();
      sound.playGoalRoar();
      this.screenShake = 0.5;
      this.netImpactX = clamp(s.finalX, -GOAL_HALF_W + 0.25, GOAL_HALF_W - 0.25);
      this.netImpactY = clamp(s.finalY, 0.2, GOAL_H - 0.15);
      this.netRippleStrength = 1.0;
      this.netRippleTime = 0;

      // Tangent velocity exiting the Bezier curve keeps ball carrying straight into the net!
      const tangentX = s.finalX - s.controlX;
      this.ballVel = {
        x: clamp(tangentX * 1.15, -4.0, 4.0),
        y: s.finalY > 1.7 ? 0.9 : 0.4,
        z: -Math.max(4.8, speedMs * 0.34),
      };
      this.spawnGoalConfetti(this.netImpactX, this.netImpactY, -0.35);
    } else if (s.outcome === 'SAVED') {
      if (this.activeSide === 'OPP') {
        this.userSaves += 1;
        sound.playGoalRoar(); // crowd roar for user's big save!
      }
      sound.playSave();
      this.screenShake = 0.38;
      const deflectDirX = s.keeperDiveDir === 0 ? (Math.random() < 0.5 ? -1 : 1) : s.keeperDiveDir;
      this.ballVel = {
        x: deflectDirX * (5.2 + Math.random() * 2.5),
        y: 2.2 + Math.random() * 2.0,
        z: 4.5 + Math.random() * 2.0,
      };
      this.spawnSparks(this.ballPos.x, this.ballPos.y, 0.15);
    } else if (s.outcome === 'POST') {
      sound.playPostClang();
      this.postShake = 1.0;
      this.screenShake = 0.65;
      const bounceX =
        s.postImpactType === 'left' ? -3.4 : s.postImpactType === 'right' ? 3.4 : (Math.random() - 0.5) * 3;
      const bounceY = s.postImpactType === 'crossbar' ? 4.4 : 2.6;
      this.ballVel = { x: bounceX, y: bounceY, z: 5.8 };
      this.spawnSparks(s.postImpactX, s.postImpactY, 0);
    } else {
      sound.playMissGroan();
      const tangentX = s.finalX - s.controlX;
      this.ballVel = {
        x: clamp(tangentX * 1.4, -5, 5),
        y: s.finalY > GOAL_H ? 2.4 : 0.5,
        z: -speedMs * 0.42,
      };
    }

    if (this.isMultiplayer && this.mpPendingScores && this.mpPendingKickRecord && this.mpPendingAllKicks) {
      this.userGoals = this.mpPendingScores.userGoals;
      this.oppGoals = this.mpPendingScores.oppGoals;
      this.userSaves = this.mpPendingScores.userSaves;
      this.allKicks = [...this.mpPendingAllKicks];
      this.userKicks = this.allKicks.filter((k) => k.side === 'USER');
      this.oppKicks = this.allKicks.filter((k) => k.side === 'OPP');
      this.pushHud();
      return;
    }

    const shootingTeam = this.activeSide === 'USER' ? this.userTeam : this.oppTeam;
    const record: KickRecord = {
      kickNumber: this.turnNumber,
      roundNumber: this.roundNumber,
      side: this.activeSide,
      teamName: shootingTeam.shortName,
      teamCode: shootingTeam.code,
      attackerName: this.attacker.name,
      attackerNumber: this.attacker.number,
      keeperName: this.keeper.name,
      outcome: s.outcome,
      label: s.label,
      speedKmh: s.speedKmh,
      powerPct: Math.round(s.power * 100),
      curveAmount: Number(s.curveNormalized.toFixed(2)),
      targetX: s.finalX / GOAL_HALF_W,
      targetY: s.finalY / GOAL_H,
      keeperDiveDir: s.keeperDiveDir,
      userSaved: this.activeSide === 'OPP' && s.outcome === 'SAVED',
    };
    this.allKicks.push(record);
    if (this.activeSide === 'USER') {
      this.userKicks.push(record);
    } else {
      this.oppKicks.push(record);
    }
    this.pushHud();
  }

  private spawnGrassBurst(x: number, y: number, z: number): void {
    for (let i = 0; i < 16; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 0.25,
        y: y + 0.04,
        z: z + (Math.random() - 0.5) * 0.25,
        vx: (Math.random() - 0.5) * 3.0,
        vy: 1.8 + Math.random() * 2.5,
        vz: -1.5 - Math.random() * 2.5,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.25,
        size: 3 + Math.random() * 3,
        color: i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#4ADE80' : '#15803D',
        kind: 'grass',
      });
    }
  }

  private spawnSparks(x: number, y: number, z: number): void {
    for (let i = 0; i < 16; i++) {
      this.particles.push({
        x,
        y,
        z,
        vx: (Math.random() - 0.5) * 6.5,
        vy: 1.2 + Math.random() * 4.5,
        vz: 1.5 + Math.random() * 3.5,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.2,
        size: 2.5 + Math.random() * 2.5,
        color: i % 2 === 0 ? '#FEF08A' : '#FFFFFF',
        kind: 'spark',
      });
    }
  }

  private spawnGoalConfetti(x: number, y: number, z: number): void {
    const colors = [this.attacker.kit.primary, '#FFFFFF', '#22C55E', '#FACC15'];
    for (let i = 0; i < 26; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 0.8,
        y: y + (Math.random() - 0.5) * 0.4,
        z,
        vx: (Math.random() - 0.5) * 5.2,
        vy: 1.5 + Math.random() * 4.0,
        vz: -0.5 + (Math.random() - 0.5) * 2.5,
        life: 0,
        maxLife: 0.85 + Math.random() * 0.5,
        size: 4 + Math.random() * 3,
        color: colors[i % colors.length],
        kind: 'confetti',
      });
    }
  }

  // ===================== VICTORY CELEBRATION & FIREWORKS =====================

  private startVictoryCelebration(summary: MatchSummary): void {
    const winningSide: TurnSide = summary.winner === 'OPP' ? 'OPP' : 'USER';
    const winningTeam = winningSide === 'USER' ? this.userTeam : this.oppTeam;
    const lastKick = this.allKicks[this.allKicks.length - 1];
    const isScorerHero = lastKick?.outcome === 'GOAL';
    const heroRole: 'SCORER' | 'KEEPER' = isScorerHero ? 'SCORER' : 'KEEPER';
    const heroName = isScorerHero ? this.attacker.name : this.keeper.name;

    const contactX = this.attacker.foot === 'Left' ? -0.34 : 0.34;
    const startAttackerX = lerp(contactX, -0.15, 0.6);
    const startAttackerZ = lerp(SPOT_Z + 0.36, SPOT_Z - 0.45, 0.68);

    const heroX = isScorerHero
      ? clamp(startAttackerX, -1.2, 1.2)
      : clamp(this.keeperX, -2.2, 2.2);
    const heroZ = isScorerHero ? SPOT_Z - 0.75 : 0.9;

    const heroId = isScorerHero ? this.attacker.id : this.keeper.id;

    // Select teammates from the winning club's squad (include GK if scorer won, otherwise outfield squad)
    const eligibleTeammates = winningTeam.squad.filter((p) => {
      if (p.id === heroId) return false;
      const isGk = p.group === 'GK' || Boolean(p.gkStats);
      if (isGk) {
        return isScorerHero && p.isStartingGk;
      }
      return true;
    });

    const teammatePool = eligibleTeammates
      .slice(0, 10)
      .map((p) => squadPlayerToAttacker(p, winningTeam));

    const runners: CelebrationRunner[] = teammatePool.map((mate, idx) => {
      // Half sprint up from foreground/midfield behind the box, half surge in from left & right wings
      const fromBack = idx % 2 === 0;
      let startX: number;
      let startZ: number;
      if (fromBack) {
        const lane = Math.floor(idx / 2);
        const spread = [-2.9, 2.8, -1.4, 1.5, 0.1].map((v) => v * lerp(1, 0.68, this.portraitT));
        startX = (spread[lane % spread.length] ?? 0) + (Math.random() - 0.5) * 0.5;
        const backMinZ = lerp(13.8, SPOT_Z + 2.4, this.portraitT);
        const backMaxZ = Math.max(backMinZ + 0.5, this.camZ - 1.6);
        startZ = lerp(backMinZ, backMaxZ, (lane % 3) / 2) + Math.random() * 0.45;
      } else {
        const wingSide = idx % 4 === 1 ? -1 : 1;
        const slot = Math.floor(idx / 2);
        const wingDist = lerp(4.6, 2.9, this.portraitT);
        startX = wingSide * (wingDist + (slot % 3) * lerp(0.95, 0.55, this.portraitT));
        startZ = Math.min(this.camZ - 1.8, heroZ + 2.2 + (slot % 3) * 1.8 + Math.random() * 0.6);
      }

      // Surround the hero in a lively semicircular celebration huddle without overlapping hero
      const angle = ((idx / Math.max(1, teammatePool.length)) * Math.PI * 1.55) - Math.PI * 0.78;
      const radius = 0.82 + (idx % 3) * 0.42;
      const targetX = clamp(heroX + Math.sin(angle) * radius * 1.25, -4.6, 4.6);
      const targetZ = clamp(heroZ + Math.cos(angle) * radius * 0.85 + 0.35, 0.45, 11.2);

      return {
        attacker: mate,
        x: startX,
        y: 0,
        z: startZ,
        targetX,
        targetZ,
        speed: 4.5 + Math.random() * 1.7,
        arrived: false,
        phase: Math.random() * Math.PI * 2,
        hopOffset: Math.random() * Math.PI * 2,
        delay: idx * 0.045,
      };
    });

    const reasonLabel = isScorerHero
      ? `Winning Penalty · ${this.attacker.shortName}`
      : lastKick?.outcome === 'SAVED'
      ? `Championship Save · ${this.keeper.shortName}`
      : `Shootout Clinched · ${this.keeper.shortName}`;

    this.celebration = {
      winningSide,
      winningTeam,
      heroRole,
      heroName,
      heroX,
      heroZ,
      keeperZ: 0.16,
      attackerX: startAttackerX,
      attackerZ: startAttackerZ,
      runners,
      rockets: [],
      sparks: [],
      rocketCooldown: 0.05,
      fountainCooldown: 0.04,
      flashAlpha: 0,
      pendingSummary: summary,
      hudInfo: {
        winningSide,
        winningTeamId: winningTeam.id,
        winningTeamName: winningTeam.name,
        winningTeamShortName: winningTeam.shortName,
        winningTeamCode: winningTeam.code,
        heroName,
        heroRole,
        reasonLabel,
      },
    };

    this.step = 'CELEBRATION';
    this.stepTimer = 0;

    // Immediate opening salvo: crowd roar + fanfare + 2 firework launches + confetti
    sound.playVictoryCelebration();
    this.launchFireworkRocket(true);
    this.launchFireworkRocket(true);
    this.spawnGoalConfetti(heroX, 1.4, heroZ);
    this.pushHud();
  }

  private launchFireworkRocket(instantHigh = false): void {
    if (!this.celebration) return;
    const boardTopY = Math.max(120, Math.floor(this.project(0, 1.15, -2.2).sy) + 12);
    const minTargetY = Math.max(28, this.height * 0.08);
    const maxTargetY = Math.max(minTargetY + 34, boardTopY * 0.78);
    const targetY = lerp(minTargetY, maxTargetY, Math.random());

    const startX = lerp(this.width * 0.14, this.width * 0.86, Math.random());
    const startY = instantHigh ? lerp(targetY + 36, boardTopY * 0.92, 0.45) : boardTopY - 4;
    const team = this.celebration.winningTeam;
    const palette = [
      team.kit.primary,
      team.kit.secondary,
      '#FACC15',
      '#FB923C',
      '#38BDF8',
      '#4ADE80',
      '#F472B6',
      '#FFFFFF',
    ];
    const color = palette[Math.floor(Math.random() * palette.length)];
    const secondary = palette[Math.floor(Math.random() * palette.length)];

    this.celebration.rockets.push({
      sx: startX,
      sy: startY,
      vx: (Math.random() - 0.5) * 75,
      vy: -(390 + Math.random() * 160),
      targetY,
      color,
      secondary,
      trail: [{ x: startX, y: startY }],
      burstKind: Math.random() < 0.65 ? 'crackerCluster' : 'starburst',
    });
  }

  private explodeFireworkRocket(r: FireworkRocket): void {
    if (!this.celebration) return;
    const isCluster = r.burstKind === 'crackerCluster';
    const count = isCluster ? 34 : 44;

    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.18;
      const spd = (isCluster ? 95 : 120) + Math.random() * 165;
      const hasCracker = isCluster && i % 5 === 0;
      this.celebration.sparks.push({
        sx: r.sx,
        sy: r.sy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 20,
        life: 0,
        maxLife: 0.72 + Math.random() * 0.48,
        size: 2.6 + Math.random() * 2.4,
        color: i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? r.color : r.secondary,
        isCrackerFlash: hasCracker,
        secondaryPopTime: hasCracker ? 0.16 + Math.random() * 0.24 : undefined,
        hasPopped: false,
      });
    }

    this.celebration.flashAlpha = Math.min(0.32, this.celebration.flashAlpha + 0.16);
    sound.playFireworkBurst(0.85 + Math.random() * 0.3, isCluster);
  }

  private updateCelebration(dt: number): void {
    const cel = this.celebration;
    if (!cel) return;

    // Settle ball on grass cleanly
    if (this.ballPos.y > BALL_RADIUS || Math.abs(this.ballVel.y) > 0.12) {
      this.ballVel.y -= 9.8 * dt;
      this.ballPos.x += this.ballVel.x * dt;
      this.ballPos.y += this.ballVel.y * dt;
      this.ballPos.z += this.ballVel.z * dt;
      if (this.ballPos.y < BALL_RADIUS) {
        this.ballPos.y = BALL_RADIUS;
        this.ballVel.y *= -0.42;
        this.ballVel.x *= 0.76;
        this.ballVel.z *= 0.76;
      }
    }

    // Animate hero position & pose
    if (cel.heroRole === 'KEEPER') {
      this.keeperDiveAmount = lerp(this.keeperDiveAmount, 0, Math.min(1, dt * 6));
      this.keeperDiveAngle = lerp(this.keeperDiveAngle, 0, Math.min(1, dt * 6));
      this.keeperX = lerp(this.keeperX, cel.heroX, Math.min(1, dt * 3.8));
      cel.keeperZ = lerp(cel.keeperZ, cel.heroZ, Math.min(1, dt * 3.2));
      this.keeperY = Math.abs(Math.sin(this.clock * 7.2)) * 0.15;
    } else {
      // Scorer celebrates around heroX, heroZ; defeated keeper stands/kneels near goal line
      cel.attackerX = lerp(cel.attackerX, cel.heroX, Math.min(1, dt * 3.5));
      cel.attackerZ = lerp(cel.attackerZ, cel.heroZ, Math.min(1, dt * 3.5));
      this.keeperDiveAmount = lerp(this.keeperDiveAmount, 0.2, Math.min(1, dt * 3));
      this.keeperDiveAngle = lerp(this.keeperDiveAngle, 0, Math.min(1, dt * 4));
      this.keeperY = 0;
    }

    // Animate all winning teammates sprinting toward hero & celebrating on arrival
    for (const runner of cel.runners) {
      if (this.stepTimer < runner.delay) continue;
      if (!runner.arrived) {
        const dx = runner.targetX - runner.x;
        const dz = runner.targetZ - runner.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= 0.16) {
          runner.arrived = true;
          runner.x = runner.targetX;
          runner.z = runner.targetZ;
        } else {
          const stepDist = Math.min(dist, runner.speed * dt);
          runner.x += (dx / dist) * stepDist;
          runner.z += (dz / dist) * stepDist;
          runner.phase += dt * 15;
          runner.y = Math.abs(Math.sin(runner.phase)) * 0.06;
        }
      } else {
        runner.hopOffset += dt * 7.5;
        runner.y = Math.abs(Math.sin(runner.hopOffset)) * 0.14;
      }
    }

    // Launch periodic aerial fireworks & crackers
    cel.rocketCooldown -= dt;
    if (cel.rocketCooldown <= 0 && this.stepTimer < this.celebrationDuration - 0.55) {
      this.launchFireworkRocket(false);
      if (Math.random() < 0.35) {
        this.launchFireworkRocket(false);
      }
      cel.rocketCooldown = 0.32 + Math.random() * 0.34;
    }

    // Emit stadium perimeter cracker fountains behind ad boards
    cel.fountainCooldown -= dt;
    if (cel.fountainCooldown <= 0 && this.stepTimer < this.celebrationDuration - 0.4) {
      cel.fountainCooldown = 0.11;
      const bases = [-5.4, -2.7, 2.7, 5.4];
      const bx = bases[Math.floor(Math.random() * bases.length)];
      for (let i = 0; i < 4; i++) {
        this.particles.push({
          x: bx + (Math.random() - 0.5) * 0.25,
          y: 1.12,
          z: -2.28,
          vx: (Math.random() - 0.5) * 1.8,
          vy: 3.6 + Math.random() * 2.8,
          vz: (Math.random() - 0.5) * 0.8,
          life: 0,
          maxLife: 0.48 + Math.random() * 0.32,
          size: 3 + Math.random() * 2.5,
          color: i % 2 === 0 ? '#FEF08A' : cel.winningTeam.kit.primary,
          kind: 'spark',
        });
      }
    }

    cel.flashAlpha = Math.max(0, cel.flashAlpha - dt * 1.6);

    // Update ascending firework rockets
    for (let i = cel.rockets.length - 1; i >= 0; i--) {
      const r = cel.rockets[i];
      r.sx += r.vx * dt;
      r.sy += r.vy * dt;
      r.vy += 120 * dt;
      r.trail.push({ x: r.sx, y: r.sy });
      if (r.trail.length > 9) r.trail.shift();

      if (r.sy <= r.targetY || r.vy >= -40) {
        this.explodeFireworkRocket(r);
        cel.rockets.splice(i, 1);
      }
    }

    // Update bursting firework & secondary cracker sparks
    for (let i = cel.sparks.length - 1; i >= 0; i--) {
      const sp = cel.sparks[i];
      sp.life += dt;
      if (sp.life >= sp.maxLife) {
        cel.sparks.splice(i, 1);
        continue;
      }
      sp.vx *= 1 - 1.9 * dt;
      sp.vy = sp.vy * (1 - 1.6 * dt) + 155 * dt;
      sp.sx += sp.vx * dt;
      sp.sy += sp.vy * dt;

      if (
        sp.isCrackerFlash &&
        !sp.hasPopped &&
        sp.secondaryPopTime !== undefined &&
        sp.life >= sp.secondaryPopTime
      ) {
        sp.hasPopped = true;
        sound.playCrackerPop(0, 0.9 + Math.random() * 0.5, 0.55);
        for (let j = 0; j < 7; j++) {
          const a = (j / 7) * Math.PI * 2 + Math.random() * 0.4;
          const v = 55 + Math.random() * 75;
          cel.sparks.push({
            sx: sp.sx,
            sy: sp.sy,
            vx: Math.cos(a) * v,
            vy: Math.sin(a) * v,
            life: 0,
            maxLife: 0.22 + Math.random() * 0.14,
            size: 2.2,
            color: '#FEF9C3',
            isCrackerFlash: false,
          });
        }
      }
    }

    if (this.stepTimer >= this.celebrationDuration) {
      this.advanceFromCelebration();
    }
  }

  private pushHud(): void {
    let defendCountdown = 0;
    if (this.step === 'DEFEND_CHOICE') {
      if (this.isMultiplayer) {
        defendCountdown = this.mpDefendDeadlineMs
          ? clamp((this.mpDefendDeadlineMs - Date.now()) / 3500, 0, 1)
          : 1;
      } else {
        defendCountdown = clamp(1 - this.stepTimer / this.defendCountdownDur, 0, 1);
      }
    }

    this.callbacks.onHudUpdate({
      turnNumber: this.turnNumber,
      roundNumber: this.roundNumber,
      totalRounds: TOTAL_KICKS,
      isSuddenDeath: this.roundNumber > TOTAL_KICKS,
      activeSide: this.activeSide,
      firstShooter: this.firstShooter,
      userGoals: this.userGoals,
      oppGoals: this.oppGoals,
      userKicks: [...this.userKicks],
      oppKicks: [...this.oppKicks],
      currentAttacker: this.attacker,
      currentKeeper: this.keeper,
      step: this.step,
      lastKick: this.allKicks.length > 0 ? this.allKicks[this.allKicks.length - 1] : null,
      isSwiping: this.isSwiping,
      lastSwipeHint: this.lastSwipeHint,
      defendChoice: this.defendChoice,
      defendCountdown,
      userLockedChoice: this.userLockedChoice,
      mpWaitingLabel: this.mpWaitingLabel,
      celebration: this.step === 'CELEBRATION' ? this.celebration?.hudInfo ?? null : null,
    });
  }

  // ===================== RENDERING =====================

  private render(): void {
    const ctx = this.ctx;
    ctx.save();

    if (this.screenShake > 0) {
      const mag = this.screenShake * 6;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    this.drawDaylightCrowdBackdrop(ctx);
    if (this.step === 'CELEBRATION' && this.celebration) {
      this.drawFireworks(ctx);
    }
    this.drawPitch(ctx);
    this.drawAdvertisingBoards(ctx);
    this.drawSidelineDetails(ctx);
    this.drawGoalBackAndNet(ctx);
    this.drawGoalFrame(ctx);

    if (this.step === 'CELEBRATION' && this.celebration) {
      this.drawCelebrationScene(ctx);
    } else {
      this.drawGoalkeeper(ctx);
      this.drawBallTrail(ctx);
      this.drawBallShadow(ctx);
      this.drawBall(ctx);
      this.drawAttacker(ctx);
    }
    this.drawParticles(ctx);

    // Live swipe ribbon when dragging or shortly after release
    if (this.isSwiping && this.swipePoints.length >= 2) {
      this.drawSwipeRibbon(ctx, this.swipePoints, 1.0);
    } else if (this.fadeRibbonAlpha > 0 && this.fadeRibbonPoints.length >= 2) {
      this.drawSwipeRibbon(ctx, this.fadeRibbonPoints, this.fadeRibbonAlpha);
    }

    ctx.restore();
  }

  private drawFireworks(ctx: CanvasRenderingContext2D): void {
    const cel = this.celebration;
    if (!cel) return;
    const boardTopY = Math.max(120, Math.floor(this.project(0, 1.15, -2.2).sy) + 12);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, this.width, boardTopY + 12);
    ctx.clip();

    // Subtle celebration sky glow flash on bursts
    if (cel.flashAlpha > 0.01) {
      ctx.fillStyle = `rgba(255, 244, 196, ${cel.flashAlpha})`;
      ctx.fillRect(0, 0, this.width, boardTopY + 12);
    }

    ctx.globalCompositeOperation = 'lighter';

    // Ascending rockets & bright exhaust tails
    for (const r of cel.rockets) {
      if (r.trail.length >= 2) {
        ctx.strokeStyle = '#FDE68A';
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(r.trail[0].x, r.trail[0].y);
        for (let i = 1; i < r.trail.length; i++) {
          ctx.lineTo(r.trail[i].x, r.trail[i].y);
        }
        ctx.stroke();
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(r.sx, r.sy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Bursting firework plumes & popping cracker sparks
    for (const sp of cel.sparks) {
      const alpha = clamp(1 - sp.life / sp.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = sp.color;
      ctx.strokeStyle = sp.color;

      // Glowing streak tail
      ctx.lineWidth = Math.max(1.2, sp.size * 0.72 * alpha);
      ctx.beginPath();
      ctx.moveTo(sp.sx, sp.sy);
      ctx.lineTo(sp.sx - sp.vx * 0.032, sp.sy - sp.vy * 0.032);
      ctx.stroke();

      // Core spark / cracker flare
      ctx.beginPath();
      ctx.arc(sp.sx, sp.sy, Math.max(1.2, sp.size * (0.65 + 0.35 * alpha)), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawCelebrationScene(ctx: CanvasRenderingContext2D): void {
    const cel = this.celebration;
    if (!cel) return;

    type SceneItem = { z: number; draw: () => void };
    const items: SceneItem[] = [];

    // Ball & ball shadow
    items.push({
      z: this.ballPos.z,
      draw: () => {
        this.drawBallShadow(ctx);
        this.drawBall(ctx);
      },
    });

    // Goalkeeper (either celebrating hero or deflated losing keeper)
    items.push({
      z: cel.keeperZ,
      draw: () => {
        const p = this.project(this.keeperX, this.keeperY, cel.keeperZ);
        const sh = this.project(this.keeperX, 0.01, cel.keeperZ);
        const s = p.scale;

        ctx.save();
        const shRx = s * 0.48;
        const shRy = s * 0.095;
        const shGrad = ctx.createRadialGradient(
          sh.sx + s * 0.08,
          sh.sy + s * 0.01,
          shRx * 0.12,
          sh.sx + s * 0.08,
          sh.sy + s * 0.01,
          shRx
        );
        shGrad.addColorStop(0, 'rgba(8, 24, 6, 0.38)');
        shGrad.addColorStop(1, 'rgba(8, 24, 6, 0)');
        ctx.fillStyle = shGrad;
        ctx.beginPath();
        ctx.ellipse(sh.sx + s * 0.08, sh.sy + s * 0.01, shRx, shRy, 0.04, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        drawRealisticGoalkeeper(
          ctx,
          this.keeper,
          p.sx,
          p.sy,
          s,
          this.keeperDiveAmount,
          this.keeperDiveAngle,
          false,
          this.clock * 4.5,
          cel.heroRole === 'KEEPER' ? 1 : 0
        );
      },
    });

    // Last penalty taker (either celebrating SCORER hero or dejected shooter)
    items.push({
      z: cel.attackerZ,
      draw: () => {
        const isHero = cel.heroRole === 'SCORER';
        const hopY = isHero ? Math.abs(Math.sin(this.clock * 7.8)) * 0.16 : 0;
        const p = this.project(cel.attackerX, hopY, cel.attackerZ);
        const stride = isHero ? Math.sin(this.clock * 8) * 0.25 : 0;
        drawRealisticAttacker(
          ctx,
          this.attacker,
          p.sx,
          p.sy,
          p.scale,
          stride,
          0,
          isHero ? 0 : 0.08,
          isHero ? 1 : 0
        );
      },
    });

    // Winning teammates sprinting toward hero & celebrating around them
    for (const runner of cel.runners) {
      items.push({
        z: runner.z,
        draw: () => {
          const p = this.project(runner.x, runner.y, runner.z);
          const stride = runner.arrived
            ? Math.sin(runner.hopOffset) * 0.2
            : Math.sin(runner.phase) * 0.95;
          const celArms = runner.arrived ? 1 : 0.45;
          const tilt = runner.arrived ? 0 : -0.09;
          drawRealisticAttacker(
            ctx,
            runner.attacker,
            p.sx,
            p.sy,
            p.scale,
            stride,
            0,
            tilt,
            celArms
          );
        },
      });
    }

    // Strict far-to-near painter's order (smaller z = further from camera at CAM_Z=22)
    items.sort((a, b) => a.z - b.z);
    for (const item of items) {
      item.draw();
    }
  }

  private drawDaylightCrowdBackdrop(ctx: CanvasRenderingContext2D): void {
    const boardTopY = Math.max(120, Math.floor(this.project(0, 1.15, -2.2).sy) + 12);

    if (this.stadiumReady && this.stadiumImg) {
      const img = this.stadiumImg;
      // Crop the upper stands, steel fence & banners above the LED board
      const srcY = img.height * 0.08;
      const srcH = img.height * 0.64;
      const srcW = img.width;
      const cropAspect = srcW / srcH;
      const targetAspect = this.width / Math.max(1, boardTopY);

      let dx = 0;
      let dy = 0;
      let dw = this.width;
      let dh = boardTopY;

      if (cropAspect > targetAspect) {
        // On portrait phones, cap horizontal zoom so the stadium stands never blow up 300%;
        // fill the upper stadium roof/sky area smoothly above the stands.
        const maxDw = this.width * 1.65;
        dw = Math.min(boardTopY * cropAspect, maxDw);
        dh = dw / cropAspect;
        dx = (this.width - dw) * 0.5;
        dy = boardTopY - dh;
      } else {
        dh = this.width / cropAspect;
        dy = boardTopY - dh;
      }

      // Overscan slightly so depth-of-field blur never bleeds transparent pixels at viewport edges
      const pad = 18;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, this.width, boardTopY);
      ctx.clip();

      // Atmospheric sky / roof backdrop visible above stands on tall portrait screens
      const skyGrad = ctx.createLinearGradient(0, 0, 0, boardTopY);
      skyGrad.addColorStop(0, '#162333');
      skyGrad.addColorStop(0.55, '#2A3B4E');
      skyGrad.addColorStop(1, '#4A5B6B');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, this.width, boardTopY);

      // Telephoto broadcast depth-of-field & tonal cohesion grade so crowd matches foreground players seamlessly
      ctx.filter = 'blur(3.6px) saturate(0.72) contrast(0.86) brightness(0.95)';
      ctx.drawImage(img, 0, srcY, srcW, srcH, dx - pad, dy - pad, dw + pad * 2, dh + pad * 2);
      ctx.filter = 'none';

      // Soften the top seam where portrait stadium roof meets the sky backdrop
      if (dy > 0) {
        const seamGrad = ctx.createLinearGradient(0, Math.max(0, dy - 26), 0, dy + 42);
        seamGrad.addColorStop(0, 'rgba(30, 44, 60, 0.96)');
        seamGrad.addColorStop(0.55, 'rgba(30, 44, 60, 0.55)');
        seamGrad.addColorStop(1, 'rgba(30, 44, 60, 0)');
        ctx.fillStyle = seamGrad;
        ctx.fillRect(0, Math.max(0, dy - 26), this.width, 68);
      }

      // Soft sunlit stadium atmospheric haze (matches upper-left golden daylight on players & pitch)
      const haze = ctx.createLinearGradient(0, 0, this.width * 0.8, boardTopY);
      haze.addColorStop(0, 'rgba(226, 236, 218, 0.16)');
      haze.addColorStop(0.55, 'rgba(210, 224, 212, 0.08)');
      haze.addColorStop(1, 'rgba(18, 28, 36, 0.16)');
      ctx.fillStyle = haze;
      ctx.fillRect(0, 0, this.width, boardTopY);

      // Gentle vertical depth grade & grounded contact shadow directly above the LED perimeter boards
      const vignette = ctx.createLinearGradient(0, 0, 0, boardTopY);
      vignette.addColorStop(0, 'rgba(15, 23, 38, 0.22)');
      vignette.addColorStop(0.68, 'rgba(15, 23, 38, 0.02)');
      vignette.addColorStop(0.9, 'rgba(10, 16, 24, 0.22)');
      vignette.addColorStop(1, 'rgba(8, 12, 18, 0.48)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, this.width, boardTopY);

      ctx.restore();
      return;
    }

    if (this.crowdCache) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, this.width, boardTopY);
      ctx.clip();
      ctx.drawImage(this.crowdCache, 0, 0, this.crowdCacheW, this.crowdCacheH);
      ctx.restore();
    } else {
      ctx.fillStyle = '#475569';
      ctx.fillRect(0, 0, this.width, boardTopY);
    }
  }

  private drawPitch(ctx: CanvasRenderingContext2D): void {
    const w = this.width;
    const h = this.height;
    const topY = this.project(0, 0, -2.5).sy;

    // Bright sunlit broadcast emerald turf calibrated to match foreground player lighting
    const turf = ctx.createLinearGradient(0, topY, 0, h);
    turf.addColorStop(0, '#277E0D');
    turf.addColorStop(0.26, '#349614');
    turf.addColorStop(0.68, '#2F8A12');
    turf.addColorStop(1, '#21630A');
    ctx.fillStyle = turf;
    ctx.fillRect(0, topY, w, h - topY);

    // Horizontal mowed turf bands in crisp perspective
    const maxTurfZ = Math.min(16, this.camZ - 1.6);
    for (let z = -2.2; z < maxTurfZ; z += 1.45) {
      const idx = Math.floor((z + 2.2) / 1.45);
      const pBL = this.project(-30, 0, z);
      const pBR = this.project(30, 0, z);
      const pFR = this.project(30, 0, z + 1.45);
      const pFL = this.project(-30, 0, z + 1.45);
      ctx.beginPath();
      ctx.moveTo(pBL.sx, pBL.sy);
      ctx.lineTo(pBR.sx, pBR.sy);
      ctx.lineTo(pFR.sx, pFR.sy);
      ctx.lineTo(pFL.sx, pFL.sy);
      ctx.closePath();
      ctx.fillStyle =
        idx % 2 === 1 ? 'rgba(255, 250, 196, 0.055)' : 'rgba(8, 36, 6, 0.04)';
      ctx.fill();
    }

    // Subtle sunlit directional wash from upper-left to unify turf with player highlights
    const sunWash = ctx.createRadialGradient(
      w * 0.22,
      topY - 20,
      w * 0.05,
      w * 0.45,
      h * 0.65,
      w * 0.9
    );
    sunWash.addColorStop(0, 'rgba(255, 252, 210, 0.09)');
    sunWash.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
    sunWash.addColorStop(1, 'rgba(6, 22, 4, 0.16)');
    ctx.fillStyle = sunWash;
    ctx.fillRect(0, topY, w, h - topY);

    // Soft cast shadow from goalposts & crossbar onto the turf behind the goal line (upper-left sun)
    const shBL = this.project(-GOAL_HALF_W, 0.01, 0);
    const shBR = this.project(GOAL_HALF_W, 0.01, 0);
    const shTL = this.project(-GOAL_HALF_W + 0.52, 0.01, -GOAL_DEPTH * 0.72);
    const shTR = this.project(GOAL_HALF_W + 0.52, 0.01, -GOAL_DEPTH * 0.72);
    ctx.save();
    ctx.strokeStyle = 'rgba(10, 28, 6, 0.19)';
    ctx.lineWidth = Math.max(4, shBL.scale * 0.11);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(shBL.sx, shBL.sy);
    ctx.lineTo(shTL.sx, shTL.sy);
    ctx.lineTo(shTR.sx, shTR.sy);
    ctx.lineTo(shBR.sx, shBR.sy);
    ctx.stroke();
    ctx.restore();

    // Crisp white chalk goal line & foreground penalty lines
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.9)';
    ctx.lineCap = 'butt';

    const drawLine = (a: Vec3, b: Vec3, widthM: number) => {
      const pa = this.project(a.x, a.y, a.z);
      const pb = this.project(b.x, b.y, b.z);
      ctx.lineWidth = Math.max(1.6, ((pa.scale + pb.scale) * 0.5) * widthM);
      ctx.beginPath();
      ctx.moveTo(pa.sx, pa.sy);
      ctx.lineTo(pb.sx, pb.sy);
      ctx.stroke();
    };

    // Goal line straight across
    drawLine({ x: -28, y: 0.01, z: 0 }, { x: 28, y: 0.01, z: 0 }, 0.072);

    // Subtle foreground pitch lines matching broadcast framing
    drawLine({ x: -24, y: 0.01, z: 11.2 }, { x: 24, y: 0.01, z: 11.2 }, 0.044);
    drawLine({ x: -24, y: 0.01, z: 12.85 }, { x: 24, y: 0.01, z: 12.85 }, 0.036);

    // Authentic scaled penalty spot right beneath the ball (no oversized white plate)
    const spot = this.project(0, 0.01, SPOT_Z);
    const spotRx = Math.max(5.5, spot.scale * 0.13);
    const spotRy = Math.max(2, spot.scale * 0.036);
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(spot.sx, spot.sy, spotRx * 1.12, spotRy * 1.18, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(18, 56, 8, 0.28)';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(spot.sx, spot.sy, spotRx, spotRy, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(248, 250, 252, 0.88)';
    ctx.fill();
    ctx.restore();
  }

  private drawAdvertisingBoards(ctx: CanvasRenderingContext2D): void {
    const zBoard = -2.2;
    const hBoard = 1.15;
    const lT = this.project(-28, hBoard, zBoard);
    const rT = this.project(28, hBoard, zBoard);
    const rB = this.project(28, 0, zBoard);
    const lB = this.project(-28, 0, zBoard);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(lT.sx, lT.sy);
    ctx.lineTo(rT.sx, rT.sy);
    ctx.lineTo(rB.sx, rB.sy);
    ctx.lineTo(lB.sx, lB.sy);
    ctx.closePath();

    // Matte dark LED cabinet face with subtle daylight reflection
    const grad = ctx.createLinearGradient(0, lT.sy, 0, lB.sy);
    grad.addColorStop(0, '#0C1219');
    grad.addColorStop(0.5, '#111923');
    grad.addColorStop(1, '#0A0F15');
    ctx.fillStyle = grad;
    ctx.fill();

    // Sleek vertical LED cabinet module seams
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.lineWidth = 1;
    for (let x = -14; x <= 14; x += 2) {
      const pt = this.project(x, hBoard, zBoard);
      const pb = this.project(x, 0, zBoard);
      ctx.beginPath();
      ctx.moveTo(pt.sx, pt.sy);
      ctx.lineTo(pb.sx, pb.sy);
      ctx.stroke();
    }

    // Crisp, well-spaced LED broadcast signage that fits cleanly across visible width
    const boardHeightPx = Math.max(24, lB.sy - lT.sy);
    const fontSize = Math.max(15, Math.min(boardHeightPx * 0.48, Math.round(lB.scale * 0.42)));
    ctx.font = `800 ${fontSize}px "Barlow Condensed", sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';

    const midY = (lT.sy + lB.sy) * 0.52;
    const segments = [
      { wx: -5.9, text: 'FOR THE CLUB', color: '#22C55E' },
      { wx: -1.95, text: 'THE SHOOTOUT', color: '#F1F5F9' },
      { wx: 2.0, text: 'PENALTY DUEL', color: '#22C55E' },
      { wx: 5.85, text: 'MATCHDAY', color: '#F1F5F9' },
    ];
    segments.forEach((seg) => {
      const p = this.project(seg.wx, hBoard * 0.5, zBoard);
      if (p.sx < -40 || p.sx > this.width + 40) return;
      ctx.save();
      ctx.shadowColor = seg.color === '#22C55E' ? 'rgba(34, 197, 94, 0.32)' : 'rgba(241, 245, 249, 0.16)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = seg.color;
      ctx.fillText(seg.text, p.sx, midY);
      ctx.restore();
    });

    // Subtle LED scanline sheen across upper glass edge
    const sheen = ctx.createLinearGradient(0, lT.sy, 0, lT.sy + boardHeightPx * 0.38);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
    sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, lT.sy, this.width, boardHeightPx * 0.38);

    // Top brushed aluminum safety cap rail & bottom pitch trim
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, lT.sy - 3, this.width, 4);
    ctx.fillStyle = '#94A3B8';
    ctx.fillRect(0, lT.sy - 3, this.width, 1.2);
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(0, lB.sy - 2, this.width, 3);

    ctx.restore();
  }

  private drawSidelineDetails(ctx: CanvasRenderingContext2D): void {
    // Two shaded green water bottles & spare matchball beside the left post
    const b1 = this.project(-4.45, 0, -0.4);
    const s = b1.scale;
    ctx.save();

    // Soft turf contact shadows
    ctx.fillStyle = 'rgba(8, 28, 6, 0.35)';
    ctx.beginPath();
    ctx.ellipse(b1.sx + s * 0.06, b1.sy + s * 0.01, s * 0.18, s * 0.04, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(b1.sx - s * 0.31, b1.sy + s * 0.01, s * 0.11, s * 0.032, 0, 0, Math.PI * 2);
    ctx.fill();

    // Shaded water bottles
    const drawBottle = (ox: number, hMul: number) => {
      const bx = b1.sx + ox * s;
      const bw = s * 0.095;
      const bh = s * hMul;
      const bg = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      bg.addColorStop(0, '#22C55E');
      bg.addColorStop(0.55, '#15803D');
      bg.addColorStop(1, '#14532D');
      ctx.fillStyle = bg;
      ctx.fillRect(bx, b1.sy - bh, bw, bh);
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(bx + bw * 0.18, b1.sy - bh - s * 0.035, bw * 0.64, s * 0.035);
    };
    drawBottle(-0.08, 0.24);
    drawBottle(0.06, 0.23);

    // Spare ball shaded like main ball
    const sr = Math.max(3, s * 0.088);
    const sbx = b1.sx - s * 0.34;
    const sby = b1.sy - sr * 0.9;
    const sg = ctx.createRadialGradient(sbx - sr * 0.3, sby - sr * 0.3, sr * 0.1, sbx, sby, sr);
    sg.addColorStop(0, '#FFFFFF');
    sg.addColorStop(0.7, '#E2E8F0');
    sg.addColorStop(1, '#64748B');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(sbx, sby, sr, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawGoalBackAndNet(ctx: CanvasRenderingContext2D): void {
    const shakeX = Math.sin(this.clock * 55) * this.postShake * 0.04;
    const shakeY = Math.cos(this.clock * 48) * this.postShake * 0.025;

    const netPt = (x: number, y: number, z: number): Projected => {
      let dz = 0;
      if (this.netRippleStrength > 0 && z < -0.15) {
        const dist = Math.hypot(x - this.netImpactX, y - this.netImpactY);
        const wave = Math.cos(dist * 3.2 - this.netRippleTime * 16) * Math.exp(-dist * 0.68);
        dz = -wave * 0.45 * this.netRippleStrength * Math.min(1, Math.abs(z) / GOAL_DEPTH);
      }
      return this.project(x + shakeX, y + shakeY, z + dz);
    };

    ctx.save();

    // Subtle interior depth tint so goal recess feels 3D against the blurred stands
    const blB = netPt(-GOAL_HALF_W, 0, -GOAL_DEPTH);
    const brB = netPt(GOAL_HALF_W, 0, -GOAL_DEPTH);
    const trB = netPt(GOAL_HALF_W, GOAL_H, -GOAL_DEPTH);
    const tlB = netPt(-GOAL_HALF_W, GOAL_H, -GOAL_DEPTH);
    ctx.fillStyle = 'rgba(12, 20, 30, 0.16)';
    ctx.beginPath();
    ctx.moveTo(tlB.sx, tlB.sy);
    ctx.lineTo(trB.sx, trB.sy);
    ctx.lineTo(brB.sx, brB.sy);
    ctx.lineTo(blB.sx, blB.sy);
    ctx.closePath();
    ctx.fill();

    // Crisp dense white diamond mesh balanced so goalkeeper reads sharply in front of it
    const cols = 30;
    const rows = 12;

    ctx.strokeStyle = 'rgba(248, 250, 252, 0.48)';
    ctx.lineWidth = 0.9;

    // Diagonal criss-cross mesh across the back net
    for (let i = -rows; i <= cols + rows; i++) {
      // Slope /
      ctx.beginPath();
      let started = false;
      for (let j = 0; j <= rows; j++) {
        const col = i - j * 0.5;
        if (col < 0 || col > cols) continue;
        const x = lerp(-GOAL_HALF_W, GOAL_HALF_W, col / cols);
        const y = lerp(0, GOAL_H, j / rows);
        const p = netPt(x, y, -GOAL_DEPTH);
        if (!started) {
          ctx.moveTo(p.sx, p.sy);
          started = true;
        } else {
          ctx.lineTo(p.sx, p.sy);
        }
      }
      ctx.stroke();

      // Slope \
      ctx.beginPath();
      started = false;
      for (let j = 0; j <= rows; j++) {
        const col = i + j * 0.5;
        if (col < 0 || col > cols) continue;
        const x = lerp(-GOAL_HALF_W, GOAL_HALF_W, col / cols);
        const y = lerp(0, GOAL_H, j / rows);
        const p = netPt(x, y, -GOAL_DEPTH);
        if (!started) {
          ctx.moveTo(p.sx, p.sy);
          started = true;
        } else {
          ctx.lineTo(p.sx, p.sy);
        }
      }
      ctx.stroke();
    }

    // Subtle anchor cords on back & roof
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.34)';
    ctx.lineWidth = 0.8;
    for (let i = 0; i <= 14; i++) {
      const x = lerp(-GOAL_HALF_W, GOAL_HALF_W, i / 14);
      const t = netPt(x, GOAL_H, -GOAL_DEPTH);
      const b = netPt(x, 0, -GOAL_DEPTH);
      const f = netPt(x, GOAL_H, 0);
      ctx.beginPath();
      ctx.moveTo(f.sx, f.sy);
      ctx.lineTo(t.sx, t.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }

    // Side netting
    for (let j = 0; j <= 8; j++) {
      const y = lerp(0, GOAL_H, j / 8);
      const lF = netPt(-GOAL_HALF_W, y, 0);
      const lB = netPt(-GOAL_HALF_W, y, -GOAL_DEPTH);
      const rF = netPt(GOAL_HALF_W, y, 0);
      const rB = netPt(GOAL_HALF_W, y, -GOAL_DEPTH);
      ctx.beginPath();
      ctx.moveTo(lF.sx, lF.sy);
      ctx.lineTo(lB.sx, lB.sy);
      ctx.moveTo(rF.sx, rF.sy);
      ctx.lineTo(rB.sx, rB.sy);
      ctx.stroke();
    }

    // Side & rear steel stanchions
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.58)';
    ctx.lineWidth = 2.1;
    const drawStanchion = (side: -1 | 1) => {
      const x = side * GOAL_HALF_W;
      const tF = netPt(x, GOAL_H, 0);
      const tB = netPt(x, GOAL_H, -GOAL_DEPTH);
      const bB = netPt(x, 0, -GOAL_DEPTH);
      const bF = netPt(x, 0, 0);
      ctx.beginPath();
      ctx.moveTo(tF.sx, tF.sy);
      ctx.lineTo(tB.sx, tB.sy);
      ctx.lineTo(bB.sx, bB.sy);
      ctx.lineTo(bF.sx, bF.sy);
      ctx.stroke();
    };
    drawStanchion(-1);
    drawStanchion(1);

    ctx.restore();
  }

  private drawGoalFrame(ctx: CanvasRenderingContext2D): void {
    const shakeX = Math.sin(this.clock * 55) * this.postShake * 0.04;
    const shakeY = Math.cos(this.clock * 48) * this.postShake * 0.025;

    const tl = this.project(-GOAL_HALF_W + shakeX, GOAL_H + shakeY, 0);
    const tr = this.project(GOAL_HALF_W + shakeX, GOAL_H + shakeY, 0);
    const bl = this.project(-GOAL_HALF_W + shakeX, 0, 0);
    const br = this.project(GOAL_HALF_W + shakeX, 0, 0);

    const postPx = Math.max(5.5, tl.scale * 0.14);

    ctx.save();
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';

    // Outer subtle metallic shadow contour
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.36)';
    ctx.lineWidth = postPx + 2.2;
    ctx.beginPath();
    ctx.moveTo(bl.sx, bl.sy);
    ctx.lineTo(tl.sx, tl.sy);
    ctx.lineTo(tr.sx, tr.sy);
    ctx.lineTo(br.sx, br.sy);
    ctx.stroke();

    // Base cool-white powder-coated aluminum posts & crossbar
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = postPx;
    ctx.beginPath();
    ctx.moveTo(bl.sx, bl.sy);
    ctx.lineTo(tl.sx, tl.sy);
    ctx.lineTo(tr.sx, tr.sy);
    ctx.lineTo(br.sx, br.sy);
    ctx.stroke();

    // Bright sunlit highlight strip along upper-left facing aluminum surface
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = Math.max(2, postPx * 0.45);
    ctx.beginPath();
    ctx.moveTo(bl.sx - postPx * 0.14, bl.sy);
    ctx.lineTo(tl.sx - postPx * 0.14, tl.sy - postPx * 0.12);
    ctx.lineTo(tr.sx - postPx * 0.14, tr.sy - postPx * 0.12);
    ctx.lineTo(br.sx - postPx * 0.14, br.sy);
    ctx.stroke();

    ctx.restore();
  }

  private drawGoalkeeper(ctx: CanvasRenderingContext2D): void {
    const p = this.project(this.keeperX, this.keeperY, 0.16);
    const sh = this.project(this.keeperX, 0.01, 0.16);
    const s = p.scale;

    // Soft feathered sunlit cast ground shadow matching upper-left sun
    ctx.save();
    const shRx = s * (0.48 + this.keeperDiveAmount * 0.48);
    const shRy = s * 0.095;
    const shGrad = ctx.createRadialGradient(
      sh.sx + s * 0.08,
      sh.sy + s * 0.01,
      shRx * 0.12,
      sh.sx + s * 0.08,
      sh.sy + s * 0.01,
      shRx
    );
    shGrad.addColorStop(0, 'rgba(8, 24, 6, 0.38)');
    shGrad.addColorStop(0.68, 'rgba(8, 24, 6, 0.22)');
    shGrad.addColorStop(1, 'rgba(8, 24, 6, 0)');
    ctx.fillStyle = shGrad;
    ctx.beginPath();
    ctx.ellipse(sh.sx + s * 0.08, sh.sy + s * 0.01, shRx, shRy, 0.04, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const readyStance = this.step === 'SWIPE' || this.step === 'DEFEND_CHOICE';

    // Subtle interactive Left / Stay / Right goal zone glow when user is defending
    if (this.step === 'DEFEND_CHOICE') {
      const highlightZone: KeeperChoice = this.defendChoice;
      const drawZone = (zone: KeeperChoice, xMin: number, xMax: number) => {
        const active = highlightZone === zone;
        const bl = this.project(xMin, 0.02, -0.05);
        const br = this.project(xMax, 0.02, -0.05);
        const tr = this.project(xMax, GOAL_H, -0.05);
        const tl = this.project(xMin, GOAL_H, -0.05);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(tl.sx, tl.sy);
        ctx.lineTo(tr.sx, tr.sy);
        ctx.lineTo(br.sx, br.sy);
        ctx.lineTo(bl.sx, bl.sy);
        ctx.closePath();
        ctx.fillStyle = active
          ? 'rgba(16, 185, 129, 0.22)'
          : 'rgba(255, 255, 255, 0.04)';
        ctx.fill();
        if (active) {
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.55)';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.restore();
      };
      drawZone(-1, -GOAL_HALF_W + 0.08, -GOAL_HALF_W * 0.34);
      drawZone(0, -GOAL_HALF_W * 0.33, GOAL_HALF_W * 0.33);
      drawZone(1, GOAL_HALF_W * 0.34, GOAL_HALF_W - 0.08);
    }

    drawRealisticGoalkeeper(
      ctx,
      this.keeper,
      p.sx,
      p.sy,
      s,
      this.keeperDiveAmount,
      this.keeperDiveAngle,
      readyStance,
      this.keeperSwayPhase
    );

    // Small crisp green marker triangle above keeper's head during ready phase
    if (readyStance) {
      const hFactor = this.keeper.appearance.heightM / 1.92;
      const headTopY = p.sy - s * 1.62 * hFactor + Math.sin(this.clock * 4) * 2.5;
      ctx.save();
      ctx.fillStyle = this.activeSide === 'OPP' ? '#38BDF8' : '#10B981';
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(p.sx, headTopY + 7);
      ctx.lineTo(p.sx - 6, headTopY - 3);
      ctx.lineTo(p.sx + 6, headTopY - 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Keeper surname label cleanly on the grass right below boots
    if (readyStance || this.step === 'RUNUP') {
      const lastName = this.keeper.name.split(' ').slice(-1)[0];
      const fontSize = this.width < 520 ? 11 : 13;
      ctx.save();
      ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
      ctx.fillText(lastName, sh.sx + 1, sh.sy + 6);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(lastName, sh.sx, sh.sy + 5);
      ctx.restore();
    }
  }

  private drawBallTrail(ctx: CanvasRenderingContext2D): void {
    if (this.trail.length < 2) return;
    ctx.save();
    for (let i = 1; i < this.trail.length; i++) {
      const a = this.trail[i - 1];
      const b = this.trail[i];
      const pa = this.project(a.x, a.y, a.z);
      const pb = this.project(b.x, b.y, b.z);
      const alpha = clamp(1 - b.age / 0.42, 0, 1) * 0.5;
      ctx.strokeStyle =
        Math.abs(this.ballSpin) > 0.22
          ? `rgba(254, 240, 138, ${alpha})`
          : `rgba(255, 255, 255, ${alpha})`;
      ctx.lineWidth = Math.max(2, pb.scale * BALL_RADIUS * 1.35 * (alpha + 0.2));
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pa.sx, pa.sy);
      ctx.lineTo(pb.sx, pb.sy);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawBallShadow(ctx: CanvasRenderingContext2D): void {
    const g = this.project(this.ballPos.x, 0.01, this.ballPos.z);
    const heightFade = clamp(1 - this.ballPos.y / 3.8, 0.16, 1);
    const rx = Math.max(5.5, g.scale * BALL_RADIUS * (1.18 + this.ballPos.y * 0.16));
    const ry = rx * 0.34;
    const ox = g.sx + rx * 0.16;
    const oy = g.sy + ry * 0.1;

    ctx.save();
    const grad = ctx.createRadialGradient(ox, oy, rx * 0.08, ox, oy, rx);
    grad.addColorStop(0, `rgba(6, 18, 4, ${0.46 * heightFade})`);
    grad.addColorStop(0.55, `rgba(6, 18, 4, ${0.24 * heightFade})`);
    grad.addColorStop(1, 'rgba(6, 18, 4, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(ox, oy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawBall(ctx: CanvasRenderingContext2D): void {
    const p = this.project(this.ballPos.x, this.ballPos.y, this.ballPos.z);
    const r = Math.max(6, p.scale * BALL_RADIUS);

    ctx.save();
    ctx.translate(p.sx, p.sy);

    // Base bright sunlit white matchball sphere
    const baseGrad = ctx.createRadialGradient(-r * 0.34, -r * 0.38, r * 0.08, 0, 0, r);
    baseGrad.addColorStop(0, '#FFFFFF');
    baseGrad.addColorStop(0.56, '#F1F5F9');
    baseGrad.addColorStop(0.84, '#CBD5E1');
    baseGrad.addColorStop(1, '#64748B');
    ctx.fillStyle = baseGrad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Modern charcoal-and-slate paneled matchball seam geometry
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.rotate(this.ballRot);

    // Subtle curved panel seams radiating from center pentagon
    const drawPentagon = (cx: number, cy: number, pr: number, rotOffset: number, fill: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = rotOffset + (i * Math.PI * 2) / 5;
        const px = cx + Math.cos(a) * pr;
        const py = cy + Math.sin(a) * pr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    };

    // Center charcoal pentagon
    const centerR = r * 0.33;
    drawPentagon(0, r * 0.02, centerR, -Math.PI / 2, '#1E293B');

    // Radiating curved seam lines to perimeter panels
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.55)';
    ctx.lineWidth = Math.max(0.8, r * 0.05);
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
      const sx = Math.cos(a) * centerR;
      const sy = r * 0.02 + Math.sin(a) * centerR;
      const ex = Math.cos(a) * r * 1.02;
      const ey = Math.sin(a) * r * 1.02;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(
        Math.cos(a + 0.14) * r * 0.66,
        Math.sin(a + 0.14) * r * 0.66,
        ex,
        ey
      );
      ctx.stroke();

      // Perimeter dark panel caps
      drawPentagon(
        Math.cos(a) * r * 0.92,
        Math.sin(a) * r * 0.92,
        r * 0.32,
        a,
        i % 2 === 0 ? '#0F172A' : '#334155'
      );
    }

    // Re-apply subtle global sphere shading & grass bounce light across panels
    const shade = ctx.createRadialGradient(-r * 0.34, -r * 0.38, r * 0.1, 0, 0, r);
    shade.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
    shade.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
    shade.addColorStop(1, 'rgba(15, 23, 42, 0.42)');
    ctx.fillStyle = shade;
    ctx.fillRect(-r, -r, r * 2, r * 2);

    // Subtle green grass bounce-light rim at bottom of ball
    const bounce = ctx.createLinearGradient(0, r * 0.45, 0, r);
    bounce.addColorStop(0, 'rgba(52, 150, 20, 0)');
    bounce.addColorStop(1, 'rgba(52, 150, 20, 0.26)');
    ctx.fillStyle = bounce;
    ctx.fillRect(-r, r * 0.4, r * 2, r * 0.65);

    ctx.restore();

    // Crisp sun specular highlight dot on top-left curve
    ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.34, -r * 0.38, r * 0.19, r * 0.11, -0.58, 0, Math.PI * 2);
    ctx.fill();

    // Thin outer edge contour for crispness over both grass and white net
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.32)';
    ctx.lineWidth = Math.max(0.8, r * 0.045);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  private drawAttacker(ctx: CanvasRenderingContext2D): void {
    // Frame attacker cleanly on the foreground RIGHT (matching shootout.jpg)
    const startX = lerp(2.3, 0.78, this.portraitT);
    const startZ = lerp(11.2, 10.9, this.portraitT);
    const contactX = this.attacker.foot === 'Left' ? -0.34 : 0.34;
    const contactZ = SPOT_Z + 0.36;

    let ax = startX;
    let az = startZ;
    let stride = 0;
    let kickSwing = 0;

    if (this.step === 'RUNUP') {
      const t = clamp(this.attackerProgress, 0, 1);
      ax = lerp(startX, contactX, t);
      az = lerp(startZ, contactZ, t);
      stride = Math.sin(t * Math.PI * 3.5);
      kickSwing = t > 0.72 ? (t - 0.72) / 0.28 : 0;
    } else if (this.step === 'FLIGHT' || this.step === 'RESULT') {
      const follow = clamp(this.attackerProgress - 1, 0, 1);
      ax = lerp(contactX, -0.15, follow * 0.6);
      az = lerp(contactZ, SPOT_Z - 0.45, follow * 0.68);
      kickSwing = 1 - follow * 0.72;
    } else {
      stride = Math.sin(this.clock * 2.2) * 0.04;
    }

    const p = this.project(ax, 0, az);
    const bodyTilt = this.step === 'RUNUP' ? -0.09 : -0.03;

    drawRealisticAttacker(
      ctx,
      this.attacker,
      p.sx,
      p.sy,
      p.scale,
      stride,
      kickSwing,
      bodyTilt
    );
  }

  // Glowing live gesture ribbon following the exact angle & curve of user's trackpad/mouse swipe!
  private drawSwipeRibbon(
    ctx: CanvasRenderingContext2D,
    points: Vec2[],
    alpha: number
  ): void {
    if (points.length < 2) return;
    const analysis = this.analyzeSwipe(points);

    const ribbonColor =
      !analysis.valid
        ? `rgba(255, 255, 255, ${0.45 * alpha})`
        : analysis.power > 0.88
        ? `rgba(248, 113, 113, ${0.9 * alpha})`
        : Math.abs(analysis.curveNormalized) > 0.16
        ? `rgba(250, 204, 21, ${0.92 * alpha})`
        : `rgba(52, 211, 153, ${0.92 * alpha})`;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Dark outer backing stroke for bright sunlight contrast on emerald grass
    ctx.strokeStyle = `rgba(15, 23, 42, ${0.38 * alpha})`;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + curr.x) * 0.5, (prev.y + curr.y) * 0.5);
    }
    ctx.lineTo(points[points.length - 1].x, points[points.length - 1].y);
    ctx.stroke();

    // Glowing inner curve stroke
    ctx.strokeStyle = ribbonColor;
    ctx.lineWidth = 7.5;
    ctx.stroke();

    // Crisp white core filament
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.85 * alpha})`;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Start anchor circle
    ctx.fillStyle = `rgba(255, 255, 255, ${0.92 * alpha})`;
    ctx.beginPath();
    ctx.arc(points[0].x, points[0].y, 6, 0, Math.PI * 2);
    ctx.fill();

    // Directional arrowhead at tip showing exact exit angle
    const end = points[points.length - 1];
    const refIdx = Math.max(0, points.length - 4);
    const ref = points[refIdx];
    const angle = Math.atan2(end.y - ref.y, end.x - ref.x);
    const headLen = 17;

    ctx.fillStyle = ribbonColor;
    ctx.strokeStyle = `rgba(15, 23, 42, ${0.45 * alpha})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(end.x + Math.cos(angle) * 6, end.y + Math.sin(angle) * 6);
    ctx.lineTo(end.x - Math.cos(angle - 0.55) * headLen, end.y - Math.sin(angle - 0.55) * headLen);
    ctx.lineTo(end.x - Math.cos(angle + 0.55) * headLen, end.y - Math.sin(angle + 0.55) * headLen);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Subtle tiny curve/angle indicator near fingertip while swiping
    if (this.isSwiping && analysis.valid) {
      const tag =
        analysis.hint === 'curve-left'
          ? 'CURVE LEFT'
          : analysis.hint === 'curve-right'
          ? 'CURVE RIGHT'
          : 'STRAIGHT';
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(11, 18, 24, 0.8)';
      const tx = end.x;
      const ty = end.y - 26;
      ctx.beginPath();
      ctx.roundRect(tx - 44, ty - 11, 88, 20, 6);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(tag, tx, ty + 3);
    }

    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const p of this.particles) {
      const proj = this.project(p.x, p.y, p.z);
      const alpha = clamp(1 - p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      if (p.kind === 'confetti') {
        ctx.fillRect(proj.sx - p.size * 0.5, proj.sy - p.size * 0.35, p.size, p.size * 0.7);
      } else {
        ctx.beginPath();
        ctx.arc(proj.sx, proj.sy, Math.max(1.5, p.size * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}
