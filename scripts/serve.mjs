import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, resolve, sep} from 'node:path';
import {pathToFileURL} from 'node:url';

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

export function createStaticServer({directory = 'dist', base = '/'} = {}) {
  const root = resolve(directory);
  return createServer(async (request, response) => {
    try {
      const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (!path.startsWith(base)) {
        response.writeHead(404).end('Page not found');
        return;
      }
      const relative = path.slice(base.length) || 'index.html';
      const filename = resolve(root, relative);
      if (!filename.startsWith(root + sep)) {
        response.writeHead(403).end('Access denied');
        return;
      }
      const bytes = await readFile(filename);
      response.writeHead(200, {'Content-Type': types[extname(filename)] ?? 'application/octet-stream', 'Cache-Control': 'no-store'});
      response.end(bytes);
    } catch {
      response.writeHead(404).end('Page not found');
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 4173);
  createStaticServer().listen(port, '127.0.0.1', () => console.log(`Ladle is open at http://localhost:${port}/`));
}
