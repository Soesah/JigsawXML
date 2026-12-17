import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extname, resolve, sep } from 'node:path';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const demoFiles = new Set(['/index.html',
  '/recipe/recipe-demo.html', '/recipe/recipe.xml', '/recipe/recipe.xsd', '/recipe/recipe.xsl', '/recipe/recipe.css', '/recipe/config.json',
  '/article/article-demo.html', '/article/article.xml', '/article/article.xsd', '/article/article.xsl', '/article/article.css', '/article/config.json',
  '/dita/dita-demo.html', '/dita/topic.xml', '/dita/topic.xsl', '/dita/config.json', '/dita/oasis-dita-1.3/NOTICE.html',
  '/standards.css', '/docbook/docbook-demo.html', '/docbook/guide.xml', '/docbook/guide.xsl', '/docbook/config.json',
  '/jats/jats-demo.html', '/jats/article.xml', '/jats/article.xsl', '/jats/config.json', '/jats/jats-editor-profile.xsd', '/jats/mathml-disabled.xsd',
  '/jats/jats-publishing-1.3/NOTICE.html', '/jats/jats-publishing-1.3/JATS-journalpublishing1-3-elements.xsd',
  ...['xml.xsd', 'xlink.xsd', 'module-ali.xsd'].map(name => `/jats/jats-publishing-1.3/standard-modules/${name}`),
  ...readdirSync(resolve(root, 'demo/docbook/oasis-docbook-5.0')).map(name => `/docbook/oasis-docbook-5.0/${name}`),
  ...readdirSync(resolve(root, 'demo/dita/oasis-dita-1.3/base/xsd')).map(name => `/dita/oasis-dita-1.3/base/xsd/${name}`)]);
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.xml': 'application/xml', '.xsd': 'application/xml',
  '.xsl': 'application/xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.svg': 'image/svg+xml',
};

const server = createServer(async (request, response) => {
  let path = new URL(request.url, 'http://127.0.0.1:4187').pathname;
  if (path === '/e2e/schema-redirect.xsd') {
    response.writeHead(302, { Location: 'http://localhost:4187/e2e/schema-redirect-target.xsd' }).end();
    return;
  }
  if (path === '/') path = '/index.html';
  const relative = demoFiles.has(path) || path.startsWith('/assets/') ? `dist/demo${path}` :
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
