import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { cpus } from 'node:os';
import { resolve, sep } from 'node:path';

// Run after `npm run build`; requests are fulfilled from the local production bundle.
const library = resolve('dist/lib');
const [schema, stylesheet, config] = await Promise.all([
  readFile('demo/article/article.xsd', 'utf8'),
  readFile('demo/article/article.xsl', 'utf8'),
  readFile('demo/article/config.json', 'utf8').then(JSON.parse),
]);
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
const failures = [];
page.on('pageerror', error => failures.push(error.message));
page.setDefaultTimeout(120_000);
page.setDefaultNavigationTimeout(120_000);
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  if (url.pathname === '/') {
    response.writeHead(200, { 'Content-Type': 'text/html' });
    return response.end('<!doctype html><meta charset="UTF-8"><link rel="stylesheet" href="/jigsaw.css"><script type="module" src="/jigsaw.js"></script><main></main>');
  }
  if (url.pathname === '/article.css') {
    response.writeHead(200, { 'Content-Type': 'text/css' });
    return response.end(await readFile('demo/article/article.css'));
  }
  const path = resolve(library, `.${url.pathname}`);
  if (!path.startsWith(`${library}${sep}`)) return response.writeHead(404).end();
  try {
    const body = await readFile(path);
    response.writeHead(200, { 'Content-Type': path.endsWith('.css') ? 'text/css' : 'text/javascript' });
    return response.end(body);
  } catch (error) {
    failures.push(`Unable to load benchmark asset ${url.pathname}: ${error.message}`);
    return response.writeHead(404).end();
  }
});
await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
const origin = `http://127.0.0.1:${server.address().port}`;
await page.route('**/*', route =>
  new URL(route.request().url()).origin === origin ? route.continue()
    : (failures.push(`Unexpected request: ${route.request().url()}`), route.abort()));

const xmlFor = count => '<article><title>Benchmark</title><section><heading>Document</heading>' +
  Array.from({ length: count }, (_, index) =>
    `<paragraph>Paragraph ${index + 1} has <bold>formatted text</bold> and enough words for a representative article.</paragraph>`).join('') +
  '</section></article>';

async function initialize(count) {
  const xml = xmlFor(count);
  const ms = await page.evaluate(async ({ xml, schema, stylesheet, config }) => {
    document.querySelector('main').replaceChildren();
    const element = document.createElement('jigsaw-xml');
    element.xml = xml;
    element.schema = schema;
    element.stylesheet = stylesheet;
    element.config = config;
    const start = performance.now();
    const ready = new Promise((resolve, reject) => {
      element.addEventListener('ready', resolve, { once: true });
      element.addEventListener('error', event => reject(new Error(event.detail.message)), { once: true });
    });
    document.querySelector('main').append(element);
    await ready;
    return performance.now() - start;
  }, { xml, schema, stylesheet, config });
  return { ms, bytes: Buffer.byteLength(xml) };
}

async function editAndSave() {
  const paragraph = page.locator('.jigsaw-content .section > p').first();
  await paragraph.evaluate(element => {
    element.focus();
    const range = document.createRange();
    range.setStart(element.firstChild, 0);
    range.collapse(true);
    const selection = document.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  });
  const typeAndMeasure = async text => {
    await page.evaluate(() => {
      window.benchmarkEdit = { start: performance.now(), end: null };
      document.querySelector('jigsaw-xml').addEventListener('documentchange', () => {
        requestAnimationFrame(() => { window.benchmarkEdit.end = performance.now(); });
      }, { once: true });
    });
    await page.keyboard.type(text);
    await page.waitForFunction(() => window.benchmarkEdit?.end !== null);
    return page.evaluate(() => window.benchmarkEdit.end - window.benchmarkEdit.start);
  };
  const firstEdit = await typeAndMeasure('X');
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const subsequentEdit = await typeAndMeasure('Y');
  return page.evaluate(() => {
    const element = document.querySelector('jigsaw-xml');
    const start = performance.now();
    const xml = element.getCurrentXML();
    const save = performance.now() - start;
    if (!xml.includes('<paragraph>XYParagraph 1')) throw new Error('The benchmark edits were not saved.');
    return { save,
      domNodes: element.querySelectorAll('.jigsaw-content *').length };
  }).then(result => ({ ...result, firstEdit, subsequentEdit }));
}

const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
try {
  await page.goto(origin);
  await page.evaluate(() => customElements.whenDefined('jigsaw-xml'));
  console.log(`Node ${process.version}; Chromium ${browser.version()}; ${process.platform}/${process.arch}; ${cpus()[0]?.model}`);
  console.log(`XSLT processor: ${await page.evaluate(() => typeof XSLTProcessor === 'function' ? 'native' : 'xslt-polyfill fallback')}`);
  await initialize(20);
  await editAndSave();
  for (const count of [100, 500, 1000, 2000]) {
    const samples = [];
    for (let iteration = 0; iteration < 3; iteration++) {
      const initialization = await initialize(count);
      samples.push({ ...initialization, ...await editAndSave() });
    }
    if (failures.length) throw new Error(failures.join('\n'));
    console.log(JSON.stringify({ paragraphs: count, xmlBytes: samples[0].bytes, domNodes: samples[0].domNodes,
      medianInitializationMs: median(samples.map(sample => sample.ms)),
      medianFirstEditToFrameMs: median(samples.map(sample => sample.firstEdit)),
      medianSubsequentEditToFrameMs: median(samples.map(sample => sample.subsequentEdit)),
      medianGetCurrentXMLMs: median(samples.map(sample => sample.save)), samples }));
  }

  const client = await page.context().newCDPSession(page);
  await client.send('Profiler.enable');
  for (const phase of ['initialization', 'edit']) {
    if (phase === 'edit') await initialize(1000);
    await client.send('Profiler.start');
    if (phase === 'initialization') await initialize(1000);
    else await editAndSave();
    const { profile } = await client.send('Profiler.stop');
    const nodes = new Map(profile.nodes.map(node => [node.id, node]));
    const parents = new Map(profile.nodes.flatMap(node => (node.children ?? []).map(child => [child, node.id])));
    const costs = new Map();
    profile.samples.forEach((id, index) => {
      const frame = nodes.get(id)?.callFrame;
      if (!frame) return;
      const callers = [];
      let parent = parents.get(id);
      for (let depth = 0; parent !== undefined && depth < 8; depth++, parent = parents.get(parent)) {
        callers.push(nodes.get(parent)?.callFrame.functionName || '(anonymous)');
      }
      const name = `${frame.functionName || '(anonymous)'} [${frame.url.split('/').pop() || '(native)'}:${frame.lineNumber + 1}:${frame.columnNumber + 1}] <- ${callers.join(' <- ')}`;
      costs.set(name, (costs.get(name) ?? 0) + (profile.timeDeltas[index] ?? 0) / 1000);
    });
    console.log(JSON.stringify({ profile: phase, selfTimeMs: [...costs].sort((a, b) => b[1] - a[1]).slice(0, 10) }));
  }
  if (failures.length) throw new Error(failures.join('\n'));
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
