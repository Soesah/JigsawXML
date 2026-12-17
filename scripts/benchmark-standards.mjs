import { chromium, firefox, webkit } from '@playwright/test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { cpus } from 'node:os';
import { extname, resolve, sep } from 'node:path';

const options = Object.fromEntries(process.argv.slice(2).map(argument => {
  const match = /^--(engine|processor|match|samples)=(.+)$/.exec(argument);
  if (match) return [match[1], match[2]];
  if (argument === '--phases') return ['phases', true];
  throw new Error(`Unknown benchmark argument: ${argument}`);
}));
const engine = options.engine ?? 'chromium';
const processor = options.processor ?? 'fallback';
const repetitions = Number(options.samples ?? 3);
if (!['chromium', 'firefox', 'webkit'].includes(engine) || !['native', 'fallback'].includes(processor) ||
    !Number.isSafeInteger(repetitions) || repetitions < 1 || repetitions > 20) {
  throw new Error('Use chromium/firefox/webkit, native/fallback and 1-20 samples.');
}
const demos = [
  { name: 'dita', xml: 'topic.xml', schema: 'oasis-dita-1.3/base/xsd/basetopic.xsd', xsl: 'topic.xsl',
    paragraphs: '.topic-body p', paragraphName: 'p' },
  { name: 'docbook', xml: 'guide.xml', schema: 'oasis-docbook-5.0/docbook.xsd', xsl: 'guide.xsl',
    paragraphs: '.docbook-document section:not(.references) > p', paragraphName: 'para' },
  { name: 'jats', xml: 'article.xml', schema: 'jats-editor-profile.xsd', xsl: 'article.xsl',
    paragraphs: '.jats-document section > p', paragraphName: 'p' },
].filter(demo => !options.match || demo.name.includes(options.match));
if (!demos.length) throw new Error(`No standard demo matches '${options.match}'.`);

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.xml': 'application/xml', '.xsd': 'application/xml',
  '.xsl': 'application/xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const failures = [];
const instrument = source => {
  const binding = (pattern, name) => {
    const result = source.match(pattern)?.[1];
    if (!result) throw new Error(`Cannot identify production ${name} for benchmark instrumentation.`);
    return result;
  };
  const parser = binding(/([\w$]+) = class \{\s*document;\s*abstractElements =/, 'schema parser');
  const renderer = binding(/\/\/ src\/jigsaw\/renderer\/dom-renderer\.ts\s+var ([\w$]+) = class/, 'renderer');
  const validate = binding(/\/\/ src\/jigsaw\/schema\/schema-validation\.ts[\s\S]*?\nfunction ([\w$]+)\(/, 'validator');
  const resources = binding(/\/\/ src\/jigsaw\/schema\/schema-resources\.ts[\s\S]*?\nasync function ([\w$]+)\(/, 'schema loader');
  return `${source}
${validate} = window.__benchWrap(${validate}, 'validateDocument');
${resources} = window.__benchWrap(${resources}, 'schemaResources');
window.__benchMethods(${parser}.prototype, 'SchemaParser', ['parse']);
window.__benchMethods(${renderer}.prototype, 'DOMRenderer', ['render']);`;
};
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  const root = resolve(url.pathname.startsWith('/dist/lib/') ? 'dist/lib' : 'dist/demo');
  const relative = url.pathname.startsWith('/dist/lib/') ? url.pathname.slice('/dist/lib'.length) : url.pathname;
  const path = resolve(root, `.${relative}`);
  if (!path.startsWith(`${root}${sep}`)) return response.writeHead(404).end();
  try {
    let body = await readFile(path);
    if (path.endsWith('-demo.html')) {
      body = body.toString().replace(/<script\b[^>]*type="module"[^>]*>[\s\S]*?<\/script>/g, '') +
        '<script type="module">import "/dist/lib/jigsaw.js";</script>';
    } else if (options.phases && url.pathname === '/dist/lib/jigsaw.js') body = instrument(body.toString());
    response.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store' }).end(body);
  } catch (error) {
    failures.push(`Unable to serve ${url.pathname}: ${error.message}`);
    response.writeHead(500).end();
  }
});
let browser;
try {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await ({ chromium, firefox, webkit })[engine].launch();
  console.log(JSON.stringify({ engine, version: browser.version(), processor, phases: !!options.phases,
    revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    node: process.version, platform: `${process.platform}/${process.arch}`, cpu: cpus()[0]?.model }));
  for (const demo of demos) {
    const page = await browser.newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror', error => failures.push(error.message));
    await page.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      failures.push(`Unexpected external request: ${route.request().url()}`);
      return route.abort();
    });
    await page.addInitScript(({ processor }) => {
      window.__bench = { phase: 'warmup', timings: {}, errors: [], stack: [] };
      if (processor === 'fallback') Object.defineProperty(window, 'XSLTProcessor', {
        value: undefined, configurable: true, writable: true,
      });
      window.__benchWrap = (fn, name) => function (...args) {
        const phase = window.__bench.phase;
        const entry = { start: performance.now(), children: 0 };
        const stack = window.__bench.stack;
        stack.push(entry);
        const finish = (asynchronous = false) => {
          const elapsed = performance.now() - entry.start;
          const phases = window.__bench.timings[phase] ??= {};
          const total = phases[name] ??= { calls: 0, milliseconds: 0, synchronousSelfMs: 0 };
          total.calls++;
          total.milliseconds += elapsed;
          if (!asynchronous) {
            total.synchronousSelfMs += elapsed - entry.children;
            if (stack.length) stack.at(-1).children += elapsed;
          }
        };
        let result;
        try { result = fn.apply(this, args); }
        catch (error) { stack.pop(); finish(); throw error; }
        stack.pop();
        if (result?.then) return result.finally(() => finish(true));
        finish();
        return result;
      };
      window.__benchMethods = (prototype, label, methods) => {
        for (const method of methods) {
          if (typeof prototype[method] !== 'function') throw new Error(`Missing benchmark method ${label}.${method}`);
          prototype[method] = window.__benchWrap(prototype[method], `${label}.${method}`);
        }
      };
      document.addEventListener('error', event => {
        if (event.detail?.message) window.__bench.errors.push(event.detail.message);
      }, true);
    }, { processor });
    await page.goto(`${origin}/${demo.name}/${demo.name}-demo.html`);
    assert.deepEqual(failures, []);
    await page.waitForFunction(() => customElements.get('jigsaw-xml'));
    if (processor === 'native' && !await page.evaluate(() => typeof XSLTProcessor === 'function')) {
      throw new Error(`${engine} has no native XSLTProcessor; use --processor=fallback.`);
    }
    const settle = () => page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const initialize = async phase => {
      const initialization = await page.evaluate(async ({ demo, phase }) => {
        window.__bench.phase = phase;
        const element = document.createElement('jigsaw-xml');
        element.xmlUrl = `./${demo.xml}`;
        element.schemaUrl = `./${demo.schema}`;
        element.stylesheetUrl = `./${demo.xsl}`;
        element.configUrl = './config.json';
        const start = performance.now();
        let timeout;
        const ready = new Promise((resolve, reject) => {
          timeout = setTimeout(() => reject(new Error('Benchmark initialization did not become ready.')), 30000);
          element.addEventListener('ready', () => resolve(performance.now() - start), { once: true });
          element.addEventListener('error', event => reject(new Error(event.detail.message)), { once: true });
        });
        try {
          document.querySelector('jigsaw-xml').replaceWith(element);
          return await ready;
        } finally { clearTimeout(timeout); }
      }, { demo, phase });
      await settle();
      await page.evaluate(() => { window.__bench.phase = 'idle'; });
      return initialization;
    };
    await initialize('warmup');
    if (options.phases) await page.evaluate(() => {
      const component = document.querySelector('jigsaw-xml');
      const editor = component.editor;
      window.__benchMethods(Object.getPrototypeOf(editor), 'JigsawEditor', [
        'initialize', 'getXHTML', 'getInsertableNames', 'tablePlan', 'validStagedRoot',
        'valueTreeError', 'canMoveBlock', 'sectionFailure', 'inlinePlan', 'cloneNode',
      ]);
      window.__benchMethods(Object.getPrototypeOf(editor.document.schema), 'SchemaDocument', ['childElements']);
      window.__benchMethods(Object.getPrototypeOf(component.controls), 'EditorControls', ['update', 'build']);
      window.__benchMethods(Object.getPrototypeOf(component.controls.toolbar), 'EditorToolbar', ['update']);
      window.__benchMethods(Object.getPrototypeOf(component.controls.breadcrumbs), 'EditorBreadcrumbs', ['render']);
      window.__benchMethods(Object.getPrototypeOf(component), 'JigsawXML', ['render', 'getCurrentXML']);
      const nativeTransform = Object.getPrototypeOf(new XSLTProcessor());
      window.__benchMethods(nativeTransform, 'XSLT', ['importStylesheet', 'transformToDocument']);
    });
    const saved = () => page.locator('jigsaw-xml').evaluate(element => element.getCurrentXML());
    const paragraphs = () => page.locator(demo.paragraphs).filter({
      hasNot: page.locator('[contenteditable="false"]'),
    });
    const focus = async (target, position = 'end') => {
      await target.evaluate((element, position) => {
        if (element.getAttribute('contenteditable') !== 'true') throw new Error('Benchmark target is not editable.');
        element.focus();
        const text = element.textContent ?? '';
        const offset = position === 'end' ? text.length : Math.max(1, text.indexOf(' '));
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let remaining = offset;
        let point = element;
        while (walker.nextNode()) {
          point = walker.currentNode;
          if (remaining <= point.textContent.length) break;
          remaining -= point.textContent.length;
        }
        document.getSelection().setBaseAndExtent(point, remaining, point, remaining);
        document.dispatchEvent(new Event('selectionchange'));
      }, position);
      await settle();
    };
    const measure = async (phase, action, changes = true) => {
      await page.evaluate(({ phase, changes }) => {
        window.__bench.phase = phase;
        window.__operation = { start: performance.now(), end: null };
        if (changes) document.querySelector('jigsaw-xml').addEventListener('documentchange', () => {
          requestAnimationFrame(() => { window.__operation.end = performance.now(); });
        }, { once: true });
      }, { phase, changes });
      await action();
      if (changes) await page.waitForFunction(() => window.__operation.end !== null);
      else await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => {
        window.__operation.end = performance.now(); resolve();
      })));
      const elapsed = await page.evaluate(() => window.__operation.end - window.__operation.start);
      await settle();
      await page.evaluate(() => { window.__bench.phase = 'idle'; });
      return elapsed;
    };
    const appendText = (xml, text, name, suffix) => page.evaluate(({ xml, text, name, suffix }) => {
      const document = new DOMParser().parseFromString(xml, 'application/xml');
      const matches = Array.from(document.getElementsByTagNameNS('*', name))
        .filter(element => element.textContent === text);
      if (matches.length !== 1) throw new Error('Benchmark text must identify one XML element.');
      const walker = document.createTreeWalker(matches[0], NodeFilter.SHOW_TEXT);
      let last;
      while (walker.nextNode()) last = walker.currentNode;
      if (!last) throw new Error('Benchmark text target must be nonempty.');
      last.textContent += suffix;
      return new XMLSerializer().serializeToString(document);
    }, { xml, text, name, suffix });
    const count = xml => page.evaluate(({ xml, name }) =>
      new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagNameNS('*', name).length,
    { xml, name: demo.paragraphName });
    const samples = [];
    for (let sample = 0; sample < repetitions; sample++) {
      await page.evaluate(() => { window.__bench.timings = {}; performance.clearResourceTimings(); });
      const startup = await initialize('startup');
      const original = await saved();
      const timings = { startup };
      for (const location of ['first', 'last']) {
        const target = location === 'first' ? paragraphs().first() : paragraphs().last();
        const text = await target.textContent();
        const before = await saved();
        await focus(target);
        timings[`${location}FirstKey`] = await measure(`${location}FirstKey`, () => page.keyboard.type('X'));
        timings[`${location}NextKey`] = await measure(`${location}NextKey`, () => page.keyboard.type('Y'));
        assert.equal(await target.textContent(), `${text}XY`);
        assert.equal(await saved(), await appendText(before, text, demo.paragraphName, 'XY'));
      }
      const typed = await saved();
      const paragraphCount = await count(typed);
      const insert = page.locator('[data-action="insert"]');
      timings.insertMenu = await measure('insertMenu', async () => {
        await insert.locator('summary').click();
        await insert.getByRole('button', { name: /^Paragraph \(/ }).first().waitFor({ state: 'visible' });
      }, false);
      timings.insertParagraph = await measure('insertParagraph', () =>
        insert.getByRole('button', { name: /^Paragraph \(/ }).first().click());
      assert.equal(await count(await saved()), paragraphCount + 1);
      await measure('undoInsertion', () => page.getByRole('button', { name: 'Undo', exact: true }).click());
      assert.equal(await saved(), typed);
      const last = paragraphs().last();
      await focus(last, 'middle');
      timings.splitParagraph = await measure('splitParagraph', () => page.keyboard.press('Enter'));
      const split = await saved();
      assert.equal(await count(split), paragraphCount + 1);
      const text = xml => page.evaluate(xml =>
        new DOMParser().parseFromString(xml, 'application/xml').documentElement.textContent, xml);
      assert.equal(await text(split), await text(typed));
      timings.undo = await measure('undo', () => page.getByRole('button', { name: 'Undo', exact: true }).click());
      assert.equal(await saved(), typed);
      timings.redo = await measure('redo', () => page.getByRole('button', { name: 'Redo', exact: true }).click());
      assert.equal(await saved(), split);
      await measure('restoreBeforeTable', () => page.getByRole('button', { name: 'Undo', exact: true }).click());
      let typedCell = false;
      if (demo.name !== 'dita') {
        const cell = page.locator(`.${demo.name}-document tbody td[contenteditable="true"], .${demo.name}-document tbody td [contenteditable="true"]`).first();
        const cellText = await cell.textContent();
        await focus(cell);
        timings.cellKey = await measure('cellKey', () => page.keyboard.type('Z'));
        assert.equal(await cell.textContent(), `${cellText}Z`);
        typedCell = true;
        const beforeRow = await saved();
        assert.equal(beforeRow, await appendText(typed, cellText, demo.name === 'docbook' ? 'entry' : 'td', 'Z'));
        const rows = await page.locator(`.${demo.name}-document tbody tr`).count();
        const table = page.locator('[data-action="table"]');
        timings.tableMenu = await measure('tableMenu', async () => {
          await table.locator('summary').click();
          await page.getByRole('button', { name: 'Add row after', exact: true }).waitFor({ state: 'visible' });
        }, false);
        timings.addRow = await measure('addRow', () => page.getByRole('button', { name: 'Add row after', exact: true }).click());
        assert.equal(await page.locator(`.${demo.name}-document tbody tr`).count(), rows + 1);
        const afterRow = await saved();
        await measure('undoRow', () => page.getByRole('button', { name: 'Undo', exact: true }).click());
        assert.equal(await saved(), beforeRow);
        await measure('redoRow', () => page.getByRole('button', { name: 'Redo', exact: true }).click());
        assert.equal(await saved(), afterRow);
        await measure('restoreBeforeKeys', () => page.getByRole('button', { name: 'Undo', exact: true }).click());
      }
      timings.serialize = await page.evaluate(() => {
        window.__bench.phase = 'serialize';
        const start = performance.now();
        document.querySelector('jigsaw-xml').getCurrentXML();
        return performance.now() - start;
      });
      await page.evaluate(() => { window.__bench.phase = 'verification'; });
      for (let key = 0; key < (typedCell ? 5 : 4); key++) {
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
      }
      assert.equal(await saved(), original);
      const details = await page.evaluate(() => ({
        phases: Object.fromEntries(Object.entries(window.__bench.timings)
          .filter(([phase]) => !['idle', 'verification'].includes(phase))), errors: window.__bench.errors,
        domElements: document.querySelector('jigsaw-xml').querySelectorAll('.jigsaw-content *').length,
        resources: performance.getEntriesByType('resource').filter(entry => /\.(xml|xsd|xsl|json)$/.test(entry.name))
          .map(entry => ({ path: new URL(entry.name).pathname, milliseconds: entry.duration, bytes: entry.decodedBodySize })),
      }));
      assert.deepEqual(details.errors, []);
      assert.deepEqual(failures, []);
      samples.push({ timings, ...details });
      console.log(JSON.stringify({ demo: demo.name, sample, ...samples.at(-1) }));
    }
    const median = values => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
    console.log(JSON.stringify({ demo: demo.name, mediansMs: Object.fromEntries(
      Object.keys(samples[0].timings).map(key => [key, median(samples.map(sample => sample.timings[key]))])) }));
    await page.close();
  }
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
