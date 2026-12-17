# Supported XSD schema subset

The schema describes the XML elements, attributes and content that the editor
can validate and construct. Supply XSD via `schema` or `schema-url`; see
[resource loading](integration.md#supplying-inputs) for included schemas.

XSD support is partial. Initialization validates roots, declared attributes,
required values, child order/occurrences and supported typed content before
rendering. Structural checks use the parser's supported element, sequence, choice,
occurrence and substitution-group rules, including recursive complex content.
An abstract element without concrete substitution members cannot appear in XML;
an optional reference can be omitted. Top-level notation declarations are
accepted as metadata, but NOTATION-typed values remain unsupported.
Namespace-only imports resolve only to schemas already supplied through explicit
locations elsewhere in the loaded graph; namespace URIs are never fetched.
Boolean attributes support the four XSD
lexical values, including named or inline restrictions without facets; boolean
element content, boolean facets and `simpleContent` boolean bases are not supported.
String/integer simple types support
named or inline restrictions with enumeration, length/minLength/maxLength for
strings and min/maxInclusive/min/maxExclusive for exact integers. The same
rules cover `xs:anyURI` and `xs:positiveInteger`; URI whitespace is collapsed
for facet comparisons but the original text is preserved. Validation does not
fetch the URI or check that it identifies an available resource.
Positive integers must be greater than zero and use the integer controls.
The same
supported value restrictions apply to DOM editing, find/replace and attributes;
insertion is hidden when a valid initial value cannot be constructed. Elements
may extend a named complex type via `complexContent/extension`, inheriting its
mixed content, particles and attributes; extension particles follow the base
particles. `simpleContent/extension` supports string/integer bases and inherited
attributes; `simpleContent/restriction` supports attribute-free complex bases.
Named `attributeGroup` declarations and nested references within the same schema
are supported, including on complex and simple content extensions. References
must resolve within the schema's target namespace or an imported namespace; duplicate or cyclic groups
are rejected.
Named model groups and references are supported. A limited `xs:redefine`
supports a single self-reference in model or attribute groups when the target
schema has no dependencies. `xs:language`, `xs:NCName` and `xs:NMTOKEN`, and
string unions are supported; `xs:token` uses whitespace-collapsed value comparisons
without changing stored text. `xs:NMTOKENS` and `xs:IDREFS` require nonempty
whitespace-separated lists, and list length facets count items. `xs:ID` attributes
must be unique across the document; `xs:IDREF` and `xs:IDREFS` targets must exist
in the complete document, including forward references. Reference types in
unions and default/fixed reference values are unsupported.
ID-typed element content is unsupported. Optional attribute defaults are checked
but not inserted into the model. Fixed values are supported for string,
integer, boolean and decimal attributes and for supported string and integer
simple-content elements, including named types and references. Validation uses
the XSD value space, so equivalent numeric and boolean spellings are accepted.
Optional fixed attributes may be omitted or removed; required ones must be
present. An empty fixed element is valid under XSD value-constraint semantics;
the implied value is not inserted into the XML model or serialized. An
`xs:any` wildcard with
`processContents="skip"` may be omitted when its enclosing content model allows
it. Actual wildcard-matched elements are explicitly refused; other wildcards
are rejected.
`complexContent/restriction`, pattern and whitespace
facets, other built-in types, identity constraints, fixed values for float,
duration, date/time and complex-content types,
nillability and cyclic or unimported base types are not supported. Unsupported
constraints fail initialization explicitly, rather than passing as unconstrained
values. This is not full XSD validation.

## Design and limitations

The [editor guide](jigsaw-xml.md) describes
[node roles](roles.md#semantic-node-roles), editing operations,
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
losing structure or attributes. See [the model overview](https://github.com/Soesah/JigsawXML/blob/develop/src/jigsaw/document/complex-document.md)
for how rendering and editing connect.
