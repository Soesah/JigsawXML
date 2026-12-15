# Development, testing and releases

`npm test` runs the editor tests, `npm run typecheck` checks the standalone
TypeScript code, and `npm run build` builds the demo into `dist/demo` and
the component into `dist/lib`. Declarations are generated in `dist/types`.
Include `dist/lib/jigsaw.css` as well as importing the component. The editor loads
`xslt-polyfill` only when native XSLT is unavailable.
Neither the component nor its build tooling requires a UI framework.

TypeScript consumers can use `import '@soesah/jigsaw-xml'` for registration,
named imports such as `import { JigsawXML } from '@soesah/jigsaw-xml'`, and
`import '@soesah/jigsaw-xml/style.css'` for styling. The packed package includes
declarations for strict `node`, `bundler`, `Node16` and `NodeNext` resolution,
including `noUncheckedSideEffectImports`; no ambient wildcard CSS shim or
`skipLibCheck` workaround is needed. This is a browser-only ESM package, not a
CommonJS or server-side DOM implementation.

### Browser tests

```sh
npm run test:e2e
```

If Playwright reports missing browsers, install its matching browser builds with
`npx playwright install chromium firefox webkit` (Linux CI also uses `--with-deps`).
Use `npm run test:e2e -- --project=chromium` for a smaller local run.
The default Chromium, Firefox and WebKit matrix follows JigsawMD.

Playwright builds and consumes `dist/lib`, not Vite's source modules. Its isolated
fixture serves only local assets on **127.0.0.1:4187**, refuses an occupied port,
never reuses an existing server, and shuts down its own server afterward.
Tests reject external network requests and root-level enrichment stylesheet
requests. They cover recipe edits/save/history, real DOM selection and formatting,
keyboard focus/find/save, XML metadata/CDATA, schema-constrained text/attribute
edits and initialization errors. Each runs
with forced `xslt-polyfill` fallback and, where available, native XSLT; unavailable
native processors are explicitly skipped. Cross-inline selection/replacement and
synthetic composition at a formatting boundary are covered; synthetic events do
not establish native OS-level IME compatibility.
Failure screenshots and traces live in `node_modules/.cache/playwright-results`;
open a trace with `npx playwright show-trace <path-to-trace.zip>`.
CI runs the unit tests, typecheck, complete build and all three browser projects.

## CI and releases

The single **CI and release** workflow extends these checks rather than running
a second browser workflow. Pushes to `main`/`develop` and pull requests run on
Node 24 with `npm ci`, typechecking, unit tests, the complete build,
`npm run test:release` and all three Playwright engines. The release tests mock
network requests/publication and check a real local tarball and its TypeScript
API. `npm run test:release` requires a completed build.

CI packs and verifies the component, CSS, declarations, lazy polyfill and license
notices, and uploads a `checked-package` artifact. Only a successful `main` push
can automatically release that exact checked commit and tarball. Pull requests
and `develop` never publish. Nothing deploys the demo.

The public package is **`@soesah/jigsaw-xml`** on npm and GitHub Packages.
The workflow creates a GitHub Release/tag `v<package.json version>` and publishes
the same tarball to both registries. Stable versions use `latest`; prereleases
use `next`. Versions must be SemVer without build metadata. Bump the version
explicitly, for example `npm version patch --no-git-tag-version`, and commit both
package manifests before merging to `main`; the workflow never bumps versions
or creates version commits.

Before enabling releases, configure npm trusted publishing for
`Soesah/JigsawXML`, workflow **`ci-release.yml`**, for this package and its
`@soesah` scope. npm needs a supported trusted-publishing client (11.5.1+; checked
by the workflow) and package/scope permission; if npm requires an initial
authenticated bootstrap publication, perform that separately. No `NPM_TOKEN`
is configured or required by this workflow. GitHub Releases and GitHub Packages
use the job's `GITHUB_TOKEN`; organization/package policies must allow this
repository to publish. Verify the GitHub package's visibility and repository
access after its first publication: a public repository does not automatically
make a new GitHub package public. Do not put credentials in the repository.

Releasing is not transactional. If **any** destination already contains the
version, an ordinary push skips all release/publication work and warns about
incomplete state. It never silently repairs a partial release or overwrites a
version. Inspect the tag, GitHub Release and both registries before recovery.
Run **CI and release** manually on `main`, supplying the full original release
commit SHA as `commit`. Recovery requires that commit to belong to `main`,
reruns all checks and recreates the package, verifies existing tag/registry
integrity, and publishes only missing destinations. If rebuilt bytes differ,
stop and investigate instead of moving a tag or replacing a published version.
Recovery can update registry distribution tags; inspect `latest`/`next` when
recovering an older release. Failures may leave a tag, release or one registry
published; no rollback is claimed.

## History and licensing

See [CHANGELOG.md](https://github.com/Soesah/JigsawXML/blob/develop/CHANGELOG.md) for a summary of the verified project
evolution and current limitations. It is not a transcript or a release
history for the original application.

The history contains the available first-parent commits touching the former
`src/editor` and `src/jigsaw` directories, in order, filtered to editor files
and the included demo assets. Commits have new hashes and Carl Giesberts as
author and committer; original messages and co-author trailers are retained.
Unrelated application files, other branches, original merge topology, and the
recipe collection are not included. Historical revisions are provided for
context and are not guaranteed to build independently.

The editor is licensed under the [MIT License](../LICENSE). The JigsawMD-derived
assets retain their MIT notice in `src/jigsaw/assets/JigsawMD-LICENSE`; the
Ubuntu font retains its licence and notice in `src/jigsaw/assets`; the bundled XSLT polyfill is BSD-3-Clause, with its notice in
`third-party/xslt-polyfill-LICENSE`. Installed dependencies carry their own
licenses in `node_modules`.
