import {
  archivePuzzles, chooseClue, dailyPuzzle, exportProgress, importProgress, loadProgress,
  loadStatistics, nextReset, normalizeSearch, openingPuzzle, rescheduleOpeningProgress, restoreState, saveState, searchDishes,
  shareResult, takeSpoonful, submitGuess, utcDate, viewGame,
} from './core/index.js';
import {blockLabel, renderKey, renderTileDetails} from './fingerprint.js';
import {escapeHtml as e} from './html.js';
import {icon} from './icons.js';
import {
  renderArchive, renderFooter, renderGame, renderHeader, renderHelp, renderNewDayNotice, renderSolvedDishes,
  renderStats, secondaryPage,
} from './views.js';

const main = document.querySelector('#main');
const header = document.querySelector('#header');
const footer = document.querySelector('#footer');
const dialog = document.querySelector('#dialog');
const announcer = document.querySelector('#announcement');
const dataRoot = new URL('../data/', import.meta.url);
const canonicalUrl = 'https://matthewgthomas.github.io/ladle/';
const allowedRoutes = new Set(['today', 'archive', 'solved', 'stats', 'help', 'about', 'practice']);
const puzzleCache = new Map();
const tempStorage = new Map();
const heldKey = 'ladle.held-daily.v1';

let staticData;
let staticDataRequest;
let active;
let mode = 'today';
let navigation = 0;
let hoveredDialogOrigin;
let expandedIds = new Set();
let selectedBlock;
let selectedDish;
let suggestions = [];
let optionIndex = -1;
let readyDay;
let checkingDaily = false;
let limitedStorage = false;

const storage = {
  getItem(key) {
    if (tempStorage.has(key)) return tempStorage.get(key);
    try {
      return localStorage.getItem(key);
    } catch {
      limitedStorage = true;
      return null;
    }
  },
  setItem(key, value) {
    try {
      localStorage.setItem(key, value);
      tempStorage.delete(key);
    } catch {
      limitedStorage = true;
      tempStorage.set(key, value);
    }
  },
};

function heldDate() {
  try {
    return sessionStorage.getItem(heldKey);
  } catch {
    return null;
  }
}

function holdDate(value) {
  try {
    if (value) sessionStorage.setItem(heldKey, value);
    else sessionStorage.removeItem(heldKey);
  } catch {
    // The active puzzle remains in memory when session storage is unavailable.
  }
}

async function fetchJson(path) {
  const response = await fetch(new URL(path, dataRoot), {cache: 'no-cache'});
  if (!response.ok) throw new Error('Puzzle data request returned ' + response.status);
  return response.json();
}

async function loadSchedule() {
  const manifest = await fetchJson('schedule.json');
  if (!Array.isArray(manifest.entries)) throw new Error('Invalid schedule index');
  const opening = openingPuzzle(manifest);
  if (opening) rescheduleOpeningProgress(storage, opening);
  return manifest;
}

function loadStaticData() {
  staticDataRequest ??= Promise.all([loadSchedule(), fetchJson('catalogue.json')]).then(([manifest, catalogue]) => {
    if (!Array.isArray(catalogue.dishes)) throw new Error('Invalid catalogue index');
    staticData = {manifest, catalogue};
    return staticData;
  }).catch(error => {
    staticDataRequest = null;
    throw error;
  });
  return staticDataRequest;
}

function loadPuzzle(entry) {
  if (!/^puzzles\/[a-z\d_-]+-v\d+\.json$/.test(entry.file)) {
    return Promise.reject(new Error('Invalid puzzle path'));
  }
  if (!puzzleCache.has(entry.file)) {
    puzzleCache.set(entry.file, fetchJson(entry.file).then(puzzle => {
      if (puzzle.id !== entry.puzzle_id || puzzle.version !== entry.version || !Array.isArray(puzzle.blocks)
        || !puzzle.dish?.name || !puzzle.comparisons) throw new Error('Invalid puzzle data');
      return puzzle;
    }).catch(error => {
      puzzleCache.delete(entry.file);
      throw error;
    }));
  }
  return puzzleCache.get(entry.file);
}

function routeFromHash() {
  const [path, parameter] = location.hash.replace(/^#\/?/, '').split('/');
  const page = path === 'passport' ? 'solved' : path;
  return {page: allowedRoutes.has(page) ? page : 'today', parameter};
}

function announce(message) {
  announcer.textContent = message;
}

function renderUnavailable(practice = false) {
  return secondaryPage(practice ? 'Practice puzzle' : 'Nothing on the stove today',
    practice ? 'A practice puzzle will be available soon.' : 'There’s no daily puzzle on the schedule for today.',
    '<div class="prose"><a class="button" href="#archive">Browse the archive</a></div>');
}

function renderAbout() {
  const preview = staticData.manifest.mode === 'preview';
  return secondaryPage('About Ladle', 'A daily culinary deduction game.',
    `<div class="prose">
      ${preview ? '<h2>Playtest edition</h2><p>This preview uses the playtest calendar. The public schedule starts on launch day.</p>' : ''}
      <h2>What the blocks measure</h2><p>Each puzzle uses one reference recipe. Block sizes represent estimated edible ingredient weights before cooking. Tiny ingredients can still have a big effect on how dishes compare.</p>
      <h2>What similarity measures</h2><p>Ladle compares recipes by ingredients, cooking techniques, dish format and flavour. When a comparison lacks reliable information for a category, its share goes to the other categories.</p>
      <h2>Your progress</h2><p>Ladle stores your games and solved dishes in this browser. <a href="#stats">Statistics</a> has options for backing up and restoring progress.</p>
    </div>`);
}

function savedVersion(manifest, entry, gameMode) {
  if (gameMode === 'practice') return entry;
  const states = loadProgress(storage).filter(state =>
    state.puzzleId === entry.puzzle_id && state.date === entry.date && state.mode === gameMode);
  if (!states.length || states.some(state => state.puzzleVersion === entry.version)) return entry;
  return (manifest.retained_versions ?? []).find(candidate =>
    candidate.date === entry.date && candidate.puzzle_id === entry.puzzle_id
      && states.some(state => state.puzzleVersion === candidate.version)) ?? entry;
}

function inProgressDaily(game) {
  return game?.state.mode === 'daily' && ['active', 'awaiting-clue'].includes(game.state.status);
}

function refreshGame(options = {}) {
  if (!active) return;
  const {puzzle, state, entry} = active;
  const game = viewGame(puzzle, state);
  main.innerHTML = renderGame({
    puzzle, state, entry, game, selectedBlock, expandedIds,
    limitedStorage,
    newerDay: state.mode === 'daily' && entry.date < readyDay && readyDay === utcDate(),
    fresh: options.fresh,
  });
  selectedDish = null;
  suggestions = [];
  optionIndex = -1;
  if (options.focus) document.querySelector(options.focus)?.focus();
}

async function navigate({focus = false} = {}) {
  const id = ++navigation;
  const {page, parameter} = routeFromHash();
  const previous = active;
  mode = page;
  active = null;
  expandedIds = new Set();
  selectedBlock = null;
  header.innerHTML = renderHeader(page === 'practice' ? 'help' : page);
  footer.innerHTML = renderFooter(page === 'today');
  updateClock();
  main.innerHTML = '<p class="loading" role="status">Setting the table…</p>';
  try {
    const {manifest} = await loadStaticData();
    if (id !== navigation) return;
    footer.innerHTML = renderFooter(page === 'today');
    updateClock();
    const day = utcDate();
    const opening = openingPuzzle(manifest);
    const earlyEntry = opening && opening.date > day ? opening : null;
    const statisticsDay = earlyEntry?.date ?? day;
    if (page === 'today' || page === 'practice' || (page === 'archive' && parameter)) {
      const gameMode = page === 'today' ? 'daily' : page;
      const currentEntry = dailyPuzzle(manifest, day);
      const retainedDate = inProgressDaily(previous) ? previous.entry.date : heldDate();
      const retained = retainedDate && retainedDate < day ? dailyPuzzle(manifest, retainedDate) : null;
      const scheduled = page === 'today'
        ? (retained ?? currentEntry ?? earlyEntry)
        : page === 'practice'
          ? manifest.practice
          : archivePuzzles(manifest, day).find(item => item.date === parameter);
      if (!scheduled) {
        main.innerHTML = renderUnavailable(page === 'practice');
        if (page === 'today' && manifest.mode === 'preview' && manifest.practice) {
          main.querySelector('.prose').insertAdjacentHTML('beforeend', ' <a class="button secondary" href="#practice">Play a preview puzzle</a>');
        }
      } else {
        const entry = savedVersion(manifest, scheduled, gameMode);
        const puzzle = await loadPuzzle(entry);
        if (id !== navigation) return;
        const options = {date: gameMode === 'practice' ? null : entry.date, mode: gameMode, number: entry.number};
        const state = restoreState(storage, puzzle, options);
        active = {puzzle, state, entry, options};
        if (state.guesses.length) expandedIds.add(state.guesses.at(-1).id);
        refreshGame();
      }
    } else if (page === 'archive') {
      main.innerHTML = renderArchive(archivePuzzles(manifest, day), loadProgress(storage));
    } else if (page === 'solved') {
      const {discovered} = loadStatistics(storage, statisticsDay);
      const versions = [...manifest.entries, ...manifest.retained_versions ?? []];
      const entries = discovered.flatMap(item => {
        const entry = versions.find(entry => entry.puzzle_id === item.puzzleId && entry.version === item.version && entry.date <= statisticsDay);
        return entry ? [entry] : [];
      });
      const results = await Promise.allSettled(entries.map(loadPuzzle));
      if (id !== navigation) return;
      main.innerHTML = renderSolvedDishes(results.filter(result => result.status === 'fulfilled').map(result => result.value),
        results.some(result => result.status === 'rejected') || entries.length < discovered.length);
    } else if (page === 'stats') {
      main.innerHTML = renderStats(loadStatistics(storage, statisticsDay), limitedStorage);
    } else if (page === 'help') {
      main.innerHTML = renderHelp(Boolean(manifest.practice));
    } else {
      main.innerHTML = renderAbout();
    }
    if (focus) main.focus();
  } catch {
    if (id !== navigation) return;
    main.innerHTML = secondaryPage('Couldn’t load Ladle', 'Check your connection and try loading the puzzle again.',
      '<button type="button" class="button" data-action="retry">Try again</button>');
    if (focus) main.focus();
  }
}

function closeSuggestions() {
  const input = document.querySelector('#dish-search');
  const list = document.querySelector('#suggestions');
  if (!input || !list) return;
  list.hidden = true;
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
  optionIndex = -1;
}

function updateOption() {
  const input = document.querySelector('#dish-search');
  const list = document.querySelector('#suggestions');
  if (!input || !list) return;
  const options = [...list.querySelectorAll('[role="option"]')];
  options.forEach((option, index) => option.setAttribute('aria-selected', String(optionIndex === index)));
  const choice = options[optionIndex];
  if (choice) {
    input.setAttribute('aria-activedescendant', choice.id);
    choice.scrollIntoView({block: 'nearest'});
  } else {
    input.removeAttribute('aria-activedescendant');
  }
}

function guessMessage(text, error = false) {
  const message = document.querySelector('#guess-message');
  if (!message) return;
  message.textContent = text;
  message.toggleAttribute('data-error', error);
  if (error) announce(text);
}

function showSuggestions(query) {
  const list = document.querySelector('#suggestions');
  const input = document.querySelector('#dish-search');
  const catalogue = active.puzzle.catalogue ?? staticData.catalogue.dishes;
  suggestions = searchDishes(catalogue, query, active.state.guesses.map(guess => guess.id));
  optionIndex = -1;
  input.removeAttribute('aria-activedescendant');
  list.innerHTML = suggestions.map((dish, index) =>
    `<div id="dish-option-${index}" role="option" aria-selected="false" data-option="${index}">${e(dish.name)}</div>`).join('');
  list.hidden = !suggestions.length;
  input.setAttribute('aria-expanded', String(Boolean(suggestions.length)));
  const normalized = normalizeSearch(query);
  if (normalized && !suggestions.length) {
    const used = searchDishes(catalogue, query, [], 1)[0];
    const repeated = used && active.state.guesses.some(guess => guess.id === used.id);
    const message = repeated ? 'You’ve already guessed that dish.' : 'No matching dishes. Try a different spelling or dish.';
    guessMessage(message, true);
  } else {
    guessMessage('Choose a dish from the suggestions.');
    if (suggestions.length) announce(`${suggestions.length} ${suggestions.length === 1 ? 'dish' : 'dishes'} found.`);
  }
}

function selectDish(index) {
  if (!suggestions[index]) return;
  selectedDish = suggestions[index];
  const input = document.querySelector('#dish-search');
  input.value = selectedDish.name;
  closeSuggestions();
  guessMessage(`${selectedDish.name} selected. Make your guess when you’re ready.`);
  announce(`${selectedDish.name} selected.`);
}

function updateState(change, action) {
  if (!active) return;
  const {puzzle, state, options} = active;
  const latest = restoreState(storage, puzzle, options);
  const current = latest.status !== 'not-started' ? latest : state;
  const result = change(puzzle, current);
  if (result.error) {
    guessMessage(result.error, true);
    if (action !== 'guess') announce(result.error);
    return;
  }
  active.state = result.state;
  saveState(storage, active.state);
  const game = viewGame(puzzle, active.state);
  if (state.mode === 'daily') holdDate(game.complete ? null : active.entry.date);

  const newest = game.guesses.at(-1);
  if (action === 'guess') {
    expandedIds.add(newest.id);
    const resultLabel = newest.correct ? newest.temperature : newest.temperature + '. ' + newest.explanation;
    announce(`${newest.name}. ${resultLabel} ${game.guessesRemaining} guesses left.`);
  } else {
    const clue = game.clues.at(-1);
    announce(`Clue revealed. ${clue.text}`);
  }
  const focus = game.complete ? '#dish-reveal' : game.pendingChoices
    ? '#clue-choice button:not(:disabled)' : '#dish-search';
  refreshGame({focus, fresh: game.complete});
}

function openDialog(title, body) {
  hoveredDialogOrigin = document.activeElement;
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${e(title)}</h2>
    <button type="button" class="icon-button" data-action="close" aria-label="Close">${icon('x')}</button></div>${body}`;
  if (!dialog.open) dialog.showModal();
}
dialog.addEventListener('close', () => {
  if (hoveredDialogOrigin?.isConnected) hoveredDialogOrigin.focus();
});

function showKey() {
  const blocks = active ? viewGame(active.puzzle, active.state).blocks : [];
  openDialog('Ingredient colour key', `${renderKey()}
    <details class="key-details"><summary>Read this fingerprint</summary><ul class="key-list">${blocks.map(block => `<li>${e(blockLabel(block))}</li>`).join('')}</ul></details>`);
}

function openShare() {
  const {puzzle, state} = active;
  const text = shareResult(puzzle, state, canonicalUrl);
  openDialog('Share your Ladle', `<p>Your result is ready to share.</p>
    <label class="sr-only" for="share-text">Spoiler-free result</label>
    <textarea class="share-text" id="share-text" rows="5" readonly>${e(text)}</textarea>
    <div class="dialog-actions"><button type="button" class="button" data-action="copy">Copy result</button>
    ${navigator.share ? '<button type="button" class="button secondary" data-action="native-share">Share…</button>' : ''}</div>
    <p id="share-message" class="guess-message" role="status"></p>`);
}

async function copyShare() {
  const textarea = document.querySelector('#share-text');
  const message = document.querySelector('#share-message');
  try {
    await navigator.clipboard.writeText(textarea.value);
    message.textContent = 'Result copied.';
  } catch {
    textarea.focus();
    textarea.select();
    message.textContent = document.execCommand('copy') ? 'Result copied.' : 'Select and copy the result above.';
  }
}

async function nativeShare() {
  try {
    await navigator.share({text: document.querySelector('#share-text').value});
  } catch (error) {
    if (error.name !== 'AbortError') document.querySelector('#share-message').textContent = 'Use Copy result to share this result.';
  }
}

function exportBackup() {
  const url = URL.createObjectURL(new Blob([exportProgress(storage)], {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'ladle-progress.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function updateClock(now = new Date()) {
  const countdown = document.querySelector('#countdown');
  if (countdown) {
    const opening = openingPuzzle(staticData?.manifest);
    const reset = nextReset(opening && opening.date > utcDate(now) ? opening.date : now);
    const minutes = Math.ceil((reset.getTime() - now.getTime()) / 60000);
    const duration = [Math.floor(minutes / 60) && `${Math.floor(minutes / 60)}h`, `${minutes % 60}m`].filter(Boolean).join(' ');
    const local = new Intl.DateTimeFormat(undefined, {hour: 'numeric', minute: '2-digit'}).format(reset);
    countdown.innerHTML = `${icon('clock')} Next Ladle in ${duration}`;
    countdown.title = `Daily reset at ${local} local time`;
  }
}

async function checkDailyPuzzle(day) {
  if (!staticData || mode !== 'today' || checkingDaily) return;
  const opening = openingPuzzle(staticData.manifest);
  if (opening && day < opening.date) return;
  if (active && (active.entry.date === day || readyDay === day)) return;

  checkingDaily = true;
  try {
    let entry = dailyPuzzle(staticData.manifest, day);
    if (!entry) {
      if (active && !inProgressDaily(active)) await navigate();
      staticData.manifest = await loadSchedule();
      entry = dailyPuzzle(staticData.manifest, day);
      if (!entry) return;
    }
    await loadPuzzle(entry);
    if (mode !== 'today' || day !== utcDate()) return;
    readyDay = day;
    if (active?.entry.date === day) return;
    if (inProgressDaily(active)) {
      holdDate(active.entry.date);
      main.querySelector('.intro').insertAdjacentHTML('afterend', renderNewDayNotice());
      announce('A new daily puzzle is available.');
    } else {
      await navigate();
    }
  } catch {
    // A deployment may still be propagating. Keep checking until today's puzzle can load.
    if (mode === 'today' && day === utcDate() && active && !inProgressDaily(active) && active.entry.date !== day) {
      await navigate();
    }
  } finally {
    checkingDaily = false;
  }
}

function refreshDailyClock(now = new Date()) {
  updateClock(now);
  void checkDailyPuzzle(utcDate(now));
}

function tick() {
  const now = new Date();
  refreshDailyClock(now);
  setTimeout(tick, Math.min(15_000, nextReset(now) - now));
}

document.addEventListener('input', event => {
  if (event.target.id !== 'dish-search' || event.isComposing || !active) return;
  selectedDish = null;
  showSuggestions(event.target.value);
});
document.addEventListener('compositionend', event => {
  if (event.target.id === 'dish-search' && active) showSuggestions(event.target.value);
});
document.addEventListener('keydown', event => {
  if (event.target.id !== 'dish-search' || event.isComposing) return;
  const open = event.target.getAttribute('aria-expanded') === 'true';
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (!open) showSuggestions(event.target.value);
    if (!suggestions.length) return;
    event.preventDefault();
    optionIndex = event.key === 'ArrowDown' ? (optionIndex + 1) % suggestions.length
      : (optionIndex <= 0 ? suggestions.length - 1 : optionIndex - 1);
    updateOption();
  } else if (event.key === 'Escape' && open) {
    event.preventDefault();
    closeSuggestions();
  } else if (event.key === 'Enter' && open && optionIndex >= 0) {
    event.preventDefault();
    selectDish(optionIndex);
  }
});
document.addEventListener('focusout', event => {
  if (event.target.id === 'dish-search') closeSuggestions();
});
document.addEventListener('mousedown', event => {
  if (event.target.closest('[data-option]')) event.preventDefault();
});
document.addEventListener('submit', event => {
  if (event.target.id !== 'guess-form' || !active) return;
  event.preventDefault();
  if (!selectedDish) {
    guessMessage('Select a dish from the suggestions before guessing.', true);
    const input = document.querySelector('#dish-search');
    input.focus();
    if (input.value.trim()) showSuggestions(input.value);
    return;
  }
  updateState((puzzle, state) => submitGuess(puzzle, state, selectedDish), 'guess');
});
main.addEventListener('toggle', event => {
  const guess = event.target.dataset?.guess;
  if (!guess || !event.target.isConnected) return;
  if (event.target.open) expandedIds.add(guess);
  else expandedIds.delete(guess);
}, true);
document.addEventListener('change', async event => {
  if (event.target.id !== 'import-file' || !event.target.files.length) return;
  const file = event.target.files[0];
  let imported = false;
  try {
    if (file.size <= 5_000_000) imported = importProgress(storage, await file.text());
  } catch {
    // Report invalid or unreadable files through the same import feedback.
  }
  if (routeFromHash().page !== 'stats') return;
  main.innerHTML = renderStats(loadStatistics(storage), limitedStorage);
  const message = imported ? 'Progress imported.' : 'Choose a valid Ladle progress export under 5 MB.';
  document.querySelector('#stats-message').textContent = message;
  document.querySelector('[data-action="import"]').focus();
  announce(message);
});
document.addEventListener('click', event => {
  if (event.target.closest('.skip-link')) {
    event.preventDefault();
    main.focus();
    return;
  }
  const option = event.target.closest('[data-option]');
  if (option) {
    selectDish(Number(option.dataset.option));
    document.querySelector('#dish-search').focus();
    return;
  }
  const block = event.target.closest('[data-block]');
  if (block && active) {
    const target = viewGame(active.puzzle, active.state).blocks.find(item => item.id === block.dataset.block);
    if (!target) return;
    if (selectedBlock !== target.id) {
      main.querySelector('[data-block][aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
      selectedBlock = target.id;
      block.setAttribute('aria-pressed', 'true');
      main.querySelector('#tile-inspector').innerHTML = renderTileDetails(target, {highlight: true});
    }
    announce(blockLabel(target));
    return;
  }
  const clue = event.target.closest('[data-clue]');
  if (clue) {
    updateState((puzzle, state) => chooseClue(puzzle, state, clue.dataset.clue), 'clue');
    return;
  }
  const action = event.target.closest('[data-action]')?.dataset.action;
  switch (action) {
    case 'key': showKey(); break;
    case 'menu': openDialog('Ladle menu', '<div class="dialog-actions"><a class="button secondary" href="#today">Today’s Ladle</a><a class="button secondary" href="#archive">Archive</a><a class="button secondary" href="#solved">Solved dishes</a></div>'); break;
    case 'close': dialog.close(); break;
    case 'spoonful':
      openDialog('Take a Spoonful?', '<p>Reveal one extra clue for 90 points. You’ll keep all your remaining guesses.</p><div class="dialog-actions"><button type="button" class="button" data-action="confirm-spoonful">Take a Spoonful</button><button type="button" class="button secondary" data-action="close">Keep guessing</button></div>');
      break;
    case 'confirm-spoonful':
      dialog.close();
      updateState(takeSpoonful, 'spoonful');
      break;
    case 'share': openShare(); break;
    case 'copy': copyShare(); break;
    case 'native-share': nativeShare(); break;
    case 'export': exportBackup(); break;
    case 'import': document.querySelector('#import-file').click(); break;
    case 'retry': navigate({focus: true}); break;
    case 'new-day':
      holdDate(null);
      active = null;
      navigate({focus: true});
      break;
    default:
      if (dialog.open && event.target.closest('a[href^="#"]')) dialog.close();
      if (!event.target.closest('.search-field, #guess-form')) closeSuggestions();
  }
});
window.addEventListener('hashchange', () => navigate({focus: true}));
window.addEventListener('storage', event => {
  if (!active || (event.key && !event.key.startsWith('ladle.'))) return;
  const next = restoreState(storage, active.puzzle, active.options);
  if (JSON.stringify(next) !== JSON.stringify(active.state)) {
    active.state = next;
    refreshGame();
  }
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshDailyClock();
});

await navigate();
tick();
