Keep JigsawXML's UI styling similar to [JigsawMD](https://github.com/Soesah/JigsawMD).

# JigsawXML

JigsawXML is a browser-only, framework-independent `<jigsaw-xml>` Web Component.
Keep the component usable without Vue, a framework mount or an external service,
and avoid unnecessary dependencies. Use the existing npm scripts and lockfile.

## Architecture and public API

- `src/jigsaw/jigsaw-xml.ts` owns component lifecycle, asynchronous readiness,
  instance-scoped selection restoration and public events; `src/jigsaw/index.ts`
  exports the library. Preserve the deprecated `JigsawElement` aliases.
- `jigsaw-editor.ts` implements model commands and history; `document/` owns XML
  nodes; `schema/` parses supported XSD; `renderer/` maps XSLT output back to model
  nodes. Use the active `schema/` implementation, not the experimental `schema2/`.
- `ui/editor-controls.ts`, `ui/editor-toolbar.ts` and `ui/editor-breadcrumbs.ts`
  own editor chrome. Keep parsing and editing logic independent of UI elements.
- Preserve `xml`, `schema`, `stylesheet` and `config` content properties,
  `xml-url`/`schema-url`/`stylesheet-url`/optional `config-url` attributes and
  their camel-case properties, `ready`, bubbling/composed `save` and `error` events, and
  their documented payloads. The host owns persistence. `saveStatus` is feedback,
  not a persistence command. Report initialization/render failures through the
  existing error path; ignore stale asynchronous initialization results.
- Preserve `getCurrentXML()`, `documentchange`, `dirtychange` and revision-aware
  `save`/`markSaved(revision)` behavior, including undo/redo and reinitialization.
  An older save acknowledgement must not mark newer edits saved; the host remains
  responsible for ordering writes to its persistence backend.
- Host `changeHooks` are synchronous, schema-checked derived edits in the same
  atomic history action as the primary edit. Preserve their documented triggers,
  immutable snapshots, validation and rejection semantics; never run hooks on
  undo/redo or silently accept a partially applied change.
- Link and image dialogs keep manual URL entry. CMS search is opt-in via
  `pickerCapabilities`; the host provides results through the bubbling, composed
  `jigsaw-picker-search` event's synchronous, single-use `respondWith`. The editor
  displays choices, ignores stale results and does not own asset storage.
- `services/http.service.ts` and `resource-loader.ts` load same-origin/relative
  resources with shared `requestHeaders`. Explicit contents override URLs; null
  text contents or undefined config clear the override. Editor config is the
  existing fourth optional JSON input, not a separate fifth node-config file.
  Abort pending requests when inputs change or the element disconnects. Check
  HTTP status and JSON strictly; resource errors must not expose headers, URL
  query strings or response contents. Do not add credentials/CORS modes or
  external schema/XSLT resource resolution without a separate requirement.

## XML, schema and rendering invariants

- The XML model is the source of truth. Save serializes it, never editable HTML.
  Preserve namespaces, attributes, non-text XML nodes and CDATA through supported
  edits and history; never add whitespace just to make empty content editable.
  XML serialization need not preserve quote style or attribute order.
- XSD support is intentionally partial. Reuse schema checks for insertion,
  deletion, conversion and values; revalidate commands against the live model
  instead of trusting a cached toolbar/menu action. Add explicit errors for
  unsupported schema constructs rather than treating them as unconstrained.
  Keep the README's supported subset accurate; do not claim full XSD compliance.
- DTD/external-entity resolution is not supported. Do not fetch external entities,
  schemas or stylesheet resources as a convenience, weaken explicit rejection, or
  introduce data loss disguised as normalization.
- The enrichment XSL is bundled in `assets/editor-xsl-transform.xsl`. Hosts must
  not need a fixed root helper URL. Preserve native XSLT and asynchronous
  `xslt-polyfill` readiness; test the production library, not just Vite imports.
- Editor IDs are internal. Preserve reserved-namespace checks and never emit IDs
  in saved XML. A rendered editable target must uniquely map to model content with
  matching text and child structure. Do not loosen these guards to work around an
  unsuitable stylesheet; fix the mapping or explicitly refuse the edit.
- Treat XML and stylesheets as trusted integration inputs, not sanitized HTML.
  Do not imply that schema validation is a security boundary or HTML sanitizer.

## Editing and UI behavior

- Accepted edits must preserve schema constraints, selection and undo/redo.
  Plan and validate structural changes before mutating live nodes, record one
  coherent history action, and preserve node identity where required for mapping.
  A model node from an older snapshot is not the current live instance.
- Offsets use UTF-16. Do not split surrogate pairs or discard attributed markup.
  Handle `beforeinput`, paste and composition together; avoid replacing the DOM
  during IME input or capturing browser/native form shortcuts unnecessarily.
- Direct attribute text uses borderless `plaintext-only` contenteditable surfaces;
  restricted choices remain selects. Keep attribute drafts outside XML until
  validated, preserve caret/range history and isolate their shortcuts from the
  document commands. Never paste markup or newlines into these values.
- Unsupported or refused edits use the established edit-error notification path,
  not silent returns that look like success. Preserve public error payloads.
- Only show commands that have implementations and applicable configured
  mappings. Temporarily unavailable supported commands may be disabled.
  Context menus and the toolbar must agree on schema eligibility.
- Configure semantic behavior with roles on node entries, not the removed
  top-level `mappings` or `table` configuration. Keep the
  [role reference](../src/jigsaw/readme.md#semantic-node-roles) and demos in
  sync when changing roles or their dependencies.
- Insert new structural elements near the caret at a schema-valid boundary,
  without splitting existing content. A full-block selection may replace the
  block when safe; preserve inline content and XML metadata, and refuse changes
  that would lose data or bypass an insertion template. Inline removal unwraps
  content rather than deleting it. Preserve role-based list shortcuts without
  triggering them for paste or composition.
- Table commands must preserve a valid rectangular grid and spanning cells;
  use row/column and merge/split operations instead of generic cell insertion
  or deletion. Refuse unsupported structures or destructive edits.
- Keep JigsawMD's toolbar controls, dialogs, checkbox treatment, Ubuntu interface
  typography and light/dark palette. Scope chrome styles to `jigsaw-xml`; the
  light-DOM editing surface must remain styleable by the host.
- Preserve per-instance English/Dutch localization, keyboard focus, accessible
  names/live regions, narrow layouts and logical RTL spacing. Menus must remain
  exclusive, dismissible and within viewport bounds without clipping focus rings.

## Verification

Use `npm test -- --runTestsByPath <relevant.spec.ts>` for focused regressions,
`npm run typecheck`, and `npm run build`. The build includes demo, library and
declarations. Run the full `npm test` suite before delivering integrated work.
Do not install packages unless manifests changed or a required tool is missing.

Playwright tests live in `e2e/`. Use `npm run test:e2e -- --project=chromium`
for a focused engine or add a test-file selector; run `npm run test:e2e` for
Chromium, Firefox and WebKit before delivering browser-sensitive work. If the
runner reports missing browsers, install them with
`npx playwright install chromium firefox webkit` (CI uses `--with-deps`).
The configuration builds `dist/lib` and owns a strict loopback fixture server
on port 4187; do not reuse an unrelated server or replace production imports with
development-source imports just to pass a test.

Keep browser tests self-contained and network-local, using public component
properties/events and observable XML output. Exercise actual typing and keyboard
commands where possible, use DOM Range setup for deterministic selections, and
assert undo/redo and error payloads. Cover native XSLT where available and forced
fallback explicitly; skip native-only checks with a clear reason on engines that
no longer implement it. A native skip is not fallback coverage. CI installs all
three engines and retains failure screenshots/traces under
`node_modules/.cache/playwright-results`.

Exercise meaningful editing changes in `demo/recipe/recipe-demo.html` and, when
relevant, `demo/article/article-demo.html` using
`npm run serve -- --port <free-port> --strictPort`. Preserve user-owned servers.
Verify XML save output and undo/redo, not just rendered appearance. For XSLT or
packaging changes, check native and fallback processors and consume `dist/lib`
without a host root helper. Synthetic composition events are useful regression
coverage but do not establish native OS IME compatibility; state this limitation.
Update focused tests, README/editor guide and changelog alongside behavior or API
changes. Never push or deploy as validation.

## Packaging and releases

The public package is `@soesah/jigsaw-xml`. Keep its manifest, lockfile,
repository URL and documented imports consistent. Build declarations from the
public entry point and clean only `dist/types` before emitting; never package
stale Vue or test declarations. After building, `npm run test:release` mocks
publication and verifies the actual tarball and consumer type resolution.
Keep declaration-relative imports ESM-compatible and the CSS subpath typed.
The package regression installs its tarball offline in an isolated consumer and
checks strict side-effect/named/CSS imports with `noUncheckedSideEffectImports`
and node/bundler/Node16/NodeNext resolution, without `skipLibCheck`.

`.github/workflows/ci-release.yml` is the single CI/release pipeline. Preserve
the checked artifact/commit boundary, main-only publishing, pinned actions,
job-scoped permissions, npm trusted publishing and explicit partial-release
recovery. Never publish from PR/develop checks, rebuild a different tarball in
the publishing job, add registry credentials to source, or run the real
`publish` command as a test. Keep external setup and recovery instructions in
the README accurate. Changing publishing identity, destinations or visibility
requires explicit approval.
