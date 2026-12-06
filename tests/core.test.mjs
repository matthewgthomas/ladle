import assert from 'node:assert/strict';
import test from 'node:test';
import {
  archivePuzzles, chooseClue, compareDishes, createSimilarityContext, dailyPuzzle, exportProgress,
  fingerprintForRecipe, freshState, importProgress, layoutTreemap, loadStatistics, nextReset,
  restoreState, saveState, searchDishes, shareResult, submitGuess, takeSpoonful, temperatureFor,
  utcDate, viewGame, weightedJaccard,
} from '../src/core/index.js';

function ingredient(id, family, grams, details = {}) {
  return { id, name: id, family, grams, ...details };
}

function recipe(dish_id, ingredients, tags = {}) {
  return { id: dish_id, dish_id, ingredients, ...tags };
}

const tomato = ingredient('tomato', 'vegetables', 50);
const egg = ingredient('egg', 'eggs', 30);
const onion = ingredient('onion', 'vegetables', 12);
const garlic = ingredient('garlic', 'vegetables', 5);
const cumin = ingredient('cumin', 'herbs', 3, { role: 'seasoning' });
const target = recipe('secret-answer', [tomato, egg, onion, garlic, cumin], {
  techniques: ['poaching'], formats: ['eggs-in-sauce'], flavours: ['rich', 'tangy'],
});
const dish = { id: target.id, name: 'Secret answer' };
const wrongDishes = Array.from({ length: 6 }, (_, index) => ({ id: `wrong-${index}`, name: `Wrong dish ${index}` }));
const comparison = { overall: 0.32, ingredients: 0.4, technique: 0.3, format: null, flavour: null, sharedIngredients: ['egg', 'cumin', 'tomato'] };
const puzzle = {
  id: 'test-puzzle', version: 1, dish_id: dish.id, number: 14,
  blocks: fingerprintForRecipe(target, { groups: [{ id: 'aromatics', name: 'Aromatics', family: 'herbs', ingredient_ids: ['garlic', 'cumin'] }] }),
  ingredient_names: { garlic: 'garlic', cumin: 'cumin' },
  initial_reveals: ['tomato'], starting_characteristics: ['Savoury', 'Served hot'],
  automatic_reveal_order: ['egg', 'onion'],
  hint_pools: {
    ingredients: [{ id: 'aromatics-hint', ingredient_id: 'aromatics' }],
    technique: [{ id: 'technique', text: 'The sauce simmers.' }, { id: 'technique-two', text: 'The pan is covered.' }],
    flavour: [{ id: 'flavour', text: 'Tangy and rich.' }],
    context: [{ id: 'context', text: 'Scoop it up with bread.' }],
  },
  final_clue: { id: 'final', text: 'Look for eggs and sauce.' },
  comparisons: Object.fromEntries([[dish.id, { ...comparison, overall: 1 }], ...wrongDishes.map(wrong => [wrong.id, comparison])]),
};

function memoryStorage() {
  const entries = new Map();
  return {
    getItem: key => entries.get(key),
    setItem: (key, value) => entries.set(key, value),
  };
}

test('ingredient similarity is symmetric, exact for identical vectors, and bounded', () => {
  const other = recipe('related', [tomato, garlic, cumin], { techniques: ['simmering'], formats: ['soup'] });
  const context = createSimilarityContext([target, other], {
    techniqueParents: { poaching: 'moist_heat', simmering: 'moist_heat' },
  });
  const result = compareDishes(target, other, context);
  assert.deepEqual(result, compareDishes(other, target, context));
  assert.ok(result.overall > 0 && result.overall < 1);
  assert.equal(compareDishes(target, target, context).overall, 1);
  assert.ok(result.technique > 0);
  assert.equal(result.flavour, null);
  assert.ok(Math.abs(result.overall - (0.55 * result.ingredients + 0.2 * result.technique + 0.15 * result.format) / 0.9) < 1e-12);
  assert.equal(weightedJaccard(new Map([['one', 1]]), new Map([['two', 1]])), 0);
  assert.equal(result.algorithmVersion, 'ladle-similarity-1');
});

test('unweighed ingredients provide presence while excluded process water does not contribute', () => {
  const water = ingredient('water', 'liquids', 4000, { role: 'process', include_in_mass: false });
  const a = recipe('a', [tomato, water, ingredient('egg', 'eggs', null)]);
  const b = recipe('b', [tomato, egg]);
  const result = compareDishes(a, b);
  assert.equal(result.exactIngredient, 1);
  assert.equal(result.distinctiveIngredient, 1);
  assert.deepEqual(result.sharedIngredients, ['egg', 'tomato']);
  assert.deepEqual(result.available, ['ingredients']);
  const unweighed = compareDishes(recipe('c', [ingredient('egg', 'eggs', null)]), b);
  assert.equal(unweighed.exactIngredient, null);
  assert.ok(unweighed.distinctiveIngredient > 0);
  assert.equal(unweighed.overall, unweighed.ingredients);
  const knownPlusExtra = recipe('extra', [tomato, egg, ingredient('egg', 'eggs', null)]);
  assert.equal(compareDishes(knownPlusExtra, recipe('tomatoes', [tomato])).exactIngredient, 5 / 11);
  assert.throws(() => createSimilarityContext([a, b], { dimensions: { ingredients: 0 } }), /positive ingredient weight/);
});

test('rare shared ingredients contribute more than incidental shared seasonings', () => {
  const salt = ingredient('salt', 'herbs', 0.5, { role: 'seasoning' });
  const rare = ingredient('saffron', 'herbs', 0.5);
  const starch = ingredient('rice', 'grains', 50);
  const butter = ingredient('butter', 'dairy', 50);
  const a = recipe('a', [starch, salt, rare]);
  const b = recipe('b', [butter, salt, rare]);
  const c = recipe('c', [butter, salt]);
  const corpus = [a, b, c, recipe('d', [starch, salt]), recipe('e', [butter, salt])];
  const context = createSimilarityContext(corpus);
  assert.ok(context.idf('saffron') > context.idf('salt'));
  assert.ok(compareDishes(a, b, context).distinctiveIngredient > compareDishes(a, c, context).distinctiveIngredient);
});

test('fingerprint uses included mass and stable proportional tile geometry', () => {
  const blocks = puzzle.blocks;
  assert.equal(blocks.find(block => block.id === 'aromatics').percentage, 8);
  assert.equal(blocks.reduce((total, block) => total + block.percentage, 0), 100);
  const frame = { width: 100, height: 65 };
  const shapes = layoutTreemap(blocks, frame);
  const revealed = blocks.map(block => ({ ...block, revealed: true }));
  assert.deepEqual(shapes.map(({ x, y, width, height }) => [x, y, width, height]),
    layoutTreemap(revealed, frame).map(({ x, y, width, height }) => [x, y, width, height]));
  for (const shape of shapes) {
    const desiredArea = shape.proportion * frame.width * frame.height;
    assert.ok(Math.abs(shape.width * shape.height - desiredArea) < 1e-8);
    assert.ok(shape.x >= 0 && shape.y >= 0 && shape.width > 0 && shape.height > 0);
  }
});

test('search handles accents, aliases, partial names, transliteration, typos and exclusions', () => {
  const menu = [
    { id: 'tiramisu', name: 'Tiramisù' },
    { id: 'shakshuka', name: 'Shakshuka', aliases: ['Chakchouka', 'شكشوكة'] },
    { id: 'crepe', name: 'Crêpes Suzette', aliases: ['Crepes'] },
  ];
  assert.equal(searchDishes(menu, 'TIRAMISU')[0].id, 'tiramisu');
  assert.equal(searchDishes(menu, 'tiramsiu')[0].id, 'tiramisu');
  assert.equal(searchDishes(menu, 'chakch')[0].id, 'shakshuka');
  assert.equal(searchDishes(menu, 'شكشوكة')[0].id, 'shakshuka');
  assert.equal(searchDishes(menu, 'suz')[0].id, 'crepe');
  assert.deepEqual(searchDishes(menu, 'crepe', ['crepe']), []);
});

test('scheduled clues and Spoonfuls remain distinct and invalid guesses are free', () => {
  const start = freshState(puzzle);
  assert.equal(viewGame(puzzle, start).guessesRemaining, 6);
  assert.deepEqual(viewGame(puzzle, start).blocks.filter(block => block.revealed).map(block => block.name), ['tomato']);
  assert.equal(submitGuess(puzzle, start, { id: 'invalid', name: 'Invalid' }).state, start);
  let state = takeSpoonful(puzzle, start).state;
  assert.equal(viewGame(puzzle, state).score, 910);
  state = submitGuess(puzzle, state, wrongDishes[0]).state;
  assert.equal(submitGuess(puzzle, state, wrongDishes[0]).state, state);
  assert.ok(state.unlocked.some(clue => clue.ingredient_id === 'egg' && clue.source === 'automatic'));
  assert.deepEqual(viewGame(puzzle, state).guesses[0].sharedIngredients, ['egg', 'tomato']);
  state = submitGuess(puzzle, state, wrongDishes[1]).state;
  assert.equal(state.status, 'awaiting-clue');
  assert.equal(submitGuess(puzzle, state, wrongDishes[2]).state, state);
  state = chooseClue(puzzle, state, 'technique').state;
  state = submitGuess(puzzle, state, wrongDishes[2]).state;
  assert.ok(state.unlocked.some(clue => clue.ingredient_id === 'onion' && clue.source === 'automatic'));
  state = submitGuess(puzzle, state, wrongDishes[3]).state;
  state = chooseClue(puzzle, state, 'flavour').state;
  state = submitGuess(puzzle, state, wrongDishes[4]).state;
  assert.ok(state.unlocked.some(clue => clue.id === 'final'));
  assert.equal(new Set(state.unlocked.map(clue => clue.id)).size, state.unlocked.length);
  state = submitGuess(puzzle, state, wrongDishes[5]).state;
  assert.equal(state.status, 'unsolved');
  assert.equal(viewGame(puzzle, state).score, 0);
  assert.ok(viewGame(puzzle, state).blocks.every(block => block.revealed));
});

test('comparisons never turn a similar dish into the answer or reveal hidden names', () => {
  let state = submitGuess(puzzle, freshState(puzzle), {
    id: 'hundred-percent', name: 'A different dish',
  }, { ...comparison, overall: 1 }).state;
  assert.equal(state.status, 'active');
  assert.equal(viewGame(puzzle, state).guesses[0].temperature, 'Sizzling');
  assert.equal(viewGame(puzzle, state).guesses[0].explanation.includes('cumin'), false);
  state = submitGuess(puzzle, state, dish).state;
  assert.equal(viewGame(puzzle, state).score, 860);
  const share = shareResult(puzzle, state, 'https://example.com/ladle/?answer=secret#different');
  assert.match(share, /#014\nSolved in 2\/6\n🟥🟩/);
  assert.doesNotMatch(share, /secret|different|tomato|cumin/i);
  assert.equal(temperatureFor(0.195), 'Warm');
});

test('states round-trip and remain separate by date, version and mode', () => {
  const storage = memoryStorage();
  const options = { date: '2026-12-06', mode: 'daily' };
  const scored = submitGuess(puzzle, freshState(puzzle, options), dish).state;
  assert.equal(saveState(storage, scored), true);
  assert.deepEqual(restoreState(storage, puzzle, options), scored);
  assert.equal(restoreState(storage, { ...puzzle, version: 2 }, options).status, 'not-started');
  assert.equal(restoreState(storage, puzzle, { ...options, mode: 'archive' }).status, 'not-started');
  const second = memoryStorage();
  assert.equal(importProgress(second, exportProgress(storage)), true);
  assert.deepEqual(restoreState(second, puzzle, options), scored);
  assert.equal(importProgress(second, '{"version":1,"states":[null]}'), false);
  const denied = { getItem() { throw new Error('Blocked'); }, setItem() { throw new Error('Blocked'); } };
  assert.equal(saveState(denied, scored), false);
  assert.equal(restoreState(denied, puzzle, options).status, 'not-started');
});

test('UTC rollover, archive eligibility and daily streaks are independent of archives', () => {
  const schedule = { entries: [{ date: '2026-12-06' }, { date: '2026-12-07' }] };
  assert.equal(utcDate('2026-12-06T23:59:59-05:00'), '2026-12-07');
  assert.equal(nextReset('2026-12-06T23:59:59-05:00').toISOString(), '2026-12-08T00:00:00.000Z');
  assert.equal(dailyPuzzle(schedule, '2026-12-07'), schedule.entries[1]);
  assert.deepEqual(archivePuzzles(schedule, '2026-12-07'), [schedule.entries[0]]);
  const storage = memoryStorage();
  for (const date of ['2026-12-04', '2026-12-05', '2026-12-07']) {
    saveState(storage, submitGuess(puzzle, freshState(puzzle, { date }), dish).state);
  }
  saveState(storage, submitGuess(puzzle, freshState(puzzle, { date: '2026-12-06', mode: 'archive' }), dish).state);
  const yesterday = loadStatistics(storage, '2026-12-06');
  assert.equal(yesterday.currentStreak, 2);
  const stats = loadStatistics(storage, '2026-12-07');
  assert.equal(stats.currentStreak, 1);
  assert.equal(stats.longestStreak, 2);
  assert.equal(stats.dailyPlayed, 3);
  assert.equal(stats.dailySolved, 3);
  assert.equal(stats.archiveCompleted, 1);
  assert.equal(stats.totalDiscovered, 1);
  const revised = { ...puzzle, version: 2 };
  let later = freshState(revised, { date: '2026-12-07' });
  for (const wrong of wrongDishes) {
    later = submitGuess(revised, later, wrong).state;
    if (later.pendingChoices) {
      const category = viewGame(revised, later).categories.find(clue => clue.available);
      later = chooseClue(revised, later, category.id).state;
    }
  }
  assert.equal(later.status, 'unsolved');
  saveState(storage, later);
  assert.deepEqual(loadStatistics(storage, '2026-12-07'), stats);
});

