import type {
  Attacker,
  AttackerStats,
  Goalkeeper,
  GoalkeeperStats,
  KeeperChoice,
  ShotOutcomeType,
} from './types.ts';

// Authentic FIFA goal & penalty dimensions (in meters)
export const GOAL_HALF_W = 3.66; // 7.32m wide
export const GOAL_H = 2.44; // 2.44m tall
export const GOAL_DEPTH = 2.05;
export const POST_RADIUS = 0.085;
export const BALL_RADIUS = 0.145;
export const SPOT_Z = 8.4;
export const MAX_SHOOTOUT_KICKS = 11;

export interface ShootoutSquadCandidate {
  id: string;
  ovr: number;
  isGk: boolean;
  shotScore: number;
}

function defaultShuffle<T>(arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Build an ordered list of up to 11 unique shootout takers:
// - Rounds 1..5: the 5 chosen players in random order (never repeated)
// - Rounds 6..11: the next 6 best remaining players from the squad in random order,
//   strictly enforcing at most 1 goalkeeper across the entire shootout!
export function buildShootoutOrderIds(
  squad: ShootoutSquadCandidate[],
  chosenIds: string[],
  startingGkId: string,
  shuffle: (items: string[]) => string[] = defaultShuffle
): string[] {
  const byId = new Map(squad.map((p) => [p.id, p]));
  const validChosen = chosenIds
    .filter((id, idx) => byId.has(id) && chosenIds.indexOf(id) === idx)
    .slice(0, 5);
  const chosenSet = new Set(validChosen);

  const chosenGkCount = validChosen.filter((id) => byId.get(id)?.isGk).length;

  // Exclude already-chosen players, and allow at most 1 goalkeeper total across all 11 takers.
  // If a GK was already chosen in the first 5, exclude all other GKs.
  // If 0 GKs were chosen in the first 5, allow only the single starting GK as a candidate.
  const eligibleRemaining = squad.filter((p) => {
    if (chosenSet.has(p.id)) return false;
    if (p.isGk) {
      if (chosenGkCount >= 1) return false;
      return p.id === startingGkId;
    }
    return true;
  });

  // Sort strictly by best rating after the 5 chosen players
  eligibleRemaining.sort((a, b) => b.ovr - a.ovr || b.shotScore - a.shotScore);

  const needed = Math.max(0, MAX_SHOOTOUT_KICKS - validChosen.length);
  const extraBest = eligibleRemaining.slice(0, needed).map((p) => p.id);

  // If the starting GK didn't make the top slice when 0 GKs were chosen, that's fine (still <= 1 GK total).
  return [...shuffle(validChosen), ...shuffle(extraBest)];
}

// Official penalty shootout finish & early mathematical clinch check:
// - Regulation (up to 5 kicks each): finish immediately as soon as either side
//   cannot possibly catch up even by scoring all remaining kicks.
// - Sudden death (rounds 6..11): decide after both sides take the same number of kicks;
//   if still tied after round 11, declare a DRAW.
export function evaluateShootoutResult(params: {
  aGoals: number;
  bGoals: number;
  aTaken: number;
  bTaken: number;
  regRounds?: number;
  maxRounds?: number;
}): { isComplete: boolean; winner: 'A' | 'B' | 'DRAW' | null } {
  const {
    aGoals,
    bGoals,
    aTaken,
    bTaken,
    regRounds = 5,
    maxRounds = MAX_SHOOTOUT_KICKS,
  } = params;

  if (aTaken <= regRounds && bTaken <= regRounds) {
    const aRemaining = regRounds - aTaken;
    const bRemaining = regRounds - bTaken;

    if (aGoals > bGoals + bRemaining) {
      return { isComplete: true, winner: 'A' };
    }
    if (bGoals > aGoals + aRemaining) {
      return { isComplete: true, winner: 'B' };
    }
    if (aTaken === regRounds && bTaken === regRounds && aGoals !== bGoals) {
      return { isComplete: true, winner: aGoals > bGoals ? 'A' : 'B' };
    }
    return { isComplete: false, winner: null };
  }

  // Sudden death (rounds 6..11): wait until both sides have taken equal kicks in the round
  if (aTaken === bTaken) {
    if (aGoals !== bGoals) {
      return { isComplete: true, winner: aGoals > bGoals ? 'A' : 'B' };
    }
    if (aTaken >= maxRounds) {
      return { isComplete: true, winner: 'DRAW' };
    }
  }

  return { isComplete: false, winner: null };
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export interface SwipeShotInput {
  targetX: number;
  targetY: number;
  curveNormalized: number;
  power: number;
}

export interface CoreShotPlan {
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

export function describeShot(x: number, y: number, curve: number): string {
  const curveTag =
    Math.abs(curve) > 0.28 ? (curve > 0 ? ' · Whipped Curl' : ' · Curled In') : '';
  const heightLabel = y > 1.68 ? 'Top' : y < 0.72 ? 'Bottom' : 'Mid';
  if (x < -1.15) return `${heightLabel} Left${curveTag}`;
  if (x > 1.15) return `${heightLabel} Right${curveTag}`;
  return `${y > 1.65 ? 'High Center' : 'Down the Middle'}${curveTag}`;
}

export function computeShotSpeedKmh(atkStats: AttackerStats, power: number): number {
  const powerRating = atkStats.sho * 0.65 + atkStats.phy * 0.35;
  const maxSpeed = 96 + (powerRating - 70) * 1.45;
  return Math.round(lerp(56, clamp(maxSpeed, 72, 134), clamp(power * 1.05, 0, 1)));
}

export function evaluateShotOutcome(params: {
  keeperStats: GoalkeeperStats;
  keeperShortName: string;
  finalX: number;
  finalY: number;
  curveNormalized: number;
  speedKmh: number;
  flightDuration: number;
  keeperDiveDir: KeeperChoice;
  isUserKeeper: boolean;
}): {
  outcome: ShotOutcomeType;
  label: string;
  keeperTargetX: number;
  keeperTargetY: number;
  keeperDelay: number;
  postImpactType: CoreShotPlan['postImpactType'];
  postImpactX: number;
  postImpactY: number;
} {
  const {
    keeperStats: gkStats,
    keeperShortName,
    finalX,
    finalY,
    curveNormalized,
    speedKmh,
    flightDuration,
    keeperDiveDir,
    isUserKeeper,
  } = params;

  const gkReachX = gkStats.diving * 0.65 + gkStats.positioning * 0.35;
  const gkReachY = gkStats.diving * 0.5 + gkStats.handling * 0.5;
  const gkReact = gkStats.reflexes * 0.75 + gkStats.speed * 0.25;
  const gkHandle = gkStats.handling;

  // Keeper dive distance strictly from Diving + Positioning across full 55-92 range
  const gkReachNormX = clamp((gkReachX - 55) / 37, 0, 1);
  const gkReachNormY = clamp((gkReachY - 55) / 37, 0, 1);
  const reachFactor = 0.64 + gkReachNormX * 0.48;
  const maxDiveX = 2.68 * reachFactor;
  const keeperTargetX =
    keeperDiveDir === 0 ? clamp(finalX * 0.3, -0.58, 0.58) : keeperDiveDir * maxDiveX;
  const keeperTargetY =
    keeperDiveDir === 0
      ? clamp(finalY * 0.68, 0.7, 1.55)
      : clamp(finalY * 0.8 + (Math.random() - 0.5) * 0.26, 0.45, 2.08);

  const gkReactNorm = clamp((gkReact - 45) / 47, 0, 1);
  const speedStrain = (speedKmh - 75) / 140;
  const keeperDelay = isUserKeeper
    ? clamp(0.16 - gkReactNorm * 0.11, 0.03, 0.18)
    : clamp(0.28 - gkReactNorm * 0.2 + speedStrain * 0.085, 0.04, 0.32);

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
  let label = describeShot(finalX, finalY, curveNormalized);
  let postImpactType: CoreShotPlan['postImpactType'] = 'none';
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

  if (outcome === 'GOAL') {
    const sameZone =
      (keeperDiveDir === 0 && Math.abs(finalX) < 1.2) ||
      (keeperDiveDir !== 0 && Math.sign(finalX) === keeperDiveDir);

    // Save reach strictly follows Diving, Handling, and Positioning across full 55-92 range!
    const saveWindowX = isUserKeeper
      ? 0.88 + gkReachNormX * 0.72
      : (0.44 + gkReachNormX * 0.72) * (flightDuration / 0.48);
    const saveWindowY = isUserKeeper
      ? 0.72 + gkReachNormY * 0.58
      : 0.44 + gkReachNormY * 0.56;

    const distNormX = Math.abs(finalX - keeperTargetX) / clamp(saveWindowX, 0.42, 1.65);
    const distNormY = Math.abs(finalY - keeperTargetY) / clamp(saveWindowY, 0.42, 1.3);
    const isTopCorner =
      Math.abs(finalX) > (isUserKeeper ? 2.95 : 2.55) &&
      finalY > (isUserKeeper ? 1.98 : 1.75) &&
      speedKmh >= (isUserKeeper ? 104 : 92);
    const saveDistance = Math.hypot(distNormX, distNormY * 0.9);

    const shotPowerOverload = Math.max(0, (speedKmh - 104) / 34);
    const handlingHold = clamp((gkHandle - 55) / 37, 0, 1);
    const slipThroughChance =
      shotPowerOverload * (1 - handlingHold * 0.68) * (isUserKeeper ? 0.34 : 0.52);
    const softBonus = speedKmh < 82 ? 0.25 : 0;

    if (sameZone && !isTopCorner && (isUserKeeper || saveDistance <= 1.02 + softBonus)) {
      if (Math.random() < slipThroughChance) {
        outcome = 'GOAL';
        label = `Power Through Gloves · ${speedKmh} km/h`;
      } else if (!isUserKeeper || saveDistance <= 1.48) {
        outcome = 'SAVED';
        label = isUserKeeper
          ? `Great Save · ${keeperShortName}`
          : `Saved · ${keeperShortName}`;
      }
    }
  }

  return {
    outcome,
    label,
    keeperTargetX,
    keeperTargetY,
    keeperDelay,
    postImpactType,
    postImpactX,
    postImpactY,
  };
}

// Resolve a player's swipe into a full ShotPlan strictly using attacker & goalkeeper stats.
// When `manualKeeperChoice` is provided (multiplayer), the human keeper's choice is used directly!
export function resolveSwipeShotPlan(params: {
  attacker: Attacker;
  keeper: Goalkeeper;
  roundNumber: number;
  swipe: SwipeShotInput;
  manualKeeperChoice?: KeeperChoice;
}): CoreShotPlan {
  const { attacker, keeper, roundNumber, swipe, manualKeeperChoice } = params;
  const atkStats = attacker.stats;
  const gkStats = keeper.stats;

  const power = clamp(swipe.power, 0.14, 1.0);
  const curveNormalized = clamp(swipe.curveNormalized, -1, 1);
  const speedKmh = computeShotSpeedKmh(atkStats, power);

  const precRating = atkStats.sho * 0.6 + atkStats.pas * 0.4;
  const curveRating = atkStats.pas * 0.55 + atkStats.dri * 0.45;
  const compRating = atkStats.sho * 0.45 + atkStats.dri * 0.3 + atkStats.pas * 0.25;

  const pressure = roundNumber >= 4 ? (roundNumber >= 5 ? 1.32 : 1.15) : 1.0;
  const compShield = clamp(1 - (compRating - 72) / 36, 0.45, 1.45);
  const precJitter = clamp((96 - precRating) / 28, 0.08, 2.05) * 0.42 * pressure * compShield;

  const safeTargetX = clamp(swipe.targetX, -GOAL_HALF_W - 1.35, GOAL_HALF_W + 1.35);
  const safeTargetY = clamp(swipe.targetY, BALL_RADIUS, GOAL_H + 1.15);

  const finalX = safeTargetX + (Math.random() - 0.5) * precJitter;
  const finalY = Math.max(BALL_RADIUS, safeTargetY + (Math.random() - 0.5) * precJitter * 0.68);

  const curveSkill = clamp((curveRating - 46) / 46, 0.12, 1.18);
  const curveMaxMeters = 1.15 + curveSkill * 2.1;
  const controlX = lerp(0, finalX, 0.5) + curveNormalized * curveMaxMeters;

  const arcLift = 0.22 + (1 - power) * 0.45 + Math.abs(curveNormalized) * 0.12;
  const controlY = lerp(BALL_RADIUS, finalY, 0.56) + arcLift;
  const controlZ = SPOT_Z * 0.52;

  const flightDuration = clamp(12.2 / (speedKmh / 3.6) + 0.08, 0.36, 0.92);

  let keeperDiveDir: KeeperChoice;
  const isHumanKeeper = manualKeeperChoice !== undefined;

  if (manualKeeperChoice !== undefined) {
    keeperDiveDir = manualKeeperChoice;
  } else {
    const gkRead = gkStats.positioning * 0.7 + keeper.ovr * 0.3;
    const curveDeception = Math.abs(curveNormalized) * (0.16 + (atkStats.dri - 72) * 0.004);
    const readProb = clamp(
      0.14 + ((gkRead - 55) / 37) * 0.46 - curveDeception - ((compRating - 72) / 26) * 0.08,
      0.08,
      0.66
    );
    const shotZoneDir: KeeperChoice = finalX < -0.95 ? -1 : finalX > 0.95 ? 1 : 0;

    if (Math.random() < readProb) {
      keeperDiveDir = shotZoneDir;
    } else if (Math.abs(curveNormalized) > 0.35 && Math.random() < 0.72) {
      keeperDiveDir = curveNormalized > 0 ? 1 : -1;
    } else {
      const allZones: KeeperChoice[] = [-1, 0, 1];
      const options = allZones.filter((d) => d !== shotZoneDir);
      keeperDiveDir = options[Math.random() < 0.7 ? 0 : 1] ?? 1;
      if (shotZoneDir === 0 && Math.random() < 0.8) {
        keeperDiveDir = Math.random() < 0.5 ? -1 : 1;
      }
    }
  }

  const evalRes = evaluateShotOutcome({
    keeperStats: gkStats,
    keeperShortName: keeper.shortName,
    finalX,
    finalY,
    curveNormalized,
    speedKmh,
    flightDuration,
    keeperDiveDir,
    isUserKeeper: isHumanKeeper,
  });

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
    outcome: evalRes.outcome,
    label: evalRes.label,
    keeperDiveDir,
    keeperTargetX: evalRes.keeperTargetX,
    keeperTargetY: evalRes.keeperTargetY,
    keeperDelay: evalRes.keeperDelay,
    postImpactType: evalRes.postImpactType,
    postImpactX: evalRes.postImpactX,
    postImpactY: evalRes.postImpactY,
  };
}
