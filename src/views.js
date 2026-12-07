import {MAX_GUESSES, MAX_SPOONFULS, SPOONFUL_COST} from './core/index.js';
import {blockLabel, renderTreemap} from './fingerprint.js';
import {dateLabel, escapeHtml as e, externalUrl, isLocalDishImage, issueLabel, percent} from './html.js';
import {icon} from './icons.js';

const routes = [
  ['today', 'Today’s Ladle'],
  ['archive', 'Archive'],
  ['passport', 'Culinary Passport'],
];

export function renderHeader(route) {
  return `<div class="header-inner wrap">
    <a href="#today" class="brand" aria-label="Ladle home"><img src="./favicon.svg" alt="" width="34" height="34"><span class="wordmark">Ladle</span></a>
    <nav class="nav" aria-label="Main navigation">
      <div class="nav-main">${routes.map(([path, name]) => `<a class="nav-link" href="#${path}"${route === path ? ' aria-current="page"' : ''}>${name}</a>`).join('')}</div>
      <div class="nav-tools">
        <a href="#stats" class="icon-button" aria-label="Statistics" title="Statistics">${icon('stats')}</a>
        <a href="#help" class="icon-button" aria-label="How to play" title="How to play">${icon('help')}</a>
        <button type="button" class="icon-button menu-toggle" aria-label="Menu" data-action="menu">${icon('menu')}</button>
      </div>
    </nav>
  </div>`;
}

export function renderFooter(showCountdown, preview = false) {
  return `<div class="footer-inner wrap">
    <div class="footer-copy"><span>A daily dollop of deduction.</span>${preview ? '<a href="#about">Playtest edition</a>' : ''}</div>
    <div class="footer-links">
      ${showCountdown ? `<span class="countdown" id="countdown">${icon('clock')} Next Ladle at local reset time</span>` : ''}
      <a href="#about">About</a>
    </div>
  </div>`;
}

function renderClues(puzzle, game) {
  const starter = (puzzle.starting_characteristics ?? []).map(label => `<li>${e(label)}</li>`).join('');
  const clues = game.clues.map(clue =>
    `<li>${clue.ingredient_id ? '<strong>Ingredient revealed</strong><br>' : ''}${e(clue.text)}</li>`).join('');
  const choice = game.pendingChoices ? `<div class="clue-choice" id="clue-choice" tabindex="-1">
    <h3>Choose a free clue</h3><div class="choice-buttons">${game.categories.map(category =>
      `<button type="button" data-clue="${e(category.id)}" ${category.available ? '' : 'disabled'}>${e(category.label)}</button>`).join('')}</div>
  </div>` : '';
  const upcoming = game.complete ? '' : game.guesses.length === 0 ? 'Your first guess will reveal an ingredient.'
    : game.guesses.length === 1 ? 'You can choose the type of clue to receive next.' : '';
  return `<section class="clue-board" aria-labelledby="clue-title">
    <h2 id="clue-title">Clues</h2>
    <ul class="characteristics" aria-label="Starting clues">${starter}</ul>
    ${clues ? `<ul class="clues" aria-label="Unlocked clues">${clues}</ul>` : ''}
    ${upcoming ? `<p class="upcoming">${upcoming}</p>` : ''}
    ${choice}
  </section>`;
}

function renderGuesser(game) {
  const disabled = Boolean(game.pendingChoices);
  return `<section class="guess-panel" aria-labelledby="guess-title">
    <div class="guess-head"><h2 id="guess-title">Take a guess</h2>
      <span class="attempts">${game.guessesRemaining} of ${MAX_GUESSES} guesses left</span></div>
    <form id="guess-form" class="guess-form" novalidate>
      <div class="search-field">${icon('search')}
        <label for="dish-search" class="sr-only">Search for a dish</label>
        <input id="dish-search" type="text" placeholder="Search for a dish…" role="combobox" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="go" aria-autocomplete="list" aria-expanded="false" aria-controls="suggestions" aria-describedby="guess-message" ${disabled ? 'disabled' : ''}>
        <div id="suggestions" class="suggestions" role="listbox" aria-label="Matching dishes" hidden></div>
      </div>
      <button type="submit" class="button" ${disabled ? 'disabled' : ''}>Guess</button>
    </form>
    <p id="guess-message" class="guess-message">${disabled ? 'Choose a free clue to take your next guess.' : 'Choose a dish from the suggestions.'}</p>
    <div class="spoonful">
      <button type="button" class="text-button" data-action="spoonful" ${game.canUseSpoonful ? '' : 'disabled'}>${icon('spoon')} Take a Spoonful</button>
      <p>${game.spoonfulsRemaining} of 2 left<br>${SPOONFUL_COST} points each</p>
    </div>
  </section>`;
}

function renderHistory(game, expandedIds) {
  if (!game.guesses.length) return '';
  return `<section class="history" aria-labelledby="history-title">
    <div class="section-head"><h2 id="history-title">Your guesses</h2></div>
    <div class="guess-list">${[...game.guesses].reverse().map(guess => {
      const type = guess.correct ? 'correct' : guess.temperature.toLowerCase();
      const score = typeof guess.comparison.overall === 'number' ? ' ' + percent(guess.comparison.overall) : '';
      return `<details class="guess-row" data-guess="${e(guess.id)}" ${expandedIds.has(guess.id) ? 'open' : ''}>
        <summary><strong>${e(guess.name)}${!guess.correct && guess.id === game.bestGuess?.id ? '<small>Closest guess</small>' : ''}</strong>
          <span class="temperature" data-temperature="${e(type)}">${guess.correct ? 'Discovered' : e(guess.temperature + score)}</span>${icon('chevron')}</summary>
        ${guess.correct ? '' : `<dl class="dimensions">${[
          ['Ingredients', 'ingredients'], ['Technique', 'technique'], ['Format', 'format'], ['Flavour', 'flavour'],
        ].map(([label, key]) => `<div><dt>${label}</dt><dd>${typeof guess.comparison[key] === 'number' ? percent(guess.comparison[key]) : 'Unavailable'}</dd></div>`).join('')}</dl>`}
        <p class="comparison-explanation">${e(guess.explanation)}</p>
      </details>`;
    }).join('')}</div>
  </section>`;
}

export function recipeLink(puzzle, fallbackLabel) {
  const {dish} = puzzle;
  const source = externalUrl(puzzle.source_url ?? dish.source_url ?? dish.recipe_url);
  const label = dish.source_name ? 'See recipe on ' + dish.source_name : fallbackLabel;
  return source ? `<a class="text-button" href="${e(source)}" target="_blank" rel="noopener noreferrer">${e(label)} ${icon('external')}</a>` : '';
}

export function renderRevealCopy(puzzle, {success = true, related = []} = {}) {
  const {dish} = puzzle;
  const description = dish.description ?? puzzle.description;
  return `<p class="reveal-caption">${icon(success ? 'spark' : 'spoon')} ${success ? 'Dish discovered!' : 'Here’s what was cooking'}</p>
    <h2 id="reveal-title">${e(dish.name)}</h2>
    ${description ? `<p>${e(description)}</p>` : ''}
    ${revealNotes(puzzle).map(note => `<p>${e(note)}</p>`).join('')}
    ${dish.culinary_associations?.length ? `<p><strong>Culinary associations</strong> ${e(dish.culinary_associations.join(', '))}</p>` : ''}
    ${related.length ? `<p><strong>Also in your Passport</strong> ${e(related.join(', '))}</p>` : ''}`;
}

export function renderRevealImage(puzzle) {
  const {dish} = puzzle;
  const image = dish.image ?? puzzle.image;
  return isLocalDishImage(image?.src)
    ? `<img src="./${e(image.src)}" alt="${e(image.alt)}" loading="lazy" decoding="async">` : '';
}

function renderReveal(puzzle, state, game, fresh, related) {
  const success = game.status === 'solved';
  return `<section id="dish-reveal" class="reveal${fresh ? ' fresh' : ''}" aria-labelledby="reveal-title" tabindex="-1">
    <div>
      ${renderRevealCopy(puzzle, {success, related})}
      <div class="reveal-score"><strong>${success ? state.guesses.length + ' of ' + MAX_GUESSES + ' guesses' : 'All 6 guesses used'}</strong><span>${game.score.toLocaleString('en-GB')} points</span></div>
      <p class="section-note">This fingerprint shows Ladle’s estimated ingredient proportions for one version of the dish.</p>
      <div class="reveal-actions">${state.mode !== 'practice' ? `<button type="button" class="button" data-action="share">${icon('share')} Share result</button>` : '<a href="#today" class="button">Play today’s Ladle</a>'}
        ${recipeLink(puzzle, 'View reference recipe')}
      </div>
    </div>
    ${renderRevealImage(puzzle)}
  </section>`;
}

export function renderGame({puzzle, state, game, entry, selectedBlock, expandedIds, limitedStorage, newerDay, fresh, related}) {
  const practice = state.mode === 'practice';
  const block = game.blocks.find(item => item.id === selectedBlock);
  return `<div class="game-layout">
    <section class="intro">
      <h1>Guess the dish from its ingredients</h1>
      ${practice ? '' : `<div class="issue">
        <span class="issue-number">Puzzle ${issueLabel(entry.number)}</span>
        <time class="issue-date" datetime="${e(entry.date)}">${e(dateLabel(entry.date))}</time>
      </div>`}
    </section>
    ${newerDay ? '<div class="notice"><span>A new daily puzzle is available. You can finish this one first.</span><button type="button" class="text-button" data-action="new-day">Open today’s puzzle</button></div>' : ''}
    ${game.complete ? renderReveal(puzzle, state, game, fresh, related) : ''}
    <section class="fingerprint" aria-labelledby="fingerprint-title">
      <div class="section-head"><h2 id="fingerprint-title">Ingredient fingerprint</h2>
        <button type="button" class="text-button" data-action="key">Colour key</button></div>
      <figure>
        ${renderTreemap(game.blocks, {selected: selectedBlock})}
        <figcaption class="fingerprint-caption">
          <span id="tile-inspector" class="tile-inspector">${block ? e(blockLabel(block)) : 'Select a block for details.'}</span>
          <span>${e(puzzle.fingerprint_note ?? 'By ingredient weight')}</span>
        </figcaption>
      </figure>
    </section>
    ${renderClues(puzzle, game)}
    ${game.complete ? '' : renderGuesser(game)}
    ${renderHistory(game, expandedIds)}
    ${limitedStorage ? '<p class="notice storage-notice">Progress can only be saved while this page is open.</p>' : ''}
  </div>`;
}

export function secondaryPage(title, description, body) {
  return `<article class="secondary-page"><header class="secondary-head"><h1>${e(title)}</h1>
    ${description ? `<p>${e(description)}</p>` : ''}</header>${body}</article>`;
}

export function renderHelp(hasPractice) {
  const example = [
    {name: 'Carrots', family: 'vegetables', proportion: .65, revealed: true},
    {family: 'liquids', proportion: .25},
    {family: 'legumes', proportion: .10},
  ];
  return secondaryPage('How to play',
    `You have ${MAX_GUESSES} guesses to name the mystery dish. Start with the coloured blocks and the clues below them.`,
    `<div class="prose">
      <h2>Read the blocks</h2>
      <p>The coloured blocks make up the <strong>ingredient fingerprint</strong>. Each block stands for an ingredient or a group of ingredients. A bigger block means that ingredient makes up more of the recipe by weight.</p>
      <figure class="help-example">
        ${renderTreemap(example, {interactive: false})}
        <figcaption>In this example, <strong>carrots make up 65%</strong> of the recipe by weight. The blue block is a liquid (25%) and the brown block is a legume (10%). Both names are hidden.</figcaption>
      </figure>
      <p>In the puzzle, select a block to see its percentage and what kind of ingredient it is, even if its name is hidden. Open <strong>Colour key</strong> to see what each colour means.</p>

      <h2>Make a guess</h2>
      <p>Read the starting clues under <strong>Clues</strong>. If the biggest block is carrots and the dish is served hot, you might start by looking for a soup.</p>
      <p>Type a dish name, pick it from the suggestions, then press <strong>Guess</strong>.</p>
      <p>A wrong guess tells you how close you were, from <strong>Freezing</strong> to <strong>Sizzling</strong>. The higher the percentage, the closer the match. Open a guess under <strong>Your guesses</strong> to see how the ingredients, cooking methods, flavours and type of dish compare.</p>

      <h2>Use your clues</h2>
      <ul class="help-clues">
        <li><strong>After your first and third wrong guesses,</strong> Ladle reveals another ingredient.</li>
        <li><strong>After your second and fourth,</strong> choose a free clue before guessing again. Ask about the ingredients, how the dish is cooked, what it tastes like or where and when people eat it.</li>
        <li><strong>After your fifth,</strong> you get one last clue.</li>
      </ul>
      <p>For an extra clue, choose <strong>Take a Spoonful</strong>. It costs ${SPOONFUL_COST} points and uses no guess. You can take up to ${MAX_SPOONFULS} per puzzle.</p>

      <h2>Scores and new puzzles</h2>
      <p>A correct answer earns up to 1,000 points. Each wrong guess costs 140 points. If you miss all ${MAX_GUESSES}, you score zero and Ladle shows you the dish.</p>
      <p>A new puzzle arrives every day at midnight UTC.</p>
      <a class="button" href="${hasPractice ? '#practice' : '#today'}">${hasPractice ? 'Try a practice puzzle' : 'Play today’s Ladle'}</a>

      <p class="help-credit">Ladle was made by <a href="https://matthewgthomas.co.uk/">Matthew Gwynfryn Thomas</a>. <a href="https://github.com/matthewgthomas/ladle">View the source on GitHub</a>.</p>
    </div>`);
}

export function renderArchive(entries, states) {
  return secondaryPage('Archive', 'Play past puzzles. Archive play keeps its own progress.',
    entries.length ? `<ul class="archive-list">${entries.map(entry => {
      const matching = states.filter(state => state.puzzleId === entry.puzzle_id && state.date === entry.date && state.mode === 'archive');
      const saved = matching.find(state => state.puzzleVersion === entry.version) ?? matching.at(-1);
      let status = 'Play';
      if (saved?.status === 'solved') status = 'Discovered';
      else if (saved?.status === 'unsolved') status = 'Finished';
      else if (saved) status = 'Continue';
      return `<li><a class="archive-entry" href="#archive/${encodeURIComponent(entry.date)}">
        <p>Ladle ${issueLabel(entry.number)}</p><time datetime="${e(entry.date)}">${e(dateLabel(entry.date))}</time><span>${status}</span></a></li>`;
    }).join('')}</ul>` : '<p class="prose">Past puzzles will appear here after their daily run.</p>');
}

export function renderPassport(puzzles, loadError) {
  const entries = puzzles.map(puzzle => {
    const {dish} = puzzle;
    return `<li class="passport-entry">
      ${renderTreemap(puzzle.blocks.map(block => ({...block, revealed: true})), {decorative: true})}
      <h2>${e(dish.name)}</h2>
      ${dish.culinary_associations?.length ? `<p><strong>${e(dish.culinary_associations.join(', '))}</strong></p>` : ''}
      ${dish.description ? `<p>${e(dish.description)}</p>` : ''}
      ${revealNotes(puzzle).map(note => `<p>${e(note)}</p>`).join('')}
      ${recipeLink(puzzle, 'Reference recipe')}
    </li>`;
  }).join('');
  return secondaryPage('Culinary Passport', 'Your collection of discovered dishes.',
    `${entries ? `<ul class="passport-list">${entries}</ul>` : `<div class="prose"><p>${loadError ? 'Your discoveries could not be loaded. Try again when you’re connected.' : 'Discover a dish to add the first entry to your Passport.'}</p><a class="button" href="#today">Play today’s Ladle</a></div>`}
    ${entries && loadError ? '<p class="guess-message">Some discoveries could not be loaded.</p>' : ''}`);
}

function revealNotes(puzzle) {
  const explanation = puzzle.editorial_explanation ?? {};
  return [explanation.technique, explanation.context, explanation.fact]
    .filter(note => typeof note === 'string' && note && note !== puzzle.dish.description);
}

export function renderStats(stats, temporary) {
  const metrics = [
    ['Daily puzzles played', stats.dailyPlayed],
    ['Daily puzzles solved', stats.dailySolved],
    ['Solve rate', stats.solvePercentage + '%'],
    ['Current streak', stats.currentStreak],
    ['Longest streak', stats.longestStreak],
    ['Average solve score', stats.averageScore],
    ['Archive puzzles finished', stats.archiveCompleted],
    ['Dishes discovered', stats.totalDiscovered],
  ];
  const max = Math.max(1, ...stats.guessDistribution);
  return secondaryPage('Statistics', temporary ? 'Browser storage is unavailable. Progress lasts while this page is open.' : 'Progress lives in this browser. Export a backup before clearing your browser data.',
    `<dl class="stats-grid">${metrics.map(([label, value]) => `<div><dt>${label}</dt><dd>${value ?? '–'}</dd></div>`).join('')}</dl>
    <table class="distribution"><caption class="sr-only">Guess distribution for solved daily puzzles</caption>
      <thead><tr><th scope="col">Guesses</th><th scope="col" width="55%">Daily solves</th><th scope="col">Count</th></tr></thead>
      <tbody>${stats.guessDistribution.map((count, index) => `<tr><th scope="row">${index + 1}</th><td><span class="bar" style="--amount:${count / max * 100}%" aria-hidden="true"></span></td><td>${count}</td></tr>`).join('')}</tbody>
    </table>
    <div class="stats-actions"><button type="button" class="button secondary" data-action="export">Export progress</button>
      <button type="button" class="button secondary" data-action="import">Import progress</button>
      <input type="file" id="import-file" accept="application/json,.json" hidden></div>
    <p class="guess-message" id="stats-message"></p>`);
}
