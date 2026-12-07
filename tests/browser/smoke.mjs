import assert from 'node:assert/strict';
import {once} from 'node:events';
import {cp, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {chromium, firefox, webkit} from 'playwright';
import {createStaticServer} from '../../scripts/serve.mjs';
import {freshState, submitGuess} from '../../src/core/index.js';

const engine = process.env.LADLE_BROWSER ?? 'chromium';
const browserType = {chromium, firefox, webkit}[engine];
const launchOptions = process.env.LADLE_BROWSER_PATH ? {executablePath: process.env.LADLE_BROWSER_PATH} : {};
const server = createStaticServer({base: '/ladle/'});
const manifest = JSON.parse(await readFile('dist/data/schedule.json', 'utf8'));
const catalogue = JSON.parse(await readFile('dist/data/catalogue.json', 'utf8')).dishes;
const [entry, nextEntry] = manifest.entries;
assert(entry, 'Browser smoke tests require at least one scheduled puzzle.');
const puzzle = JSON.parse(await readFile('dist/data/' + entry.file, 'utf8'));
const searchable = puzzle.catalogue ?? catalogue;
const errors = [];
const wrongDishes = searchable.filter(dish => ![puzzle.dish_id, ...(puzzle.accepted_dish_ids ?? [])].includes(dish.id));
let browser;
let url;

before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  url = `http://127.0.0.1:${server.address().port}/ladle/`;
  browser = await browserType.launch(launchOptions);
});
after(async () => {
  await browser?.close();
  server.close();
});

async function gamePage(options, imageRequests = []) {
  const page = await browser.newPage(options);
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (new URL(request.url()).pathname.includes('/images/')) imageRequests.push(request.url());
  });
  await page.clock.setFixedTime(new Date(entry.date + 'T12:00:00Z'));
  await page.goto(url);
  await page.getByRole('heading', {name: 'Ingredient fingerprint'}).waitFor();
  return page;
}

async function verifyRevealImage(page) {
  if (!puzzle.dish.image?.src?.startsWith('images/')) return;
  const image = page.getByRole('img', {name: puzzle.dish.image.alt});
  await image.scrollIntoViewIfNeeded();
  assert.ok(await image.evaluate(async element => {
    await element.decode();
    return element.naturalWidth > 0;
  }));
  assert.equal(await image.getAttribute('src'), './' + puzzle.dish.image.src);
}

async function guess(page, dish, method = 'pointer') {
  const search = page.getByRole('combobox', {name: 'Search for a dish'});
  await search.fill(dish.name);
  const option = page.getByRole('option', {name: dish.name, exact: true});
  await option.waitFor();
  if (method === 'keyboard') {
    await search.press('ArrowDown');
    assert.equal(await option.getAttribute('aria-selected'), 'true');
    await search.press('Enter');
    await search.press('Enter');
  } else if (method === 'touch') {
    await option.tap();
    await page.getByText(dish.name + ' selected. Make your guess when you’re ready.', {exact: true}).waitFor({timeout: 3000});
    await page.getByRole('button', {name: 'Guess', exact: true}).tap();
  } else {
    await option.click();
    await page.getByRole('button', {name: 'Guess', exact: true}).click();
  }
}

test('keyboard and pointer play, clue choices, saved progress, spoiler-free share, statistics and solved dishes', async () => {
  const imageRequests = [];
  const page = await gamePage({viewport: {width: 1440, height: 960}}, imageRequests);
  const search = page.getByRole('combobox', {name: 'Search for a dish'});
  const solvedDishesLink = page.getByRole('link', {name: 'View your solved dishes', exact: true});
  assert.equal(await page.getByText(puzzle.dish.name, {exact: true}).count(), 0);
  assert.equal(await solvedDishesLink.count(), 0);
  assert.equal(await page.locator('img[src*="/images/"]').count(), 0);
  const heading = page.getByRole('heading', {level: 1});
  const headingFont = await heading.evaluate(async element => {
    await document.fonts.ready;
    return {
      family: getComputedStyle(element).fontFamily.split(',')[0],
      loaded: [...document.fonts].some(font => font.family === 'Fraunces' && font.status === 'loaded'),
    };
  });
  assert.deepEqual(headingFont, {family: 'Fraunces', loaded: true});

  const [fingerprint, clues, guessPanel] = await Promise.all(
    ['Ingredient fingerprint', 'Clues', 'Take a guess'].map(name => page.getByRole('region', {name, exact: true}).boundingBox()),
  );
  assert.ok(fingerprint.y + fingerprint.height <= clues.y);
  assert.ok(clues.y + clues.height <= guessPanel.y);
  assert.equal(fingerprint.x, clues.x);
  assert.equal(clues.x, guessPanel.x);
  assert.equal(fingerprint.x * 2 + fingerprint.width, await page.evaluate(() => document.documentElement.clientWidth));

  if (process.env.LADLE_SCREENSHOTS) {
    await mkdir(process.env.LADLE_SCREENSHOTS, {recursive: true});
    await page.screenshot({path: process.env.LADLE_SCREENSHOTS + '/desktop.png', fullPage: true});
  }

  const map = page.getByRole('group', {name: 'Ingredient proportions'});
  const inspector = page.locator('#tile-inspector');
  const note = page.locator('.fingerprint-caption');
  await inspector.getByText('Select a block to see its details.', {exact: true}).waitFor();
  assert.equal(await note.textContent(), puzzle.fingerprint_note ?? 'By ingredient weight');
  const mapBefore = await map.boundingBox();
  const detailsBefore = await inspector.boundingBox();
  assert.ok(detailsBefore.y + detailsBefore.height <= mapBefore.y);

  const firstBlock = map.getByRole('button', {name: /^(?!Hidden ingredient)/}).first();
  await firstBlock.click();
  assert.equal(await firstBlock.getAttribute('aria-pressed'), 'true');

  const [firstClue] = submitGuess(puzzle, freshState(puzzle), wrongDishes[0]).state.unlocked;
  const block = map.locator(`[data-block=${JSON.stringify(firstClue.ingredient_id)}]`);
  await block.focus();
  await block.press('Space');
  assert.equal(await block.getAttribute('aria-pressed'), 'true');
  assert.equal(await firstBlock.getAttribute('aria-pressed'), 'false');
  assert.equal(await block.evaluate(button => document.activeElement === button), true);
  const hiddenLabel = await block.getAttribute('aria-label');
  const [, percentage, family] = /^Hidden ingredient, (<?\d+%) \((.+)\)$/.exec(hiddenLabel);
  assert.equal(await inspector.locator('strong').textContent(), 'Hidden ingredient');
  await inspector.getByText(family, {exact: true}).waitFor();
  await inspector.getByText(percentage, {exact: true}).waitFor();
  assert.equal(await page.locator('#announcement').textContent(), hiddenLabel);
  assert.deepEqual(await map.boundingBox(), mapBefore);
  assert.equal(await note.isVisible(), true);
  if (process.env.LADLE_SCREENSHOTS) {
    await page.locator('.fingerprint figure').screenshot({path: process.env.LADLE_SCREENSHOTS + '/desktop-tile.png'});
  }

  await page.getByRole('button', {name: 'Colour key'}).click();
  await page.getByRole('dialog', {name: 'Ingredient colour key'}).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name: 'Guess', exact: true}).click();
  await page.getByText('6 of 6 guesses left').waitFor();
  assert.equal(await search.evaluate(input => input === document.activeElement), true);

  await guess(page, wrongDishes[0], 'keyboard');
  await page.getByText('5 of 6 guesses left').waitFor();
  await page.getByText('Ingredient revealed', {exact: true}).waitFor();
  assert.equal(await inspector.locator('strong').textContent(), firstClue.text);
  assert.equal(await block.getAttribute('aria-pressed'), 'true');
  await search.fill(wrongDishes[0].name);
  assert.equal(await page.getByRole('option', {name: wrongDishes[0].name, exact: true}).count(), 0);
  await guess(page, wrongDishes[1]);
  await page.getByText('4 of 6 guesses left').waitFor();
  await page.getByRole('heading', {name: 'Choose a free clue'}).waitFor();
  assert.equal(await search.isDisabled(), true);
  await page.reload();
  await page.getByRole('heading', {name: 'Choose a free clue'}).waitFor();
  await page.locator('#clue-choice button:enabled').first().click();
  await page.getByRole('button', {name: 'Take a Spoonful'}).click();
  await page.getByText('Reveal one extra clue for 90 points.', {exact: false}).waitFor();
  await page.getByRole('dialog').getByRole('button', {name: 'Take a Spoonful'}).click();
  await page.getByText('1 of 2 left', {exact: false}).waitFor();

  assert.deepEqual(imageRequests, []);
  await guess(page, {name: puzzle.dish.name});
  await page.getByRole('heading', {name: puzzle.dish.name, exact: true}).waitFor();
  await page.getByText('3 of 6 guesses', {exact: true}).waitFor();
  await page.getByText('630 points', {exact: true}).waitFor();
  await page.getByText('This fingerprint shows Ladle’s estimated ingredient proportions for one version of the dish.').waitFor();
  await verifyRevealImage(page);
  const sourceLabel = puzzle.dish.source_name ? 'See recipe on ' + puzzle.dish.source_name : 'View reference recipe';
  if (puzzle.dish.source_url) {
    assert.equal(await page.getByRole('link', {name: sourceLabel}).getAttribute('href'), puzzle.dish.source_url);
  }
  if (process.env.LADLE_SCREENSHOTS) {
    await page.screenshot({path: process.env.LADLE_SCREENSHOTS + '/reveal.png', fullPage: true});
  }
  await page.getByRole('button', {name: 'Share result'}).click();
  const share = await page.getByRole('textbox', {name: 'Spoiler-free result'}).inputValue();
  assert.match(share, /Solved in 3\/6/);
  assert.ok(![puzzle.dish.name, wrongDishes[0].name, wrongDishes[1].name].some(name => share.includes(name)));
  await page.keyboard.press('Escape');

  await block.click();
  assert.equal(await block.getAttribute('aria-pressed'), 'true');
  await solvedDishesLink.click();
  await page.getByRole('heading', {name: 'Solved dishes', exact: true}).waitFor();
  await page.getByRole('heading', {name: puzzle.dish.name, exact: true}).waitFor();
  assert.equal(new URL(page.url()).hash, '#solved');
  if (puzzle.dish.source_url) {
    const collectionLabel = puzzle.dish.source_name ? sourceLabel : 'Reference recipe';
    assert.equal(await page.getByRole('link', {name: collectionLabel}).getAttribute('href'), puzzle.dish.source_url);
  }

  await page.getByRole('link', {name: 'Statistics', exact: true}).click();
  await page.getByRole('heading', {name: 'Statistics'}).waitFor();
  assert.equal(await page.getByText('1', {exact: true}).count() > 1, true);
  await page.getByRole('link', {name: 'Solved dishes', exact: true}).click();
  await page.getByRole('heading', {name: puzzle.dish.name, exact: true}).waitFor();

  await page.goto(url + '#today');
  await page.getByRole('heading', {name: puzzle.dish.name, exact: true}).waitFor();
  await solvedDishesLink.waitFor();
  await inspector.getByText('Select a block to see its details.', {exact: true}).waitFor();
  assert.equal(await map.getByRole('button', {pressed: true}).count(), 0);
  await page.goto(url + '#passport');
  await page.getByRole('heading', {name: 'Solved dishes', exact: true}).waitFor();
  await page.getByRole('heading', {name: puzzle.dish.name, exact: true}).waitFor();
  assert.equal(errors.length, 0, errors.join('\n'));
  await page.close();
});

test('narrow touch layout, reduced motion and unavailable storage', async () => {
  const page = await browser.newPage({
    viewport: {width: 390, height: 844},
    hasTouch: true,
    reducedMotion: 'reduce',
    ...(engine !== 'firefox' && {isMobile: true}),
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {get() {throw new DOMException('Storage unavailable', 'SecurityError');}});
  });
  await page.clock.setFixedTime(new Date(entry.date + 'T12:00:00Z'));
  await page.goto(url);
  await page.getByRole('heading', {name: 'Ingredient fingerprint'}).waitFor();
  const fits = () => document.documentElement.scrollWidth <= window.innerWidth;
  assert.equal(await page.evaluate(fits), true);
  if (process.env.LADLE_SCREENSHOTS) {
    await page.screenshot({path: process.env.LADLE_SCREENSHOTS + '/mobile.png', fullPage: true});
  }
  await page.getByRole('button', {name: 'Menu', exact: true}).click();
  await page.getByRole('dialog').getByRole('link', {name: 'Solved dishes', exact: true}).click();
  await page.getByRole('heading', {name: 'Solved dishes', exact: true}).waitFor();
  await page.getByRole('link', {name: 'Play today’s Ladle', exact: true}).click();
  await page.getByRole('heading', {name: 'Ingredient fingerprint'}).waitFor();
  await page.evaluate(async () => { await document.fonts.ready; });
  const map = page.getByRole('group', {name: 'Ingredient proportions'});
  const measureMap = () => map.evaluate(element => {
    const {width, height, top} = element.getBoundingClientRect();
    return {width, height, insetTop: top - element.parentElement.getBoundingClientRect().top};
  });
  const mapBefore = await measureMap();
  const block = map.getByRole('button', {name: /^Hidden ingredient/}).first();
  await block.tap();
  assert.equal(await block.getAttribute('aria-pressed'), 'true');
  const inspector = page.locator('#tile-inspector');
  await inspector.getByText('Hidden ingredient', {exact: true}).waitFor();
  assert.deepEqual(await measureMap(), mapBefore);

  await page.addStyleTag({content: ':root { font-size: 125%; }'});
  const nextBlock = map.getByRole('button', {pressed: false}).first();
  await nextBlock.tap();
  assert.equal(await block.getAttribute('aria-pressed'), 'false');
  assert.equal(await inspector.locator('.tile-details').evaluate(details => getComputedStyle(details).animationName), 'none');
  assert.equal(await page.evaluate(fits), true);
  if (process.env.LADLE_SCREENSHOTS) {
    await page.locator('.fingerprint figure').screenshot({path: process.env.LADLE_SCREENSHOTS + '/mobile-tile.png'});
  }
  await guess(page, wrongDishes[0], 'touch');
  await page.getByText('5 of 6 guesses left').waitFor();
  await page.getByText('Progress can only be saved while this page is open.').waitFor();
  await page.close();
});

test('a failed data request is recoverable under a Pages subpath', async () => {
  const page = await browser.newPage();
  await page.clock.setFixedTime(new Date(entry.date + 'T12:00:00Z'));
  await page.route('**/catalogue.json', route => route.abort(), {times: 1});
  await page.goto(url);
  await page.getByRole('heading', {name: 'Couldn’t load Ladle'}).waitFor();
  await page.getByRole('button', {name: 'Try again'}).click();
  await page.getByRole('heading', {name: 'Ingredient fingerprint'}).waitFor();
  await page.close();
});

test('six misses reveal the dish, the same educational content and a zero score', async () => {
  const imageRequests = [];
  const page = await gamePage(undefined, imageRequests);
  for (const [index, dish] of wrongDishes.slice(0, 6).entries()) {
    assert.deepEqual(imageRequests, []);
    await guess(page, dish);
    if (index === 1 || index === 3) await page.locator('#clue-choice button:enabled').first().click();
    if (index === 4) await page.getByText(puzzle.final_clue.text, {exact: true}).waitFor();
  }
  await page.getByText('Here’s what was cooking', {exact: true}).waitFor();
  await page.getByRole('heading', {name: puzzle.dish.name, exact: true}).waitFor();
  await verifyRevealImage(page);
  await page.getByText('0 points', {exact: true}).waitFor();
  assert.equal(await page.getByRole('link', {name: 'View your solved dishes', exact: true}).count(), 0);
  assert.equal(await page.getByRole('button', {name: /^Hidden ingredient/}).count(), 0);
  assert.equal(await page.getByRole('combobox').count(), 0);
  await page.close();
});

async function pauseBeforeMidnight(page) {
  await page.clock.install({time: new Date(entry.date + 'T23:59:00Z')});
  await page.clock.pauseAt(new Date(entry.date + 'T23:59:59Z'));
}

function dailyIssue(page, day) {
  return page.locator(`.issue-date[datetime="${day}"]`);
}

test('puzzle #1 keeps its early progress when launch is postponed and at midnight', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const launch = Date.parse(entry.date);
  const beforeLaunch = new Date(launch - 1000);
  let liveSchedule = {...manifest, mode: 'release'};
  await page.route('**/data/schedule.json', route => route.fulfill({json: liveSchedule}));
  await page.clock.install({time: new Date(launch - 60_000)});
  await page.clock.pauseAt(beforeLaunch);
  await page.goto(url);
  await dailyIssue(page, entry.date).waitFor();
  await guess(page, wrongDishes[0]);
  await page.getByText('5 of 6 guesses left').waitFor();

  const postponed = new Date(launch + 86_400_000);
  const postponedDay = postponed.toISOString().slice(0, 10);
  liveSchedule = {...liveSchedule, entries: [{...entry, date: postponedDay}]};
  await page.reload();
  await dailyIssue(page, postponedDay).waitFor();
  await page.getByText('5 of 6 guesses left').waitFor();

  await page.clock.setSystemTime(postponed);
  await page.reload();
  await dailyIssue(page, postponedDay).waitFor();
  await page.getByText('5 of 6 guesses left').waitFor();
  assert.equal(await page.getByRole('button', {name: 'Open today’s puzzle'}).count(), 0);
});

test('a staged puzzle goes live at midnight UTC for fresh visits and idle tabs', {skip: !nextEntry}, async () => {
  const page = await browser.newPage({timezoneId: 'America/Los_Angeles'});
  await pauseBeforeMidnight(page);
  await page.goto(url + '#archive/' + nextEntry.date);
  await page.getByRole('heading', {name: 'Nothing on the stove today'}).waitFor();
  await page.goto(url + '#today');
  await dailyIssue(page, entry.date).waitFor();
  assert.equal(await dailyIssue(page, nextEntry.date).count(), 0);

  await page.clock.runFor(1000);
  await dailyIssue(page, nextEntry.date).waitFor();
  assert.equal(await dailyIssue(page, entry.date).count(), 0);
  await page.getByText('6 of 6 guesses left').waitFor();

  const fresh = await browser.newPage({timezoneId: 'America/Los_Angeles'});
  await fresh.clock.setFixedTime(new Date(nextEntry.date + 'T00:00:00Z'));
  await fresh.goto(url);
  await dailyIssue(fresh, nextEntry.date).waitFor();
  await fresh.getByText('6 of 6 guesses left').waitFor();
  await fresh.close();
  await page.close();
});

test('an open tab picks up a late release and lets an active puzzle finish', {skip: !nextEntry, timeout: 15_000}, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'ladle-rollover-'));
  const puzzlePath = join(directory, 'data', nextEntry.file);
  const schedulePath = join(directory, 'data/schedule.json');
  const releaseManifest = {...manifest, mode: 'release', entries: [entry, nextEntry]};
  const olderManifest = {...releaseManifest, entries: [entry]};
  await cp('dist', directory, {recursive: true});
  const nextPuzzle = await readFile(puzzlePath);
  await Promise.all([writeFile(schedulePath, JSON.stringify(olderManifest)), rm(puzzlePath)]);
  const releaseServer = createStaticServer({directory, base: '/ladle/'});
  t.after(async () => {
    releaseServer.close();
    await rm(directory, {recursive: true, force: true});
  });
  releaseServer.listen(0, '127.0.0.1');
  await once(releaseServer, 'listening');
  const releaseUrl = `http://127.0.0.1:${releaseServer.address().port}/ladle/`;

  const page = await browser.newPage();
  t.after(() => page.close());
  await pauseBeforeMidnight(page);
  await page.goto(releaseUrl);
  await guess(page, wrongDishes[0]);
  const search = page.getByRole('combobox', {name: 'Search for a dish'});
  await search.fill('some typed text');
  const recheck = page.waitForResponse(response => response.url().endsWith('/data/schedule.json'), {timeout: 5000});
  await page.clock.runFor(1000);
  await (await recheck).finished();
  await dailyIssue(page, entry.date).waitFor();
  const openToday = page.getByRole('button', {name: 'Open today’s puzzle'});
  assert.equal(await openToday.count(), 0);

  const fresh = await browser.newPage();
  t.after(() => fresh.close());
  await pauseBeforeMidnight(fresh);
  await fresh.clock.runFor(1000);
  await fresh.goto(releaseUrl);
  await fresh.getByRole('heading', {name: 'Nothing on the stove today'}).waitFor();

  await writeFile(schedulePath, JSON.stringify(releaseManifest));
  const missing = page.waitForResponse(response => response.url().endsWith('/data/' + nextEntry.file), {timeout: 5000});
  await page.clock.runFor(15_000);
  const response = await missing;
  assert.equal(response.status(), 404);
  await response.finished();
  assert.equal(await openToday.count(), 0);

  await writeFile(puzzlePath, nextPuzzle);
  await page.clock.runFor(15_000);
  await openToday.waitFor();
  await fresh.clock.runFor(15_000);
  await dailyIssue(fresh, nextEntry.date).waitFor();
  assert.equal(await search.inputValue(), 'some typed text');
  assert.ok(await search.evaluate(input => input === document.activeElement));
  await page.getByText('5 of 6 guesses left').waitFor();
  await guess(page, puzzle.dish);
  await page.getByRole('heading', {name: puzzle.dish.name, exact: true}).waitFor();
  await openToday.click();
  await dailyIssue(page, nextEntry.date).waitFor();
  await page.getByText('6 of 6 guesses left').waitFor();
  await page.goto(releaseUrl + '#archive');
  await page.getByRole('heading', {name: 'Archive'}).waitFor();
  assert.equal(await page.locator('.archive-entry').count(), 1);
  await page.locator('.archive-entry').click();
  await page.getByText('6 of 6 guesses left').waitFor();
  await guess(page, puzzle.dish);
  await page.getByRole('link', {name: 'View your solved dishes', exact: true}).click();
  await page.getByRole('heading', {name: 'Solved dishes', exact: true}).waitFor();
  await page.getByRole('heading', {name: puzzle.dish.name, exact: true}).waitFor();
});

test('the practice reveal links back to the daily puzzle', {skip: !manifest.practice}, async () => {
  const practice = JSON.parse(await readFile('dist/data/' + manifest.practice.file, 'utf8'));
  const page = await browser.newPage();
  await page.goto(url + '#practice');
  await guess(page, practice.dish);
  await page.getByRole('heading', {name: practice.dish.name, exact: true}).waitFor();
  await page.getByRole('link', {name: 'Play today’s Ladle', exact: true}).waitFor();
  assert.equal(await page.getByRole('link', {name: 'View your solved dishes', exact: true}).count(), 0);
  await page.close();
});
