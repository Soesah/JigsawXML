# Demo pages and standards profiles

## Run the demos

Use Node.js 20.19+ or 22.12+:

```sh
npm ci
npm run serve
```

Open <http://127.0.0.1:8484/> to choose a demo, or visit a page directly:

| Demo | Page | Source and fixtures |
| --- | --- | --- |
| Recipe | `/recipe/recipe-demo.html` | `demo/recipe/` |
| Article | `/article/article-demo.html` | `demo/article/` |
| DITA topic | `/dita/dita-demo.html` | `demo/dita/` |
| DocBook | `/docbook/docbook-demo.html` | `demo/docbook/` |
| JATS | `/jats/jats-demo.html` | `demo/jats/` |

Each page supplies relative URLs for its XML, XSD, XSLT and editor configuration.
Save displays serialized model XML below the editor without persisting it;
reloading restores the example. The editor library is under `src/jigsaw/`.

The DITA, DocBook and JATS configurations label every element and attribute used
in their sample XML. Shared ID, language and link labels use
[global attribute defaults](configuration.md#global-attribute-defaults), so
the same attribute keeps its name on different elements. Element-specific
configuration can override individual fields without repeating the shared label.
These labels do not imply additional schema or rendering support.

## Recipe and article examples

The recipe is synthetic. The article demonstrates node labels, localized
placeholders, attribute help, formatting and table roles. Its table cells support
context-menu merge/split and a schema-defined alignment attribute. Its sample
image uses an external URL. The article's `<codeblock>` maps directly to an
editable `<pre>`: Enter inserts a line break without splitting the XML node,
preserving line breaks and indentation.

## DITA 1.3 Base topic

The DITA demo loads the unmodified
[OASIS DITA 1.3 Base topic schema](https://docs.oasis-open.org/dita/dita/v1.3/os/part1-base/base-grammars/schema-url/base/xsd/basetopic.xsd)
and its relative dependencies from `demo/dita/oasis-dita-1.3/base/xsd/`.
See the adjacent
[schema notices](../demo/dita/oasis-dita-1.3/NOTICE.html).
JigsawXML supports only part of that schema: for example, elements matched by
wildcards are refused. This is not a complete DITA validator; validate production
documents separately with the appropriate official grammar.

The original sample in `demo/dita/topic.xml` contains a topic ID, title,
short description, body, sections, lists and an empty paragraph. The empty
paragraph has a localized visual placeholder and stays empty in saved XML until
edited. `config.json` supplies node labels and roles; `topic.xsl` maps selected
supported topic elements to article-styled HTML.

The `section` element uses the opt-in `blockContainer` role so that block-only
section instances support paragraph editing despite their mixed XSD type.
Sections containing direct text or other non-block content retain mixed-content
behavior. This does not change the DITA schema or imply support for all mixed
DITA elements. Enter in a final empty paragraph can create a following section
containing a new empty paragraph, which receives focus. The demo also prefers
inserting a section title first.

Configured DITA elements appear directly in Insert and breadcrumb menus;
other schema-valid insertion choices are available under More. The example
stylesheet and role configuration do not cover every element in the official
grammar. An accepted element is not necessarily rendered as an editable surface;
unsupported content is refused rather than silently treated as unconstrained.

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
the upstream DocBook XSL distribution.

Paragraphs, headings, inline emphasis/code, program listings, list paragraphs
and CALS cells have editable mappings. In list paragraphs, Enter creates another
paragraph, Enter in the final empty paragraph advances to a new list item, and
Enter in that empty item exits the list where the schema permits. These are
editor-core semantic-role behaviors shared with JATS, not DocBook-specific commands.
The table controls create a titled table
and edit rows, columns and rectangular cell spans. `tgroup/@cols` and named
column references are updated together, preserving titles, IDs and surviving
column metadata. The stylesheet renders `namest`/`nameend` and `morerows`;
column widths remain XML metadata rather than being interpreted as CSS.

The exact XSD contains both titled `table` and untitled `informaltable`, with
CALS `tgroup` or HTML-style alternatives. CALS tables may contain multiple
groups, column specifications, named span definitions and nested `entrytbl`.
The demo maps CALS groups, not the alternative HTML table vocabulary or
media-object tables. Existing rectangular groups in untitled tables are also
editable. Named `spanspec`, nested `entrytbl`, footer/section-local column
definitions and irregular geometry remain protected. See
[table commands](editing.md#table-commands) for precise limits.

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

Generic self-contained XSLT and the shared CSS map paragraph, heading, emphasis,
code and literal `th`/`td` output to editable surfaces. Cell text editing is
independent of structural table commands: it uses the same unique source mapping
and text/child checks as paragraphs.

The **Table** entry denotes `table-wrap`; its caption is optional, not a
different table variant. The inner `table` contains an HTML-style grid.
The exact schema also permits direct rows, repeated bodies, column groups and
a footer. The demo maps one sectioned body with an optional header, including
`colspan`/`rowspan`; unsupported structural variants are refused. Table controls
preserve the wrapper's label, caption, ID and footnotes, and create the wrapper
rather than an invalid bare grid. Other unsupported mappings remain protected.
JATS distinguishes list styles using the `list-type` attribute rather than
different element names, so toolbar list conversion is deliberately not mapped.
List paragraphs edit and split within their item. Enter in a final empty
paragraph creates a following list item; Enter in the resulting empty item exits
to a paragraph, splitting the list around remaining items when necessary and
schema-valid. This uses the editor's `paragraph` and `listItem` roles without
list-style mappings or demo-specific Enter handlers. Unsafe transitions that
would discard metadata or violate required content are refused.
List conversion shortcuts are not mapped. Change list type in Attributes.
List and list-item insertion templates explicitly include an empty paragraph;
manually inserted paragraphs and those created by Enter are immediately editable
with a placeholder and restored caret, without saving placeholder whitespace.
The stylesheet keeps list-type branching inside an element-matching template
with named literal-output templates, preserving ordered/bulleted presentation
and provable empty-paragraph mappings without weakening the renderer's guards.

Both vocabularies keep structural containers element-only: DocBook
`article`/`section` and JATS `article`/`body`/`sec` reject direct prose. Their
`para`/`p` and title elements accept mixed content, including some block elements
inside paragraphs. JATS sections require a label or title, but do not require a
paragraph; body content may be empty. Use the actual grammar rather than
assuming every container needs a paragraph or that mixed means inline-only.
