import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyPackage } from './release.mjs';

test('the actual tarball contains runtime assets and usable node/bundler declarations', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jigsaw-xml-package-'));
  try {
    const [packed] = JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', dir], { encoding: 'utf8' }));
    const packageDir = join(dir, 'node_modules', '@soesah', 'jigsaw-xml');
    mkdirSync(packageDir, { recursive: true });
    execFileSync('tar', ['-xzf', join(dir, packed.filename), '-C', packageDir, '--strip-components=1']);
    const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
    verifyPackage(manifest, packed);
    writeFileSync(join(dir, 'consumer.ts'), `
      import '@soesah/jigsaw-xml/style.css';
      import { JigsawXML, JigsawElement, type JigsawSaveDetail, type JigsawErrorDetail } from '@soesah/jigsaw-xml';
      const editor: JigsawXML = document.createElement('jigsaw-xml');
      const legacy: JigsawElement = editor;
      editor.xml = '<doc/>';
      editor.schema = '<schema/>';
      editor.stylesheet = '<stylesheet/>';
      editor.addEventListener('save', event => { const detail: JigsawSaveDetail = event.detail; console.log(detail.xml); });
      editor.addEventListener('error', event => { const detail: JigsawErrorDetail = event.detail; console.log(detail.phase); });
    `);
    for (const moduleResolution of ['node', 'bundler']) {
      execFileSync(process.execPath, [
        resolve('node_modules/typescript/bin/tsc'), '--noEmit', '--strict',
        '--target', 'ES2022', '--module', 'ESNext', '--moduleResolution', moduleResolution,
        join(dir, 'consumer.ts'),
      ], { stdio: 'pipe' });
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
