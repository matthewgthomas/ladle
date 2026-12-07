import { freshState } from './game.js';
import { utcDate } from './date.js';

const STORAGE_KEY = 'ladle.progress.v1';
const VALID_MODES = new Set(['daily', 'archive', 'practice']);
const VALID_STATUSES = new Set(['not-started', 'active', 'awaiting-clue', 'solved', 'unsolved']);

function keyFor(state) {
  return JSON.stringify([state.puzzleId, state.puzzleVersion, state.date, state.mode]);
}

function validDate(date) {
  return date === null || (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(Date.parse(date)) && utcDate(date) === date);
}

function validState(state) {
  if (state?.schemaVersion !== 1 || typeof state.puzzleId !== 'string'
    || !Number.isInteger(state.puzzleVersion) || state.puzzleVersion < 1
    || !validDate(state.date) || !VALID_MODES.has(state.mode) || !VALID_STATUSES.has(state.status)) return false;
  if (!Array.isArray(state.guesses) || state.guesses.length > 6 || !Array.isArray(state.unlocked)
    || !Number.isInteger(state.spoonfuls) || state.spoonfuls < 0 || state.spoonfuls > 2
    || !Number.isInteger(state.pendingChoices) || state.pendingChoices < 0 || state.pendingChoices > 5) return false;
  const guessIds = new Set();
  for (const guess of state.guesses) {
    if (typeof guess?.id !== 'string' || typeof guess.name !== 'string' || typeof guess.correct !== 'boolean'
      || !Number.isFinite(guess.comparison?.overall) || guess.comparison.overall < 0 || guess.comparison.overall > 1
      || (guess.comparison.sharedIngredients != null && !Array.isArray(guess.comparison.sharedIngredients))
      || guessIds.has(guess.id)) return false;
    guessIds.add(guess.id);
  }
  const solved = state.guesses.at(-1)?.correct === true;
  if ((state.status === 'solved') !== solved || (state.status === 'unsolved') !== (!solved && state.guesses.length === 6)
    || (state.status === 'awaiting-clue') !== (state.pendingChoices > 0)
    || state.guesses.slice(0, -1).some(guess => guess.correct)
    || (state.status === 'not-started' && (state.guesses.length || state.unlocked.length || state.spoonfuls))) return false;
  return state.unlocked.every(clue => typeof clue?.id === 'string' && typeof clue.text === 'string'
    && typeof clue.category === 'string' && typeof clue.source === 'string');
}

function readProgress(storage) {
  try {
    const data = JSON.parse(storage?.getItem(STORAGE_KEY));
    if (data?.version === 1 && Array.isArray(data.states)) return data.states.filter(validState);
  } catch {
    // Local storage may be unavailable, full, or contain old data.
  }
  return [];
}

function writeProgress(storage, states) {
  try {
    if (!storage) return false;
    storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, states }));
    return true;
  } catch {
    return false;
  }
}

export function restoreState(storage, puzzle, options) {
  const fallback = freshState(puzzle, options);
  const key = keyFor(fallback);
  return readProgress(storage).find(candidate => keyFor(candidate) === key) ?? fallback;
}

export function saveState(storage, state) {
  if (!validState(state)) return false;
  const key = keyFor(state);
  const states = readProgress(storage).filter(candidate => keyFor(candidate) !== key);
  return writeProgress(storage, [...states, state]);
}

export function loadProgress(storage) {
  return readProgress(storage);
}

function mergeProgress(saved, state) {
  const key = keyFor(state);
  const previous = saved.get(key);
  if (previous?.status === 'solved') return;
  if (!previous || ['solved', 'unsolved'].includes(state.status)
    || state.guesses.length > previous.guesses.length
    || (state.guesses.length === previous.guesses.length && state.unlocked.length > previous.unlocked.length)) {
    saved.set(key, state);
  }
}

export function rescheduleOpeningProgress(storage, opening) {
  const states = readProgress(storage);
  const hasOldDate = state => state.mode === 'daily' && state.number === opening.number
    && state.puzzleId === opening.puzzle_id && state.date && state.date !== opening.date;
  const previous = states.filter(hasOldDate);
  if (!previous.length) return;
  const updated = new Map(states.filter(state => !hasOldDate(state)).map(state => [keyFor(state), state]));
  for (const state of previous) mergeProgress(updated, {...state, date: opening.date});
  writeProgress(storage, [...updated.values()]);
}

export function exportProgress(storage) {
  return JSON.stringify({ version: 1, states: readProgress(storage) }, null, 2);
}

export function importProgress(storage, input) {
  try {
    const data = JSON.parse(input);
    if (data?.version !== 1 || !Array.isArray(data.states) || !data.states.every(validState)) return false;
    const saved = new Map(readProgress(storage).map(state => [keyFor(state), state]));
    for (const state of data.states) mergeProgress(saved, state);
    return writeProgress(storage, [...saved.values()]);
  } catch {
    return false;
  }
}
