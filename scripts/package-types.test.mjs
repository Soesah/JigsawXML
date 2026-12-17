import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyPackage } from './release.mjs';

test('the installed tarball supports strict side-effect, named and CSS imports in common resolution modes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jigsaw-xml-package-'));
  try {
    const [packed] = JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', dir], { encoding: 'utf8' }));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
    execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund',
      '--package-lock=false', join(dir, packed.filename)], { cwd: dir, stdio: 'pipe' });
    const packageDir = join(dir, 'node_modules', '@soesah', 'jigsaw-xml');
    const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
    verifyPackage(manifest, packed);
    assert.equal(existsSync(join(packageDir, 'CHANGELOG.md')), true);
    for (const name of ['jigsaw-xml', 'xml', 'schema', 'stylesheet', 'configuration', 'roles',
      'editing', 'integration', 'editor-api', 'standards-demos', 'development']) {
      assert.equal(existsSync(join(packageDir, 'docs', `${name}.md`)), true, `missing ${name} guide`);
    }
    writeFileSync(join(dir, 'consumer.ts'), `
      import { JigsawXML, JigsawElement, englishMessages, type JigsawSaveDetail, type JigsawErrorDetail, type EditorConfiguration,
        type TranslationCatalog, type TranslationKey, type ChangeHook, type JigsawPickerCapabilities,
        type JigsawPickerSearchDetail, type JigsawChangeDetail, type JigsawDirtyChangeDetail } from '@soesah/jigsaw-xml';
      const editor: JigsawXML = document.createElement('jigsaw-xml');
      const legacy: JigsawElement = editor;
      editor.xml = '<doc/>';
      editor.schema = '<schema/>';
      editor.stylesheet = '<stylesheet/>';
      editor.addEventListener('save', event => { const detail: JigsawSaveDetail = event.detail; console.log(detail.xml); });
      editor.addEventListener('documentchange', event => { const detail: JigsawChangeDetail = event.detail; console.log(detail.revision); });
      editor.addEventListener('dirtychange', event => { const detail: JigsawDirtyChangeDetail = event.detail; console.log(detail.dirty); });
      const pickerCapabilities: JigsawPickerCapabilities = { link: true, image: true };
      editor.pickerCapabilities = pickerCapabilities;
      editor.addEventListener('jigsaw-picker-search', event => {
        const detail: JigsawPickerSearchDetail = event.detail;
        detail.respondWith([{ url: '/asset', label: 'Asset' }]);
      });
      editor.getCurrentXML();
      editor.markSaved(1);
      editor.addEventListener('error', event => { const detail: JigsawErrorDetail = event.detail; console.log(detail.phase); });
      const config: EditorConfiguration = {
        attributes: [{ attribute: 'id', name: 'ID', values: [{ name: 'One', value: 1 }] }],
        nodes: [{ node: 'doc', name: 'Document', attributes: [{ attribute: 'id', restrictValues: false }] }]
      };
      editor.config = config;
      const key: TranslationKey = 'save';
      const translations: TranslationCatalog = { 'nl-BE': { messages: { ...englishMessages, [key]: 'Bewaren' } } };
      editor.translations = translations;
      editor.locale = 'nl-BE';
      const hook: ChangeHook = {
        element: { name: 'doc' }, child: { name: 'title' },
        apply: ({ before, after }) => [{ type: 'setAttribute', name: 'slug', value: after.child.text }],
      };
      editor.changeHooks = [hook];
      // @ts-expect-error Unknown translation keys are not supported.
      const invalidTranslations: TranslationCatalog = { nl: { messages: { nonExistingKey: 'Ongeldig' } } };
      editor.requestHeaders = { 'X-Editor-Test': 'typed-consumer' };
      editor.xmlUrl = './document.xml';
      editor.schemaUrl = './schema.xsd';
      editor.stylesheetUrl = './style.xsl';
      editor.configUrl = './config.json';
      editor.xml = null;
      const source: string = editor.xml;
      editor.addEventListener('error', event => {
        const resource: 'xml' | 'schema' | 'stylesheet' | 'config' | undefined = event.detail.resource;
        const status: number | undefined = event.detail.status;
      });
      // @ts-expect-error XML is a string, not an untyped property.
      editor.xml = 42;
    `);
    writeFileSync(join(dir, 'side-effect.ts'), `import '@soesah/jigsaw-xml';\n`);
    writeFileSync(join(dir, 'css.ts'), `import '@soesah/jigsaw-xml/style.css';\n`);
    for (const moduleResolution of ['node', 'bundler', 'Node16', 'NodeNext']) {
      execFileSync(process.execPath, [
        resolve('node_modules/typescript/bin/tsc'), '--noEmit', '--strict', '--noUncheckedSideEffectImports',
        '--target', 'ES2022', '--module', moduleResolution.startsWith('Node') ? moduleResolution : 'ESNext',
        '--moduleResolution', moduleResolution, join(dir, 'consumer.ts'), join(dir, 'side-effect.ts'), join(dir, 'css.ts'),
      ], { stdio: 'pipe', encoding: 'utf8' });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('declaration cleanup removes stale types without removing other build outputs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jigsaw-xml-clean-types-'));
  try {
    for (const path of ['scripts', 'dist/types', 'dist/lib']) mkdirSync(join(dir, path), { recursive: true });
    writeFileSync(join(dir, 'dist/types/old.vue.d.ts'), 'obsolete');
    writeFileSync(join(dir, 'dist/lib/jigsaw.js'), 'runtime');
    writeFileSync(join(dir, 'README.md'), 'documentation');
    const script = join(dir, 'scripts/clean-types.mjs');
    copyFileSync('scripts/clean-types.mjs', script);
    execFileSync(process.execPath, [script]);
    assert.equal(existsSync(join(dir, 'dist/types')), false);
    assert.equal(readFileSync(join(dir, 'dist/lib/jigsaw.js'), 'utf8'), 'runtime');
    assert.equal(readFileSync(join(dir, 'README.md'), 'utf8'), 'documentation');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
