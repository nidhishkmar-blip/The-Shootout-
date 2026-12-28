import { drawRealisticAttacker, drawRealisticGoalkeeper } from './playerRenderer';
import { TOTAL_KICKS } from './roster';
import { sound } from './sound';
import {
  Attacker,
  Goalkeeper,
  KickRecord,
  KickStep,
  LiveHudSnapshot,
  ShotOutcomeType,
} from './types';

const STADIUM_STANDS_SRC = '/src/assets/images/daylight_stadium_stands_1798441444068.jpg';

// Authentic FIFA goal & penalty dimensions (in meters)
const GOAL_HALF_W = 3.66; // 7.32m wide
const GOAL_H = 2.44; // 2.44m tall
const GOAL_DEPTH = 2.05;
const POST_RADIUS = 0.085;
const BALL_RADIUS = 0.145;
const SPOT_Z = 8.4;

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

interface EngineCallbacks {
  onHudUpdate: (snapshot: LiveHudSnapshot) => void;
  onMatchComplete: (kicks: KickRecord[]) => void;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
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

  // Match progress
  private kickNumber = 1;
  private goals = 0;
  private kicks: KickRecord[] = [];
  private step: KickStep = 'SWIPE';
  private stepTimer = 0;
  private clock = 0;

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
  private destroyed = false;

  constructor(
    canvas: HTMLCanvasElement,
    attacker: Attacker,
    keeper: Goalkeeper,
    callbacks: EngineCallbacks
  ) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = context;
    this.attacker = attacker;
    this.keeper = keeper;
    this.callbacks = callbacks;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      this.stadiumImg = img;
      this.stadiumReady = true;
    };
    img.src = STADIUM_STANDS_SRC;

    this.resize();
    this.setupKick(1);
    this.attachEvents();
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.detachEvents();
  }

  public advanceFromResult(): void {
    if (this.step !== 'RESULT') return;
    if (this.kickNumber >= TOTAL_KICKS) {
      this.callbacks.onMatchComplete([...this.kicks]);
    } else {
      this.setupKick(this.kickNumber + 1);
    }
  }

  private setupKick(kickNum: number): void {
    this.kickNumber = kickNum;
    this.step = 'SWIPE';
    this.stepTimer = 0;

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

    // Shot speed (km/h) strictly driven by attacker's SHO (65%) and PHY (35%) ratings
    const powerRating = this.attacker.stats.sho * 0.65 + this.attacker.stats.phy * 0.35;
    const maxSpeed = 96 + (powerRating - 70) * 1.45; // Bruno (~74.8) ~103 km/h vs Haaland (~91.0) ~126 km/h vs Kane (~90.2) ~125 km/h
    const speedKmh = Math.round(lerp(62, clamp(maxSpeed, 94, 134), clamp(power * 1.05, 0, 1)));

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

    // Attacker derived ratings strictly from PDF table attributes
    const atkStats = this.attacker.stats;
    const precRating = atkStats.sho * 0.6 + atkStats.pas * 0.4; // accuracy to drawn swipe
    const curveRating = atkStats.pas * 0.55 + atkStats.dri * 0.45; // curl bend capability
    const compRating = this.attacker.ovr * 0.5 + atkStats.dri * 0.25 + atkStats.sho * 0.25;

    // Goalkeeper derived ratings strictly from PDF table attributes
    const gkStats = this.keeper.stats;
    const gkRead = gkStats.positioning * 0.7 + this.keeper.ovr * 0.3;
    const gkReachX = gkStats.diving * 0.65 + gkStats.positioning * 0.35;
    const gkReachY = gkStats.diving * 0.5 + gkStats.handling * 0.5;
    const gkReact = gkStats.reflexes * 0.75 + gkStats.speed * 0.25;
    const gkHandle = gkStats.handling;

    // Shot scatter around the drawn swipe line scales strictly with SHO + PAS & composure on late kicks
    const pressure = this.kickNumber >= 4 ? (this.kickNumber === 5 ? 1.32 : 1.15) : 1.0;
    const compShield = clamp(1 - (compRating - 72) / 36, 0.45, 1.15);
    const precJitter = clamp((96 - precRating) / 28, 0.08, 1.0) * 0.42 * pressure * compShield;
    const finalX = res.targetX + (Math.random() - 0.5) * precJitter;
    const finalY = Math.max(
      BALL_RADIUS,
      res.targetY + (Math.random() - 0.5) * precJitter * 0.68
    );

    // True lateral Bezier control point matching the user's finger bow, scaled strictly by PAS + DRI
    const curveSkill = clamp((curveRating - 68) / 24, 0.35, 1.18);
    const curveMaxMeters = 2.0 + curveSkill * 1.45;
    const controlX = lerp(0, finalX, 0.5) + res.curveNormalized * curveMaxMeters;

    // Slight natural loft along the parabolic arc (straight rockets stay flatter)
    const arcLift = 0.22 + (1 - res.power) * 0.45 + Math.abs(res.curveNormalized) * 0.12;
    const controlY = lerp(BALL_RADIUS, finalY, 0.56) + arcLift;
    const controlZ = SPOT_Z * 0.52;

    const flightDuration = clamp(12.2 / (res.speedKmh / 3.6) + 0.08, 0.36, 0.74);

    // Goalkeeper reading / guessing side strictly from Positioning + OVR vs attacker's curve deception & DRI
    const curveDeception = Math.abs(res.curveNormalized) * (0.16 + (atkStats.dri - 72) * 0.004);
    const readProb = clamp(
      0.22 + ((gkRead - 78) / 14) * 0.36 - curveDeception - ((compRating - 78) / 20) * 0.08,
      0.14,
      0.66
    );
    const shotZoneDir: -1 | 0 | 1 = finalX < -0.95 ? -1 : finalX > 0.95 ? 1 : 0;

    let keeperDiveDir: -1 | 0 | 1;
    if (Math.random() < readProb) {
      keeperDiveDir = shotZoneDir;
    } else if (Math.abs(res.curveNormalized) > 0.35 && Math.random() < 0.72) {
      keeperDiveDir = res.curveNormalized > 0 ? 1 : -1;
    } else {
      const allZones: Array<-1 | 0 | 1> = [-1, 0, 1];
      const options = allZones.filter((d) => d !== shotZoneDir);
      keeperDiveDir = options[Math.random() < 0.7 ? 0 : 1] ?? 1;
      if (shotZoneDir === 0 && Math.random() < 0.8) {
        keeperDiveDir = Math.random() < 0.5 ? -1 : 1;
      }
    }

    // Keeper dive distance strictly from Diving + Positioning
    const reachFactor = 0.78 + clamp((gkReachX - 78) / 14, 0, 1) * 0.34;
    const maxDiveX = 2.62 * reachFactor;
    const keeperTargetX =
      keeperDiveDir === 0 ? clamp(finalX * 0.28, -0.52, 0.52) : keeperDiveDir * maxDiveX;
    const keeperTargetY =
      keeperDiveDir === 0
        ? clamp(finalY * 0.65, 0.7, 1.55)
        : clamp(finalY * 0.78 + (Math.random() - 0.5) * 0.32, 0.45, 2.04);

    // Reaction delay strictly from Reflexes (75%) + Speed (25%) vs shot velocity
    const speedStrain = (res.speedKmh - 75) / 140;
    const keeperDelay = clamp(
      0.21 - ((gkReact - 64) / 22) * 0.115 + speedStrain * 0.085,
      0.04,
      0.26
    );

    // Goalpost / crossbar / inside / wide geometry check at goal line z = 0
    const absX = Math.abs(finalX);
    const inWidth = absX <= GOAL_HALF_W - BALL_RADIUS * 0.55;
    const inHeight = finalY <= GOAL_H - BALL_RADIUS * 0.55;

    const hitLeftPost =
      Math.abs(finalX + GOAL_HALF_W) <= POST_RADIUS + BALL_RADIUS * 0.8 &&
      finalY <= GOAL_H + POST_RADIUS + BALL_RADIUS * 0.5;
    const hitRightPost =
      Math.abs(finalX - GOAL_HALF_W) <= POST_RADIUS + BALL_RADIUS * 0.8 &&
      finalY <= GOAL_H + POST_RADIUS + BALL_RADIUS * 0.5;
    const hitCrossbar =
      Math.abs(finalY - GOAL_H) <= POST_RADIUS + BALL_RADIUS * 0.8 &&
      absX <= GOAL_HALF_W + POST_RADIUS + BALL_RADIUS * 0.4;

    let outcome: ShotOutcomeType = 'GOAL';
    let label = this.describeShot(finalX, finalY, res.curveNormalized);
    let postImpactType: ShotPlan['postImpactType'] = 'none';
    let postImpactX = finalX;
    let postImpactY = finalY;

    if (!inWidth || !inHeight) {
      if (hitLeftPost || hitRightPost || hitCrossbar) {
        const luckyIn = inWidth && finalY < GOAL_H + 0.06 && Math.random() < 0.36;
        postImpactType = hitCrossbar ? 'crossbar' : hitLeftPost ? 'left' : 'right';
        postImpactX = hitLeftPost ? -GOAL_HALF_W : hitRightPost ? GOAL_HALF_W : finalX;
        postImpactY = hitCrossbar ? GOAL_H : finalY;
        if (luckyIn) {
          outcome = 'GOAL';
          label = hitCrossbar ? 'In off the Bar!' : 'In off the Post!';
        } else {
          outcome = 'POST';
          label = hitCrossbar ? 'Off the Crossbar' : 'Off the Post';
        }
      } else {
        outcome = 'MISSED';
        label =
          finalY > GOAL_H && absX <= GOAL_HALF_W + 0.45
            ? 'Over the Bar'
            : finalX < -GOAL_HALF_W
            ? 'Wide Left'
            : 'Wide Right';
      }
    } else if (hitLeftPost || hitRightPost || hitCrossbar) {
      outcome = 'GOAL';
      postImpactType = hitCrossbar ? 'crossbar' : hitLeftPost ? 'left' : 'right';
      postImpactX = hitLeftPost ? -GOAL_HALF_W : hitRightPost ? GOAL_HALF_W : finalX;
      postImpactY = hitCrossbar ? GOAL_H : finalY;
      label = hitCrossbar ? 'In off the Bar!' : 'In off the Post!';
    }

    // Keeper save check strictly driven by Diving, Handling, Positioning, Reflexes vs shot speed/placement
    if (outcome === 'GOAL') {
      const saveWindowX =
        (0.62 + clamp((gkReachX - 78) / 14, 0, 1) * 0.56) * (flightDuration / 0.48);
      const saveWindowY = 0.62 + clamp((gkReachY - 78) / 14, 0, 1) * 0.38;
      const distNormX = Math.abs(finalX - keeperTargetX) / clamp(saveWindowX, 0.62, 1.32);
      const distNormY = Math.abs(finalY - keeperTargetY) / saveWindowY;
      const isTopCorner =
        Math.abs(finalX) > 2.55 && finalY > 1.75 && res.speedKmh >= 92;
      const saveDistance = Math.hypot(distNormX, distNormY * 0.92);
      const sameZone =
        (keeperDiveDir === 0 && Math.abs(finalX) < 1.1) ||
        (keeperDiveDir !== 0 && Math.sign(finalX) === keeperDiveDir);

      // Handling protects against scorching shots bursting past the keeper's gloves!
      const shotPowerOverload = Math.max(0, (res.speedKmh - 102) / 36);
      const handlingHold = clamp((gkHandle - 76) / 18, 0, 1);
      const slipThroughChance = shotPowerOverload * (1 - handlingHold * 0.65) * 0.45;
      const softBonus = res.speedKmh < 80 ? 0.25 : 0;

      if (sameZone && !isTopCorner && saveDistance <= 1.02 + softBonus) {
        if (Math.random() < slipThroughChance) {
          outcome = 'GOAL';
          label = `Power Through Gloves · ${res.speedKmh} km/h`;
        } else {
          outcome = 'SAVED';
          label = `Saved · ${this.keeper.shortName}`;
        }
      }
    }

    return {
      finalX,
      finalY,
      controlX,
      controlY,
      controlZ,
      curveNormalized: res.curveNormalized,
      power: res.power,
      speedKmh: res.speedKmh,
      flightDuration,
      outcome,
      label,
      keeperDiveDir,
      keeperTargetX,
      keeperTargetY,
      keeperDelay,
      postImpactType,
      postImpactX,
      postImpactY,
      recordedSwipe: [...points],
    };
  }

  private describeShot(x: number, y: number, curve: number): string {
    const curveTag =
      Math.abs(curve) > 0.28 ? (curve > 0 ? ' · Whipped Curl' : ' · Curled In') : '';
    const heightLabel = y > 1.68 ? 'Top' : y < 0.72 ? 'Bottom' : 'Mid';
    if (x < -1.15) return `${heightLabel} Left${curveTag}`;
    if (x > 1.15) return `${heightLabel} Right${curveTag}`;
    return `${y > 1.65 ? 'High Center' : 'Down the Middle'}${curveTag}`;
  }

  // ===================== PROJECTION & RESIZE =====================

  private project(x: number, y: number, z: number): Projected {
    const dx = x;
    const dy = y - CAM_Y;
    const fwd = CAM_Z - z; // positive distance in front of camera
    const cosP = Math.cos(CAM_PITCH);
    const sinP = Math.sin(CAM_PITCH);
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
    const w = Math.max(320, Math.floor(rect.width));
    const h = Math.max(240, Math.floor(rect.height));

    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = w;
    this.height = h;
    this.canvas.width = Math.floor(w * this.dpr);
    this.canvas.height = Math.floor(h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Frame the goal (~54% width, ~32% height), crowd top ~42%, pitch bottom ~44%, matching shootout.jpg
    this.focal = Math.min(w * 1.62, h * 2.88);
    this.horizonY = h * 0.425;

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

  // ===================== POINTER & TRACKPAD EVENTS =====================

  private handlePointerDown = (e: PointerEvent): void => {
    sound.unlock();
    if (this.step === 'RESULT' && this.stepTimer > 0.4) {
      this.advanceFromResult();
      return;
    }
    if (this.step !== 'SWIPE') return;

    this.canvas.setPointerCapture?.(e.pointerId);
    const rect = this.canvas.getBoundingClientRect();
    const pt: Vec2 = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      t: performance.now(),
    };
    this.isSwiping = true;
    this.activePointerId = e.pointerId;
    this.swipePoints = [pt];
    this.lastSwipeHint = null;
    this.pushHud();
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.isSwiping || e.pointerId !== this.activePointerId) return;
    const rect = this.canvas.getBoundingClientRect();
    const pt: Vec2 = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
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
    if (this.step === 'RESULT' && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      this.advanceFromResult();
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
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('resize', this.handleResize);
  }

  private detachEvents(): void {
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerCancel);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('resize', this.handleResize);
  }

  // ===================== SIMULATION LOOP =====================

  private loop = (now: number): void => {
    if (this.destroyed) return;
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
    } else if (this.step === 'RUNUP' && this.shot) {
      // Run-up stride speed strictly reflects attacker's PAC rating (e.g. Mbappé 97 faster than Kane 62)
      const pacNorm = clamp((this.attacker.stats.pac - 60) / 38, 0, 1);
      const runDur = lerp(0.58, 0.38, pacNorm);
      this.attackerProgress = this.stepTimer / runDur;

      if (this.attackerProgress > 0.65) {
        this.keeperX = lerp(0, this.shot.keeperDiveDir * 0.2, (this.attackerProgress - 0.65) / 0.35);
      }

      if (this.stepTimer >= runDur) {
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
          this.step = 'RESULT';
          this.stepTimer = 0;
          this.pushHud();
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
    }
  }

  private resolveGoalLineImpact(): void {
    if (!this.shot || this.impactTriggered) return;
    this.impactTriggered = true;
    const s = this.shot;
    const speedMs = s.speedKmh / 3.6;

    if (s.outcome === 'GOAL') {
      this.goals += 1;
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
      sound.playSave();
      this.screenShake = 0.35;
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

    const record: KickRecord = {
      kickNumber: this.kickNumber,
      outcome: s.outcome,
      label: s.label,
      speedKmh: s.speedKmh,
      powerPct: Math.round(s.power * 100),
      curveAmount: Number(s.curveNormalized.toFixed(2)),
      targetX: s.finalX / GOAL_HALF_W,
      targetY: s.finalY / GOAL_H,
      keeperDiveDir: s.keeperDiveDir,
    };
    this.kicks.push(record);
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

  private pushHud(): void {
    this.callbacks.onHudUpdate({
      kickNumber: this.kickNumber,
      totalKicks: TOTAL_KICKS,
      goals: this.goals,
      step: this.step,
      lastKick: this.kicks.length > 0 ? this.kicks[this.kicks.length - 1] : null,
      kicks: [...this.kicks],
      isSwiping: this.isSwiping,
      lastSwipeHint: this.lastSwipeHint,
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
    this.drawPitch(ctx);
    this.drawAdvertisingBoards(ctx);
    this.drawSidelineDetails(ctx);
    this.drawGoalBackAndNet(ctx);
    this.drawGoalFrame(ctx);
    this.drawGoalkeeper(ctx);
    this.drawBallTrail(ctx);
    this.drawBallShadow(ctx);
    this.drawBall(ctx);
    this.drawAttacker(ctx);
    this.drawParticles(ctx);

    // Live swipe ribbon when dragging or shortly after release
    if (this.isSwiping && this.swipePoints.length >= 2) {
      this.drawSwipeRibbon(ctx, this.swipePoints, 1.0);
    } else if (this.fadeRibbonAlpha > 0 && this.fadeRibbonPoints.length >= 2) {
      this.drawSwipeRibbon(ctx, this.fadeRibbonPoints, this.fadeRibbonAlpha);
    }

    ctx.restore();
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
        dw = boardTopY * cropAspect;
        dx = (this.width - dw) * 0.5;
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

      // Telephoto broadcast depth-of-field & tonal cohesion grade so crowd matches foreground players seamlessly
      ctx.filter = 'blur(3.6px) saturate(0.72) contrast(0.86) brightness(0.95)';
      ctx.drawImage(img, 0, srcY, srcW, srcH, dx - pad, dy - pad, dw + pad * 2, dh + pad * 2);
      ctx.filter = 'none';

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
    for (let z = -2.2; z < 16; z += 1.45) {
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

    const readyStance = this.step === 'SWIPE';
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
      ctx.fillStyle = '#10B981';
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
    if (this.step === 'SWIPE' || this.step === 'RUNUP') {
      const lastName = this.keeper.name.split(' ').slice(-1)[0];
      ctx.save();
      ctx.font = '700 13px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.fillText(lastName, sh.sx + 1, sh.sy + 9);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(lastName, sh.sx, sh.sy + 8);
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
    const startX = 2.3;
    const startZ = 11.2;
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
