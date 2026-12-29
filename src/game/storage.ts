import { MatchSummary, ShootoutStats } from './types';

const STORAGE_KEY = 'the_shootout_stats_v2';
const MAX_HISTORY = 12;

export const DEFAULT_STATS: ShootoutStats = {
  totalMatches: 0,
  wins: 0,
  losses: 0,
  totalGoals: 0,
  totalKicks: 0,
  totalSaves: 0,
  bestScore: 0,
  perfectShootouts: 0,
  history: [],
};

export function loadStats(): ShootoutStats {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATS;
    const parsed = JSON.parse(raw) as Partial<ShootoutStats>;
    if (!parsed || typeof parsed !== 'object') return DEFAULT_STATS;
    return {
      totalMatches: Number(parsed.totalMatches) || 0,
      wins: Number(parsed.wins) || 0,
      losses: Number(parsed.losses) || 0,
      totalGoals: Number(parsed.totalGoals) || 0,
      totalKicks: Number(parsed.totalKicks) || 0,
      totalSaves: Number(parsed.totalSaves) || 0,
      bestScore: Number(parsed.bestScore) || 0,
      perfectShootouts: Number(parsed.perfectShootouts) || 0,
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY) : [],
    };
  } catch {
    return DEFAULT_STATS;
  }
}

export function saveMatchResult(summary: MatchSummary): ShootoutStats {
  const current = loadStats();
  const userKicksTaken = summary.kicks.filter((k) => k.side === 'USER').length;
  const regGoals = Math.min(summary.userGoals, 5);
  const next: ShootoutStats = {
    totalMatches: current.totalMatches + 1,
    wins: current.wins + (summary.winner === 'USER' ? 1 : 0),
    losses: current.losses + (summary.winner === 'OPP' ? 1 : 0),
    totalGoals: current.totalGoals + summary.userGoals,
    totalKicks: current.totalKicks + userKicksTaken,
    totalSaves: current.totalSaves + summary.userSaves,
    bestScore: Math.max(current.bestScore, summary.userGoals),
    perfectShootouts:
      current.perfectShootouts + (summary.roundsPlayed === 5 && regGoals === 5 ? 1 : 0),
    history: [summary, ...current.history].slice(0, MAX_HISTORY),
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors in restricted browsing modes
  }
  return next;
}

export function clearStats(): ShootoutStats {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_STATS;
}
