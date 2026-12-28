import { MatchSummary, ShootoutStats } from './types';

const STORAGE_KEY = 'the_shootout_stats_v1';
const MAX_HISTORY = 10;

export const DEFAULT_STATS: ShootoutStats = {
  totalMatches: 0,
  totalGoals: 0,
  totalKicks: 0,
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
      totalGoals: Number(parsed.totalGoals) || 0,
      totalKicks: Number(parsed.totalKicks) || 0,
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
  const next: ShootoutStats = {
    totalMatches: current.totalMatches + 1,
    totalGoals: current.totalGoals + summary.goals,
    totalKicks: current.totalKicks + summary.totalKicks,
    bestScore: Math.max(current.bestScore, summary.goals),
    perfectShootouts:
      current.perfectShootouts + (summary.goals === summary.totalKicks ? 1 : 0),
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
