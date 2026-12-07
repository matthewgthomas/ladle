import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  CLUE_CATEGORIES, chooseClue, compareDishes, createSimilarityContext, fingerprintForRecipe, freshState,
  isUtcDate as isDate, normalizeSearch, scheduleForLaunch, searchDishes, selectReferenceCorpus,
  submitGuess, takeSpoonful, utcDate, viewGame,
} from '../src/core/index.js';
import { isLocalDishImage } from '../src/html.js';

const SCHEMA_VERSION = 1;
const DAY = 86_400_000;
const RIGHT_STATUSES = new Set(['approved', 'public-domain', 'licensed', 'permission-confirmed', 'permission_confirmed']);
const SAFE_ID = /^[a-z0-9][a-z0-9_-]*$/;
const DEFAULT_PROJECTION = 'data/work/projection.json';
const PROFILE_ROLES = new Set(['main', 'seasoning', 'garnish', 'process']);

const { values: options } = parseArgs({
  options: {
    recipes: { type: 'string', default: DEFAULT_PROJECTION },
    profiles: { type: 'string' },
    dishes: { type: 'string', default: 'data/editorial/dishes.json' },
    puzzles: { type: 'string', default: 'data/editorial/puzzles.json' },
    schedule: { type: 'string', default: 'data/editorial/schedule.json' },
    config: { type: 'string', default: 'data/similarity.json' },
    output: { type: 'string' },
    report: { type: 'string' },
    mode: { type: 'string', default: 'preview' },
    through: { type: 'string', default: utcDate() },
    'validate-snapshot': { type: 'boolean', default: false },
    'validate-editorial': { type: 'boolean', default: false },
  },
});

options.output ??= options.mode === 'release' ? 'public/data' : 'data/work/preview';
if (resolve(options.recipes) === resolve(DEFAULT_PROJECTION)) {
  options.profiles ??= 'data/editorial/ingredient-profiles.json';
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read ${file}: ${error.message}`);
  }
}

async function writeJson(file, data, pretty = false) {
  await mkdir(dirname(file), { recursive: true });
  const staging = `${file}.${process.pid}.tmp`;
  await writeFile(staging, `${JSON.stringify(data, null, pretty ? 2 : 0)}\n`);
  await rename(staging, file);
}

function index(items, identify, label) {
  const result = new Map();
  for (const item of items) {
    const id = identify(item);
    assert(!result.has(id), `Duplicate ${label}: ${id}.`);
    result.set(id, item);
  }
  return result;
}

function versionKey(puzzle) {
  return `${puzzle.puzzle_id ?? puzzle.id}-v${puzzle.version}`;
}

function safeId(id) {
  return typeof id === 'string' && SAFE_ID.test(id);
}

function validVersion(version) {
  return Number.isInteger(version) && version > 0;
}

function verifyPuzzlePath(entry) {
  assert(safeId(entry.puzzle_id) && validVersion(entry.version)
    && entry.file === `puzzles/${versionKey(entry)}.json`, `Invalid public puzzle path ${entry.file}.`);
}

function verifyAliasCatalogue(dishes) {
  const aliases = new Map();
  index(dishes, dish => dish.id, 'public dish');
  for (const dish of dishes) {
    assert(safeId(dish.id) && typeof dish.name === 'string' && dish.name.trim(), `Invalid public dish: ${dish.id}.`);
    const terms = [dish.name, ...dish.aliases ?? []];
    assert(terms.every(term => typeof term === 'string' && normalizeSearch(term)), `Invalid alias for ${dish.id}.`);
    for (const term of terms) {
      const normal = normalizeSearch(term);
      const existing = aliases.get(normal);
      assert(!existing || existing === dish.id, `Catalogue alias collision for "${term}": ${existing} and ${dish.id}.`);
      aliases.set(normal, dish.id);
    }
  }
}

function verifySchedule(entries) {
  index(entries, entry => entry.date, 'schedule date');
  index(entries, entry => entry.number, 'puzzle number');
  index(entries, versionKey, 'scheduled puzzle version');
  const ordered = entries.toSorted((left, right) => left.date.localeCompare(right.date));
  for (const [position, entry] of ordered.entries()) {
    assert(isDate(entry.date) && safeId(entry.puzzle_id), `Invalid schedule entry on ${entry.date}.`);
    assert(validVersion(entry.number) && validVersion(entry.version),
      `Invalid puzzle number/version on ${entry.date}.`);
    const previous = ordered[position - 1];
    if (previous) assert(entry.number === previous.number + 1 && Date.parse(entry.date) - Date.parse(previous.date) === DAY,
      `Missing date or puzzle number between ${previous.date} and ${entry.date}.`);
  }
  return ordered;
}

function sourceLink(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function dishImage(image) {
  if (!image || typeof image.src !== 'string' || typeof image.alt !== 'string') return null;
  const src = isLocalDishImage(image.src) ? image.src : sourceLink(image.src);
  return src ? { src, alt: image.alt } : null;
}

function prepareBlocks(editorial, recipe) {
  const options = editorial.treemap_configuration ?? {};
  const eligible = new Set(recipe.ingredients.filter(ingredient => ingredient.include_in_mass !== false
    && !ingredient.optional && ingredient.role !== 'process' && ingredient.grams > 0
    && !options.exclude_families?.includes(ingredient.family)).map(ingredient => ingredient.id));
  const choose = (reveal) => [].concat(reveal).find(id => eligible.has(id)
    || options.groups?.some(group => group.id === id && group.ingredient_ids.some(ingredient => eligible.has(ingredient))));
  const initial = (editorial.initial_reveals ?? []).map(choose);
  const automatic = (editorial.automatic_reveal_order ?? []).map(choose);
  assert(initial.length >= 1 && initial.every(Boolean), `${editorial.id}: initial reveal must name a weighed ingredient or group.`);
  assert(automatic.every(Boolean), `${editorial.id}: automatic reveal references an unavailable ingredient.`);
  const mustKeep = [...initial, ...automatic, ...options.preferred ?? []];
  const room = Math.max(0, (options.maximum ?? 8) - new Set(mustKeep).size - (options.groups?.length ?? 0) - 1);
  const ingredientHints = (editorial.hint_pools?.ingredients ?? []).map(hint => choose(hint.ingredient_id)).filter(Boolean);
  const blocks = fingerprintForRecipe(recipe, {
    ...options,
    excludeFamilies: options.exclude_families,
    preferred: [...mustKeep, ...ingredientHints.slice(0, room)],
  });
  assert(blocks.length >= 2, `${editorial.id}: fingerprint requires multiple ingredients.`);
  assert(blocks.length <= (options.maximum ?? 8), `${editorial.id}: fingerprint has too many blocks.`);
  const toBlock = id => blocks.find(block => block.id === id || block.ingredient_ids.includes(id))?.id;
  const protectedBlocks = [...initial, ...automatic].map(toBlock);
  assert(protectedBlocks.every(Boolean) && new Set(protectedBlocks).size === protectedBlocks.length,
    `${editorial.id}: automatic clues must reveal distinct blocks.`);

  const pools = Object.fromEntries(CLUE_CATEGORIES.map(({ id }) => [id, editorial.hint_pools?.[id] ?? []]));
  const reserved = new Set(protectedBlocks);
  pools.ingredients = [
    ...pools.ingredients.flatMap(clue => {
      const block = toBlock(choose(clue.ingredient_id));
      return block && !reserved.has(block) ? [{ ...clue, ingredient_id: block }] : [];
    }),
    ...blocks.filter(block => !reserved.has(block.id)).map(block => ({ id: `ingredient-${block.id}`, ingredient_id: block.id })),
  ].filter((clue, index, clues) => clues.findIndex(other => other.ingredient_id === clue.ingredient_id) === index);
  return {
    blocks, hint_pools: pools,
    initial_reveals: initial.map(toBlock),
    automatic_reveal_order: automatic.map(toBlock),
  };
}

function hash(value) {
  const canonicalJson = JSON.stringify(value, (_, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
    : item);
  return createHash('sha256').update(canonicalJson).digest('hex').slice(0, 16);
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function profileIngredients(recipeId, profile, ontology) {
  assert(isRecord(profile), `${recipeId}: invalid Ladle ingredient profile.`);
  const ingredients = Object.entries(profile).map(([id, value]) => {
    const label = `${recipeId}: ${id}`;
    assert(Object.hasOwn(ontology, id), `${label} is an unknown canonical ingredient.`);
    const ingredient = ontology[id];
    const specification = isRecord(value) ? value : { grams: value };
    const { grams, role = ingredient.default_role ?? 'main', optional = false } = specification;
    assert(Object.keys(specification).every(key => ['grams', 'role', 'optional'].includes(key)),
      `${label} has an unknown profile field.`);
    assert(grams === null || (Number.isFinite(grams) && grams > 0), `${label} needs a positive finite weight or null.`);
    assert(PROFILE_ROLES.has(role) && typeof optional === 'boolean', `${label} has an invalid role or optional flag.`);
    return {
      id, name: ingredient.name, family: ingredient.family, parent: ingredient.parent ?? null,
      distinctiveness_weight: ingredient.distinctiveness_weight ?? null,
      grams, role, optional, include_in_mass: grams !== null && !optional && role !== 'process',
      confidence: grams === null ? 'unknown' : 'estimated',
    };
  });
  const includedMass = ingredients.reduce((total, row) => total + (row.include_in_mass ? row.grams : 0), 0);
  assert(Number.isFinite(includedMass) && includedMass > 0, `${recipeId}: profile has no positive finite included mass.`);
  return { ingredients, included_ingredient_mass_g: includedMass };
}

async function applyIngredientProfiles(recipes, requiredIds, datasetVersion) {
  const [editorial, ontology] = await Promise.all([
    readJson(options.profiles), readJson('data/ontology.json'),
  ]);
  assert(editorial?.version === SCHEMA_VERSION && isRecord(editorial.profiles), 'Unsupported ingredient profile schema.');
  const profiles = new Map(Object.entries(editorial.profiles).map(([id, profile]) => {
    assert(safeId(id), `${id}: invalid ingredient profile recipe ID.`);
    return [id, profileIngredients(id, profile, ontology.ingredients)];
  }));
  const adapted = {};
  for (const id of requiredIds) {
    const recipe = recipes.get(id);
    assert(recipe, `${id}: missing analytical recipe for ingredient profile.`);
    const weights = profiles.get(id);
    assert(weights, `${id}: missing Ladle ingredient profile.`);
    recipes.set(id, {
      ...recipe, ...weights, mass_policy: 'Ladle editorial estimates of edible ingredient weights before preparation',
    });
    adapted[id] = weights.ingredients;
  }
  return `recipes-${hash([datasetVersion, adapted])}`;
}

function compilePuzzle(editorial, analytical, catalogue, context) {
  const dish = analytical.dishes.get(editorial.dish_id);
  const recipe = analytical.recipes.get(String(editorial.reference_recipe_id));
  assert(dish && recipe?.dish_id === dish.id, `${editorial.id}: invalid dish/reference recipe.`);
  const answerIds = [dish.id, ...editorial.accepted_dish_ids ?? []];
  const catalogueIds = new Set(catalogue.map(item => item.id));
  assert(answerIds.every(id => catalogueIds.has(id)), `${editorial.id}: answer must be searchable.`);

  const fingerprint = prepareBlocks(editorial, recipe);
  const explanation = editorial.editorial_explanation ?? {};
  const comparisons = Object.fromEntries(catalogue.map(candidate => {
    const other = analytical.recipes.get(String(analytical.dishes.get(candidate.id).representative_recipe_id));
    assert(other, `${candidate.id}: missing representative recipe.`);
    return [candidate.id, compareDishes(recipe, other, context)];
  }));
  return {
    schema_version: SCHEMA_VERSION,
    id: editorial.id, version: editorial.version, dish_id: dish.id,
    reference_recipe_id: String(recipe.id),
    difficulty: editorial.difficulty,
    starting_characteristics: editorial.starting_characteristics,
    ...fingerprint,
    ingredient_names: Object.fromEntries(recipe.ingredients.map(ingredient => [ingredient.id, ingredient.name])),
    clue_schedule: editorial.clue_schedule,
    final_clue: editorial.final_clue,
    accepted_dish_ids: editorial.accepted_dish_ids ?? [],
    editorial_source_hash: hash(editorial),
    editorial_explanation: explanation,
    dish: {
      id: dish.id, name: dish.name,
      culinary_associations: dish.culinary_associations ?? [],
      description: explanation.description ?? dish.description ?? '',
      source_url: sourceLink(explanation.source_url ?? editorial.source_url ?? recipe.source_url ?? dish.source_url),
      source_name: explanation.source_name ?? editorial.source_name ?? recipe.source_name ?? dish.source_name ?? '',
      image: dishImage(editorial.image ?? dish.image),
    },
    fingerprint_note: editorial.treemap_configuration?.view_note,
    temperature_thresholds: context.config.thresholds,
    relationship_data_version: `${context.config.algorithmVersion}-${hash([comparisons, context.config.thresholds])}`,
    comparisons,
    catalogue: options.mode === 'release' ? catalogue : undefined,
    source_rights: editorial.source_rights ?? recipe.source_rights ?? 'unconfirmed',
    review_status: editorial.review_status,
  };
}

function validatePuzzle(puzzle, catalogue) {
  assert(puzzle.schema_version === SCHEMA_VERSION && safeId(puzzle.id) && validVersion(puzzle.version), 'Invalid puzzle schema.');
  const label = versionKey(puzzle);
  catalogue = puzzle.catalogue ?? catalogue;
  assert(puzzle.dish?.id === puzzle.dish_id && puzzle.dish.name && puzzle.editorial_explanation?.description,
    `${label}: missing reveal content.`);
  assert(puzzle.starting_characteristics?.length >= 2 && puzzle.starting_characteristics.every(clue => typeof clue === 'string' && clue.trim()),
    `${label}: missing starting characteristics.`);
  assert(puzzle.final_clue?.text?.trim() && puzzle.final_clue?.id, `${label}: missing final clue.`);
  assert(puzzle.blocks.length >= 2 && Math.abs(puzzle.blocks.reduce((total, block) => total + block.proportion, 0) - 1) < 1e-9,
    `${label}: fingerprint proportions must sum to one.`);
  assert(puzzle.blocks.every(block => block.id && block.name && block.family && block.proportion > 0
    && Number.isInteger(block.percentage)), `${label}: incomplete fingerprint block.`);
  const blocks = index(puzzle.blocks, block => block.id, `${label} fingerprint block`);
  const texts = new Set(puzzle.starting_characteristics.map(normalizeSearch));
  const hints = Object.values(puzzle.hint_pools).flat();
  index([...hints, puzzle.final_clue], clue => clue.id, `${label} clue ID`);
  for (const clue of [...hints, puzzle.final_clue]) {
    const text = normalizeSearch(clue.text || blocks.get(clue.ingredient_id)?.name || '');
    assert(clue.id && text && !texts.has(text), `${label}: missing or duplicated clue ${clue.id}.`);
    texts.add(text);
  }
  const fields = ['ingredients', 'technique', 'format', 'flavour', 'exactIngredient', 'familyIngredient', 'distinctiveIngredient', 'overall'];
  const comparisons = puzzle.comparisons;
  assert(Object.keys(comparisons).length === catalogue.length, `${label}: comparison count differs from catalogue.`);
  for (const dish of catalogue) {
    const result = comparisons[dish.id];
    assert(result && Number.isFinite(result.overall) && Number.isFinite(result.ingredients)
      && typeof result.algorithmVersion === 'string' && Array.isArray(result.sharedIngredients)
      && fields.every(key => result[key] === null
        || (Number.isFinite(result[key]) && result[key] >= 0 && result[key] <= 1)), `${label}: invalid comparison for ${dish.id}.`);
  }
  const answer = catalogue.find(dish => dish.id === puzzle.dish_id);
  assert(answer && searchDishes(catalogue, answer.name)[0]?.id === answer.id, `${label}: answer is missing from search.`);
  const guesses = catalogue.filter(dish => dish.id !== answer.id && !puzzle.accepted_dish_ids.includes(dish.id)).slice(0, 6);
  if (guesses.length < 6) return;
  const expectedChoices = Object.values(puzzle.clue_schedule ?? { 2: 'choice', 4: 'choice' }).filter(step => step === 'choice').length;
  let state = freshState(puzzle);
  for (let index = 0; index < 2; index++) {
    const hint = takeSpoonful(puzzle, state);
    assert(!hint.error, `${label}: cannot use two unique Spoonfuls.`);
    state = hint.state;
  }
  let choices = 0;
  for (const dish of guesses) {
    const result = submitGuess(puzzle, state, dish);
    assert(!result.error, `${label}: invalid gameplay: ${result.error}`);
    state = result.state;
    if (!state.pendingChoices) continue;
    const category = viewGame(puzzle, state).categories.find(clue => clue.available);
    assert(category, `${label}: clue sequence exhausts every choice.`);
    state = chooseClue(puzzle, state, category.id).state;
    choices++;
  }
  assert(state.status === 'unsolved' && choices === expectedChoices, `${label}: scheduled clues are not all playable.`);
}

function nearestNeighbours(source, context, published) {
  const nearest = new Map(source.map(recipe => [recipe.dish_id, []]));
  const scores = [];
  const keep = (from, to, result) => {
    const neighbors = nearest.get(from.dish_id);
    neighbors.push({ dish_id: to.dish_id, ...result });
    neighbors.sort((left, right) => right.overall - left.overall || left.dish_id.localeCompare(right.dish_id));
    if (neighbors.length > 8) neighbors.pop();
  };
  for (let i = 0; i < source.length; i++) {
    for (let j = i + 1; j < source.length; j++) {
      const result = compareDishes(source[i], source[j], context);
      keep(source[i], source[j], result);
      keep(source[j], source[i], result);
      scores.push(result.overall);
    }
  }
  const candidates = published.map(puzzle => {
    const names = Object.values(puzzle.hint_pools).flat();
    const best = Object.entries(puzzle.comparisons).filter(([id]) => id !== puzzle.dish_id && !puzzle.accepted_dish_ids.includes(id))
      .toSorted((left, right) => right[1].overall - left[1].overall);
    return {
      puzzle_id: puzzle.id, version: puzzle.version,
      ingredient_count: Object.keys(puzzle.ingredient_names).length,
      displayed_blocks: puzzle.blocks.length,
      largest_mass_share: Math.max(...puzzle.blocks.map(block => block.proportion)),
      clue_count: names.length,
      nearest_incorrect_guess: best[0]?.[0],
      highest_incorrect_similarity: best[0]?.[1].overall,
      close_neighbors: best.filter(([, result]) => result.overall * 100 >= context.config.thresholds.warm).length,
    };
  });
  scores.sort((a, b) => a - b);
  const scorePercentiles = Object.fromEntries([0.50, 0.75, 0.90, 0.95, 0.975, 0.99, 0.999]
    .map(percentile => [String(percentile), scores[Math.round((scores.length - 1) * percentile)] ?? null]));
  return {
    algorithm_version: context.config.algorithmVersion, pair_count: scores.length, score_percentiles: scorePercentiles,
    temperature_thresholds: context.config.thresholds, neighbours: Object.fromEntries(nearest), candidates,
  };
}

async function validateSnapshot() {
  const catalogue = await readJson(join(options.output, 'catalogue.json'));
  const manifest = await readJson(join(options.output, 'schedule.json'));
  assert(catalogue.schema_version === SCHEMA_VERSION && manifest.schema_version === SCHEMA_VERSION, 'Unsupported public data schema.');
  assert(manifest.mode === options.mode, `Expected ${options.mode} snapshot, got ${manifest.mode}.`);
  verifyAliasCatalogue(catalogue.dishes);
  if (manifest.mode === 'release') {
    assert(catalogue.dishes.length && catalogue.dishes.every(dish => RIGHT_STATUSES.has(dish.source_rights)),
      'Release catalogue includes representative sources without confirmed rights.');
  }
  const entries = verifySchedule(manifest.entries);
  const everyVersion = [...entries, ...manifest.retained_versions ?? [], ...manifest.practice ? [manifest.practice] : []];
  for (const entry of everyVersion) {
    verifyPuzzlePath(entry);
    const puzzle = await readJson(join(options.output, entry.file));
    assert(versionKey(puzzle) === versionKey(entry), `Puzzle version mismatch for ${entry.file}.`);
    assert(manifest.mode !== 'release' || (puzzle.review_status === 'approved' && RIGHT_STATUSES.has(puzzle.source_rights)
      && puzzle.catalogue?.every(dish => RIGHT_STATUSES.has(dish.source_rights))),
    `${puzzle.id}: published puzzle lacks editorial or source approval.`);
    validatePuzzle(puzzle, catalogue.dishes);
  }
  const expected = new Set(everyVersion.map(entry => entry.file.replace('puzzles/', '')));
  const files = await readdir(join(options.output, 'puzzles')).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error));
  assert(files.every(file => expected.has(file)), 'Public puzzle directory contains unlisted files.');
  return { entries, dishes: catalogue.dishes.length };
}

function verifyEditorialIndex(editorial, schedule) {
  for (const puzzle of editorial.puzzles) {
    assert(safeId(puzzle.id) && safeId(puzzle.dish_id) && validVersion(puzzle.version),
      `Invalid editorial puzzle ID/version: ${puzzle.id} v${puzzle.version}.`);
  }
  const puzzles = index(editorial.puzzles, versionKey, 'editorial puzzle');
  const entries = verifySchedule(schedule.entries);
  for (const entry of [...entries, ...schedule.practice ? [schedule.practice] : []]) {
    assert(safeId(entry.puzzle_id) && validVersion(entry.version) && puzzles.has(versionKey(entry)),
      `${entry.date ?? 'Practice'}: no valid editorial source for ${versionKey(entry)}.`);
  }
  return { puzzles, entries };
}

async function validateEditorial() {
  const [roster, editorial, schedule] = await Promise.all([
    readJson(options.dishes), readJson(options.puzzles), readJson(options.schedule),
  ]);
  assert(roster.version === SCHEMA_VERSION && editorial.version === SCHEMA_VERSION && schedule.version === SCHEMA_VERSION,
    'Unsupported editorial data schema.');
  verifyAliasCatalogue(roster.dishes);
  const dishes = index(roster.dishes, dish => dish.id, 'editorial dish');
  for (const dish of dishes.values()) {
    assert(Array.isArray(dish.source_ids) && dish.source_ids.includes(dish.representative_source_id),
      `${dish.id}: representative source is absent from the roster.`);
    assert(dish.source_ids.every(id => typeof id === 'string' && /^\d+$/.test(id)), `${dish.id}: malformed raw source ID.`);
    index(dish.source_ids, id => id, `${dish.id} source ID`);
  }
  const { puzzles, entries } = verifyEditorialIndex(editorial, schedule);
  scheduleForLaunch({entries}, schedule.launch_date);
  for (const puzzle of puzzles.values()) {
    const dish = dishes.get(puzzle.dish_id);
    assert(dish && dish.source_ids.some(id => `recipe-${id}` === puzzle.reference_recipe_id),
      `${puzzle.id}: reference is not listed as a source for its dish.`);
    const related = [...puzzle.accepted_dish_ids ?? [], ...puzzle.editorial_explanation?.related_dish_ids ?? []];
    assert(related.every(id => dishes.has(id)), `${puzzle.id}: accepted or related dish is missing from the roster.`);
    assert(Array.isArray(puzzle.initial_reveals) && puzzle.initial_reveals.length
      && [...puzzle.initial_reveals, ...puzzle.automatic_reveal_order ?? []].every(item => [].concat(item).length
        && [].concat(item).every(safeId)), `${puzzle.id}: invalid initial or automatic reveal IDs.`);
    assert(puzzle.starting_characteristics?.every(clue => typeof clue === 'string' && clue.trim())
      && puzzle.editorial_explanation?.description?.trim(), `${puzzle.id}: missing editorial copy.`);
    const hints = [...Object.values(puzzle.hint_pools ?? {}).flat(), puzzle.final_clue];
    assert(hints.every(hint => safeId(hint?.id) && (hint.text?.trim() || safeId(hint.ingredient_id))), `${puzzle.id}: invalid clue.`);
    index(hints, clue => clue.id, `${puzzle.id} clue ID`);
  }
  console.log(`Validated editorial sources for ${dishes.size} dishes, ${entries.length} scheduled puzzles and ${schedule.practice ? 'one' : 'no'} practice puzzle.`);
}

async function exportGame() {
  const [source, editorial, schedule, config] = await Promise.all([
    readJson(options.recipes), readJson(options.puzzles), readJson(options.schedule), readJson(options.config),
  ]);
  const { entries: ordered, puzzles } = verifyEditorialIndex(editorial, schedule);
  const launchDate = options.mode === 'release' ? schedule.launch_date : undefined;
  const calendar = scheduleForLaunch({entries: ordered}, launchDate);
  const entries = calendar.entries.map(entry => ({ ...entry, file: `puzzles/${versionKey(entry)}.json` }));
  const analytical = {
    dishes: index(source.dishes, dish => dish.id, 'analytical dish'),
    recipes: index(source.recipes, recipe => String(recipe.id), 'analytical recipe'),
  };
  const searchable = source.dishes.filter(dish => dish.guess_eligible !== false);
  const catalogue = searchable.map(dish => {
    const recipe = analytical.recipes.get(String(dish.representative_recipe_id));
    assert(recipe?.dish_id === dish.id, `${dish.id}: missing representative recipe.`);
    return {
      id: dish.id, name: dish.name, aliases: dish.aliases ?? [],
      source_rights: options.mode === 'release' ? recipe.source_rights : undefined,
    };
  }).sort((a, b) => a.name.localeCompare(b.name, 'en'));
  verifyAliasCatalogue(catalogue);
  for (const entry of entries) {
    const puzzle = puzzles.get(versionKey(entry));
    assert(puzzle, `${entry.date}: no editorial source for ${versionKey(entry)}.`);
    if (options.mode === 'release') {
      const recipe = analytical.recipes.get(String(puzzle.reference_recipe_id));
      assert(puzzle.review_status === 'approved', `${puzzle.id}: editorial approval required for release.`);
      assert(RIGHT_STATUSES.has(puzzle.source_rights ?? recipe?.source_rights), `${puzzle.id}: recipe rights must be cleared before release.`);
    }
  }

  const active = entries.filter(entry => options.mode === 'preview' || options.through === 'all'
    || entry.date <= options.through || (launchDate && entry.number === 1));
  const practiceSelection = schedule.practice;
  const practice = practiceSelection
    ? { ...practiceSelection, file: `puzzles/${versionKey(practiceSelection)}.json` }
    : options.mode === 'preview' ? active[0] : undefined;
  if (practice) verifyPuzzlePath(practice);
  let datasetVersion = source.dataset_version;
  if (options.profiles) {
    const profiledEntries = practice ? [...entries, practice] : entries;
    const requiredIds = new Set([
      ...searchable.map(dish => String(dish.representative_recipe_id)),
      ...profiledEntries.map(entry => String(puzzles.get(versionKey(entry)).reference_recipe_id)),
    ]);
    datasetVersion = await applyIngredientProfiles(analytical.recipes, requiredIds, datasetVersion ?? hash(source));
  }
  if (options.mode === 'release') {
    const missingRights = catalogue.filter(dish => !RIGHT_STATUSES.has(dish.source_rights));
    assert(catalogue.length && !missingRights.length,
      `Release needs confirmed rights for every representative source (${missingRights.length} of ${catalogue.length} uncleared).`);
  }
  const previouslyPublished = [];
  if (options.mode === 'release') {
    const previousPath = join(options.output, 'schedule.json');
    try {
      const previous = JSON.parse(await readFile(previousPath, 'utf8'));
      if (previous.mode === 'release') {
        const dated = scheduleForLaunch(previous, previous.entries.length ? launchDate : undefined);
        previouslyPublished.push(...dated.entries, ...dated.retained_versions ?? []);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  const activeKeys = new Set(active.map(versionKey));
  const retained = [...new Map(previouslyPublished
    .filter(entry => !activeKeys.has(versionKey(entry))).map(entry => [versionKey(entry), entry])).values()];
  const corpus = selectReferenceCorpus({ recipes: [...analytical.recipes.values()], dishes: searchable });
  const context = createSimilarityContext(corpus, config);
  const output = new Map();
  for (const entry of retained) {
    verifyPuzzlePath(entry);
    const compiled = await readJson(join(options.output, entry.file));
    assert(compiled.review_status === 'approved' && RIGHT_STATUSES.has(compiled.source_rights), `${entry.file}: retained puzzle lacks approval.`);
    validatePuzzle(compiled, catalogue);
    output.set(versionKey(entry), compiled);
  }
  for (const entry of [...active, ...practice ? [practice] : []]) {
    const id = versionKey(entry);
    if (output.has(id)) continue;
    const sourcePuzzle = puzzles.get(id);
    assert(sourcePuzzle, `No editorial source for ${id}.`);
    let compiled;
    if (options.mode === 'release') {
      const recipe = analytical.recipes.get(String(sourcePuzzle.reference_recipe_id));
      assert(sourcePuzzle.review_status === 'approved' && RIGHT_STATUSES.has(sourcePuzzle.source_rights ?? recipe?.source_rights),
        `${id}: editorial approval and recipe rights are required for release.`);
      const file = join(options.output, entry.file);
      try {
        compiled = JSON.parse(await readFile(file, 'utf8'));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      if (compiled?.review_status !== 'approved') compiled = undefined;
    }
    if (compiled) {
      assert(compiled.editorial_source_hash === hash(sourcePuzzle), `${id}: published content changed. Increment the puzzle version.`);
    } else {
      compiled = compilePuzzle(sourcePuzzle, analytical, catalogue, context);
    }
    validatePuzzle(compiled, catalogue);
    output.set(id, compiled);
  }
  if (options.report) await writeJson(options.report, nearestNeighbours(corpus, context, [...output.values()]), true);
  await Promise.all([
    writeJson(join(options.output, 'catalogue.json'), {
      schema_version: SCHEMA_VERSION, dataset_version: datasetVersion ?? `corpus-${hash(corpus)}`, dishes: catalogue,
    }),
    writeJson(join(options.output, 'schedule.json'), {
      schema_version: SCHEMA_VERSION, mode: options.mode, entries: active, practice,
      ...(retained.length && { retained_versions: retained }),
    }, true),
    ...Array.from(output, ([id, puzzle]) => writeJson(join(options.output, 'puzzles', `${id}.json`), puzzle)),
  ]);
  const puzzleDirectory = join(options.output, 'puzzles');
  const files = await readdir(puzzleDirectory).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error));
  await Promise.all(files.filter(file => /^.+-v\d+\.json$/.test(file) && !output.has(file.slice(0, -5)))
    .map(file => rm(join(puzzleDirectory, file))));
}

try {
  assert(['preview', 'release'].includes(options.mode), 'Use --mode preview or --mode release.');
  assert(options.through === 'all' || isDate(options.through), '--through must use YYYY-MM-DD or all.');
  assert(!(options['validate-snapshot'] && options['validate-editorial']), 'Choose either snapshot or editorial validation.');
  if (options['validate-editorial']) {
    await validateEditorial();
  } else {
    if (!options['validate-snapshot']) await exportGame();
    const summary = await validateSnapshot();
    console.log(`Validated ${options.mode} snapshot with ${summary.dishes} dishes and ${summary.entries.length} scheduled puzzles.`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
