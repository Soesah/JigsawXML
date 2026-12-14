import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  existingVersion, fetchJson, releaseVersion, shouldSkipPush, verifyExistingIntegrity, verifyPackage,
} from './release.mjs';

const manifest = {
  name: '@soesah/jigsaw-xml', version: '0.1.0',
  repository: { type: 'git', url: 'https://github.com/Soesah/JigsawXML.git' },
};
const packed = {
  ...manifest, filename: 'soesah-jigsaw-xml-0.1.0.tgz',
  files: [
    'dist/lib/jigsaw.js', 'dist/lib/jigsaw.css', 'dist/types/index.d.ts', 'dist/types/jigsaw-xml.d.ts', 'dist/types/style.d.ts',
    'dist/lib/xslt-polyfill.min.js', 'dist/lib/_jigsaw-xslt-polyfill-example.js',
    'dist/lib/LICENSES/xslt-polyfill-LICENSE', 'dist/lib/LICENSES/JigsawMD-LICENSE',
    'dist/lib/LICENSES/Ubuntu-Font-LICENSE', 'dist/lib/LICENSES/Ubuntu-Font-NOTICE', 'LICENSE', 'README.md',
  ].map(path => ({ path, size: 10 })),
};

test('stable and prerelease versions have explicit release and distribution tags', () => {
  assert.deepEqual(releaseVersion('1.2.3'), { tag: 'v1.2.3', prerelease: false, distTag: 'latest' });
  assert.deepEqual(releaseVersion('1.2.3-rc.1'), { tag: 'v1.2.3-rc.1', prerelease: true, distTag: 'next' });
  for (const invalid of ['v1.2.3', '1.02.3', '1.0.0-01', '1.0.0+build', '1.0', '1.0.0\n', undefined]) {
    assert.throws(() => releaseVersion(invalid));
  }
});

test('packages must match the public XML package identity and contain all distribution assets', () => {
  assert.equal(verifyPackage(manifest, packed).tag, 'v0.1.0');
  for (const invalid of [{ name: 'jigsaw-xml-editor' }, { private: true }, { repository: {} }]) {
    assert.throws(() => verifyPackage({ ...manifest, ...invalid }, packed));
  }
  assert.throws(() => verifyPackage(manifest, { ...packed, version: '0.2.0' }));
  for (const file of packed.files) {
    assert.throws(() => verifyPackage(manifest, { ...packed, files: packed.files.filter(other => other !== file) }));
    assert.throws(() => verifyPackage(manifest, {
      ...packed, files: packed.files.map(other => other === file ? { ...other, size: 0 } : other),
    }));
  }
  for (const path of ['dist/types/Jigsaw.vue.d.ts', 'dist/types/editor.spec.d.ts', 'dist/types/parser.unit.d.ts']) {
    assert.throws(() => verifyPackage(manifest, { ...packed, files: [...packed.files, { path, size: 10 }] }));
  }
});

test('registry absence is distinct from authentication, rate limiting, server and network failures', async () => {
  const response = status => async () => ({
    status, ok: status === 200, statusText: 'error', json: async () => ({ versions: {} }),
  });
  assert.equal(await fetchJson('https://example.test', null, response(404)), null);
  assert.deepEqual(await fetchJson('https://example.test', null, response(200)), { versions: {} });
  for (const status of [401, 403, 429, 500]) {
    await assert.rejects(fetchJson('https://example.test', null, response(status)), new RegExp(`HTTP ${status}`));
  }
  await assert.rejects(fetchJson('https://example.test', null, async () => { throw new Error('network'); }), /network/);
  assert.throws(() => existingVersion({}, '0.1.0', 'registry'));
  assert.throws(() => existingVersion({ versions: [] }, '0.1.0', 'registry'));
});

test('recovery requires matching immutable tarball integrity', () => {
  assert.doesNotThrow(() => verifyExistingIntegrity(null, 'sha512-good', 'registry'));
  assert.doesNotThrow(() => verifyExistingIntegrity({ dist: { integrity: 'sha512-good' } }, 'sha512-good', 'registry'));
  assert.throws(() => verifyExistingIntegrity({ dist: { integrity: 'sha512-other' } }, 'sha512-good', 'registry'));
  assert.throws(() => verifyExistingIntegrity({}, 'sha512-good', 'registry'));
});

test('ordinary pushes skip any existing destination; recovery must be explicit', () => {
  const absent = { tag: false, release: false, npm: false, github: false };
  assert.equal(shouldSkipPush(false, absent), false);
  for (const destination of Object.keys(absent)) {
    const partial = { ...absent, [destination]: true };
    assert.equal(shouldSkipPush(false, partial), true);
    assert.equal(shouldSkipPush(true, partial), false);
  }
});

test('orchestration publishes checked bytes, fails closed, and recovers only missing destinations', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jigsaw-xml-release-'));
  try {
    const tarball = Buffer.from('checked package');
    const integrity = `sha512-${createHash('sha512').update(tarball).digest('base64')}`;
    writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest));
    const metadata = { ...packed, integrity };
    const metadataPath = join(dir, 'pack.json');
    writeFileSync(metadataPath, JSON.stringify([metadata]));
    writeFileSync(join(dir, packed.filename), tarball);
    writeFileSync(join(dir, 'npm'), '#!/bin/sh\nprintf "%s|%s|%s\\n" "$*" "${NODE_AUTH_TOKEN:-absent}" "${GH_TOKEN:-absent}" >> "$CALLS"\n[ -z "$FAKE_NPM_FAIL" ] || exit 1\n', { mode: 0o755 });
    writeFileSync(join(dir, 'mock.mjs'), `
      import { appendFileSync } from 'node:fs';
      const state = JSON.parse(process.env.STATES);
      const sha = process.env.RELEASE_COMMIT;
      globalThis.fetch = async (url, options = {}) => {
        appendFileSync(process.env.REQUESTS, url + '\\n');
        let value;
        if (url.includes('/git/ref/tags/')) {
          value = state.tag ? { object: { type: 'commit', sha: state.tagSha || sha } } : null;
        } else if (url.endsWith('/releases') && options.method === 'POST') {
          const release = JSON.parse(options.body);
          if (release.target_commitish !== sha || release.tag_name !== 'v0.1.0') throw Error('Wrong release target');
          state.tag = true; value = {};
        } else if (url.includes('/releases/tags/')) {
          value = state.release ? { draft: !!state.draft, prerelease: false } : null;
        } else if (url === 'https://registry.npmjs.org/@soesah%2Fjigsaw-xml') {
          if (options.headers.Authorization) throw Error('GitHub token was sent to npm');
          value = state.npm ? { versions: { '0.1.0': { dist: { integrity: state.npm } } } } : null;
        } else if (url === 'https://npm.pkg.github.com/@soesah%2Fjigsaw-xml') {
          value = state.github ? { versions: { '0.1.0': { dist: { integrity: state.github } } } } : null;
        } else throw Error('Unexpected request: ' + url);
        return new Response(value === null ? '' : JSON.stringify(value), { status: value === null ? 404 : 200 });
      };
    `);
    const calls = join(dir, 'calls');
    const requests = join(dir, 'requests');
    const run = (states, recovery, { failNpm = false, command = 'publish' } = {}) => {
      writeFileSync(calls, '');
      writeFileSync(requests, '');
      const result = spawnSync(process.execPath, [
        '--import', join(dir, 'mock.mjs'), 'scripts/release.mjs',
        command, join(dir, 'package.json'), metadataPath, dir,
      ], {
        encoding: 'utf8',
        env: {
          ...process.env, PATH: `${dir}:${process.env.PATH}`, CALLS: calls, REQUESTS: requests,
          STATES: JSON.stringify(states), GH_TOKEN: 'test-token', NODE_AUTH_TOKEN: 'unrelated-token',
          RELEASE_COMMIT: 'a'.repeat(40), RECOVERY: String(recovery), FAKE_NPM_FAIL: failNpm ? '1' : '',
        },
      });
      return { result, calls: readFileSync(calls, 'utf8'), requests: readFileSync(requests, 'utf8') };
    };
    const checked = run({}, false, { command: 'check' });
    assert.equal(checked.result.status, 0, checked.result.stderr);
    assert.equal(checked.requests, '');
    assert.equal(checked.calls, '');
    const fresh = run({}, false);
    assert.equal(fresh.result.status, 0, fresh.result.stderr);
    assert.match(fresh.calls, /registry\.npmjs\.org\/ --tag=latest --access=public\|absent\|absent/);
    assert.match(fresh.calls, /npm\.pkg\.github\.com\/ --tag=latest\|test-token\|absent/);
    const skipped = run({ npm: integrity }, false);
    assert.equal(skipped.result.status, 0, skipped.result.stderr);
    assert.equal(skipped.calls, '');
    assert.match(skipped.result.stderr, /incomplete or inaccessible/);
    const recovered = run({ tag: true, release: true, npm: integrity }, true);
    assert.equal(recovered.result.status, 0, recovered.result.stderr);
    assert.doesNotMatch(recovered.calls, /registry\.npmjs\.org/);
    assert.match(recovered.calls, /npm\.pkg\.github\.com/);
    const complete = run({ tag: true, release: true, npm: integrity, github: integrity }, true);
    assert.equal(complete.result.status, 0, complete.result.stderr);
    assert.equal(complete.calls, '');
    for (const states of [
      { tag: true, release: true, npm: 'sha512-wrong' },
      { tag: true, release: true, tagSha: 'b'.repeat(40) },
      { tag: true, release: true, draft: true },
    ]) {
      const refused = run(states, true);
      assert.notEqual(refused.result.status, 0);
      assert.equal(refused.calls, '');
    }
    const failed = run({}, false, { failNpm: true });
    assert.notEqual(failed.result.status, 0);
    assert.match(failed.calls, /registry\.npmjs\.org/);
    assert.doesNotMatch(failed.calls, /npm\.pkg\.github\.com/);
    writeFileSync(join(dir, packed.filename), 'changed bytes');
    const corrupted = run({}, false);
    assert.notEqual(corrupted.result.status, 0);
    assert.equal(corrupted.requests, '');
    assert.equal(corrupted.calls, '');
    assert.match(corrupted.result.stderr, /integrity/);
    writeFileSync(metadataPath, JSON.stringify([{ ...metadata, filename: '../escaped.tgz' }]));
    const escaped = run({}, false);
    assert.notEqual(escaped.result.status, 0);
    assert.match(escaped.result.stderr, /filename/);
    assert.equal(escaped.requests, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
