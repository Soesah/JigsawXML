# Integration, resource loading and security

## Usage

Import the component and CSS, then set the `xml`, `schema`, `stylesheet` and
optional `config` properties as described in the [main README](../README.md).
These properties are document contents. Alternatively, set `xml-url`,
`schema-url`, `stylesheet-url` and optional `config-url` attributes (or their
`xmlUrl`/`schemaUrl`/`stylesheetUrl`/`configUrl` properties) for editor-owned
relative resource loading. Editor config is the existing encompassing node,
mapping and value configuration; no fifth file is required. Shared request
headers can be assigned through `requestHeaders`. Explicit content overrides
its URL; set text content to `null`, or `config` to `undefined`, to clear that
override. Input changes/disconnection cancel pending fetches, and HTTP/JSON
failures report the affected resource without including credential data.
The `save` event carries
serialized XML in `event.detail.xml`; the host handles persistence. Initialization
and edit failures are reported through the `error` event as well as displayed
in the editor. Each element maintains its own state.

Set `locale` or the `locale` attribute to a BCP 47 language tag to change the
interface language; English and Dutch are bundled. The per-instance
`translations` property accepts partial catalogs and an optional text direction.
See [Interface language](editor-api.md#interface-language) for fallback,
typed keys and examples. Configured labels, help and XML content remain host-owned.

## Supplying inputs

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

## Rendering and browser requirements

Editor chrome (toolbars, breadcrumbs, menus, attribute panels, dialogs, loading
and status messages) lives in an open shadow root. Page-level button, label and
other element rules do not style those internals. Existing CSS or DOM queries
targeting light-DOM chrome must be migrated; internal classes are not a public
customization API. The component's properties and composed public events are unchanged.

The transformed document remains in slotted light DOM so native document
selection and ordinary host stylesheets still apply to XSL output. Scope document
presentation CSS to `jigsaw-xml .jigsaw-content`. Keep importing the package CSS
for the host, document editing surfaces and bundled font; chrome styles are also
bundled inside the shadow root. Theme variables inherit from the host.

The enrichment stylesheet is bundled into the component; no root-level helper
asset is needed. The browser must be allowed
to fetch the supplied files and, when needed, load the XSLT polyfill and
compile WebAssembly. See [the editor guide](jigsaw-xml.md) for
configuration, supported schema operations, CSP requirements and limitations.

Jigsaw uses the browser's native `XSLTProcessor` when available. Otherwise it
loads `xslt-polyfill` and waits for its WebAssembly engine before starting the
editor. The fallback is a stopgap for XSLT 1.0, not full XSLT support. In
Chrome testing, external `xsl:include`, `xsl:import` and `document()` resources
failed with the fallback; use self-contained stylesheets. The included recipe
and enrichment stylesheets are self-contained.

The fallback requires the polyfill script to be permitted by `script-src` and
WebAssembly compilation to be allowed (for example, `'wasm-unsafe-eval'` in
Chrome's `script-src`). The host and deployment proxy control the CSP.
The fallback script is loaded only when needed and is approximately 1.46 MB
(525 KB gzipped). Initialization and transform failures are displayed in the
editor. Reload the page after correcting a failed polyfill initialization.

## Trust boundary

XML and stylesheets are trusted integration inputs. The editor does not
sanitize HTML or URLs, and schema validation is not a security boundary.
DTDs and external entities are rejected rather than resolved. See [XML](xml.md)
and [stylesheets](stylesheet.md).
