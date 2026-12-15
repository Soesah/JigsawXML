# Jigsaw XML editor

A browser-based Web Component for XML documents, rendered using XSLT and
constrained by the XSD structures supported by Jigsaw.

The XML model is the source of truth: XSD supplies the structural rules
Jigsaw understands, and XSLT supplies the presentation. Jigsaw enriches the
stylesheet to associate rendered elements with XML nodes; it accepts edits
only where that association and the resulting structure are safe. This is
not a general-purpose XSD validator or arbitrary HTML editor.

The interface includes schema-aware insertion and deletion, an attribute
side panel, undo/redo, search and replace, word count, display settings and
configurable help. Rich-text controls use explicit roles on configured schema
nodes; structured item splitting requires an explicit configuration.
The logo menu's **Enter fullscreen** action expands the editor to the browser
viewport while keeping browser controls visible. Use **Exit fullscreen** or Escape to exit; availability
depends on browser popover support and the host page.
The paragraph role resolves a required choice when exactly one viable branch
contains it, and lets list buttons turn compatible lists back into paragraphs.
**Configuration migration:** top-level `mappings` and `table` are no longer
accepted. Assign their semantic roles to node entries instead; see the
[semantic role reference](src/jigsaw/readme.md#semantic-node-roles).
Configured tables also offer a size picker and schema-checked row and column
insertion and deletion. These operations adjust spanning cells when allowed by
the schema. Compatible adjacent cells can be
merged or directionally split from the context menu.
Cell alignment is an attribute when supplied by the schema.
Configured sections support schema-checked indent/outdent, heading-to-paragraph
splitting, and creating a sibling section from a final empty paragraph. The
article schema allows nested sections only after their parent's body blocks.
The toolbar's Insert menu lists schema-valid additions for the current element
and its ancestors, and is hidden when none are available. With an entire block
selected, inserting a compatible text block or list replaces it without dropping
its content, subject to schema and metadata checks.
Rich clipboard HTML can be mapped to configured XML roles, including nested lists,
tables, inline formatting and headings in required section wrappers. Unmapped attributes
are ignored; headings fall back to paragraphs when needed to preserve order,
and unsupported structures may be refused to preserve content. See
[rich-text paste](src/jigsaw/readme.md#rich-text-paste).
Mouse-drag selections across compatible adjacent editable blocks, such as
paragraphs, list items and recipe steps, support text replacement, rich paste
and formatting when the schema and XML metadata permit.
The Delete menu lists only removable elements in that same context. Toolbar,
breadcrumb and right-click deletion actions respect required nodes and minimum
occurrences, and are checked again when invoked.
Backspace can also remove an otherwise empty item when schema and content
checks permit, returning the caret to the preceding item's last mapped field.
In the editing view, Left/Right cross editable-field boundaries and Up/Down
follow the nearest visual line, including across structured items. Native
in-field movement, selections and modified shortcuts remain available.
The toolbar's Attributes button toggles a panel over the right side of the
document inside the editor. Valid edits are applied immediately; invalid values
remain in the panel until corrected and do not change the XML.
For nodes with the `link` role, the toolbar and Attributes action open a link
dialog instead. It edits the schema-checked destination and plain link text;
nested markup is preserved. See [links](src/jigsaw/readme.md#links).
Node configuration can supply labeled value choices, including restrictive
category selects or advisory suggestions. Existing unlisted values remain
intact and are clearly marked. See [value configuration](src/jigsaw/readme.md#labeled-values-and-restrictions).

Empty editable elements can show visual-only, localized hints using a node
configuration `placeholder`, for example `{ "node": "amount", "name": "Amount",
"placeholder": { "en": "e.g. 200 g", "nl": "bijv. 200 g" } }`. Hints are not
part of the XML or undo history. See [placeholders](src/jigsaw/readme.md#placeholders).
It can also provide schema-checked XML insertion templates for new elements;
see [insertion templates](src/jigsaw/readme.md#insertion-templates).
Configured element and attribute help expands inline in context menus; attribute
help is also available beside full-width fields in the Attributes panel.
Raw attribute output and provably built-in attribute-template dispatch are
automatically mapped where their source is unambiguous, including recipe
servings, time and category; explicit markers remain supported.
Values are editable as borderless contenteditable text (or restricted-choice menus), with
schema/configured-choice checks and caret-aware history.
Choice menus include an action to open the owning element's attributes panel.
Invalid drafts never replace saved XML; see [stylesheet mappings](src/jigsaw/readme.md).
The active document editing target uses a thin, subtly rounded dashed green
outline, without a focus background fill. `--document-focus` can adapt its color to host-rendered content;
light/dark defaults and a forced-color system highlight are included.
Blocked edits show an accessible warning at the editor's bottom right for two
seconds; unexpected edit failures use an error notification. Public error events
continue to be emitted.
The optional live word count appears at the end of the breadcrumb bar; save
status remains above the document.
Document info includes a friendly, namespace-aware table of block-level XML
node counts rather than a rendered heading outline; generated HTML is excluded.

## Run the demo

Use Node.js 20.19+ or 22.12+:

```sh
npm ci
npm run serve
```

Open <http://127.0.0.1:8484/> to choose the recipe, article or DITA topic demo, or visit
`/recipe/recipe-demo.html`, `/article/article-demo.html` or `/dita/dita-demo.html` directly. The recipe
is synthetic and does not require the original recipe server. Save displays XML
on the page; it does not persist data. The article demo includes node labels,
placeholders, attribute help, formatting and table roles, and references an external sample image.
Its `<codeblock>` maps directly to an editable `<pre>`, preserving line breaks
and indentation. Each demo's source and fixtures are grouped
under `demo/recipe/`, `demo/article/` and `demo/dita/`; the editor library remains under
`src/jigsaw/`. Previous root-level demo and fixture URLs are no longer available.

The DITA demo loads the unmodified [OASIS DITA 1.3 Base topic schema](https://docs.oasis-open.org/dita/dita/v1.3/os/part1-base/base-grammars/schema-url/base/xsd/basetopic.xsd)
and its local dependencies; see the [schema notices](demo/dita/oasis-dita-1.3/NOTICE.html).
JigsawXML supports only part of that schema: for example, elements using
wildcard content are refused. It is not a complete DITA validator; validate
production documents separately with the appropriate official grammar.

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

## Integrate

Import the package once to register `<jigsaw-xml>`. Supply document contents
directly, or let the editor fetch XML, XSD, XSL and optional editor config.
Persistence still belongs to the host:

```js
import '@soesah/jigsaw-xml';
import '@soesah/jigsaw-xml/style.css';

const editor = document.querySelector('jigsaw-xml');
editor.addEventListener('save', async (event) => {
  const { xml, revision } = event.detail;
  await persistXml(xml); // supplied by the host
  editor.markSaved(revision);
});
editor.addEventListener('error', (event) => {
  console.error(event.detail.phase, event.detail.message);
});
editor.xml = xmlText;
editor.schema = xsdText;
editor.schemaIncludes = { 'common.xsd': commonXsdText }; // optional, host supplied
editor.stylesheet = xslText;
editor.config = configObject; // optional, defaults to []
```

For editor-owned loading, supply relative URLs as attributes:

```html
<jigsaw-xml
  xml-url="./recipe.xml"
  schema-url="./recipe.xsd"
  stylesheet-url="./recipe.xsl"
  config-url="./config.json">
</jigsaw-xml>
```

The equivalent properties are `xmlUrl`, `schemaUrl`, `stylesheetUrl` and
`configUrl`. The fourth, optional JSON file is **editor config**: the existing
node labels, value choices, roles and splitting configuration, not a new
format or fifth resource. Omitting it uses `[]`. Relative URLs resolve against
the element's document base URI. External XSL includes/imports and XSLT
`document()` loading are not supported.

Assign shared HTTP headers with the `requestHeaders` property before supplying
URLs (or in the same JavaScript turn):

```js
editor.requestHeaders = { Authorization: `Bearer ${accessToken}` };
editor.xmlUrl = './recipe.xml';
editor.schemaUrl = './recipe.xsd';
editor.stylesheetUrl = './recipe.xsl';
editor.configUrl = './config.json';
```

`requestHeaders` accepts `HeadersInit`; assignment copies the headers, and its
getter returns a copy. Reassign to apply changes, or assign `undefined` to clear.
Do not put credential headers into markup, committed demo config or logs.
Headers apply only to same-origin resource and XSD dependency requests, not the
bundled/lazy XSLT runtime. Cross-origin requests omit these headers and browser
credentials and require the remote server to allow CORS. All editor resource
requests reject redirects rather than forwarding credentials to a new location.

Explicit `xml`, `schema`, `stylesheet` and `config` contents take precedence over
their corresponding URLs, even when both are supplied. No overridden URL is
fetched. Set a text-content property to `null` to return to its URL, and set
`config = undefined` to return to `configUrl` or `[]`. An explicit empty string
is still supplied content and is validated, not replaced by a URL. URL getters
reflect the attributes; content getters expose the original supplied/loaded
sources, not live edits. `getCurrentXML()` serializes the live model without
emitting `save`; like `save()`, it throws before readiness.

The editor automatically loads XSD `xs:include`, `xs:import` and restricted `xs:redefine` resources.
Locations resolve against the referring schema URL, or the document base URI
when the main schema is supplied directly. The optional `schemaIncludes`
property maps literal `schemaLocation` strings to XML text and overrides the
corresponding fetch, including for imports. Includes must have the same target
namespace; imports must declare a different matching namespace. Schemas in the
same nonempty namespace must have matching form defaults. Redefinition supports
model and attribute groups with a single self-reference, targeting a schema
without dependencies. Chameleon includes, `xml:base`,
cycles, missing locations, duplicate declarations and more than 100 referenced
schemas are rejected. The property is copied;
replace it to change includes or set it to `undefined` to clear it. Changing it
reinitializes the editor and invalidates pending saves.

`save` is a bubbling, composed `CustomEvent<{ xml: string, revision: number }>`.
After the host successfully persists that exact snapshot, call
`markSaved(revision)`. It returns `false` for unknown, already acknowledged,
older or invalidated revisions. Acknowledging an older in-flight save never
marks subsequent edits clean; if later content was already acknowledged, the
older acknowledgement is ignored. The host must also ensure its persistence
backend does not overwrite a newer save with an older one.

For publication failures, call `editor.setValidationErrors(revision, errors)`
with the revision sent to the CMS and an array such as
`[{ message: 'Title is required', path: [0] }, { message: 'Publication failed' }]`.
Each optional `path` is a zero-based sequence of **element-child** indexes from
the XML root (`[]` identifies the root); it must refer to the submitted XML,
not the rendered HTML. Errors for uniquely rendered elements are navigable;
others remain visible as text. Messages are displayed as text, not HTML.
The method returns `false` without changing the display if the revision is stale
or the editor is not ready. Invalid messages or paths throw; `[]` clears the
errors for the current revision. Any subsequent document change clears them.
This feedback does not persist or acknowledge a save.

`documentchange` bubbles and is composed with `{ xml, revision, dirty }` after
accepted changes, including undo/redo; refused and no-op edits do not emit it.
`dirtychange` bubbles and is composed with `{ dirty, revision }` only when
the dirty state changes. `dirty` compares current serialized XML with the last
acknowledged save (or the initially loaded model), so undoing back to that
content becomes clean. `revision` advances for each distinct model change and
is specific to this element. Reinitialization invalidates pending save
revisions and starts a clean baseline; before readiness `dirty` is false.
Reading XML or setting `saveStatus` does not acknowledge persistence.

`error` is a
bubbling, composed `CustomEvent<{ message: string, error: unknown, phase:
'initialize' | 'render' | 'edit', resource?: 'xml' | 'schema' | 'stylesheet' |
'config', status?: number }>`. Resource failures use phase `initialize`, identify
the resource, and include HTTP status when available. They do not expose request
headers, URL query strings or response bodies. A `ready` event fires after successful
initialization and the first render. The `save()` method emits `save`;
calling it before readiness throws. `saveStatus` (`'saving'`, `'saved'`,
`'error'`, or `null`) is display-only, and `projectUrl` provides an optional
HTTP(S) About link. Changing document contents, resource URLs, editor config or
headers reinitializes the editor, aborting pending fetches and suppressing stale
results/errors. Disconnecting also cancels pending loading; reconnecting reloads.
Assign related properties together in the same JavaScript turn. Do not replace
them while there are unsaved edits unless discarding those edits is intended.
Each element manages its own editor instance.

### CMS link and image pickers

The link and image dialogs accept URLs directly. Hosts can enable search for
either kind; the editor displays the results and the user selects one:

```js
editor.pickerCapabilities = { link: true, image: true };
editor.addEventListener('jigsaw-picker-search', (event) => {
  const { kind, query, respondWith } = event.detail;
  respondWith(cms.search(kind, query)); // Promise<Array<{ url, label }>>
});
```

`kind` is `link` or `image`; `cms` is host-provided. Flags default to false;
changes apply the next time a dialog opens. The search event bubbles and is
composed. Call `respondWith` synchronously and at most once per event; return an
array or a promise of an array. A missing or failed provider is reported in the
dialog. Late results are ignored when the
dialog closes, a newer request starts, or the URL/search text changes. Result
URLs still pass the XML schema and configured-value checks on submit.
The former `jigsaw-picker-open` chooser event is no longer dispatched.

Assign `"roles": ["image"]` to an image node; its source defaults to the
unqualified `src` attribute. Override it with `imageAttribute: { name,
namespaceURI }` when needed. Image insertion is offered only where the schema
allows an empty image and all required attributes are editable; the dialog asks
for any additional required attributes. The dialog edits
the source without dropping existing XML; other image attributes remain
available through its Attributes button. The editor does not sanitize URLs or
HTML, or fetch CMS assets on the host's behalf.

For TypeScript consumers, the element class and event map are exported as
`JigsawXML` and `JigsawXMLEventMap`. The former `JigsawElement` and
`JigsawElementEventMap` exports remain as deprecated aliases.

### Host change hooks

Assign `changeHooks` to an array of synchronous callbacks. Each hook matches
an element and its **direct child** by local name and optional `namespaceURI`
(omitted means no namespace). It runs when an existing matching child's text,
including descendant text, changes in an accepted edit:

```js
editor.changeHooks = [{
  element: { name: 'recipe' },
  child: { name: 'title' },
  apply: ({ before, after }) => {
    const slug = before.element.attributes.find(a => a.name === 'slug' && a.namespaceURI === null);
    const slugify = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    if (!slug || slug.value !== slugify(before.child.text)) return [];
    return [{ type: 'setAttribute', name: 'slug', value: slugify(after.child.text) }];
  },
}];
```

`before` and `after` are deeply frozen snapshots with `element.name`,
`element.namespaceURI`, `element.attributes` (expanded names and values), and
`child.name`, `child.namespaceURI`, `child.text`. Both reflect the primary edit
before any derived operations. Return an array of `setAttribute` operations
(`name`, optional `namespaceURI`, `value`) or `removeAttribute` operations
(`name`, optional `namespaceURI`) targeting the matching element. Empty arrays
do nothing. Types `ChangeHook`, `ChangeSnapshot` and `ChangeOperation` are
exported. Reassign `changeHooks` to change callbacks without reinitializing the
editor; `[]` clears them.

The primary edit and all returned operations are checked against supported
schema and configured value constraints before committing as one undoable
action. Operations may update editor-hidden or read-only attributes: those
settings restrict user editing, not host code. Unknown or unsupported
attributes, duplicate updates to the same attribute, invalid values, invalid
output or thrown errors reject the entire edit through the `error` event
(`phase: 'edit'`). Full XSD validation is not available. Hooks do not run on
initialization, undo/redo, their own operations, or when the matched element or
child is inserted, removed or replaced; reentrant edits are rejected.

The demo follows the example above: it changes the slug only when the existing
slug equals the slugified **previous** title. An independently chosen slug is
left alone; equality cannot distinguish an intentional identical custom slug.

### Interface language

The editor defaults to English and includes Dutch. Set the per-instance
`locale` attribute or property to a BCP 47 language tag; the Settings dialog
can also change it. Changes update open controls without reloading the document
or discarding drafts and history. Removing the attribute restores English.
`lang` and text direction are applied to editor chrome, not the document.

```js
editor.locale = 'nl-BE';
editor.translations = {
  'nl-BE': { messages: { save: 'Bewaren' } },
  ar: { direction: 'rtl', messages: { save: 'Save' } },
};
```

`translations` is a per-instance catalog of partial message overrides; reassign
it to update the UI, or assign `{}` to clear it. Translation lookup
tries the exact custom locale, its custom base language, bundled Dutch when
applicable, and finally custom or bundled English. Other messages use English
until supplied. Locale tags are canonicalized; invalid tags, unknown keys and
missing or extra interpolation placeholders are rejected. Exported
`TranslationCatalog` and `TranslationKey` types describe the catalog; the
[message dictionaries](src/jigsaw/i18n.ts) list keys and placeholders.
Direction is inferred from common RTL scripts, which a custom catalog
may override with `direction: 'ltr'` or `'rtl'`.

XML text and host-configured names, choices and help are not translated;
placeholder locale dictionaries are resolved separately.
Underlying model diagnostics and public error payloads remain unchanged.

The component renders into its light DOM, rather than a shadow root, so
document selection and ordinary host stylesheets also apply to XSL output.
Editor chrome styles are scoped to `jigsaw-xml`; hosts should scope their
presentation CSS to `jigsaw-xml .jigsaw-content` to style transformed output.

The enrichment stylesheet is bundled into the component; no root-level helper
asset is needed. The browser must be allowed
to fetch the supplied files and, when needed, load the XSLT polyfill and
compile WebAssembly. See [the editor guide](src/jigsaw/readme.md) for
configuration, supported schema operations, CSP requirements and limitations.

## Design and limitations

The [editor guide](src/jigsaw/readme.md) describes
[node roles](src/jigsaw/readme.md#semantic-node-roles), editing operations,
namespace handling, browser fallback and deployment requirements. In particular,
Jigsaw supports only part of XSD; it does not
implement the whole XSD standard. Initialization validates the supported subset,
including child order/occurrences, context-specific element declarations,
recursive complex content, required attributes, string/integer values,
`xs:anyURI` and `xs:positiveInteger`, and
boolean, decimal, float, duration, dateTime, time and date attributes. Boolean
and these additional typed elements remain unsupported. The additional attribute
types are checked for XML Schema 1.0 lexical validity without converting their
text; facets and configured choices for these types are not supported.
Supported value facets include enumeration, string length limits and integer
bounds; named model and attribute groups, `simpleContent` extensions and limited restrictions are supported.
Optional attribute defaults are validated but never inserted into saved XML.
`xs:ID` attributes are checked for document-wide uniqueness. Other
unsupported types, facets and DTDs are explicitly rejected. XML
comments, processing instructions and CDATA are retained on save and in history.
Ambiguous DOM edits or formatting that could discard these nodes are protected;
single-section CDATA text can be edited. Document types and entity declarations
are rejected before parsing; no DTD or external-entity resolution is supported.
Use trusted XML and stylesheets.

The XSLT fallback is intended for self-contained XSLT 1.0 stylesheets;
external includes, imports and `document()` resources failed in Chrome
testing. Some selections and edits are deliberately rejected to avoid
losing structure or attributes. See [the model overview](src/jigsaw/document/complex-document.md)
for how rendering and editing connect.

## History and licensing

See [CHANGELOG.md](CHANGELOG.md) for a summary of the verified project
evolution and current limitations. It is not a transcript or a release
history for the original application.

The history contains the available first-parent commits touching the former
`src/editor` and `src/jigsaw` directories, in order, filtered to editor files
and the included demo assets. Commits have new hashes and Carl Giesberts as
author and committer; original messages and co-author trailers are retained.
Unrelated application files, other branches, original merge topology, and the
recipe collection are not included. Historical revisions are provided for
context and are not guaranteed to build independently.

The editor is licensed under the [MIT License](LICENSE). The JigsawMD-derived
assets retain their MIT notice in `src/jigsaw/assets/JigsawMD-LICENSE`; the
Ubuntu font retains its licence and notice in `src/jigsaw/assets`; the bundled XSLT polyfill is BSD-3-Clause, with its notice in
`third-party/xslt-polyfill-LICENSE`. Installed dependencies carry their own
licenses in `node_modules`.
