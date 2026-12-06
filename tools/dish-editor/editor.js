import {normalizeSearch} from '/search.js';

const $ = id => document.getElementById(id);
const workspace = $('workspace');
const status = $('save-status');
const dishSearch = $('dish-search');
const dishList = $('dish-list');
const fields = [...$('fields').querySelectorAll('[data-field]')];
const picker = $('picker');
const recipeSearch = $('recipe-search');
const recipeResults = $('recipe-results');
const preview = $('recipe-preview');
const useRecipe = $('use-recipe');
const pageSize = 30;
const count = new Intl.NumberFormat('en');

let roster, saved, revision, activeDish, puzzles;
let originalIds = new WeakMap();
let library = [], recipesById = new Map();
let pickerMode, replacing, picked, previewRequest, shown;

function element(tag, text, classes) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (classes) node.className = classes;
  return node;
}

function button(text, onClick, classes) {
  const node = element('button', text, classes);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

async function request(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function puzzleName(puzzle) {
  return `${puzzle.id} v${puzzle.version}`;
}

function dishLinks() {
  const id = originalIds.get(activeDish);
  return puzzles.filter(puzzle => puzzle.dish_id === id || puzzle.accepted_dish_ids.includes(id)
    || puzzle.related_dish_ids.includes(id));
}

function recipeLinks(id) {
  return puzzles.filter(puzzle => puzzle.dish_id === originalIds.get(activeDish) && puzzle.source_id === id);
}

function termsMatch(text, query) {
  return query.split(' ').every(term => text.includes(term));
}

function renderRoster() {
  const query = normalizeSearch(dishSearch.value);
  const matches = roster.dishes.filter(dish => termsMatch(normalizeSearch(
    [dish.name, dish.id, ...(dish.aliases ?? []), ...dish.source_ids].join(' '),
  ), query));
  $('dish-count').textContent = query
    ? `${matches.length} of ${roster.dishes.length} dishes`
    : `${roster.dishes.length} dishes`;
  dishList.replaceChildren(...matches.map(dish => {
    const item = element('li');
    const link = button(dish.name || 'Untitled dish', () => {
      showDish(dish);
      $('dish-title').focus();
    });
    link.append(element('span', dish.id, 'secondary'));
    if (dish === activeDish) link.setAttribute('aria-current', 'true');
    item.append(link);
    return item;
  }));
  if (!matches.length) dishList.append(element('li', 'No dishes match this search.', 'empty'));
}

function renderHeading() {
  $('dish-title').textContent = activeDish.name || 'Untitled dish';
  const total = activeDish.source_ids.length;
  $('dish-summary').textContent = `${activeDish.id || 'No dish ID'} / ${total} source ${total === 1 ? 'recipe' : 'recipes'}`;
}

function showDish(dish) {
  activeDish = dish;
  renderHeading();
  renderRoster();
  const linked = dishLinks();
  $('dish-links').hidden = !linked.length;
  $('dish-links').textContent = linked.length
    ? `Linked puzzles include ${linked.map(puzzleName).join(', ')}. The dish ID and removal are locked.`
    : '';
  $('remove-dish').disabled = linked.length > 0 || roster.dishes.length === 1;
  $('remove-dish').title = roster.dishes.length === 1 ? 'Keep at least one dish in the roster.' : '';
  for (const field of fields) {
    const value = dish[field.dataset.field] ?? '';
    field.value = Array.isArray(value) ? value.join('\n') : String(value);
    if (field.dataset.field === 'id') field.readOnly = linked.length > 0;
  }
  renderAttachedRecipes();
}

function renderAttachedRecipes() {
  const representative = activeDish.representative_source_id;
  const ids = [representative, ...activeDish.source_ids.filter(id => id !== representative)];
  $('attached-recipes').replaceChildren(...ids.map(id => {
    const isRepresentative = id === representative;
    const linked = recipeLinks(id);
    const recipe = recipesById.get(id);
    const row = element('li', undefined, isRepresentative ? 'representative' : undefined);
    const summary = element('div', undefined, 'source-summary');
    summary.append(
      element('p', isRepresentative ? 'Representative' : 'Variant', 'source-role'),
      element('h4', recipe?.name ?? 'Recipe unavailable in this library'),
      element('p', `Recipe #${id}`, 'secondary'),
    );
    if (linked.length) summary.append(element('p', `Puzzle reference for ${linked.map(puzzleName).join(', ')}`, 'secondary'));
    const actions = element('div', undefined, 'source-actions');
    if (!isRepresentative) {
      actions.append(button('Make representative', () => setSources(activeDish.source_ids, id), 'small'));
    }
    const replace = button('Replace', () => openPicker('replace', id), 'small');
    const remove = button('Remove', () => {
      const remaining = activeDish.source_ids.filter(source => source !== id);
      setSources(remaining, isRepresentative ? remaining[0] : representative);
    }, 'small quiet');
    replace.setAttribute('aria-label', `Replace recipe #${id}`);
    remove.setAttribute('aria-label', `Remove recipe #${id}`);
    remove.disabled = ids.length === 1 || linked.length > 0;
    remove.title = linked.length ? 'This recipe is used by a puzzle.' : 'Keep at least one source recipe.';
    actions.append(replace, remove);
    row.append(summary, actions);
    return row;
  }));
}

function setSources(ids, representative) {
  const representativeChanged = representative !== activeDish.representative_source_id;
  const hasNewSource = ids.some(id => !activeDish.source_ids.includes(id));
  activeDish.source_ids = ids;
  activeDish.representative_source_id = representative;
  if (representativeChanged) delete activeDish.source_url;
  if (representativeChanged || hasNewSource) {
    activeDish.source_rights = 'unconfirmed';
    if (representativeChanged) {
      notice('Unsaved changes. Review the new representative’s rights and attribution.');
    } else {
      notice('Unsaved changes. Review source rights for the added recipe.');
    }
  } else {
    notice();
  }
  showDish(activeDish);
  $('recipes-title').focus();
}

function warnBeforeLeaving(event) {
  event.preventDefault();
  event.returnValue = '';
}

function notice(message, error = false) {
  const dirty = roster && JSON.stringify(roster) !== saved;
  $('save').disabled = !dirty;
  $('discard').hidden = !dirty;
  status.textContent = message ?? (dirty ? 'Unsaved changes' : 'All changes saved');
  status.classList.toggle('error', error);
  if (dirty) window.addEventListener('beforeunload', warnBeforeLeaving);
  else window.removeEventListener('beforeunload', warnBeforeLeaving);
}

function ownerOf(id) {
  return roster.dishes.find(dish => dish.source_ids.includes(id));
}

function openPicker(mode, sourceId) {
  pickerMode = mode;
  replacing = sourceId;
  picked = null;
  shown = pageSize;
  recipeSearch.value = '';
  $('picker-title').textContent = {new: 'Add a dish from the library', add: 'Add a source recipe', replace: 'Replace a source recipe'}[mode];
  useRecipe.textContent = {new: 'Create dish', add: 'Add recipe', replace: 'Use replacement'}[mode];
  const linked = mode === 'replace' ? recipeLinks(sourceId) : [];
  $('picker-note').textContent = linked.length
    ? `Recipe #${sourceId} will stay attached for ${linked.map(puzzleName).join(', ')}.`
    : mode === 'replace' ? `Choose a replacement for recipe #${sourceId}.`
      : 'Browse the local recipe library by title or source ID.';
  renderLibrary();
  renderPreview();
  picker.showModal();
  recipeSearch.focus();
}

function renderLibrary() {
  const query = normalizeSearch(recipeSearch.value);
  const sourceId = /^(?:recipe )?(\d+)$/.exec(query)?.[1];
  const matches = query ? library.filter(recipe => (sourceId && recipe.id.startsWith(sourceId))
    || termsMatch(recipe.searchName, query)) : library;
  if (sourceId) matches.sort((left, right) => Number(right.id === sourceId) - Number(left.id === sourceId));
  $('recipe-count').textContent = matches.length
    ? `Showing ${count.format(Math.min(shown, matches.length))} of ${count.format(matches.length)} recipes`
    : 'No matching recipes';
  recipeResults.replaceChildren(...matches.slice(0, shown).map(recipe => {
    const item = element('li');
    const choose = button(recipe.name, () => pickRecipe(recipe));
    choose.dataset.recipeId = recipe.id;
    choose.setAttribute('aria-pressed', String(picked === recipe));
    const owner = ownerOf(recipe.id);
    choose.append(element('span', `#${recipe.id}${owner ? ' / ' + (owner === activeDish ? 'On this dish' : owner.name) : ''}`, 'secondary'));
    item.append(choose);
    return item;
  }));
  $('more-recipes').hidden = matches.length <= shown;
}

function renderPreview() {
  useRecipe.disabled = true;
  $('recipe-availability').textContent = '';
  preview.toggleAttribute('data-selected', Boolean(picked));
  if (!picked) {
    preview.replaceChildren(element('p', 'Select a recipe to see its ingredients and source details.', 'secondary'));
    return;
  }
  const owner = ownerOf(picked.id);
  if (owner) $('recipe-availability').textContent = `Already attached to ${owner.name}.`;
  useRecipe.disabled = Boolean(owner);
  const facts = [`Recipe #${picked.id}`, picked.difficulty, picked.prep_time, picked.cook_time, picked.serves].filter(Boolean);
  preview.replaceChildren(element('h3', picked.name), element('p', facts.join(' / '), 'secondary'));
}

async function pickRecipe(recipe) {
  picked = recipe;
  for (const option of recipeResults.querySelectorAll('button')) {
    option.setAttribute('aria-pressed', String(option.dataset.recipeId === recipe.id));
  }
  renderPreview();
  previewRequest?.abort();
  const controller = new AbortController();
  previewRequest = controller;
  const details = element('div', undefined, 'preview-details');
  details.append(element('p', 'Loading ingredients…', 'secondary'));
  preview.append(details);
  try {
    const data = await request(`/api/recipes/${recipe.id}`, {signal: controller.signal});
    details.replaceChildren(element('h4', 'Ingredients'));
    if (data.ingredients.length) {
      const list = element('ul');
      list.append(...data.ingredients.map(line => element('li', line)));
      details.append(list);
    } else {
      details.append(element('p', 'No ingredient preview is available.', 'secondary'));
    }
    if (data.source_url) {
      const source = element('a', 'View original recipe');
      source.href = data.source_url;
      source.target = '_blank';
      source.rel = 'noreferrer';
      details.append(source);
    }
  } catch (error) {
    if (error.name !== 'AbortError') details.textContent = 'The ingredient preview could not be loaded.';
  }
}

useRecipe.addEventListener('click', () => {
  if (!picked || ownerOf(picked.id)) return;
  const id = picked.id;
  picker.close();
  if (pickerMode === 'new') {
    const base = normalizeSearch(picked.name).replace(/[^a-z0-9 ]/g, '').trim().replace(/ +/g, '-') || `dish-${id}`;
    let identity = base;
    for (let suffix = 2; roster.dishes.some(dish => dish.id === identity); suffix++) identity = `${base}-${suffix}`;
    const dish = {id: identity, name: picked.name, aliases: [], source_ids: [id],
      representative_source_id: id, source_rights: 'unconfirmed', review_status: 'proposed'};
    roster.dishes.push(dish);
    dishSearch.value = '';
    showDish(dish);
    dishList.querySelector('[aria-current]').scrollIntoView({block: 'nearest'});
    fields[0].focus();
    notice();
    return;
  }
  const ids = activeDish.source_ids;
  const representative = activeDish.representative_source_id;
  if (pickerMode === 'replace') {
    const keepOld = recipeLinks(replacing).length > 0;
    const sources = keepOld ? [...ids, id] : ids.map(source => source === replacing ? id : source);
    setSources(sources, representative === replacing ? id : representative);
  } else {
    setSources([...ids, id], representative);
  }
});

dishSearch.addEventListener('input', renderRoster);
$('new-dish').addEventListener('click', () => openPicker('new'));
$('add-recipe').addEventListener('click', () => openPicker('add'));
$('close-picker').addEventListener('click', () => picker.close());
picker.addEventListener('close', () => previewRequest?.abort());
recipeSearch.addEventListener('input', () => {
  shown = pageSize;
  picked = null;
  previewRequest?.abort();
  renderLibrary();
  renderPreview();
});
$('more-recipes').addEventListener('click', () => {
  const next = shown;
  shown += pageSize;
  renderLibrary();
  recipeResults.children[next]?.firstElementChild.focus();
});

$('fields').addEventListener('input', event => {
  const field = event.target;
  const key = field.dataset.field;
  const value = field.value.trim();
  if (field.tagName === 'TEXTAREA') {
    if (value || key in activeDish) activeDish[key] = value.split('\n').map(line => line.trim()).filter(Boolean);
  } else if (!value && key !== 'name' && key !== 'id') {
    delete activeDish[key];
  } else {
    activeDish[key] = field.tagName === 'SELECT' ? value === 'true' : value;
  }
  if (['name', 'id', 'aliases'].includes(key)) {
    renderHeading();
    renderRoster();
  }
  notice();
});

$('remove-dish').addEventListener('click', () => {
  if (!window.confirm(`Remove “${activeDish.name}” from the roster? The source recipes will stay in the library.`)) return;
  const index = roster.dishes.indexOf(activeDish);
  roster.dishes.splice(index, 1);
  showDish(roster.dishes[Math.min(index, roster.dishes.length - 1)]);
  $('dish-title').focus();
  notice();
});

$('discard').addEventListener('click', () => {
  if (!window.confirm('Discard all unsaved roster changes?')) return;
  const originalId = originalIds.get(activeDish);
  roster = JSON.parse(saved);
  originalIds = new WeakMap(roster.dishes.map(dish => [dish, dish.id]));
  showDish(roster.dishes.find(dish => dish.id === originalId) ?? roster.dishes[0]);
  notice();
  $('dish-title').focus();
});

$('save').addEventListener('click', async () => {
  workspace.inert = true;
  $('save').disabled = true;
  $('discard').disabled = true;
  status.textContent = 'Saving…';
  status.classList.remove('error');
  try {
    const data = await request('/api/editor', {
      method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({revision, roster}),
    });
    revision = data.revision;
    saved = JSON.stringify(roster);
    originalIds = new WeakMap(roster.dishes.map(dish => [dish, dish.id]));
    notice('Saved to dishes.json');
  } catch (error) {
    notice(error.message, true);
  } finally {
    workspace.inert = false;
    $('discard').disabled = false;
  }
});

async function loadEditor() {
  try {
    const data = await request('/api/editor');
    if (!Array.isArray(data.roster?.dishes) || !data.roster.dishes.length) {
      throw new Error('dishes.json needs a non-empty dishes array.');
    }
    ({roster, revision, puzzles} = data);
    saved = JSON.stringify(roster);
    originalIds = new WeakMap(roster.dishes.map(dish => [dish, dish.id]));
    library = data.recipes.map(recipe => ({...recipe, searchName: normalizeSearch(recipe.name)}))
      .sort((left, right) => left.name.localeCompare(right.name, 'en'));
    recipesById = new Map(library.map(recipe => [recipe.id, recipe]));
    workspace.hidden = false;
    showDish(roster.dishes[0]);
    notice('All changes saved');
  } catch (error) {
    workspace.hidden = true;
    notice(`Could not load the roster. ${error.message}`, true);
  }
}

loadEditor();
