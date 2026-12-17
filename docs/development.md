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

### Large-document benchmark

Run `npm run build && node scripts/benchmark-large.mjs` with Playwright's
Chromium installed. The script serves the production library and article
schema, stylesheet, CSS and configuration locally, creates articles with
formatted paragraphs or tables, and checks both typed characters in serialized XML. After a
20-paragraph warmup it reports three samples and their medians for initialization
to `ready`, the first keystroke after selecting a caret, a subsequent keystroke
after two animation frames, and
`getCurrentXML()` serialization. It also collects separate Chromium CPU
profiles for initialization and editing at 1,000 paragraphs and for typing
and adding a row in a 25-by-20 table. Table cases also measure adding a row
after the selected cell and verify the resulting XML. Use
`node scripts/benchmark-large.mjs --match=table-25x20` to run a subset without
profiling. Keystroke and row-insertion timings
run from the request to type through the first animation frame after the
document-change event (for row insertion, from the click request), including
browser automation and any pending selection/UI updates.

On 2026-12-16, headless Chromium 160 with the XSLT polyfill on an Apple M4 Pro
(Node 24.23.0, macOS arm64) produced these warm medians in milliseconds before
and after the insertion and lookup optimizations:

| Paragraphs | XML bytes | DOM elements | Init before / after | First key before / after | Next key before / after | Serialize before / after |
|---:|---:|---:|---:|---:|---:|---:|
| 100 | 11,481 | 208 | 13.8 / 12.6 | 44.7 / 12.1 | 43.7 / 16.3 | 0.1 / 0.1 |
| 500 | 57,481 | 1,008 | 45.0 / 28.6 | 720.8 / 42.4 | 710.7 / 40.7 | 0.5 / 0.5 |
| 1,000 | 114,982 | 2,008 | 102.0 / 50.9 | 2,801.4 / 80.8 | 2,841.6 / 79.8 | 0.9 / 0.9 |
| 2,000 | 230,982 | 4,008 | 305.5 / 99.5 | 11,631.6 / 159.3 | 11,489.8 / 157.8 | 1.9 / 1.8 |

These are local observations, not performance guarantees, and cover one
stylesheet, processor and edit location. At 1,000 paragraphs, the editing CPU
profile before optimization was dominated by repeated content-model matching
through insertion-boundary checks; document-wide ID checks and model-node
lookups also appeared. The implementation caches only structural insertion
positions while rechecking IDs and selection-dependent alternatives, and
indexes model nodes for each render. The post-change profile still includes
table-plan validation and other selection-driven UI work. These are not
measurements of typing alone.

#### Table and edit-location measurements

On the same machine and date, a later baseline (`00ddbc3`) and the allocation
optimization were measured with three samples each. Table dimensions are body
rows by columns, plus one header row. The merged-cell case includes one 2-by-2
span; the first/last labels identify the edited cell or paragraph. Times are
milliseconds; initialization, typing, and row-insertion values are medians.

| Workload | XML bytes | DOM elements | Init before / after | First key before / after | Next key before / after | Add row before / after |
|---|---:|---:|---:|---:|---:|---:|
| 1,000 paragraphs, first | 114,982 | 2,008 | 52.1 / 48.1 | 78.3 / 60.5 | 79.4 / 58.9 | N/A |
| 1,000 paragraphs, last | 114,982 | 2,008 | 53.1 / 50.1 | 85.8 / 63.8 | 81.2 / 61.2 | N/A |
| 10 x 10 table, last | 4,426 | 232 | 11.1 / 11.4 | 60.0 / 35.8 | 58.8 / 34.4 | 99.6 / 75.8 |
| 25 x 20 table, first | 21,026 | 1,057 | 28.9 / 28.2 | 276.7 / 168.0 | 275.6 / 164.0 | 332.9 / 218.2 |
| 25 x 20 table, last | 21,026 | 1,057 | 27.0 / 28.0 | 276.4 / 168.1 | 279.5 / 165.4 | 332.2 / 216.7 |
| 25 x 20 table with span, last | 20,933 | 1,051 | 29.2 / 28.6 | 282.1 / 164.3 | 281.2 / 167.8 | 343.5 / 218.5 |
| 40 x 25 table, last | 41,641 | 2,077 | 48.1 / 49.3 | 578.7 / 362.1 | 581.9 / 365.2 | 651.6 / 424.8 |

The span baseline was measured in a separate run. Profiles showed repeated
full-document validation and UUID creation in staged table plans. Validation
now reuses the same content-model matcher without constructing temporary model
nodes, and snapshots reuse existing node IDs without generating unused ones.
The profile still shows repeated table-plan validation and document-wide ID
checks; these measurements are specific to this generated article and
headless Chromium fallback, not a general latency guarantee.

#### Rendering phases and table-plan validation

After building, run `node scripts/benchmark-large.mjs --phases
--match=table-25x20-last` (or `--match=paragraph-1000-first`) for three
instrumented samples. This mode appends a benchmark-only export to the served
production bundle and wraps the existing renderer, XSLT processor and editor
methods; it does not change the shipped API or production files. It separately
times stylesheet enrichment, the initial document transformation, the later
component-render transformation, and the renderer's synchronous DOM-building
method. The latter includes mapping and event setup but excludes insertion into
the component. Method times are inclusive, and `getXHTML` includes XML model
serialization; they must not be added together.

The same mode records Chromium's `UpdateLayoutTree`, `Layout`, `PrePaint` and
`Paint` trace events on the page renderer thread from before each operation until
two animation frames afterward. Only complete events inside the window are
counted. These are sums of recorded event durations, not presentation times or
perceived latency, and can include unrelated page and editor-chrome work.
Events may overlap, and missing paint events do not prove that no paint occurred.
Instrumentation and tracing affect timings; use the ordinary benchmark for
untraced latency comparisons. Typing normally updates existing editable DOM
without an XSLT transform or component rerender, whereas adding a row rerenders.

On the same Apple M4 Pro, Node 24.23.0 and headless Chromium 160 with the
polyfill, these instrumented three-sample medians were measured at baseline
`b813aab` and after deferring intermediate table-plan ID checks. The table has
25 by 20 body cells plus a header; the paragraph case has 1,000 paragraphs.
All times are milliseconds, measured separately and not additive.

| Workload / phase | XSL enrichment transform | Initial document transform | Render transform | DOM renderer | Layout events | Paint events |
|---|---:|---:|---:|---:|---:|---:|
| Table initialization, before / after | 1.5 / 1.6 | 3.0 / 3.1 | 2.9 / 3.2 | 4.9 / 5.1 | 3.53 / 3.75 | 0.75 / 0.73 |
| Table first key, before / after | — | — | — | — | 1.74 / 1.93 | 2.31 / 2.33 |
| Table add row, before / after | — | — | 3.5 / 3.2 | 4.8 / 4.4 | 5.57 / 5.34 | 2.02 / 2.11 |
| Paragraph initialization, before / after | 1.5 / 1.5 | 5.6 / 5.7 | 5.7 / 5.6 | 9.2 / 9.2 | 9.78 / 9.61 | 0.37 / 0.38 |
| Paragraph first key, before / after | — | — | — | — | 1.41 / 1.40 | 1.03 / 1.08 |

For the table's first and subsequent keystrokes, the trace-window medians for
inclusive table planning were 241.3 / 225.7 ms and 243.5 / 224.3 ms respectively.
Each window included 65 planning calls and 65 complete staged-root validations,
including repeated UI updates; this is not isolated typing time. CPU profiles
also showed document-wide ID traversal inside individual prospective row and
column checks. Those checks now validate local child structure only, while each
finished staged plan is still fully checked for schema, values and document-wide
ID uniqueness before it can be offered or executed. No validity cache is reused
across changes.

With the ordinary, uninstrumented benchmark and the same three-sample workload,
median first-key latency was 175.4 / 150.1 ms, subsequent-key latency
162.8 / 148.5 ms, and add-row latency 221.7 / 202.1 ms before / after. These
are local, noisy measurements through an animation-frame callback, not paint
measurements. Complete staged validation and other repeated UI work remain
significant costs; neither these numbers nor the optimization imply an improvement
for every schema or document.

### Standards-demo benchmark

After `npm run build`, run `node scripts/benchmark-standards.mjs` for DITA,
DocBook and JATS, or add `--match=docbook` to select one. The benchmark serves
the actual built demo HTML, styles, XML, schema graph, stylesheet and config
from an owned random loopback port. It replaces only the demo bootstrap with
the production `dist/lib` import and the same resource properties. External
requests fail the run; the server and browser close on success or failure.
No schemas or sample documents are simplified for measurement.

The default is Chromium with explicitly forced XSLT fallback. Use
`--engine=firefox --processor=native` or `--engine=webkit --processor=native`
to measure native XSLT; requesting native on an engine without it fails rather
than silently measuring fallback. Each demo gets one warmup, then three fresh
component initializations in the same page (`--samples=1` through `20`).
Local resources are served with `no-store`; these are warm browser/library and
filesystem observations, not cold browser launch or internet-loading timings.
JSON lines include machine/browser/revision metadata, samples, medians and
resource durations/decoded sizes.

The workload measures `ready`, two actual typed keys at the first and last
editable paragraphs without generated read-only descendants, Insert-menu
opening, paragraph insertion, Enter splitting, undo/redo and serialization.
DocBook uses narrative paragraphs, not bibliography entries rendered as `p`.
DocBook and JATS also type into a mapped table cell, open table controls and
add a body row; DITA has no table mapping in this demo, so no artificial table
case is substituted. Exact expected XML is checked after typing, structural
counts/text after insertion and splitting, exact snapshots after undo/redo,
and the complete original XML after undoing every typed character.

Edit latencies run from the automation request through the first animation
frame after `documentchange`; menu timings include click automation and waiting
for visible actions. Deterministic DOM caret setup and two-frame settling occur
outside those latency windows. These are not isolated handler or paint timings.
Do not run benchmarks concurrently with builds, tests or other benchmarks.

`--phases` wraps existing production methods in the served response only,
including schema graph resolution, schema parsing, document validation,
XSLT, rendering, UI construction, planning and updates. Instrumentation fails
explicitly if the production bindings change; it never alters built files or
the public API. Phase windows extend two frames beyond the measured event to
capture subsequent UI updates; setup and verification are excluded.
`milliseconds` is inclusive, including nested calls (and promise settlement for
async methods), so totals must not be added. `synchronousSelfMs` subtracts only
instrumented synchronous children; it is not async self time or a CPU profile.
Firefox timer precision can report zero for short operations. Use ordinary
runs, not phase-instrumented runs, for latency comparisons.

At baseline `a175ac9`, on an Apple M4 Pro, macOS arm64, Node 24.23.0,
Chromium 160 fallback / Firefox 162 native produced these three-sample
medians in milliseconds. Each pair is Chromium / Firefox:

| Demo | Ready | First paragraph next key | Last paragraph next key | Cell key | Add row |
|---|---:|---:|---:|---:|---:|
| DITA | 57.8 / 69 | 16.3 / 13 | 16.2 / 16 | N/A | N/A |
| DocBook | 76.1 / 104 | 15.9 / 23 | 17.0 / 22 | 66.9 / 140 | 108.7 / 176 |
| JATS | 51.7 / 68 | 16.8 / 21 | 16.2 / 20 | 62.2 / 136 | 102.7 / 171 |

Across these cases Insert-menu opening was 57-106 ms, paragraph insertion
51-71 ms, Enter splitting 15-31 ms, undo 45-54 ms and redo 46-70 ms.
Serialization was 0-0.1 ms at available timer precision. These are noisy local
observations and automation/frame boundaries contribute substantially.

Separate instrumented runs gave these startup medians. Schema graph resolution
includes loading imported/included resources plus XML parsing/cloning, but
excludes the four initial resource requests. Resource bytes/counts include
those initial XML/XSD/XSL/config requests. Startup phase values overlap/nest
and are not additive:

| Demo | Resource bytes / requests | Schema graph ms | Schema parser ms | Initial XML validation ms | All three XSLT transforms ms | DOM renderer ms | UI construction ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| DITA | 313,790 / 19 | 23.3 / 31 | 23.5 / 27 | 0.7 / 1 | 1.6 / 1 | 0.1 / 1 | 1.4 / 2 |
| DocBook | 785,778 / 6 | 14.3 / 28 | 41.3 / 50 | 1.8 / 5 | 4.2 / 2 | 0.8 / 1 | 3.1 / 4 |
| JATS | 457,191 / 9 | 15.3 / 21 | 16.0 / 22 | 2.2 / 3 | 5.9 / 1 | 0.8 / 2 | 2.8 / 5 |

The clear avoidable editing cost was closed breadcrumb row/cell menus:
one table-cell key caused 30 prospective table plans, and adding a row caused
31 (one actual command plus 30 hidden-menu checks). Breadcrumb rendering
consumed 85.9 / 179 ms for DocBook and 65.4 / 148 ms for JATS in the cell-key
phase windows. Visible block-movement eligibility also clones and validates
staged documents repeatedly; that remains a correctness-sensitive cost.
Paragraph typing performed no XSLT or full component render. Startup was
primarily schema loading/parsing rather than XSLT or DOM construction.

#### Deferring closed breadcrumb table checks

The general fix keeps breadcrumb row/column controls but calculates their
availability and localized failure help only when the corresponding menu opens.
Reopening rechecks the live model and clears stale disabled/help state. No
validation result is cached across edits; executing a command still constructs
and validates its full staged plan. Context menus and open toolbar checks are
unchanged.

The identical uninstrumented workloads before / after produced:

| Engine / processor | Demo | Cell key ms | Add row ms |
|---|---|---:|---:|
| Chromium fallback | DocBook | 66.9 / 24.5 | 108.7 / 65.9 |
| Chromium fallback | JATS | 62.2 / 28.2 | 102.7 / 66.9 |
| Firefox native | DocBook | 140 / 50 | 176 / 82 |
| Firefox native | JATS | 136 / 57 | 171 / 90 |

Separate instrumented windows confirm the cause: table-cell typing now makes
zero table plans rather than 30; row insertion makes one actual plan rather
than 31. DocBook cell-key document validations fell from 40 to 10, and JATS
from 45 to 15. Inclusive breadcrumb-render medians fell from 85.9 to 12.7 ms
and 65.4 to 6.3 ms respectively in Chromium, and from 179 to 20 ms and
148 to 11 ms in Firefox. These phase windows and inclusive times are not the
latency measurements in the table.

DITA has no mapped table in this workload and should not benefit from this fix.
Paragraph next-key medians remained approximately 16 ms in Chromium and
13-23 ms in Firefox. Startup and non-table commands showed no consistent
improvement; small changes between runs are noise, not claimed gains.
Repeated visible move/section eligibility, removal checks and UI rebuilding
remain potential general costs. They were not bypassed or cached because
changes there require separate evidence and correctness/invalidation work.

## Presentation wrappers

The renderer accepts safe noninteractive HTML presentation wrappers inside
editable mappings when text and XML child identities match in order. When a
template contains a single provable identity-output surface, the editor maps
editable content to that surface instead of the outer presentation container.
The stylesheet instrumentation marks qualifying identity output, including
empty output; no synthetic XML text is needed. Editing checks retain only
wrappers approved by the renderer. Duplicate or ambiguous mappings, reordered
model content and generated text remain noneditable. Text-transforming output,
such as case conversion, is out of scope.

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
use `next`. Versions must be SemVer without build metadata.

To prepare a release before merging to `main`:

1. Review and commit the intended changes, including their `CHANGELOG.md`
   `Unreleased` entries, on your release branch.
2. Run one of:

   ```sh
   npm run release:patch
   npm run release:minor
   npm run release:major
   ```

3. Review the resulting local `Release <version>` commit before merging.

These commands bump `package.json` and both root version fields in
`package-lock.json` with npm, move **all** `Unreleased` entries into
`## <version> — YYYY-MM-DD` using the current UTC date, and retain an empty
`Unreleased` heading for future notes. They create one commit containing only
those three files, using your configured Git identity and normal commit hooks.
Version increments follow npm's patch/minor/major semantics, including promotion
of an existing prerelease to a stable version. npm version lifecycle scripts are
disabled.

Preparation requires a clean working tree and index (including untracked files),
a named branch with an existing commit, no ongoing Git operation, matching
manifest/lockfile versions, and nonempty `Unreleased` notes followed by the
current version's dated section. Malformed notes, duplicate target versions and
existing local target tags are refused before changing files. The commands
operate locally: they do not fetch, switch branches, tag, publish or push, and
do not check remote registries.

If npm or a commit hook fails, preparation exits unsuccessfully and may leave
modified or staged release files. Inspect `git status` and the diff, fix the
cause, and complete or deliberately undo those changes before retrying; the
script does not reset or discard work automatically. Test the preparer without
releasing the checkout with `node --test scripts/prepare-release.test.mjs`;
its real npm/Git operations run only in isolated temporary repositories.

The workflow never bumps versions, updates the changelog or creates version
commits; a successful `main` push can publish the checked artifact, subject to
the destination checks described below.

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

See [history and licensing](../README.md#history-and-licensing) in the main
README for the retained history and bundled-asset notices.
