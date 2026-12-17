# DocBook and scholarly document demos

Run `npm run serve`, then choose the DocBook demo from the listing or open
`/docbook/docbook-demo.html`.

## DocBook 5.0

The technical operations article uses the **unmodified OASIS DocBook 5.0 XSD**,
including its local XML and XLink imports. These files are vendored under
`demo/docbook/oasis-docbook-5.0/`; the adjacent `NOTICE.html` retains the upstream
copyright and redistribution grant and links to the original distribution.
No remote schema request or DTD resolution is needed.

The original sample has article metadata, an abstract, nested sections, ordered
and unordered lists, a program listing, a CALS table, notes and warnings,
cross-references, links and a bibliography. The self-contained XSLT 1.0 and
shared `demo/standards.css` provide a deliberately generic presentation, not
the upstream DocBook XSL distribution. Save displays model XML on the page;
reloading restores the example.

Paragraphs, headings, inline emphasis/code, program listings and list paragraph
content have editable mappings. Unsupported presentation mappings remain
protected rather than converting generated HTML back into XML. The stylesheet
renders the sample's simple CALS table but does not implement CALS spans,
column widths or table-structure commands. Do not infer general DocBook
presentation support from this demonstration.

The configuration supplies explicit insertion templates for common containers
and lists, rather than asking the editor to invent a structure from DocBook's
many valid alternatives. Structural containers reject direct prose; paragraphs
and titles allow mixed content. DocBook paragraphs also permit some block
elements, so mixed content does not mean inline-only content.

The editor validates its supported XSD subset, including unique XML IDs and
resolvable ID references. DocBook's normative RELAX NG and Schematron rules
are not evaluated. DTD-dependent entity attributes, external entities,
XInclude, external stylesheet resources and arbitrary embedded vocabularies
are not supported. Validate production documents independently with the
appropriate official grammar and Schematron rules.
