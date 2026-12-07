import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, readdir, realpath, rename, rm, stat, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {dirname, extname, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs, promisify} from 'node:util';
import {externalUrl, isLocalDishImage} from '../src/html.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const publicRoot = join(root, 'public');
const imageRoot = join(publicRoot, 'images');
const editorial = join(root, 'data/editorial');
const editor = join(root, 'tools/reveal-editor');
const validate = promisify(execFile);
const copyFields = ['description', 'technique', 'context', 'fact'];
const sourceFields = ['source_url', 'source_name'];
const imageFields = ['image_src', 'image_alt'];
const textFields = [...copyFields, ...sourceFields, ...imageFields];
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.avif': 'image/avif',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
};
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const revisionOf = bytes => createHash('sha256').update(bytes).digest('hex');
const keyOf = ({id, puzzle_id, version}) => `${id ?? puzzle_id}-v${version}`;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function listImages() {
  const entries = await readdir(imageRoot, {recursive: true, withFileTypes: true});
  return entries.filter(entry => entry.isFile())
    .map(entry => relative(publicRoot, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .filter(isLocalDishImage).sort();
}

async function localImagePath(path) {
  if (!isLocalDishImage(path)) return null;
  const file = await realpath(join(publicRoot, path)).catch(error => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  });
  return file?.startsWith(imageRoot + sep) && (await stat(file)).isFile() ? file : null;
}

async function loadEditor(puzzlesPath) {
  const [bytes, roster, schedule, projection, images] = await Promise.all([
    readFile(puzzlesPath), readJson(join(editorial, 'dishes.json')), readJson(join(editorial, 'schedule.json')),
    readJson(join(root, 'data/work/projection.json')).catch(error => {
      if (error.code === 'ENOENT') return {recipes: [], dishes: []};
      throw error;
    }),
    listImages(),
  ]);
  const dishes = new Map(roster.dishes.map(dish => [dish.id, dish]));
  const references = new Map(projection.recipes.map(recipe => [String(recipe.id), recipe]));
  const projectedDishes = new Map(projection.dishes.map(dish => [dish.id, dish]));
  const scheduled = new Map(schedule.entries.map(entry => [keyOf(entry), entry]));
  const practice = schedule.practice && keyOf(schedule.practice);
  const reveals = JSON.parse(bytes).puzzles.map(puzzle => {
    const key = keyOf(puzzle);
    const dish = dishes.get(puzzle.dish_id);
    const projectedDish = projectedDishes.get(puzzle.dish_id);
    const recipe = references.get(puzzle.reference_recipe_id);
    const explanation = puzzle.editorial_explanation ?? {};
    return {
      key, id: puzzle.id, version: puzzle.version, dish_id: puzzle.dish_id,
      entry: scheduled.get(key), practice: key === practice,
      fields: {
        ...Object.fromEntries(copyFields.map(field => [field, explanation[field] ?? ''])),
        ...Object.fromEntries(sourceFields.map(field => [field, explanation[field] ?? puzzle[field] ?? ''])),
        image_src: puzzle.image?.src ?? '', image_alt: puzzle.image?.alt ?? '',
        related_dish_ids: explanation.related_dish_ids ?? [],
      },
      defaults: {
        source_url: recipe?.source_url ?? projectedDish?.source_url ?? dish?.source_url ?? '',
        source_name: recipe?.source_name ?? projectedDish?.source_name ?? dish?.source_name ?? '',
        image: projectedDish?.image ?? dish?.image,
      },
    };
  });
  return {
    revision: revisionOf(bytes), reveals, images,
    dishes: roster.dishes.map(({id, name, aliases, culinary_associations}) => ({id, name, aliases, culinary_associations})),
  };
}

function setOptional(record, field, value) {
  if (value) record[field] = value;
  else delete record[field];
}

async function updateReveal(puzzle, fields) {
  const fail = message => new RequestError(400, `${keyOf(puzzle)}: ${message}`);
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw fail('Invalid reveal fields.');
  const explanation = puzzle.editorial_explanation ??= {};
  for (const [field, raw] of Object.entries(fields)) {
    if (field === 'related_dish_ids') {
      if (!Array.isArray(raw) || raw.some(id => typeof id !== 'string') || new Set(raw).size !== raw.length) {
        throw fail('Choose each related dish once.');
      }
      if (raw.length) explanation.related_dish_ids = raw;
      else delete explanation.related_dish_ids;
      continue;
    }
    if (!textFields.includes(field) || typeof raw !== 'string') throw fail('Invalid reveal field.');
    const value = raw.trim();
    if (field === 'description' && !value) throw fail('Enter a description.');
    if (field === 'source_url' && value && !externalUrl(value)) throw fail('Enter a valid http or https recipe URL.');
    if (copyFields.includes(field)) setOptional(explanation, field, value);
    if (sourceFields.includes(field)) {
      const target = Object.hasOwn(explanation, field) ? explanation : puzzle;
      setOptional(target, field, value);
      if (!value) delete puzzle[field];
    }
  }
  if (imageFields.some(field => Object.hasOwn(fields, field))) {
    const src = (fields.image_src ?? puzzle.image?.src ?? '').trim();
    const alt = (fields.image_alt ?? puzzle.image?.alt ?? '').trim();
    if (!src && !alt) delete puzzle.image;
    else {
      if (!await localImagePath(src)) throw fail('Select an illustration from the local images folder.');
      if (!alt) throw fail('Enter alternative text for the illustration.');
      puzzle.image = {...puzzle.image, src, alt};
    }
  }
}

async function saveEditor(path, {revision, changes} = {}) {
  if (!Array.isArray(changes) || !changes.length) throw new RequestError(400, 'No reveal changes to save.');
  const conflict = () => new RequestError(409, 'The puzzle file changed on disk. Reload the editor before saving again.');
  const bytes = await readFile(path);
  if (revision !== revisionOf(bytes)) throw conflict();
  const data = JSON.parse(bytes);
  const puzzles = new Map(data.puzzles.map(puzzle => [keyOf(puzzle), puzzle]));
  const seen = new Set();
  for (const change of changes) {
    const puzzle = puzzles.get(change?.key);
    if (!puzzle || seen.has(change.key)) throw new RequestError(400, 'Choose an existing reveal only once.');
    seen.add(change.key);
    await updateReveal(puzzle, change.fields);
  }
  const content = JSON.stringify(data, null, 2) + '\n';
  const staging = await mkdtemp(join(dirname(path), '.reveal-editor-'));
  try {
    const candidate = join(staging, 'puzzles.json');
    await writeFile(candidate, content, {mode: (await stat(path)).mode & 0o777});
    try {
      await validate(process.execPath, ['scripts/export-game.mjs', '--validate-editorial', '--puzzles', candidate], {cwd: root});
    } catch (error) {
      if (!error.stderr?.trim()) throw error;
      throw new RequestError(400, error.stderr.trim());
    }
    if (revisionOf(await readFile(path)) !== revision) throw conflict();
    await rename(candidate, path);
    return {revision: revisionOf(content)};
  } finally {
    await rm(staging, {recursive: true, force: true});
  }
}

async function readRequest(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request.iterator({destroyOnReturn: false})) {
    length += chunk.length;
    if (length > 8_000_000) throw new RequestError(413, 'The changes are too large to save.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  throw new RequestError(400, 'Invalid reveal changes.');
}

async function assetPath(path) {
  if (path === '/') return join(editor, 'index.html');
  if (['/editor.css', '/editor.js'].includes(path)) return join(editor, path.slice(1));
  if (/^\/src\/(?:core\/)?[a-z][a-z-]*\.(?:js|css)$/.test(path)) return join(root, path.slice(1));
  if (path === '/favicon.svg' || /^\/fonts\/(?:dm-sans-(?:bold|regular)|fraunces-bold)\.woff2$/.test(path)) {
    return join(publicRoot, path.slice(1));
  }
  return localImagePath(path.slice(1));
}

export function createRevealServer({puzzlesPath = join(editorial, 'puzzles.json')} = {}) {
  let saving = false;
  const server = createServer(async (request, response) => {
    const send = (status, content, type) => {
      response.writeHead(status, {
        'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      }).end(content);
    };
    const json = (status, data) => send(status, JSON.stringify(data), 'application/json; charset=utf-8');
    try {
      const port = server.address().port;
      const host = request.headers.host;
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
        throw new RequestError(403, 'Open the editor using its loopback URL.');
      }
      const path = new URL(request.url, `http://${host}`).pathname;
      if (request.method === 'GET') {
        if (path === '/api/reveals') return json(200, await loadEditor(puzzlesPath));
        const file = await assetPath(path);
        if (file) return send(200, await readFile(file), types[extname(file).toLowerCase()]);
      }
      if (request.method === 'PUT' && path === '/api/reveals') {
        if (request.headers.origin !== `http://${host}` || request.headers['content-type'] !== 'application/json') {
          throw new RequestError(403, 'Save from the local reveal editor.');
        }
        if (saving) throw new RequestError(409, 'Another save is in progress. Try again in a moment.');
        saving = true;
        try {
          return json(200, await saveEditor(puzzlesPath, await readRequest(request)));
        } finally {
          saving = false;
        }
      }
      throw new RequestError(404, 'Page not found.');
    } catch (error) {
      const status = error.status ?? (error.code === 'ENOENT' ? 404 : 500);
      if (status === 500) console.error(error);
      json(status, {error: error.status ? error.message : status === 404 ? 'File not found.' : 'Could not read or write the reveal editor files.'});
    }
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {values: options} = parseArgs({options: {port: {type: 'string', default: '4175'}, puzzles: {type: 'string'}}});
  const server = createRevealServer({puzzlesPath: options.puzzles && resolve(options.puzzles)});
  server.listen(Number(options.port), '127.0.0.1', () => {
    console.log(`Reveal editor is open at http://127.0.0.1:${server.address().port}/`);
  });
}
