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
The browser must support `XSLTProcessor` and the XSLT features used by the
supplied stylesheets.

XSD support is partial: structural checks use the parser's supported element,
sequence, choice, occurrence and substitution-group rules; they are not full
XSD validation of values, facets, attributes or all schema constructs.
Insertion is unavailable when required content or attributes cannot be
constructed unambiguously. XML namespaces, document types, comments and
processing instructions are rejected rather than silently discarded. CDATA is
serialized as text.
Use trusted XML and stylesheets.
