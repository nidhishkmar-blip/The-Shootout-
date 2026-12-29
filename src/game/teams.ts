import { buildShootoutOrderIds } from './penaltyMath';
import { ATTACKERS, GOALKEEPERS } from './roster';
import uclRaw from './uclData.json';
import {
  Attacker,
  AttackerPosition,
  AttackerStats,
  BeardStyle,
  Competition,
  CompetitionId,
  Goalkeeper,
  GoalkeeperStats,
  HairStyle,
  KitStyle,
  PlayerAppearance,
  PlayerBuild,
  PreferredFoot,
  SquadGroup,
  SquadPlayer,
  Team,
} from './types';

export const COMPETITIONS: Competition[] = [
  { id: 'premier-league', name: 'Premier League', shortName: 'England', kind: 'league', accent: '#A855F7' },
  { id: 'laliga', name: 'LaLiga', shortName: 'Spain', kind: 'league', accent: '#F97316' },
  { id: 'bundesliga', name: 'Bundesliga', shortName: 'Germany', kind: 'league', accent: '#EF4444' },
  { id: 'serie-a', name: 'Serie A', shortName: 'Italy', kind: 'league', accent: '#38BDF8' },
  { id: 'ligue-1', name: 'Ligue 1', shortName: 'France', kind: 'league', accent: '#22C55E' },
  { id: 'other-europe', name: 'Other Europe', shortName: 'Other Europe', kind: 'league', accent: '#EAB308' },
];

interface RawLook {
  skin: string;
  hair: string;
  style: HairStyle;
  hl?: string;
  beard: BeardStyle;
  h: number;
  build: PlayerBuild;
  boot: string;
  bootAcc: string;
}

interface RawPlayer {
  id: string;
  eaId: number | null;
  name: string;
  shortName: string;
  number: number;
  group: SquadGroup;
  position: string;
  ovr: number;
  foot: PreferredFoot;
  nat: string;
  cap: boolean;
  fromEa: boolean;
  stats: AttackerStats | GoalkeeperStats;
  look: RawLook;
}

interface RawTeam {
  id: string;
  name: string;
  shortName: string;
  code: string;
  competitionId: CompetitionId;
  country: string;
  logoUrl: string;
  ovr: number;
  crestPrimary: string;
  crestSecondary: string;
  crestAccent: string;
  kit: KitStyle;
  gkKit: KitStyle;
  goalkeeperId: string;
  topAttackerIds: string[];
  squad: RawPlayer[];
}

function normName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

// Preserve bespoke researched visual likenesses for marquee players while keeping exact UEFA club & EA stats
const BESPOKE_LOOKS = new Map<
  string,
  { skinTone: string; hairColor: string; appearance: PlayerAppearance; gloveColor?: string }
>();

for (const a of ATTACKERS) {
  BESPOKE_LOOKS.set(normName(a.name), {
    skinTone: a.skinTone,
    hairColor: a.hairColor,
    appearance: { ...a.appearance },
  });
}
for (const g of GOALKEEPERS) {
  BESPOKE_LOOKS.set(normName(g.name), {
    skinTone: g.skinTone,
    hairColor: g.hairColor,
    appearance: { ...g.appearance },
    gloveColor: g.gloveColor,
  });
}

function isGkStats(stats: AttackerStats | GoalkeeperStats): stats is GoalkeeperStats {
  return 'diving' in stats;
}

function buildAppearance(raw: RawPlayer): {
  skinTone: string;
  hairColor: string;
  appearance: PlayerAppearance;
  gloveColor: string;
} {
  const bespoke = BESPOKE_LOOKS.get(normName(raw.name));
  if (bespoke) {
    return {
      skinTone: bespoke.skinTone,
      hairColor: bespoke.hairColor,
      appearance: {
        ...bespoke.appearance,
        captainArmband: raw.cap || bespoke.appearance.captainArmband,
      },
      gloveColor: bespoke.gloveColor ?? '#0F172A',
    };
  }
  return {
    skinTone: raw.look.skin,
    hairColor: raw.look.hair,
    appearance: {
      heightM: raw.look.h,
      build: raw.look.build,
      hairStyle: raw.look.style,
      hairHighlight: raw.look.hl,
      beardStyle: raw.look.beard,
      bootPrimary: raw.look.boot,
      bootAccent: raw.look.bootAcc,
      captainArmband: raw.cap,
    },
    gloveColor: '#0F172A',
  };
}

function toAttacker(raw: RawPlayer, team: RawTeam): Attacker {
  const visual = buildAppearance(raw);
  const pos = raw.position as AttackerPosition;
  const isMid = pos === 'CAM' || pos === 'CM' || pos === 'CDM' || raw.group === 'MF';
  const s = isGkStats(raw.stats)
    ? { pac: 60, sho: 55, pas: 60, dri: 60, def: 40, phy: 65 }
    : raw.stats;

  return {
    id: raw.id,
    name: raw.name,
    shortName: raw.shortName,
    club: team.name,
    number: raw.number,
    position: pos,
    role: isMid ? 'Midfielder' : 'Striker',
    ovr: raw.ovr,
    foot: raw.foot,
    skinTone: visual.skinTone,
    hairColor: visual.hairColor,
    kit: { ...team.kit },
    stats: { ...s },
    appearance: visual.appearance,
  };
}

function toGoalkeeper(raw: RawPlayer, team: RawTeam): Goalkeeper {
  const visual = buildAppearance(raw);
  const s: GoalkeeperStats = isGkStats(raw.stats)
    ? raw.stats
    : {
        diving: raw.ovr,
        handling: Math.max(50, raw.ovr - 2),
        kicking: Math.max(50, raw.ovr - 5),
        reflexes: raw.ovr,
        speed: 45,
        positioning: Math.max(50, raw.ovr - 1),
      };

  return {
    id: raw.id,
    name: raw.name,
    shortName: raw.shortName,
    club: team.name,
    number: raw.number,
    ovr: raw.ovr,
    skinTone: visual.skinTone,
    hairColor: visual.hairColor,
    kit: { ...team.gkKit },
    gloveColor: visual.gloveColor,
    stats: { ...s },
    appearance: visual.appearance,
  };
}

const rawTeams = uclRaw as unknown as RawTeam[];

export const TEAMS: Team[] = rawTeams.map((rt) => {
  const topSet = new Set(rt.topAttackerIds);
  const gkRaw = rt.squad.find((p) => p.id === rt.goalkeeperId) ?? rt.squad.find((p) => p.group === 'GK') ?? rt.squad[0];

  const topAttackersRaw = rt.topAttackerIds
    .map((id) => rt.squad.find((p) => p.id === id))
    .filter((p): p is RawPlayer => Boolean(p));

  const attackers = topAttackersRaw.map((p) => toAttacker(p, rt));
  const goalkeeper = toGoalkeeper(gkRaw, rt);

  const squad: SquadPlayer[] = rt.squad.map((p) => {
    const visual = buildAppearance(p);
    const isGk = p.group === 'GK' || isGkStats(p.stats);
    return {
      id: p.id,
      eaId: p.eaId,
      name: p.name,
      shortName: p.shortName,
      teamId: rt.id,
      teamName: rt.name,
      teamCode: rt.code,
      teamLogoUrl: rt.logoUrl,
      competitionId: rt.competitionId,
      number: p.number,
      group: p.group,
      position: p.position,
      ovr: p.ovr,
      foot: p.foot,
      nat: p.nat,
      cap: p.cap,
      fromEa: p.fromEa,
      isTopTaker: topSet.has(p.id),
      isStartingGk: p.id === gkRaw.id,
      kit: isGk ? { ...rt.gkKit } : { ...rt.kit },
      outfieldStats: isGk ? undefined : { ...(p.stats as AttackerStats) },
      gkStats: isGk ? { ...(p.stats as GoalkeeperStats) } : undefined,
      skinTone: visual.skinTone,
      hairColor: visual.hairColor,
      appearance: visual.appearance,
    };
  });

  const avgOvr = Math.round(
    [...attackers, goalkeeper].reduce((acc, item) => acc + item.ovr, 0) /
      Math.max(1, attackers.length + 1)
  );

  return {
    id: rt.id,
    name: rt.name,
    shortName: rt.shortName,
    code: rt.code,
    competitionId: rt.competitionId,
    country: rt.country,
    logoUrl: rt.logoUrl,
    ovr: avgOvr,
    crestPrimary: rt.crestPrimary,
    crestSecondary: rt.crestSecondary,
    crestAccent: rt.crestAccent,
    kit: { ...rt.kit },
    gkKit: { ...rt.gkKit },
    attackers,
    goalkeeper,
    squad,
  };
});

// Flat list of every male player belonging to the 36 UEFA Champions League clubs in the app
export const ALL_PLAYERS: SquadPlayer[] = TEAMS.flatMap((t) => t.squad).sort(
  (a, b) => b.ovr - a.ovr || a.name.localeCompare(b.name)
);

function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

// Convert ANY squad player (FW, MF, DF, or even GK) into a penalty taker using ONLY their real stats
export function squadPlayerToAttacker(player: SquadPlayer, team: Team): Attacker {
  const isGk = player.group === 'GK' || Boolean(player.gkStats);
  let stats: AttackerStats;

  if (isGk && player.gkStats) {
    const g = player.gkStats;
    // Derive outfield penalty-taking stats strictly from the goalkeeper's EA GK attributes
    stats = {
      pac: clampNum(g.speed, 20, 85),
      sho: Math.round(clampNum(g.kicking * 0.62, 24, 66)),
      pas: clampNum(g.kicking, 25, 92),
      dri: Math.round(clampNum(g.handling * 0.56, 24, 58)),
      def: Math.round(clampNum(g.positioning * 0.52, 22, 55)),
      phy: Math.round(clampNum((g.diving + g.positioning) * 0.44, 48, 86)),
    };
  } else if (player.outfieldStats) {
    stats = { ...player.outfieldStats };
  } else {
    stats = { pac: 60, sho: 55, pas: 60, dri: 60, def: 45, phy: 65 };
  }

  const pos = (isGk ? 'CDM' : player.position) as AttackerPosition;
  const isMid = player.group === 'MF' || player.group === 'DF' || isGk;

  return {
    id: player.id,
    name: player.name,
    shortName: player.shortName,
    club: team.name,
    number: player.number,
    position: pos,
    role: isMid ? 'Midfielder' : 'Striker',
    ovr: player.ovr,
    foot: player.foot,
    skinTone: player.skinTone,
    hairColor: player.hairColor,
    kit: { ...player.kit },
    stats,
    appearance: { ...player.appearance },
  };
}

// Return a Team instance whose 5 shootout takers match the user's custom selection (with OVR updated from chosen 5 + GK)
export function resolveTeamWithTakers(team: Team, takerIds: string[]): Team {
  const chosen = takerIds
    .map((id) => team.squad.find((p) => p.id === id))
    .filter((p): p is SquadPlayer => Boolean(p))
    .slice(0, 5);

  if (chosen.length !== 5) return team;

  const attackers = chosen.map((p) => squadPlayerToAttacker(p, team));
  const avgOvr = Math.round(
    [...attackers, team.goalkeeper].reduce((acc, item) => acc + item.ovr, 0) / 6
  );

  return {
    ...team,
    ovr: avgOvr,
    attackers,
  };
}

export function getTeamsByCompetition(compId: CompetitionId | 'all'): Team[] {
  if (compId === 'all') return TEAMS;
  return TEAMS.filter((t) => t.competitionId === compId);
}

export function getTeamById(id: string): Team {
  return TEAMS.find((t) => t.id === id) ?? TEAMS[0];
}

export function shuffleAttackers(attackers: Attacker[]): Attacker[] {
  const arr = [...attackers];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Build full up-to-11 shootout order:
// 5 chosen takers (shuffled) followed by next 6 best eligible squad players (shuffled, max 1 GK total).
export function buildShootoutOrder(team: Team): Attacker[] {
  const candidates = team.squad.map((p) => ({
    id: p.id,
    ovr: p.ovr,
    isGk: p.group === 'GK' || Boolean(p.gkStats),
    shotScore: p.gkStats ? p.gkStats.kicking * 0.62 : (p.outfieldStats?.sho ?? p.ovr),
  }));
  const chosenIds = team.attackers.slice(0, 5).map((a) => a.id);
  const orderedIds = buildShootoutOrderIds(candidates, chosenIds, team.goalkeeper.id);

  const byId = new Map(team.squad.map((p) => [p.id, p]));
  const chosenMap = new Map(team.attackers.map((a) => [a.id, a]));
  return orderedIds
    .map((id) => {
      const existing = chosenMap.get(id);
      if (existing) return existing;
      const sp = byId.get(id);
      return sp ? squadPlayerToAttacker(sp, team) : null;
    })
    .filter((a): a is Attacker => Boolean(a));
}
