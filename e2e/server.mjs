import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { extname, resolve, sep } from 'node:path';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const publicFiles = new Set(['/recipe.xsd', '/recipe.xsl', '/config.json', '/jigsaw-demo-recipe.xml',
  '/article.xml', '/article.xsd', '/article.xsl', '/article.css']);
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.xml': 'application/xml', '.xsd': 'application/xml',
  '.xsl': 'application/xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.svg': 'image/svg+xml',
};

const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://127.0.0.1:4187').pathname;
  const relative = publicFiles.has(path) ? `demo/public${path}` :
    path === '/jigsaw-demo.html' || path === '/article.html' || path.startsWith('/assets/') ? `dist/demo${path}` :
    path === '/e2e/fixture.html' || path.startsWith('/dist/lib/') ? path.slice(1) : null;
  const file = relative && resolve(root, relative);
  if (!file || !file.startsWith(`${root}${sep}`)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(file);
    response.writeHead(200, {
      'Content-Type': types[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    }).end(body);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error &&
        ['ENOENT', 'ENOTDIR'].includes(error.code)) response.writeHead(404).end();
    else {
      console.error(error);
      response.writeHead(500).end();
    }
  }
});

server.on('error', (error) => {
  console.error(error);
  process.exitCode = 1;
});
server.listen(4187, '127.0.0.1');
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close());
}
