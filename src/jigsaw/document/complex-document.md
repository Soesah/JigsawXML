# Document model and rendering

Jigsaw loads XML, XSD, XSL and node configuration from the host's URLs.
`ComplexDocument` parses the supported schema and builds a tree of
`ComplexNode` elements, text and attributes. Nodes retain their schema,
parent, child order, names and namespace information. XML serialized from
this model, rather than the browser's editable HTML, is emitted on save.

## Rendering and edits

1. Jigsaw transforms the host stylesheet with
   `/editor-xsl-transform.xsl`. The enriched stylesheet emits `editor-id`
   processing instructions containing model node IDs into its output.
2. The model is serialized with temporary namespaced IDs for the transform.
   The Vue renderer reads the output instructions and associates rendered
   elements with model nodes using `data-editor-node-id`.
3. Only uniquely mapped string or mixed-content elements whose rendered text
   and direct mapped children match the model become editable. Accepted text
   and structural changes update the model; undo/redo restores snapshots.
   Save serializes without the temporary IDs.

The output instructions are internal to rendering, not user XML: input XML
containing processing instructions, comments or a document type is rejected.
Transformations that duplicate mappings, generate wrappers in editable
content, or change its text cannot be edited safely. The editor guide lists
the [full integration requirements and known limitations](../readme.md).
