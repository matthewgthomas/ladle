import {access, cp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {parseArgs} from 'node:util';
import {nextReset, openingPuzzle, scheduleForLaunch, utcDate} from '../src/core/date.js';
import {isLocalDishImage} from '../src/html.js';

const {values: options} = parseArgs({
  options: {
    release: {type: 'boolean', default: false},
    data: {type: 'string'},
  },
});
const preview = 'data/work/preview';
const previewExists = !options.release && await access(join(preview, 'schedule.json')).then(() => true, () => false);
const directory = options.data ?? (previewExists ? preview : 'public/data');
let manifest;
try {
  manifest = JSON.parse(await readFile(join(directory, 'schedule.json'), 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  throw new Error(options.release ? 'Create an approved release snapshot in public/data first.'
    : 'Generate a preview snapshot with python3 scripts/ingest.py and node scripts/export-game.mjs first.');
}
if (!['preview', 'release'].includes(manifest.mode)) throw new Error('Unknown data snapshot mode.');
const validation = spawnSync(process.execPath, ['scripts/export-game.mjs', '--validate-snapshot',
  '--mode', options.release ? 'release' : manifest.mode, '--output', directory], {stdio: 'inherit'});
if (validation.status !== 0) process.exit(validation.status ?? 1);

if (options.release && !options.data) {
  const {launch_date} = JSON.parse(await readFile('data/editorial/schedule.json', 'utf8'));
  manifest = scheduleForLaunch(manifest, launch_date);
}
const through = utcDate(nextReset());
const opening = openingPuzzle(manifest);
const included = entry => !options.release || entry.date <= through || (opening && entry.number === opening.number);
const entries = manifest.entries.filter(included);
const retained = (manifest.retained_versions ?? []).filter(included);
const puzzleFiles = [...new Set([...entries, ...retained, ...(manifest.practice ? [manifest.practice] : [])].map(entry => entry.file))];

await rm('dist', {recursive: true, force: true});
await mkdir('dist/data/puzzles', {recursive: true});
await Promise.all([
  cp('index.html', 'dist/index.html'),
  cp('src', 'dist/src', {recursive: true}),
  cp('public/favicon.svg', 'dist/favicon.svg'),
  cp('public/fonts', 'dist/fonts', {recursive: true}),
  cp(join(directory, 'catalogue.json'), 'dist/data/catalogue.json'),
  writeFile('dist/data/schedule.json', JSON.stringify({...manifest, entries, retained_versions: retained}) + '\n'),
  writeFile('dist/.nojekyll', ''),
]);

// Copy only assets belonging to deployed puzzles.
const images = new Set();
for (const file of puzzleFiles) {
  const source = join(directory, file);
  await cp(source, join('dist/data', file));
  const puzzle = JSON.parse(await readFile(source, 'utf8'));
  const image = puzzle.dish?.image?.src;
  if (isLocalDishImage(image)) images.add(image);
}
for (const image of images) await cp(join('public', image), join('dist', image));
console.log(`Built Ladle (${manifest.mode}) in dist/.`);
