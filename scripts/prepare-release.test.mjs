import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { nextReleaseVersion, releaseChangelog } from './prepare-release.mjs';

const releaseFiles = ['CHANGELOG.md', 'package-lock.json', 'package.json'];
const scripts = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts;
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' };

function run(dir, executable, args) {
  return spawnSync(executable, args, { cwd: dir, env, encoding: 'utf8' });
}

function git(dir, ...args) {
  const result = run(dir, 'git', args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'jigsaw-xml-prepare-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'scripts'));
  for (const file of ['prepare-release.mjs', 'release.mjs']) {
    copyFileSync(new URL(file, import.meta.url), join(dir, 'scripts', file));
  }
  const manifest = {
    name: '@soesah/jigsaw-xml', version: '1.2.3',
    scripts: {
      ...Object.fromEntries(['patch', 'minor', 'major'].map(bump => [`release:${bump}`, scripts[`release:${bump}`]])),
      preversion: 'node -e "throw Error(\'Lifecycle hooks must not run\')"',
      version: 'node -e "throw Error(\'Lifecycle hooks must not run\')"',
      postversion: 'node -e "throw Error(\'Lifecycle hooks must not run\')"',
    },
  };
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(join(dir, 'package-lock.json'), `${JSON.stringify({
    name: manifest.name, version: manifest.version, lockfileVersion: 3, requires: true,
    packages: { '': { name: manifest.name, version: manifest.version } },
  }, null, 2)}\n`);
  writeFileSync(join(dir, 'CHANGELOG.md'), '# Changelog\n\n## Unreleased\n\n### Fixed\n\n- Preserve editor content.\n- Keep keyboard focus.\n\n## 1.2.3 \u2014 2026-12-01\n\n- Previous release.\n');
  writeFileSync(join(dir, 'unrelated.txt'), 'Leave this alone.\n');
  git(dir, 'init', '--quiet', '--initial-branch=develop');
  git(dir, 'config', 'user.name', 'Release Tester');
  git(dir, 'config', 'user.email', 'release@example.test');
  git(dir, 'config', 'commit.gpgsign', 'false');
  git(dir, 'add', '.');
  git(dir, 'commit', '--quiet', '-m', 'Fixture');
  return dir;
}

function snapshot(dir) {
  return {
    files: releaseFiles.map(file => readFileSync(join(dir, file), 'utf8')),
    head: git(dir, 'rev-parse', 'HEAD'), status: git(dir, 'status', '--porcelain=v1', '--untracked-files=all'),
    staged: git(dir, 'diff', '--cached', '--binary'), tags: git(dir, 'tag', '--list'),
  };
}

function prepare(dir, ...args) {
  return run(dir, process.execPath, ['scripts/prepare-release.mjs', ...args]);
}

test('npm release commands bump each version, move notes, synchronize the lockfile and commit only release files', async t => {
  for (const [bump, version] of [['patch', '1.2.4'], ['minor', '1.3.0'], ['major', '2.0.0']]) {
    await t.test(bump, t => {
      const dir = fixture(t);
      const original = snapshot(dir);
      const result = run(dir, 'npm', ['run', `release:${bump}`]);
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, new RegExp(`Prepared Release ${version.replaceAll('.', '\\.')}`));
      const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      const lock = JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8'));
      assert.equal(manifest.version, version);
      assert.equal(lock.version, version);
      assert.equal(lock.packages[''].version, version);
      const date = new Date().toISOString().slice(0, 10);
      assert.equal(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8'),
        original.files[0].replace('## Unreleased\n', `## Unreleased\n\n## ${version} \u2014 ${date}\n`));
      assert.equal(git(dir, 'log', '-1', '--format=%B'), `Release ${version}`);
      assert.equal(git(dir, 'log', '-1', '--format=%an <%ae>'), 'Release Tester <release@example.test>');
      assert.equal(git(dir, 'rev-list', '--count', `${original.head}..HEAD`), '1');
      assert.deepEqual(git(dir, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD').split('\n'), releaseFiles);
      assert.equal(git(dir, 'branch', '--show-current'), 'develop');
      assert.equal(git(dir, 'status', '--porcelain=v1'), '');
      assert.equal(git(dir, 'tag', '--list'), '');
      assert.equal(readFileSync(join(dir, 'unrelated.txt'), 'utf8'), 'Leave this alone.\n');
    });
  }
});

test('version increments follow npm prerelease semantics and reject malformed input', () => {
  for (const [current, bump, expected] of [
    ['1.2.3-rc.1', 'patch', '1.2.3'], ['1.2.3-rc.1', 'minor', '1.3.0'],
    ['1.2.0-rc.1', 'minor', '1.2.0'], ['1.0.0-rc.1', 'major', '1.0.0'],
    ['1.2.0-rc.1', 'major', '2.0.0'],
  ]) assert.equal(nextReleaseVersion(current, bump), expected);
  for (const [version, bump] of [
    ['1.2.3', 'prerelease'], ['1.02.3', 'patch'], ['1.2.3+build', 'patch'],
    ['1.2.3\n', 'patch'], ['9007199254740991.0.0', 'major'], ['1.0.9007199254740992', 'major'],
  ]) assert.throws(() => nextReleaseVersion(version, bump));
});

test('changelog rotation preserves CRLF and section content', () => {
  const text = '# Changelog\r\n\r\n## Unreleased\r\n\r\n### Added\r\n\r\n- New feature.\r\n\r\n## 1.2.3 \u2014 2026-12-01\r\n\r\n- Old feature.\r\n';
  assert.equal(releaseChangelog(text, '1.2.3', '1.2.4', '2026-12-17'),
    text.replace('## Unreleased\r\n', '## Unreleased\r\n\r\n## 1.2.4 \u2014 2026-12-17\r\n'));
});

test('changelog rotation keeps compact bullets and intentional paragraph or nested-list spacing', () => {
  const text = '# Changelog\n\n## Unreleased\n\n- First change.\n- Second change.\n\n' +
    '  More detail for the second change.\n\n  - Nested detail.\n  - Another detail.\n\n- Last change.\n\n' +
    '## 1.2.3 \u2014 2026-12-01\n\n- Old change.\n';
  assert.equal(releaseChangelog(text, '1.2.3', '1.2.4', '2026-12-17'),
    text.replace('## Unreleased\n', '## Unreleased\n\n## 1.2.4 \u2014 2026-12-17\n'));
});

test('unsafe Git states fail without changing files, the index or HEAD', async t => {
  for (const [name, change, error] of [
    ['tracked edit', dir => writeFileSync(join(dir, 'unrelated.txt'), 'User draft.\n'), /clean working tree/],
    ['untracked file', dir => writeFileSync(join(dir, 'draft.txt'), 'User draft.\n'), /clean working tree/],
    ['staged change', dir => {
      writeFileSync(join(dir, 'unrelated.txt'), 'User draft.\n');
      git(dir, 'add', 'unrelated.txt');
    }, /clean working tree/],
    ['detached HEAD', dir => git(dir, 'checkout', '--quiet', '--detach'), /named branch/],
    ['merge in progress', dir => writeFileSync(join(dir, '.git', 'MERGE_HEAD'), `${git(dir, 'rev-parse', 'HEAD')}\n`), /Finish the current Git/],
  ]) await t.test(name, t => {
    const dir = fixture(t);
    change(dir);
    const original = snapshot(dir);
    const result = prepare(dir, 'patch');
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, error);
    assert.deepEqual(snapshot(dir), original);
    assert.doesNotMatch(result.stdout, /Prepared Release/);
  });
});

test('invalid changelogs, manifests and arguments fail before changing release files', async t => {
  const edit = (dir, file, transform) => writeFileSync(join(dir, file), transform(readFileSync(join(dir, file), 'utf8')));
  for (const [name, change, args, error] of [
    ['unknown bump', () => {}, ['prerelease'], /Expected exactly one/],
    ['extra argument', () => {}, ['patch', 'minor'], /Expected exactly one/],
    ['invalid JSON', dir => edit(dir, 'package.json', () => '{'), ['patch'], /Cannot read valid JSON/],
    ['lock mismatch', dir => edit(dir, 'package-lock.json', text => text.replaceAll('1.2.3', '1.2.2')), ['patch'], /matching npm/],
    ['invalid version', dir => {
      for (const file of ['package.json', 'package-lock.json']) edit(dir, file, text => text.replaceAll('1.2.3', '1.02.3'));
    }, ['patch'], /SemVer/],
    ['missing Unreleased', dir => edit(dir, 'CHANGELOG.md', text => text.replace('## Unreleased', '## Pending')), ['patch'], /exactly one ## Unreleased/],
    ['duplicate Unreleased', dir => edit(dir, 'CHANGELOG.md', text => text.replace('## Unreleased', '## Unreleased\n\n## Unreleased')), ['patch'], /exactly one ## Unreleased/],
    ['empty notes', dir => edit(dir, 'CHANGELOG.md', text => text.replace('- Preserve editor content.\n- Keep keyboard focus.', '<!-- pending -->')), ['patch'], /no Unreleased entries/],
    ['stale version heading', dir => edit(dir, 'CHANGELOG.md', text => text.replace('## 1.2.3', '## 1.2.2')), ['patch'], /latest dated changelog section/],
    ['duplicate target release', dir => edit(dir, 'CHANGELOG.md', text => `${text}\n## 1.2.4 \u2014 2026-12-02\n\n- Already released.\n`), ['patch'], /already contains version/],
    ['existing tag', dir => git(dir, 'tag', 'v1.2.4'), ['patch'], /Local tag v1.2.4 already exists/],
  ]) await t.test(name, t => {
    const dir = fixture(t);
    change(dir);
    git(dir, 'add', '.');
    git(dir, 'commit', '--quiet', '--allow-empty', '-m', 'Fixture case');
    const original = snapshot(dir);
    const result = prepare(dir, ...args);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, error);
    assert.deepEqual(snapshot(dir), original);
  });
});

test('commit hook failure is explicit and leaves inspectable release changes without claiming success', t => {
  const dir = fixture(t);
  const head = git(dir, 'rev-parse', 'HEAD');
  writeFileSync(join(dir, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\necho \"Commit refused by test hook\" >&2\nexit 1\n', { mode: 0o755 });
  const result = prepare(dir, 'patch');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /local changes may remain/);
  assert.match(result.stderr, /Commit refused by test hook/);
  assert.doesNotMatch(result.stdout, /Prepared Release/);
  assert.equal(git(dir, 'rev-parse', 'HEAD'), head);
  assert.deepEqual(git(dir, 'diff', '--cached', '--name-only').split('\n'), releaseFiles);
  assert.equal(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version, '1.2.4');
  assert.equal(git(dir, 'tag', '--list'), '');
});
