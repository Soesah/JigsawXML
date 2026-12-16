# Demo pages and DITA topic

## Run the demo

Use Node.js 20.19+ or 22.12+:

```sh
npm ci
npm run serve
```

Open <http://127.0.0.1:8484/> to choose the recipe, article or DITA topic demo, or visit
`/recipe/recipe-demo.html`, `/article/article-demo.html` or `/dita/dita-demo.html` directly. The recipe
is synthetic. Save displays XML
on the page; it does not persist data. The article demo includes node labels,
placeholders, attribute help, formatting and table roles, and references an external sample image.
Its `<codeblock>` maps directly to an editable `<pre>`, preserving line breaks
and indentation. Each demo's source and fixtures are grouped
under `demo/recipe/`, `demo/article/` and `demo/dita/`; the editor library is under
`src/jigsaw/`.

The DITA demo loads the unmodified [OASIS DITA 1.3 Base topic schema](https://docs.oasis-open.org/dita/dita/v1.3/os/part1-base/base-grammars/schema-url/base/xsd/basetopic.xsd)
and its local dependencies; see the [schema notices](https://github.com/Soesah/JigsawXML/blob/develop/demo/dita/oasis-dita-1.3/NOTICE.html).
JigsawXML supports only part of that schema: for example, elements matched by
wildcards are refused. It is not a complete DITA validator; validate
production documents separately with the appropriate official grammar.

## Demo pages

From a source checkout, run `npm run serve` and choose a demo at
<http://localhost:8484/>. The recipe page (`/recipe/recipe-demo.html`) gives the editor relative URLs for
the XML, XSD, XSL and editor configuration grouped under `demo/recipe/`.
The toolbar's Save button displays the serialized XML below the editor rather
than persisting it. Reloading restores the sample.

The article page (`/article/article-demo.html`) uses the supplied files grouped under `demo/article/` and a
configuration with labels, placeholders, attribute help, formatting and table roles.
Table cells support context-menu merge/split and a schema-defined alignment attribute.
Its sample image points to an external URL. Its `<codeblock>` maps directly to
an editable `<pre>`; Enter inserts a line break without splitting the XML node.

The DITA topic page (`/dita/dita-demo.html`) uses the OASIS DITA 1.3 Base
topic schema, with the editor's partial XSD support, not complete DITA validation.
See the grammar and compatibility limitations above.

## DITA example inputs

The original sample in `demo/dita/topic.xml` contains a topic ID, title,
short description, body, sections, lists and an empty paragraph. The empty
paragraph has a localized visual placeholder and stays empty in saved XML until
edited. `config.json` supplies node labels and roles; `topic.xsl` maps the
sample's supported elements to article-styled HTML. The `section` element uses
the opt-in `blockContainer` role so that block-only section instances support
paragraph editing despite their mixed XSD type. Sections containing direct text
or other non-block content retain mixed-content behavior. This does not change
the DITA schema or imply support for all mixed DITA elements. Enter in a final
empty paragraph can create a following section containing a new empty paragraph,
which receives focus. The demo also prefers inserting a section title first.
Configured DITA elements appear directly in Insert and breadcrumb menus;
other schema-valid insertion choices are available under More.
The unmodified OASIS
schema and its relative dependencies are stored under
`demo/dita/oasis-dita-1.3/base/xsd/`.

The example stylesheet and role configuration cover selected topic elements,
not every element in the official grammar. An element accepted by the schema
is not necessarily rendered as an editable surface. Validate production
documents separately with an appropriate DITA validator; JigsawXML refuses
unsupported content rather than providing complete DITA validation.
