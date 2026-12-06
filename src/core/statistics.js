import { scoreGame } from './game.js';
import { loadProgress } from './storage.js';
import { previousDate, utcDate } from './date.js';

const DAILY_PROGRESS = { active: 0, 'awaiting-clue': 0, unsolved: 1, solved: 2 };

export function loadStatistics(storage, now = new Date()) {
  const today = utcDate(now);
  const states = loadProgress(storage);
  const dailyByDate = new Map();
  const archiveByDate = new Map();
  const discovered = new Map();
  for (const state of states) {
    if (state.status === 'not-started' || state.mode === 'practice' || !state.date || state.date > today) continue;
    if (state.status === 'solved') {
      const id = state.discoveredDishId ?? state.guesses.at(-1).id;
      const previous = discovered.get(id);
      if (!previous || previous.date < state.date || (previous.date === state.date && previous.version < state.puzzleVersion)) {
        discovered.set(id, { id, puzzleId: state.puzzleId, version: state.puzzleVersion, date: state.date });
      }
    }
    if (state.mode === 'daily') {
      const previous = dailyByDate.get(state.date);
      const progress = DAILY_PROGRESS[state.status];
      const previousProgress = DAILY_PROGRESS[previous?.status];
      if (!previous || progress > previousProgress || (progress === previousProgress && state.puzzleVersion < previous.puzzleVersion)) {
        dailyByDate.set(state.date, state);
      }
    }
    if (state.mode === 'archive' && ['solved', 'unsolved'].includes(state.status)) archiveByDate.set(state.date, state);
  }
  const solved = [...dailyByDate.values()].filter(state => state.status === 'solved');
  const dates = new Set(solved.map(state => state.date));
  const distribution = Array(6).fill(0);
  for (const state of solved) distribution[state.guesses.length - 1]++;
  let longestStreak = 0;
  let run = 0;
  let previous = null;
  for (const date of [...dates].sort()) {
    run = previousDate(date) === previous ? run + 1 : 1;
    longestStreak = Math.max(longestStreak, run);
    previous = date;
  }
  let cursor = today;
  let currentStreak = 0;
  // Until today's dish is failed, an existing streak remains extendable.
  if (!dates.has(today) && dailyByDate.get(today)?.status !== 'unsolved') cursor = previousDate(today);
  while (dates.has(cursor)) {
    currentStreak++;
    cursor = previousDate(cursor);
  }
  const score = solved.reduce((total, state) => total + scoreGame(state), 0);
  const dailyPlayed = dailyByDate.size;
  return {
    dailyPlayed,
    dailySolved: solved.length,
    solvePercentage: dailyPlayed ? Math.round(100 * solved.length / dailyPlayed) : 0,
    currentStreak,
    longestStreak,
    guessDistribution: distribution,
    averageScore: solved.length ? Math.round(score / solved.length) : 0,
    archiveCompleted: archiveByDate.size,
    totalDiscovered: discovered.size,
    discovered: [...discovered.values()].sort((a, b) => b.date.localeCompare(a.date)),
  };
}
