import { spawnSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { releaseVersion } from './release.mjs';

const releaseFiles = ['package.json', 'package-lock.json', 'CHANGELOG.md'];

export function nextReleaseVersion(version, bump) {
  if (!['patch', 'minor', 'major'].includes(bump)) throw new Error('Expected exactly one of patch, minor or major.');
  const { prerelease } = releaseVersion(version);
  const parts = version.split('-')[0].split('.').map(Number);
  if (!parts.every(Number.isSafeInteger)) throw new Error('Release version components must be safe integers.');
  const index = ['major', 'minor', 'patch'].indexOf(bump);
  if (!prerelease || parts.slice(index + 1).some(value => value !== 0)) parts[index]++;
  parts.fill(0, index + 1);
  if (!parts.every(Number.isSafeInteger)) throw new Error('Release version components must be safe integers.');
  return parts.join('.');
}

export function releaseChangelog(text, current, version, date) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const headings = lines.flatMap((line, index) => line.startsWith('## ') ? [{ line, index }] : []);
  if (headings[0]?.line !== '## Unreleased' || headings.filter(({ line }) => line === '## Unreleased').length !== 1) {
    throw new Error('CHANGELOG.md must start its release sections with exactly one ## Unreleased heading.');
  }
  if (!headings[1]?.line.startsWith(`## ${current} \u2014 `) ||
      !/^## \S+ \u2014 \d{4}-\d{2}-\d{2}$/.test(headings[1].line)) {
    throw new Error('The latest dated changelog section must match the current package version.');
  }
  if (headings.some(({ line }) => line.split(' ')[1] === version)) {
    throw new Error(`CHANGELOG.md already contains version ${version}.`);
  }
  const start = headings[0].index;
  const end = headings[1].index;
  const entries = lines.slice(start + 1, end);
  while (entries.length && !entries[0].trim()) entries.shift();
  while (entries.length && !entries.at(-1).trim()) entries.pop();
  const meaningful = entries.join('\n').replace(/<!--[\s\S]*?-->/g, '')
    .split('\n').some(line => line.trim() && !line.trim().startsWith('#'));
  if (!meaningful) throw new Error('CHANGELOG.md has no Unreleased entries to release.');
  return [
    ...lines.slice(0, start + 1), '', `## ${version} \u2014 ${date}`, '',
    ...entries, '', ...lines.slice(end),
  ].join(eol);
}

function command(cwd, executable, args) {
  const result = spawnSync(executable, args, { cwd, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${executable} ${args.join(' ')} failed: ${result.stderr.trim() || result.stdout.trim() || `exit ${result.status}`}`);
  }
  return result.stdout.trim();
}

function readJSON(root, file) {
  try {
    const data = JSON.parse(readFileSync(join(root, file), 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Expected a JSON object.');
    return data;
  } catch (error) {
    throw new Error(`Cannot read valid JSON from ${file}.`, { cause: error });
  }
}

function prepareRelease(args) {
  if (args.length !== 1 || !['patch', 'minor', 'major'].includes(args[0])) {
    throw new Error('Expected exactly one of patch, minor or major.');
  }
  const root = command(process.cwd(), 'git', ['rev-parse', '--show-toplevel']);
  const git = (...args) => command(root, 'git', args);
  if (!git('branch', '--show-current')) throw new Error('Release preparation requires a named branch, not detached HEAD.');
  const head = git('rev-parse', '--verify', 'HEAD');
  for (const state of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'sequencer', 'BISECT_START']) {
    if (existsSync(resolve(root, git('rev-parse', '--git-path', state)))) {
      throw new Error('Finish the current Git merge, rebase, cherry-pick, revert or bisect before preparing a release.');
    }
  }
  if (git('status', '--porcelain=v1', '--untracked-files=all', '--ignore-submodules=none')) {
    throw new Error('Release preparation requires a clean working tree and index, including untracked files.');
  }
  git('ls-files', '--error-unmatch', '--', ...releaseFiles);
  for (const file of releaseFiles) {
    if (!lstatSync(join(root, file)).isFile()) throw new Error(`${file} must be a regular tracked file.`);
  }
  if (existsSync(join(root, 'npm-shrinkwrap.json'))) throw new Error('Use package-lock.json, not npm-shrinkwrap.json, for release preparation.');
  const manifest = readJSON(root, 'package.json');
  const lock = readJSON(root, 'package-lock.json');
  if (manifest.name !== '@soesah/jigsaw-xml' || manifest.workspaces ||
      ![2, 3].includes(lock.lockfileVersion) || lock.name !== manifest.name ||
      lock.version !== manifest.version || lock.packages?.['']?.version !== manifest.version ||
      lock.packages?.['']?.name !== manifest.name) {
    throw new Error('Expected the JigsawXML package and a matching npm v2/v3 lockfile without workspaces.');
  }
  const version = nextReleaseVersion(manifest.version, args[0]);
  const changelog = releaseChangelog(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'),
    manifest.version, version, new Date().toISOString().slice(0, 10));
  const tag = releaseVersion(version).tag;
  if (git('tag', '--list', tag)) throw new Error(`Local tag ${tag} already exists; choose an unreleased version.`);
  git('var', 'GIT_AUTHOR_IDENT');
  git('var', 'GIT_COMMITTER_IDENT');

  try {
    command(root, 'npm', ['version', version, '--no-git-tag-version', '--ignore-scripts', '--offline', '--workspaces=false']);
    const expectedLock = structuredClone(lock);
    expectedLock.version = version;
    expectedLock.packages[''].version = version;
    if (!isDeepStrictEqual(readJSON(root, 'package.json'), { ...manifest, version }) ||
        !isDeepStrictEqual(readJSON(root, 'package-lock.json'), expectedLock)) {
      throw new Error('npm version made unexpected manifest or lockfile changes.');
    }
    writeFileSync(join(root, 'CHANGELOG.md'), changelog);
    if (git('rev-parse', 'HEAD') !== head || git('diff', '--cached', '--name-only') ||
        git('ls-files', '--others', '--exclude-standard') ||
        git('diff', '--name-only').split('\n').some(file => !releaseFiles.includes(file))) {
      throw new Error('Unexpected Git changes during release preparation; refusing to stage or commit.');
    }
    git('add', '--', ...releaseFiles);
    git('commit', '-m', `Release ${version}`);
  } catch (error) {
    throw new Error('Release preparation stopped; local changes may remain. Inspect git status and resolve them before retrying. No tag, push or publication was requested.', { cause: error });
  }
  console.log(`Prepared Release ${version} (${git('rev-parse', '--short', 'HEAD')}). No tag, push or publication performed.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    prepareRelease(process.argv.slice(2));
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
