import { temperatureFor } from './similarity.js';
import { normalizeSearch } from './search.js';

export const MAX_GUESSES = 6;
export const MAX_SPOONFULS = 2;
export const SPOONFUL_COST = 90;
const INCORRECT_COST = 140;
const MAX_SCORE = 1000;
const DEFAULT_SCHEDULE = { 1: 'ingredient', 2: 'choice', 3: 'ingredient', 4: 'choice', 5: 'final' };
export const CLUE_CATEGORIES = [
  { id: 'ingredients', label: 'Ingredients' },
  { id: 'technique', label: 'Technique' },
  { id: 'flavour', label: 'Flavour' },
  { id: 'context', label: 'Culinary context' },
];

function completed(state) {
  return state.status === 'solved' || state.status === 'unsolved';
}

function resolveBlock(puzzle, id) {
  return puzzle.blocks.find(block => block.id === id || block.ingredient_ids?.includes(id));
}

export function freshState(puzzle, { date = null, mode = 'daily', number = puzzle.number ?? null } = {}) {
  return {
    schemaVersion: 1,
    puzzleId: puzzle.id,
    puzzleVersion: puzzle.version,
    date,
    mode,
    number,
    status: 'not-started',
    guesses: [],
    unlocked: [],
    spoonfuls: 0,
    pendingChoices: 0,
  };
}

function visibleIds(puzzle, state) {
  const ids = (puzzle.initial_reveals ?? []).flatMap(id => Array.isArray(id) ? [id.find(candidate => resolveBlock(puzzle, candidate))] : [id]);
  for (const clue of state.unlocked) {
    if (clue.ingredient_id) ids.push(clue.ingredient_id);
  }
  return new Set(ids.map(id => resolveBlock(puzzle, id)?.id).filter(Boolean));
}

function knownClueText(puzzle, state) {
  return new Set([...puzzle.starting_characteristics ?? [], ...state.unlocked.map(clue => clue.text)]
    .filter(Boolean).map(normalizeSearch));
}

function makeIngredientClue(block, id = `ingredient-${block.id}`) {
  return { id, text: block.name, ingredient_id: block.id };
}

function availableClues(puzzle, state, category) {
  const revealed = visibleIds(puzzle, state);
  const knownIds = new Set(state.unlocked.map(clue => clue.id));
  const knownText = knownClueText(puzzle, state);
  const seen = new Set();
  return (puzzle.hint_pools?.[category] ?? []).flatMap(clue => {
    if (!clue.id || knownIds.has(clue.id)) return [];
    const block = clue.ingredient_id && resolveBlock(puzzle, clue.ingredient_id);
    if (clue.ingredient_id && (!block || revealed.has(block.id))) return [];
    const text = clue.text || block?.name;
    const normalizedText = normalizeSearch(text);
    if (!normalizedText || knownText.has(normalizedText) || seen.has(normalizedText)) return [];
    seen.add(normalizedText);
    return [{ ...clue, text, ...(block && { ingredient_id: block.id }), category }];
  });
}

function addClue(state, clue, source) {
  if (!clue) return;
  state.unlocked.push({ ...clue, source });
}

function automaticIngredient(puzzle, state) {
  const revealed = visibleIds(puzzle, state);
  const candidates = (puzzle.automatic_reveal_order ?? []).flatMap(id => Array.isArray(id) ? id : [id]);
  const block = candidates.map(id => resolveBlock(puzzle, id)).find(candidate => candidate && !revealed.has(candidate.id))
    ?? puzzle.blocks.find(candidate => !revealed.has(candidate.id));
  addClue(state, block && { ...makeIngredientClue(block), category: 'ingredients' }, 'automatic');
}

function validFinalClue(puzzle, state) {
  const final = puzzle.final_clue;
  const id = final?.id ?? 'final-clue';
  if (!final?.text || state.unlocked.some(clue => clue.id === id) || knownClueText(puzzle, state).has(normalizeSearch(final.text))) return null;
  return { ...final, id, category: final.category ?? 'context' };
}

function availableSpoonful(puzzle, state) {
  if (completed(state) || state.pendingChoices || state.spoonfuls >= MAX_SPOONFULS) return null;
  const reservedBlocks = new Set((puzzle.automatic_reveal_order ?? []).flat()
    .map(id => resolveBlock(puzzle, id)?.id).filter(Boolean));
  const usedCategories = new Set(state.unlocked.map(clue => clue.category));
  const candidates = CLUE_CATEGORIES.flatMap(({ id }) => availableClues(puzzle, state, id));
  return candidates.find(clue => !usedCategories.has(clue.category) && !reservedBlocks.has(clue.ingredient_id))
    ?? candidates.find(clue => !reservedBlocks.has(clue.ingredient_id))
    ?? candidates[0] ?? null;
}

function failure(state, error) {
  return { state, error };
}

function success(state, changes = {}) {
  return { state: { ...state, ...changes }, error: null };
}

export function submitGuess(puzzle, state, dish, comparison) {
  if (completed(state)) return failure(state, 'You’ve finished this puzzle.');
  if (state.pendingChoices) return failure(state, 'Choose a clue before guessing again.');
  const storedComparison = dish?.id && puzzle.comparisons?.[dish.id];
  if (!dish?.id || !dish.name || (!comparison && !Object.hasOwn(puzzle.comparisons ?? {}, dish.id))) {
    return failure(state, 'Select a dish from the suggestions before guessing.');
  }
  if (state.guesses.some(guess => guess.id === dish.id)) return failure(state, 'You’ve already guessed that dish.');

  const correct = [puzzle.dish_id, ...puzzle.accepted_dish_ids ?? []].includes(dish.id);
  const guess = { id: dish.id, name: dish.name, correct, comparison: storedComparison ?? comparison };
  const next = { ...state, status: 'active', guesses: [...state.guesses, guess], unlocked: [...state.unlocked] };
  if (correct) return success(next, { status: 'solved', discoveredDishId: puzzle.dish_id });
  const wrong = next.guesses.length;
  if (wrong === MAX_GUESSES) return success(next, { status: 'unsolved' });

  const step = (puzzle.clue_schedule ?? DEFAULT_SCHEDULE)[wrong];
  if (step === 'ingredient') automaticIngredient(puzzle, next);
  if (step === 'choice' && CLUE_CATEGORIES.some(({ id }) => availableClues(puzzle, next, id).length)) {
    next.status = 'awaiting-clue';
    next.pendingChoices++;
  }
  if (step === 'final') addClue(next, validFinalClue(puzzle, next), 'final');
  return success(next);
}

export function chooseClue(puzzle, state, category) {
  if (!state.pendingChoices) return failure(state, 'You’ll get a free clue after a few guesses.');
  const [clue] = availableClues(puzzle, state, category);
  if (!clue) return failure(state, 'Choose a category that still has a clue.');
  return success(state, {
    unlocked: [...state.unlocked, { ...clue, source: 'choice' }],
    pendingChoices: state.pendingChoices - 1,
    status: state.pendingChoices === 1 ? 'active' : 'awaiting-clue',
  });
}

export function takeSpoonful(puzzle, state) {
  const clue = availableSpoonful(puzzle, state);
  if (!clue) return failure(state, 'There are no Spoonfuls available right now.');
  return success(state, {
    unlocked: [...state.unlocked, { ...clue, source: 'spoonful' }],
    spoonfuls: state.spoonfuls + 1,
    status: 'active',
  });
}

function explainGuess(guess, sharedIngredients) {
  if (guess.correct) return 'Dish discovered!';
  if (sharedIngredients.length) {
    const names = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' }).format(sharedIngredients);
    return `Both dishes use ${names}.`;
  }
  const { technique, format, flavour } = guess.comparison ?? {};
  if (technique >= 0.5) return 'The cooking techniques are closely related.';
  if (format >= 0.5) return 'The two dishes have a similar structure.';
  if (flavour >= 0.5) return 'The dishes have some flavours in common.';
  return 'No revealed ingredients in common yet.';
}

export function scoreGame(state) {
  const wrong = state.guesses.filter(guess => !guess.correct).length;
  if (state.status === 'unsolved') return 0;
  return Math.max(0, MAX_SCORE - INCORRECT_COST * wrong - SPOONFUL_COST * state.spoonfuls);
}

export function viewGame(puzzle, state) {
  const complete = completed(state);
  const visible = visibleIds(puzzle, state);
  const ingredients = new Map();
  for (const block of puzzle.blocks) {
    if (!complete && !visible.has(block.id)) continue;
    const ids = block.ingredient_ids ?? [block.id];
    if (!complete && ids.length > 1) continue;
    for (const id of ids) ingredients.set(id, puzzle.ingredient_names?.[id] ?? block.name);
  }
  const guesses = state.guesses.map(guess => {
    // Only give the presentation layer names and identifiers already visible to the player.
    const { sharedIngredients: sharedIds = [], ...comparison } = guess.comparison ?? {};
    const sharedIngredients = [...new Set(sharedIds.filter(id => ingredients.has(id)).map(id => ingredients.get(id)))];
    return {
      ...guess, comparison, sharedIngredients,
      temperature: guess.correct ? 'Dish discovered!' : temperatureFor(comparison.overall, puzzle.temperature_thresholds),
      explanation: explainGuess(guess, sharedIngredients),
    };
  });
  const bestGuess = guesses.reduce((best, guess) => {
    if (guess.correct || !best || guess.comparison.overall > best.comparison.overall) return guess;
    return best;
  }, null);
  const canUseSpoonful = Boolean(availableSpoonful(puzzle, state));
  return {
    status: state.status, complete, guesses, bestGuess,
    guessesRemaining: MAX_GUESSES - guesses.length,
    spoonfulsRemaining: MAX_SPOONFULS - state.spoonfuls,
    canUseSpoonful, pendingChoices: state.pendingChoices, score: scoreGame(state),
    clues: state.unlocked,
    blocks: puzzle.blocks.map(block => {
      const revealed = complete || visible.has(block.id);
      const { ingredient_ids: omitted, ...publicBlock } = block;
      return { ...publicBlock, name: revealed ? block.name : null, revealed };
    }),
    categories: CLUE_CATEGORIES.map(category => ({ ...category, available: availableClues(puzzle, state, category.id).length > 0 })),
  };
}

const TEMPERATURE_TILES = {
  Freezing: '🟦', Cold: '🟪', Warm: '🟨', Hot: '🟧', Sizzling: '🟥', 'Dish discovered!': '🟩',
};

export function shareResult(puzzle, state, canonicalUrl) {
  if (!completed(state)) return '';
  const labels = viewGame(puzzle, state).guesses.map(guess => TEMPERATURE_TILES[guess.temperature]);
  const puzzleNumber = Number(state.number ?? puzzle.number);
  const number = puzzleNumber > 0 ? ` #${String(puzzleNumber).padStart(3, '0')}` : '';
  const result = state.status === 'solved' ? `Solved in ${state.guesses.length}/${MAX_GUESSES}` : `Unsolved in ${MAX_GUESSES} guesses`;
  const spoonfuls = `${state.spoonfuls} ${state.spoonfuls === 1 ? 'Spoonful' : 'Spoonfuls'}`;
  const url = String(canonicalUrl ?? '').split(/[?#]/, 1)[0];
  return [`🥄 Ladle${number}`, result, labels.join(''), `${scoreGame(state)} points · ${spoonfuls}`, '', url].join('\n');
}
