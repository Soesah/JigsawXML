# Jigsaw XML editor

JigsawXML is a browser-only, framework-independent `<jigsaw-xml>` Web Component
for editing XML with an XSD schema and an XSLT presentation. The XML model is
the source of truth; the host handles persistence.

The editor offers schema-aware editing, undo/redo, configurable controls and
localization. XSD support is partial, and XML and stylesheets must be trusted:
the editor is not a full XSD validator or an HTML sanitizer.

## Installation

Install the published npm package:

```sh
npm install @soesah/jigsaw-xml
```

In a browser application with a bundler, register the element and load its CSS:

```html
<jigsaw-xml
  xml-url="./document.xml"
  schema-url="./schema.xsd"
  stylesheet-url="./stylesheet.xsl">
</jigsaw-xml>
```

```js
import '@soesah/jigsaw-xml';
import '@soesah/jigsaw-xml/style.css';

const editor = document.querySelector('jigsaw-xml');
editor.addEventListener('save', ({ detail }) => {
  console.log(detail.xml); // The host persists XML, then calls editor.markSaved(detail.revision).
});
editor.addEventListener('error', ({ detail }) => console.error(detail.message));
```

Alternatively, supply `xml`, `schema`, `stylesheet` and optional `config`
properties directly. See the [integration guide](docs/integration.md) for
loading, security and persistence, and the [element API](docs/editor-api.md)
for properties and events.

## Run the demos

In a source checkout with Node.js 20.19+ or 22.12+:

```sh
npm ci
npm run serve
```

Open <http://127.0.0.1:8484/> for the recipe, article and DITA topic demos.
Save displays XML without persisting it. The DITA demo uses the official OASIS
DITA 1.3 Base topic schema, subject to the editor's partial XSD support.
See the [demo guide](docs/dita-demo.md) for details and schema notices.

## Documentation

Start with the [documentation hub](docs/jigsaw-xml.md) for XML, schema,
stylesheets, configuration, roles, editing, API, integration and development.
The [development guide](docs/development.md) covers testing and releases.

## History and licensing

See [CHANGELOG.md](CHANGELOG.md) for a summary of the verified project
evolution and current limitations. It is not a transcript or a release
history for the original application.

The history contains the available first-parent commits touching the former
`src/editor` and `src/jigsaw` directories, in order, filtered to editor files
and the included demo assets. Commits have new hashes and Carl Giesberts as
author and committer; original messages and co-author trailers are retained.
Unrelated application files, other branches, original merge topology, and the
recipe collection are not included. Historical revisions are provided for
context and are not guaranteed to build independently.

The editor is licensed under the [MIT License](LICENSE). The JigsawMD-derived
assets retain their MIT notice in `src/jigsaw/assets/JigsawMD-LICENSE`; the
Ubuntu font retains its licence and notice in `src/jigsaw/assets`; the bundled
XSLT polyfill is BSD-3-Clause, with its notice in
`third-party/xslt-polyfill-LICENSE`. Installed dependencies carry their own
licenses in `node_modules`.
