import {normalizeSearch} from '/src/core/search.js';
import {dateLabel, isLocalDishImage, issueLabel} from '/src/html.js';
import {recipeLink, renderRevealCopy, renderRevealImage} from '/src/views.js';

const $ = id => document.getElementById(id);
const form = $('reveal-form');
const search = $('reveal-search');
const list = $('reveal-list');
const inputs = [...form.querySelectorAll('[data-field]')];
const drafts = new Map();
const rows = new Map();
const shortDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

let revision, reveals, dishes, active;
let matches = [];
let saving = false;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function request(options) {
  const response = await fetch('/api/reveals', options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function revealLabel(reveal, long = false) {
  if (reveal.practice) return 'Practice';
  if (!reveal.entry) return 'Unscheduled';
  const {number, date} = reveal.entry;
  const label = long ? dateLabel(date) : shortDate.format(new Date(date + 'T00:00:00Z'));
  return `${issueLabel(number)} / ${label}`;
}

function renderIndex() {
  const query = normalizeSearch(search.value);
  const terms = query.split(' ');
  matches = /^\d{1,3}$/.test(query)
    ? reveals.filter(reveal => reveal.entry?.number === Number(query))
    : reveals.filter(reveal => terms.every(term => reveal.search.includes(term)));
  $('reveal-count').textContent = query
    ? `${matches.length} of ${reveals.length} reveals` : `${reveals.length} reveals`;
  rows.clear();
  list.replaceChildren(...matches.map(reveal => {
    const row = element('li');
    const button = element('button');
    button.type = 'button';
    button.addEventListener('click', () => showReveal(reveal, true));
    if (active === reveal) button.setAttribute('aria-current', 'true');
    const edited = element('span', 'Edited', 'list-edited');
    edited.hidden = !drafts.has(reveal.key);
    button.append(element('span', reveal.name, 'list-name'), element('span', revealLabel(reveal), 'list-meta'), edited);
    rows.set(reveal.key, button);
    row.append(button);
    return row;
  }));
  if (!matches.length) list.append(element('li', 'No reveals match this search.', 'editor-note list-empty'));
  list.scrollTop = 0;
  updatePager();
}

function updatePager() {
  const position = matches.indexOf(active);
  $('previous').disabled = position < 1;
  $('next').disabled = position < 0 || position === matches.length - 1;
}

function currentFields() {
  return {...active.fields, ...drafts.get(active.key)};
}

function showReveal(reveal, focus = false) {
  if (!reveal) return;
  rows.get(active?.key)?.removeAttribute('aria-current');
  active = reveal;
  const row = rows.get(active.key);
  if (row) {
    row.setAttribute('aria-current', 'true');
    const item = row.getBoundingClientRect();
    const viewport = list.getBoundingClientRect();
    if (item.top < viewport.top) list.scrollTop += item.top - viewport.top;
    else if (item.bottom > viewport.bottom) list.scrollTop += item.bottom - viewport.bottom;
  }
  const location = new URL(window.location.href);
  location.searchParams.set('reveal', active.key);
  location.hash = '';
  history.replaceState(null, '', location);
  const fields = currentFields();
  $('record-meta').textContent = `${revealLabel(active, true)} / v${active.version}`;
  $('record-title').textContent = active.name;
  for (const input of inputs) input.value = fields[input.dataset.field];
  $('source-url').placeholder = active.defaults.source_url;
  $('source-name').placeholder = active.defaults.source_name;
  $('related-dish').value = '';
  setRelatedStatus('');
  renderRelated();
  renderPreview();
  updatePager();
  if (focus) $('record-title').focus();
}

function renderPreview() {
  const fields = currentFields();
  const image = fields.image_src.trim()
    ? {src: fields.image_src.trim(), alt: fields.image_alt.trim()} : active.defaults.image;
  const puzzle = {
    dish: {
      name: active.name,
      description: fields.description.trim(),
      source_url: fields.source_url.trim() || active.defaults.source_url,
      source_name: fields.source_name.trim() || active.defaults.source_name,
      culinary_associations: dishes.get(active.dish_id)?.culinary_associations,
      image,
    },
    editorial_explanation: {
      technique: fields.technique.trim(),
      context: fields.context.trim(),
      fact: fields.fact.trim(),
    },
  };
  const related = fields.related_dish_ids.map(id => dishes.get(id)?.name).filter(Boolean);
  const link = recipeLink(puzzle, 'View reference recipe');
  $('preview-copy').innerHTML = renderRevealCopy(puzzle, {related})
    + (link ? `<div class="reveal-actions">${link}</div>` : '');

  const host = $('preview-image');
  const path = image?.src ?? '';
  if (host.dataset.path === path) {
    const img = host.querySelector('img');
    if (img) img.alt = image.alt ?? '';
    return;
  }
  host.dataset.path = path;
  host.innerHTML = renderRevealImage(puzzle);
  const img = host.querySelector('img');
  host.hidden = !img;
  $('image-status').textContent = path && !isLocalDishImage(path) ? 'Select a local illustration to preview it.' : '';
  if (img) {
    img.addEventListener('error', () => {
      if (host.firstChild !== img) return;
      host.hidden = true;
      $('image-status').textContent = 'Ladle could not load this image. Check the path.';
    });
  }
}

function setRelatedStatus(message, error = false) {
  $('related-status').textContent = message;
  $('related-status').dataset.error = error;
}

function renderRelated() {
  const ids = currentFields().related_dish_ids;
  $('related-list').replaceChildren(...ids.map(id => {
    const name = dishes.get(id)?.name ?? id;
    const item = element('li', name);
    const remove = element('button', '×');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Remove ${name}`);
    remove.addEventListener('click', () => {
      edit('related_dish_ids', ids.filter(value => value !== id));
      renderRelated();
      $('related-dish').focus();
      setRelatedStatus(`Removed ${name}.`);
    });
    item.append(remove);
    return item;
  }));
}

function addRelated() {
  const query = normalizeSearch($('related-dish').value);
  const dish = [...dishes.values()].find(dish => dish.searchTerms.includes(query));
  const ids = currentFields().related_dish_ids;
  if (!dish || ids.includes(dish.id)) {
    setRelatedStatus(dish ? `${dish.name} is already listed.` : 'Choose a dish from the suggestions.', true);
    $('related-dish').focus();
    return;
  }
  edit('related_dish_ids', [...ids, dish.id]);
  renderRelated();
  $('related-dish').value = '';
  $('related-dish').focus();
  setRelatedStatus(`Added ${dish.name}.`);
}

function edit(field, value) {
  const patch = drafts.get(active.key) ?? {};
  const original = active.fields[field];
  const unchanged = Array.isArray(value) ? JSON.stringify(value) === JSON.stringify(original) : value === original;
  if (unchanged) delete patch[field];
  else patch[field] = value;
  if (Object.keys(patch).length) drafts.set(active.key, patch);
  else drafts.delete(active.key);
  const row = rows.get(active.key);
  if (row) row.querySelector('.list-edited').hidden = !drafts.has(active.key);
  updateStatus();
  renderPreview();
}

function warnBeforeLeaving(event) {
  event.preventDefault();
  event.returnValue = '';
}

function updateStatus(message, error = false) {
  const count = drafts.size;
  $('save').disabled = $('discard').disabled = !count || saving;
  $('fields').disabled = saving;
  $('save-status').dataset.error = error;
  $('save-status').textContent = message ?? (count ? `Unsaved edits in ${count} ${count === 1 ? 'reveal' : 'reveals'}` : 'All changes saved');
  if (count) window.addEventListener('beforeunload', warnBeforeLeaving);
  else window.removeEventListener('beforeunload', warnBeforeLeaving);
}

async function save() {
  if (!drafts.size || saving) return;
  saving = true;
  updateStatus('Saving changes…');
  let message, error = false;
  try {
    const changes = [...drafts].map(([key, fields]) => ({
      key, fields: Object.fromEntries(Object.entries(fields).map(([field, value]) => [
        field, typeof value === 'string' ? value.trim() : value,
      ])),
    }));
    const response = await request({
      method: 'PUT', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({revision, changes}),
    });
    revision = response.revision;
    for (const change of changes) Object.assign(reveals.find(reveal => reveal.key === change.key).fields, change.fields);
    drafts.clear();
    message = `Saved ${changes.length} ${changes.length === 1 ? 'reveal' : 'reveals'} to puzzles.json.`;
    renderIndex();
    showReveal(active);
  } catch (failure) {
    message = failure.message;
    error = true;
  } finally {
    saving = false;
    updateStatus(message, error);
  }
}

search.addEventListener('input', renderIndex);
$('previous').addEventListener('click', () => showReveal(matches[matches.indexOf(active) - 1], true));
$('next').addEventListener('click', () => showReveal(matches[matches.indexOf(active) + 1], true));
for (const input of inputs) input.addEventListener('input', () => edit(input.dataset.field, input.value));
form.addEventListener('submit', event => event.preventDefault());
$('add-related').addEventListener('click', addRelated);
$('related-dish').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    addRelated();
  }
});
$('save').addEventListener('click', save);
$('discard').addEventListener('click', () => {
  if (!window.confirm('Discard all unsaved reveal edits?')) return;
  drafts.clear();
  renderIndex();
  showReveal(active);
  updateStatus();
});

try {
  const data = await request();
  revision = data.revision;
  dishes = new Map(data.dishes.map(dish => [dish.id, {
    ...dish, searchTerms: [dish.id, dish.name, ...dish.aliases ?? []].map(normalizeSearch),
  }]));
  reveals = data.reveals.map(reveal => {
    const dish = dishes.get(reveal.dish_id);
    const name = dish?.name ?? reveal.dish_id;
    const search = normalizeSearch([
      name, reveal.key, revealLabel(reveal, true), ...dish?.aliases ?? [], reveal.entry?.date,
      reveal.entry?.number,
    ].join(' '));
    return {...reveal, name, search};
  }).sort((first, second) =>
    (first.entry?.number ?? Infinity) - (second.entry?.number ?? Infinity)
    || Number(second.practice) - Number(first.practice) || first.name.localeCompare(second.name, 'en-GB')
    || second.version - first.version);
  if (!reveals.length) throw new Error('The puzzle file has no reveals.');
  for (const path of data.images) $('images').append(new Option(path, path));
  for (const dish of dishes.values()) {
    const option = new Option(dish.name, dish.name);
    option.label = dish.id;
    $('dish-options').append(option);
  }
  $('workspace').hidden = false;
  renderIndex();
  const key = new URLSearchParams(window.location.search).get('reveal');
  showReveal(reveals.find(reveal => reveal.key === key) ?? reveals[0]);
  updateStatus();
} catch (error) {
  updateStatus(error.message, true);
}
