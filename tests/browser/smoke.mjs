import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile} from 'node:fs/promises';
import {after, before, test} from 'node:test';
import {chromium, firefox, webkit} from 'playwright';
import {createStaticServer} from '../../scripts/serve.mjs';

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

  const block = page.getByRole('button', {name: /^Hidden ingredient/}).first();
  await block.focus();
  await block.press('Space');
  assert.equal(await block.getAttribute('aria-pressed'), 'true');
  await page.getByRole('button', {name: 'Colour key'}).click();
  await page.getByRole('dialog', {name: 'Ingredient colour key'}).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name: 'Guess', exact: true}).click();
  await page.getByText('6 of 6 guesses left').waitFor();
  assert.equal(await search.evaluate(input => input === document.activeElement), true);

  await guess(page, wrongDishes[0], 'keyboard');
  await page.getByText('5 of 6 guesses left').waitFor();
  await page.getByText('Ingredient revealed', {exact: true}).waitFor();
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
  await page.addStyleTag({content: ':root { font-size: 125%; }'});
  assert.equal(await page.evaluate(fits), true);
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

test('UTC rollover lets an active puzzle finish and keeps future dates out of the archive', {skip: !nextEntry}, async () => {
  const page = await gamePage();
  await guess(page, wrongDishes[0]);
  await page.clock.setFixedTime(new Date(nextEntry.date + 'T00:01:00Z'));
  await page.reload();
  await page.getByText('A new daily puzzle is available.', {exact: false}).waitFor();
  await page.getByText('5 of 6 guesses left').waitFor();
  await page.getByRole('button', {name: 'Open today’s puzzle'}).click();
  await page.getByText('6 of 6 guesses left').waitFor();
  await page.goto(url + '#archive');
  await page.getByRole('heading', {name: 'Archive'}).waitFor();
  assert.equal(await page.locator('.archive-entry').count(), 1);
  await page.locator('.archive-entry').click();
  await page.getByText('6 of 6 guesses left').waitFor();
  await guess(page, puzzle.dish);
  await page.getByRole('link', {name: 'View your solved dishes', exact: true}).click();
  await page.getByRole('heading', {name: 'Solved dishes', exact: true}).waitFor();
  await page.getByRole('heading', {name: puzzle.dish.name, exact: true}).waitFor();
  await page.close();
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
