# DocBook and scholarly document demos

Run `npm run serve`, then choose DocBook or JATS from the listing, or open
`/docbook/docbook-demo.html` or `/jats/jats-demo.html`.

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
The convenience XSD does not enforce all required/unique section-title rules.

## JATS Publishing 1.3, MathML disabled

The scholarly article uses a clearly named **restricted editor profile**, not
the complete JATS schema. `demo/jats/jats-editor-profile.xsd` imports the
unmodified official Publishing 1.3 element, XML, XLink and ALI declarations.
The local driver replaces the MathML import with `mathml-disabled.xsd`: its
`math` head is abstract and has no concrete substitution members. MathML is
therefore invalid, including an empty `<mml:math/>`; it is not silently treated
as unconstrained XML or converted to plain text. TeX/formula rendering is not
implemented either. Documents needing mathematics require another integration
profile and suitable processor.

The adjacent [notice](../demo/jats/jats-publishing-1.3/NOTICE.html) identifies the
upstream distribution, public-domain provenance and W3C terms. The profile is
based in part on, but not fully compatible with, ANSI/NISO Z39.96 JATS. The XSD
supporting files are non-normative; this editor does not implement full JATS
validation or publisher-specific editorial policies.

The original fictional article includes journal/article metadata, two authors,
an affiliation, abstract, keywords, nested methods sections, lists, definitions,
code, a table with caption and footnote, acknowledgments and linked references.
The journal and names are illustrative; the placeholder ISSN is not a real
journal identifier. All study observations and counts are explicitly synthetic.
No external article text, image or stylesheet is required.

Generic self-contained XSLT and the shared CSS map paragraph, heading, emphasis
and code content to editable surfaces. Tables are displayed, but spans and table
commands are not configured. Other unsupported mappings remain protected.
JATS distinguishes list styles using the `list-type` attribute rather than
different element names, so toolbar list conversion is deliberately not mapped.
Existing list paragraphs still edit and split within their list item; list-item
conversion shortcuts are not mapped. Change list type in Attributes.

Both vocabularies keep structural containers element-only: DocBook
`article`/`section` and JATS `article`/`body`/`sec` reject direct prose. Their
`para`/`p` and title elements accept mixed content, including some block elements
inside paragraphs. JATS sections require a label or title, but do not require a
paragraph; body content may be empty. Use the actual grammar rather than
assuming every container needs a paragraph or that mixed means inline-only.
