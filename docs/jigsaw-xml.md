# JigsawXML documentation

JigsawXML is a browser-based WYSIWYG XML Editor. The host provides
XML data, an XSD schema, an XSLT stylesheet and optional editor configuration.
The XML model is the source of truth; XSD supplies the supported structural
constraints, XSLT supplies the presentation, and configuration supplies labels,
editing roles and behavior. Saves serialize the XML model, not rendered HTML.
The host owns persistence. JigsawXML is not a full XSD validator or an HTML
sanitizer; XML and stylesheets must be trusted.

## Guides

- [XML model and round-tripping](xml.md)
- [Supported schema subset](schema.md)
- [Stylesheets and rendering](stylesheet.md)
- [Editor configuration](configuration.md) and [semantic role reference](roles.md)
- [Editing behavior and keyboard controls](editing.md)
- [Integration, resource loading and security](integration.md)
- [Custom element API and events](editor-api.md)
- [Demo pages and standards profiles](standards-demos.md)
- [Development, testing and releases](development.md)

Start with [installation](../README.md#installation) or the
[integration guide](integration.md).
