# XML model and round-tripping

XML, not editable HTML, is the source of truth. Save serializes the model, and
edits and undo/redo preserve supported XML nodes and attributes. Supply it as
the `xml` content property or `xml-url`; see [integration](integration.md).
Serialization need not preserve attribute order or quote style.

Elements are matched by namespace URI and local name, including qualified or unqualified
local declarations; schema references must resolve in the same or an imported namespace.
Existing declared attributes and XML-namespace
attributes such as `xml:lang` are preserved, as are namespace declarations and
`xsi:schemaLocation`/`xsi:noNamespaceSchemaLocation` metadata. `xsi:type` and
`xsi:nil` are not supported.
Local declarations with the same expanded name are resolved in their parent
context; declarations that remain ambiguous within one parent are refused.
Ambiguous insertion choices are disabled.
Insertion is unavailable when required content or attributes cannot be
constructed unambiguously. XML comments, processing instructions and CDATA are
preserved through save and history. Single-section CDATA text is editable;
ambiguous text/metadata boundaries remain read-only, and formatting/splitting
that would discard metadata is refused. Document types and entity declarations
are rejected before parsing rather than resolved. The editor reserves the `editor` prefix in XSL stylesheets and the
`node-id` attribute in `https://www.front-crafter.nl/jigsaw` in XML.
Use trusted XML and stylesheets.
