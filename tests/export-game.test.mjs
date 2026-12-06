import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

async function fixture(callback) {
  const directory = await mkdtemp(join(tmpdir(), 'ladle-export-test-'));
  const paths = Object.fromEntries(['recipes', 'puzzles', 'schedule'].map(key => [key, join(directory, `${key}.json`)]));
  const site = join(directory, 'site');
  const recipe = {
    id: 'reference', dish_id: 'test-dish', source_rights: 'approved',
    ingredients: [
      { id: 'a', name: 'A', family: 'vegetables', grams: 250 },
      { id: 'b', name: 'B', family: 'grains', grams: 200 },
      { id: 'c', name: 'C', family: 'dairy', grams: 100 },
      { id: 'd', name: 'D', family: 'herbs', grams: 20 },
    ],
    techniques: ['baking'], formats: ['bread'], flavours: ['rich'],
  };
  const dishes = [
    { id: 'test-dish', name: 'Test dish', representative_recipe_id: recipe.id },
    { id: 'other', name: 'Other dish', representative_recipe_id: 'other-reference' },
  ];
  const other = { ...recipe, id: 'other-reference', dish_id: 'other', ingredients: recipe.ingredients.slice(1) };
  const puzzle = {
    id: 'test-puzzle', version: 1, dish_id: 'test-dish', reference_recipe_id: recipe.id,
    difficulty: 'Easy', initial_reveals: ['a'], automatic_reveal_order: ['b', 'c'],
    starting_characteristics: ['Baked', 'Savoury'],
    hint_pools: {
      technique: [{ id: 'technique-test', text: 'Work the ingredients into dough.' }],
      flavour: [{ id: 'flavour-test', text: 'It is richly flavoured.' }],
      context: [{ id: 'context-test', text: 'Slice to share it.' }],
    },
    final_clue: { id: 'final-test', text: 'A savoury loaf.' },
    editorial_explanation: { description: 'The finished test dish.' },
    review_status: 'preview',
  };
  const schedule = { entries: [{ date: '2026-12-06', number: 1, puzzle_id: puzzle.id, version: puzzle.version }] };
  const write = (key, payload) => writeFile(paths[key], JSON.stringify(payload));
  const run = (...opts) => spawnSync(process.execPath, ['scripts/export-game.mjs', '--recipes', paths.recipes,
    '--puzzles', paths.puzzles, '--schedule', paths.schedule, '--output', site, '--through', '2026-12-06', ...opts], { encoding: 'utf8' });
  try {
    await Promise.all([write('recipes', { dishes, recipes: [recipe, other] }), write('puzzles', { puzzles: [puzzle] }), write('schedule', schedule)]);
    await callback({ site, puzzle, schedule, write, run });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('exporter builds and verifies a deterministic preview from versioned sources', async () => {
  await fixture(async ({ site, run }) => {
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    const path = join(site, 'puzzles', 'test-puzzle-v1.json');
    const snapshot = await readFile(path, 'utf8');
    const puzzle = JSON.parse(snapshot);
    assert.equal(puzzle.comparisons['test-dish'].overall, 1);
    assert.equal(puzzle.blocks.length, 4);
    assert.equal(puzzle.review_status, 'preview');
    const second = run();
    assert.equal(second.status, 0, second.stderr);
    assert.equal(await readFile(path, 'utf8'), snapshot);
    const verify = run('--validate-snapshot');
    assert.equal(verify.status, 0, verify.stderr);
  });
});

test('release rejects preview content and retains approved puzzle versions after a correction', async () => {
  await fixture(async ({ site, puzzle, schedule, write, run }) => {
    const premature = run('--mode', 'release');
    assert.equal(premature.status, 1);
    assert.match(premature.stderr, /editorial approval required/);
    const approved = { ...puzzle, review_status: 'approved' };
    await write('puzzles', { puzzles: [approved] });
    const first = run('--mode', 'release');
    assert.equal(first.status, 0, first.stderr);
    const path = join(site, 'puzzles', 'test-puzzle-v1.json');
    const original = await readFile(path, 'utf8');
    await Promise.all([
      write('puzzles', { puzzles: [approved, { ...approved, id: 'practice-dish', source_rights: 'unconfirmed' }] }),
      write('schedule', { ...schedule, practice: { puzzle_id: 'practice-dish', version: 1 } }),
    ]);
    const uncleared = run('--mode', 'release');
    assert.equal(uncleared.status, 1);
    assert.match(uncleared.stderr, /practice-dish.*rights are required/);
    const corrected = { ...approved, editorial_explanation: { description: 'Corrected explanation.' } };
    await Promise.all([write('puzzles', { puzzles: [corrected] }), write('schedule', schedule)]);
    const mutated = run('--mode', 'release');
    assert.equal(mutated.status, 1);
    assert.match(mutated.stderr, /published content changed/);
    await Promise.all([
      write('puzzles', { puzzles: [{ ...corrected, version: 2 }] }),
      write('schedule', { entries: [{ ...schedule.entries[0], version: 2 }] }),
    ]);
    const newVersion = run('--mode', 'release');
    assert.equal(newVersion.status, 0, newVersion.stderr);
    const manifest = JSON.parse(await readFile(join(site, 'schedule.json'), 'utf8'));
    assert.equal(manifest.entries[0].version, 2);
    assert.equal(manifest.retained_versions[0].version, 1);
    assert.equal(await readFile(path, 'utf8'), original);
  });
});
