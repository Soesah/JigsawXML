# Jigsaw

Jigsaw is a standalone browser editor for XML, displayed through an XSL
stylesheet and constrained by the structural rules understood from an XSD.
The XML model, not the transformed HTML, is the source of truth.

## Usage

Install the Jigsaw plugin with a Vuex store as in `src/main.ts`, then provide
URLs for the XML, stylesheet, schema and node-label configuration:

```vue
<jigsaw
  xml="/document.xml"
  stylesheet="/document.xsl"
  schema="/document.xsd"
  config="/config.json"
  @save="saveXml"
/>
```

The `save` event carries the serialized XML string. The host is responsible
for persistence. Loading failures and rejected edits are displayed in the
editor. Only one editor should be mounted per Vuex store.

The toolbar provides undo, redo, schema-aware insertion and removal, find and
replace, document word count and rendered heading outline, and settings for
light/dark/system appearance, English/Dutch interface language, spellcheck and
an optional live word count.
Settings last for the mounted editor instance. Spellcheck uses the document's
`xml:lang` when present. Ctrl/Cmd+Enter emits `save`. A host may pass
`save-status="saving"`, `"saved"`, or `"error"`; this is display-only and
must reflect the host's actual persistence result.

Find and replace operates on XML text rather than rendered HTML. Matches are
literal and limited to individual mixed-content or string-typed XML text nodes;
it does not search attributes, numeric values or across element boundaries. Replacements preserve XML structure and
form one undo action. The editor does not validate XSD text facets or all
datatype constraints. Formatting, link, image, table and source-editing
controls from JigsawMD are not offered: XML schemas and XSL transformations do
not define a general mapping for those actions, and the editor cannot safely
invent that mapping. No image upload integration is supplied.

## Editing

Mapped XSD string and mixed-content elements support text editing and
plain-text paste. Enter splits a compatible mixed-content block; Backspace and
Delete merge adjacent compatible blocks at their boundaries when the schema
allows it. Undo and redo cover accepted text and structural edits, including
keyboard shortcuts. The breadcrumb selects an element; the toolbar can insert
a safely constructible child or remove a selected element where permitted.
Formatting controls and attribute editing are not implemented.

XSL output must map each editable XML element to one rendered element, with
the same text and directly mapped element children. Generated wrappers,
duplicate mappings and transformations that change the text are not editable.
Jigsaw uses the browser's native `XSLTProcessor` when available. Otherwise it
loads `xslt-polyfill` and waits for its WebAssembly engine before starting the
editor. The fallback is a stopgap for XSLT 1.0, not full XSLT support. In
Chrome testing, external `xsl:include`, `xsl:import` and `document()` resources
failed with the fallback; use self-contained stylesheets. The included recipe
and enrichment stylesheets are self-contained.

The fallback requires the polyfill script to be permitted by `script-src` and
WebAssembly compilation to be allowed (for example, `'wasm-unsafe-eval'` in
Chrome's `script-src`). The repository's App Engine and Go server configuration
does not set a Content Security Policy; deployment proxies may set their own.
The fallback script is loaded only when needed and is approximately 1.46 MB
(525 KB gzipped). Initialization and transform failures are displayed in the
editor. Reload the page after correcting a failed polyfill initialization.
The host must also serve the XML, XSD, XSL, config and
`/editor-xsl-transform.xsl` URLs. The current Go static routes do not expose
the root-level editor assets from `dist`; unrecognized paths serve the app
shell instead.

XSD support is partial: structural checks use the parser's supported element,
sequence, choice, occurrence and substitution-group rules; they are not full
XSD validation of values, facets, attributes or all schema constructs. Elements
may extend a named complex type via `complexContent/extension`, inheriting its
mixed content, particles and attributes; extension particles follow the base
particles. `complexContent/restriction`, `simpleContent`, attribute groups,
wildcards and cyclic or external base types are not supported. Existing XML is
not fully schema-validated on load; structural constraints govern editing.
Elements are matched by namespace URI and local name, including qualified or unqualified
local declarations; schema references to external namespaces are unsupported
except XML-namespace attributes. Existing declared attributes and XML-namespace
attributes such as `xml:lang` are preserved, as are namespace declarations and
`xsi:schemaLocation`/`xsi:noNamespaceSchemaLocation` metadata. `xsi:type` and
`xsi:nil` are not supported.
Imports and scoped declarations with conflicting names are not generally
supported; ambiguous insertion choices are disabled.
Insertion is unavailable when required content or attributes cannot be
constructed unambiguously. XML document types, comments and processing
instructions are rejected rather than silently discarded. CDATA is serialized
as text. The editor reserves the `editor` prefix in XSL stylesheets and the
`node-id` attribute in `https://www.front-crafter.nl/jigsaw` in XML.
Use trusted XML and stylesheets.
