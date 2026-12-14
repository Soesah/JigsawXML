// Adapted from JigsawMD's MIT-licensed release flow; see src/jigsaw/assets/JigsawMD-LICENSE.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const packageName = '@soesah/jigsaw-xml';
const repo = 'Soesah/JigsawXML';
const registries = {
  npm: 'https://registry.npmjs.org/',
  github: 'https://npm.pkg.github.com/',
};
const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?$/;

export function releaseVersion(version) {
  const match = typeof version === 'string' && semver.exec(version);
  if (!match || match[0] !== version) throw new Error('Use a SemVer release version without build metadata.');
  return { tag: `v${version}`, prerelease: Boolean(match[4]), distTag: match[4] ? 'next' : 'latest' };
}

export function verifyPackage(manifest, packed) {
  if (manifest.name !== packageName || packed.name !== packageName || packed.version !== manifest.version ||
      manifest.private || manifest.repository?.url !== `https://github.com/${repo}.git`) {
    throw new Error('Package identity, visibility or repository does not match the release manifest.');
  }
  const release = releaseVersion(manifest.version);
  const files = new Map(packed.files.map(file => [file.path, file.size]));
  for (const required of [
    'dist/lib/jigsaw.js', 'dist/lib/jigsaw.css', 'dist/types/index.d.ts', 'dist/types/jigsaw-xml.d.ts', 'dist/types/style.d.ts',
    'dist/lib/xslt-polyfill.min.js', 'dist/lib/LICENSES/xslt-polyfill-LICENSE',
    'dist/lib/LICENSES/JigsawMD-LICENSE', 'dist/lib/LICENSES/Ubuntu-Font-LICENSE',
    'dist/lib/LICENSES/Ubuntu-Font-NOTICE', 'LICENSE', 'README.md',
  ]) {
    if (!(files.get(required) > 0)) throw new Error(`Package is missing or has an empty ${required}.`);
  }
  if (!packed.files.some(file => /^dist\/lib\/_jigsaw-xslt-polyfill-[\w-]+\.js$/.test(file.path) && file.size > 0)) {
    throw new Error('Package is missing its lazy XSLT polyfill loader.');
  }
  if (packed.files.some(file => /\.vue\.d\.ts$|\.(?:spec|unit)\.d\.ts$/.test(file.path))) {
    throw new Error('Package contains obsolete Vue or test declarations; rebuild the declarations.');
  }
  return release;
}

export async function fetchJson(url, token, fetcher = fetch) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetcher(url, { headers, signal: AbortSignal.timeout(30_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status} ${response.statusText}`);
  return response.json();
}

export function existingVersion(metadata, version, registry) {
  if (!metadata) return null;
  if (typeof metadata.versions !== 'object' || metadata.versions === null || Array.isArray(metadata.versions)) {
    throw new Error(`${registry} returned invalid package metadata.`);
  }
  return metadata.versions[version] ?? null;
}

export function verifyExistingIntegrity(existing, expected, registry) {
  if (!existing) return;
  const integrity = existing.dist?.integrity;
  if (typeof integrity !== 'string' || !integrity.split(/\s+/).includes(expected)) {
    throw new Error(`${registry} already has this version with missing or different integrity; investigate before recovery.`);
  }
}

export function shouldSkipPush(recovery, destinations) {
  return !recovery && Object.values(destinations).some(Boolean);
}

async function github(path, token, options = {}) {
  const response = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404 && !options.method) return null;
  if (!response.ok) throw new Error(`GitHub API ${path}: HTTP ${response.status}: ${await response.text()}`);
  return response.json();
}

async function tagCommit(ref, token) {
  let object = ref.object;
  for (let depth = 0; object?.type === 'tag' && depth < 10; depth++) {
    object = (await github(`/git/tags/${object.sha}`, token))?.object;
  }
  if (object?.type !== 'commit' || !/^[a-f0-9]{40}$/.test(object.sha)) throw new Error('Cannot resolve tag to a commit.');
  return object.sha;
}

function publish(tarball, registry, distTag, token, config) {
  const env = { ...process.env, NPM_CONFIG_USERCONFIG: config };
  delete env.GH_TOKEN;
  delete env.NODE_AUTH_TOKEN;
  if (token) env.NODE_AUTH_TOKEN = token;
  const args = ['publish', tarball, `--registry=${registry}`, `--tag=${distTag}`];
  if (!token) args.push('--access=public');
  const result = spawnSync('npm', args, { env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Publishing to ${registry} failed (exit ${result.status}).`);
}

async function run() {
  const [command, manifestPath, packMetadataPath, packageDir] = process.argv.slice(2);
  if (!['check', 'publish'].includes(command) || !packageDir) {
    throw new Error('Expected check or publish, manifest path, pack metadata path and package directory.');
  }
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const packs = JSON.parse(await readFile(packMetadataPath, 'utf8'));
  if (!Array.isArray(packs) || packs.length !== 1) throw new Error('Expected exactly one packed package.');
  const packed = packs[0];
  const { tag, prerelease, distTag } = verifyPackage(manifest, packed);
  if (!/^[\w.-]+\.tgz$/.test(packed.filename)) throw new Error('Invalid tarball filename.');
  const tarball = join(packageDir, packed.filename);
  const integrity = `sha512-${createHash('sha512').update(await readFile(tarball)).digest('base64')}`;
  if (integrity !== packed.integrity) throw new Error('Tarball integrity does not match the checked pack metadata.');
  if (command === 'check') {
    console.log(`Validated ${manifest.name}@${manifest.version} (${tag}, ${distTag}).`);
    return;
  }
  const token = process.env.GH_TOKEN;
  const sha = process.env.RELEASE_COMMIT;
  const recovery = process.env.RECOVERY === 'true';
  if (!token || !/^[a-f0-9]{40}$/.test(sha ?? '')) throw new Error('Missing GitHub token or full release commit SHA.');
  const encoded = encodeURIComponent(tag);
  const registryPackage = encodeURIComponent(packageName).replace('%40', '@');
  const [ref, release, npmMetadata, githubMetadata] = await Promise.all([
    github(`/git/ref/tags/${encoded}`, token),
    github(`/releases/tags/${encoded}`, token),
    fetchJson(`${registries.npm}${registryPackage}`),
    fetchJson(`${registries.github}${registryPackage}`, token),
  ]);
  const npmVersion = existingVersion(npmMetadata, manifest.version, 'npmjs.com');
  const githubVersion = existingVersion(githubMetadata, manifest.version, 'GitHub Packages');
  if (!githubMetadata) console.log('GitHub Packages returned 404: the package may be absent or inaccessible; publication errors will fail the run.');
  const destinations = { tag: !!ref, release: !!release, npm: !!npmVersion, github: !!githubVersion };
  console.log(`Existing destinations: ${JSON.stringify(destinations)}`);
  if (shouldSkipPush(recovery, destinations)) {
    console.log(`Version ${manifest.version} already exists in at least one destination; skipping release and publication.`);
    if (!Object.values(destinations).every(Boolean)) {
      console.warn('::warning::The release is incomplete or inaccessible. Inspect all destinations and use explicit recovery if needed.');
    }
    return;
  }
  if (ref && await tagCommit(ref, token) !== sha) throw new Error(`${tag} points to a different commit.`);
  if (release && (!ref || release.draft || release.prerelease !== prerelease)) {
    throw new Error('Existing release tag or prerelease state does not match.');
  }
  if (recovery) {
    verifyExistingIntegrity(npmVersion, integrity, 'npmjs.com');
    verifyExistingIntegrity(githubVersion, integrity, 'GitHub Packages');
  }
  if (!release) {
    await github('/releases', token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag_name: tag, target_commitish: sha, name: tag, prerelease, draft: false, generate_release_notes: true }),
    });
    const createdRef = await github(`/git/ref/tags/${encoded}`, token);
    if (!createdRef || await tagCommit(createdRef, token) !== sha) {
      throw new Error('Created release tag does not point to the checked commit; refusing publication.');
    }
  }
  const config = join(packageDir, 'publish.npmrc');
  await writeFile(config, '');
  if (!npmVersion) publish(tarball, registries.npm, distTag, null, config);
  else console.log('npmjs.com version already matches; skipping.');
  if (!githubVersion) {
    await writeFile(config, '@soesah:registry=https://npm.pkg.github.com/\n//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}\n');
    publish(tarball, registries.github, distTag, token, config);
  } else console.log('GitHub Packages version already matches; skipping.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch(error => { console.error(error); process.exitCode = 1; });
}
