import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

async function fixture(callback) {
  const directory = await mkdtemp(join(tmpdir(), 'ladle-export-test-'));
  const paths = Object.fromEntries(['recipes', 'profiles', 'puzzles', 'schedule'].map(key => [key, join(directory, `${key}.json`)]));
  const site = join(directory, 'site');
  const recipe = {
    id: 'reference', dish_id: 'test-dish', source_rights: 'approved',
    source_url: 'https://example.test/recipes/test-dish', source_name: 'Example Kitchen',
    ingredients: [
      { id: 'tomato', name: 'Tomatoes', family: 'vegetables', grams: 250 },
      { id: 'flour', name: 'Plain flour', family: 'grains', grams: 200 },
      { id: 'mozzarella', name: 'Mozzarella', family: 'dairy', grams: 100 },
      { id: 'basil', name: 'Basil', family: 'herbs', grams: 20 },
    ],
    techniques: ['baking'], formats: ['bread'], flavours: ['rich'],
  };
  const dishes = [
    { id: 'test-dish', name: 'Test dish', representative_recipe_id: recipe.id },
    { id: 'other', name: 'Other dish', representative_recipe_id: 'other-reference' },
  ];
  const other = { ...recipe, id: 'other-reference', dish_id: 'other', ingredients: recipe.ingredients.slice(1) };
  const alternate = { ...recipe, id: 'alternate-reference' };
  const puzzle = {
    id: 'test-puzzle', version: 1, dish_id: 'test-dish', reference_recipe_id: recipe.id,
    difficulty: 'Easy', initial_reveals: ['tomato'], automatic_reveal_order: ['flour', 'mozzarella'],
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
    await Promise.all([
      write('recipes', { dishes, recipes: [recipe, other, alternate] }),
      write('puzzles', { puzzles: [puzzle] }),
      write('schedule', schedule),
    ]);
    await callback({ directory, paths, site, puzzle, schedule, write, run });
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

test('Ladle profiles change the fingerprint and comparisons while preserving recipe attribution', async () => {
  await fixture(async ({ paths, site, puzzle, schedule, write, run }) => {
    const baseline = run();
    assert.equal(baseline.status, 0, baseline.stderr);
    const puzzlePath = join(site, 'puzzles', 'test-puzzle-v1.json');
    const cataloguePath = join(site, 'catalogue.json');
    const before = JSON.parse(await readFile(puzzlePath, 'utf8'));
    const catalogueBefore = JSON.parse(await readFile(cataloguePath, 'utf8'));

    const reference = {
      tomato: 480, flour: 150, mozzarella: 70, basil: 12,
      anchovy: { grams: 90, optional: true }, water: 500,
    };
    const rival = { tomato: 500, mozzarella: 100 };
    const edit = profiles => write('profiles', { version: 1, profiles });
    await edit({ reference });
    const missing = run('--profiles', paths.profiles);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /other-reference.*missing Ladle ingredient profile/);

    await edit({ reference, 'other-reference': { inventedingredient: 200 } });
    const unknown = run('--profiles', paths.profiles);
    assert.equal(unknown.status, 1);
    assert.match(unknown.stderr, /inventedingredient.*unknown canonical ingredient/);

    await edit({ reference, 'other-reference': { tomato: -10 } });
    const negative = run('--profiles', paths.profiles);
    assert.equal(negative.status, 1);
    assert.match(negative.stderr, /tomato needs a positive finite weight/);

    assert.deepEqual(JSON.parse(await readFile(puzzlePath, 'utf8')), before);
    await edit({ reference, 'other-reference': rival });
    const adapted = run('--profiles', paths.profiles);
    assert.equal(adapted.status, 0, adapted.stderr);
    const after = JSON.parse(await readFile(puzzlePath, 'utf8'));
    const catalogueAfter = JSON.parse(await readFile(cataloguePath, 'utf8'));
    assert.equal(after.blocks.find(block => block.id === 'tomato').proportion, 480 / 712);
    assert.notDeepEqual(after.blocks, before.blocks);
    assert.notEqual(after.comparisons.other.overall, before.comparisons.other.overall);
    assert.equal(after.comparisons['test-dish'].overall, 1);
    assert.equal(after.dish.source_url, 'https://example.test/recipes/test-dish');
    assert.equal(after.dish.source_name, 'Example Kitchen');
    assert.notEqual(catalogueAfter.dataset_version, catalogueBefore.dataset_version);

    const practice = { ...puzzle, id: 'practice-puzzle', reference_recipe_id: 'alternate-reference' };
    await Promise.all([
      write('puzzles', { puzzles: [puzzle, practice] }),
      write('schedule', { ...schedule, practice: { puzzle_id: practice.id, version: practice.version } }),
    ]);
    const missingPractice = run('--profiles', paths.profiles);
    assert.equal(missingPractice.status, 1);
    assert.match(missingPractice.stderr, /alternate-reference.*missing Ladle ingredient profile/);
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

test('the Pages build stages tomorrow’s puzzle and artwork without shipping later dates', async () => {
  await fixture(async ({ directory, site, puzzle, schedule, write, run }) => {
    const approved = {
      ...puzzle, review_status: 'approved', image: { src: 'images/dishes/today.svg', alt: 'A cut-paper plate' },
    };
    const tomorrow = {
      ...approved, id: 'tomorrow-puzzle', image: { src: 'images/dishes/tomorrow.svg', alt: 'A paper bowl' },
    };
    const later = { ...approved, id: 'later-puzzle', image: { src: 'images/dishes/later.svg', alt: 'A paper cup' } };
    await Promise.all([
      write('puzzles', { puzzles: [approved, tomorrow, later] }),
      write('schedule', { entries: [...schedule.entries,
        { date: '2026-12-07', number: 2, puzzle_id: tomorrow.id, version: 1 },
        { date: '2026-12-08', number: 3, puzzle_id: later.id, version: 1 },
      ] }),
    ]);
    const release = run('--mode', 'release', '--through', '2026-12-08');
    assert.equal(release.status, 0, release.stderr);
    assert.deepEqual(
      JSON.parse(await readFile(join(site, 'puzzles/test-puzzle-v1.json'), 'utf8')).dish.image,
      approved.image,
    );

    const workspace = join(directory, 'build');
    const assets = join(workspace, 'public/images/dishes');
    await mkdir(assets, { recursive: true });
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 8"><path d="M0 0h12v8H0z"/></svg>';
    const clock = join(workspace, 'clock.mjs');
    await Promise.all([
      cp('src', join(workspace, 'src'), { recursive: true }),
      cp('scripts/build.mjs', join(workspace, 'scripts/build.mjs')),
      cp('scripts/export-game.mjs', join(workspace, 'scripts/export-game.mjs')),
      cp('index.html', join(workspace, 'index.html')),
      cp('package.json', join(workspace, 'package.json')),
      cp('public/favicon.svg', join(workspace, 'public/favicon.svg')),
      cp('public/fonts', join(workspace, 'public/fonts'), { recursive: true }),
      writeFile(join(assets, 'today.svg'), svg),
      writeFile(join(assets, 'tomorrow.svg'), svg),
      writeFile(join(assets, 'later.svg'), svg),
      writeFile(clock, 'const DateAtRuntime = Date; globalThis.Date = class extends DateAtRuntime { constructor(...args) { super(...(args.length ? args : ["2026-12-06T12:00:00Z"])); } };'),
    ]);
    const build = spawnSync(process.execPath, ['--import', clock, 'scripts/build.mjs', '--release', '--data', site], {
      cwd: workspace, encoding: 'utf8',
    });
    assert.equal(build.status, 0, build.stderr);
    const manifest = JSON.parse(await readFile(join(workspace, 'dist/data/schedule.json'), 'utf8'));
    assert.deepEqual(manifest.entries.map(entry => entry.date), ['2026-12-06', '2026-12-07']);
    assert.deepEqual((await readdir(join(workspace, 'dist/data/puzzles'))).sort(), ['test-puzzle-v1.json', 'tomorrow-puzzle-v1.json']);
    assert.deepEqual((await readdir(join(workspace, 'dist/images/dishes'))).sort(), ['today.svg', 'tomorrow.svg']);

    const editorial = join(workspace, 'data/editorial');
    await mkdir(editorial, {recursive: true});
    await Promise.all([
      cp(site, join(workspace, 'public/data'), {recursive: true}),
      writeFile(join(editorial, 'schedule.json'), JSON.stringify({launch_date: '2026-12-10'})),
    ]);
    const postponed = spawnSync(process.execPath, ['--import', clock, 'scripts/build.mjs', '--release'], {
      cwd: workspace, encoding: 'utf8',
    });
    assert.equal(postponed.status, 0, postponed.stderr);
    const early = JSON.parse(await readFile(join(workspace, 'dist/data/schedule.json'), 'utf8'));
    assert.deepEqual(early.entries.map(({number, date}) => [number, date]), [[1, '2026-12-10']]);
    assert.deepEqual(await readdir(join(workspace, 'dist/data/puzzles')), ['test-puzzle-v1.json']);
    assert.deepEqual(await readdir(join(workspace, 'dist/images/dishes')), ['today.svg']);
  });
});
