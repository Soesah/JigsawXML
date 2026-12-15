# Document model and rendering

The host provides XML, XSD, XSL and node configuration to Jigsaw.
`ComplexDocument` parses the supported schema and builds a tree of
`ComplexNode` elements, text, CDATA, comments, processing instructions and attributes. Nodes retain their schema,
parent, child order, names and namespace information. XML serialized from
this model, rather than the browser's editable HTML, is emitted on save.

## Rendering and edits

1. Jigsaw transforms the host stylesheet with its bundled enrichment
   stylesheet. The enriched stylesheet emits `editor-id`
   processing instructions containing model node IDs into its output.
2. The model is serialized with temporary namespaced IDs for the transform.
   The DOM renderer reads the output instructions and associates rendered
   elements with model nodes using `data-editor-node-id`.
3. Only uniquely mapped string or mixed-content elements whose rendered text
   and direct mapped children match the model become editable. Accepted text
   and structural changes update the model; undo/redo restores snapshots.
   Save serializes without the temporary IDs.

The output instructions are internal to rendering, not user XML. Input comments,
processing instructions and CDATA retain their kind and order through save and
history, including comments/instructions around the root. CDATA containing `]]>`
is serialized as adjacent legal CDATA sections without changing its text.
Ambiguous DOM mappings (comments/instructions interspersed with text, or adjacent
text/CDATA sections) remain read-only to avoid losing their boundaries; individual
text-node find/replace remains possible. Formatting/splitting/removal that would
discard metadata is refused. Document types are rejected before DOM parsing.
Transformations that duplicate mappings, generate wrappers in editable
content, or change its text cannot be edited safely. The editor guide lists
the [full integration requirements and known limitations](../../../docs/integration.md).
