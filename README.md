# Jigsaw XML editor

A browser-based Vue 3 editor for XML documents, rendered using XSLT and
constrained by the XSD structures supported by Jigsaw.

The XML model is the source of truth: XSD supplies the structural rules
Jigsaw understands, and XSLT supplies the presentation. Jigsaw enriches the
stylesheet to associate rendered elements with XML nodes; it accepts edits
only where that association and the resulting structure are safe. This is
not a general-purpose XSD validator or arbitrary HTML editor.

The interface includes schema-aware insertion and deletion, an attribute
dialog, undo/redo, search and replace, word count, display settings and
configurable help. Rich-text controls and structured item splitting require
explicit mappings to elements in the host schema.

## Run the demo

Use Node.js 20.19+ or 22.12+:

```sh
npm ci
npm run serve
```

Open <http://127.0.0.1:8484/jigsaw-demo.html>. This uses a synthetic recipe
and does not require the original recipe server. Save displays XML on the
page; it does not persist data.

`npm test` runs the editor tests, `npm run typecheck` checks the standalone
TypeScript/Vue code, and `npm run build` builds the demo into `dist/demo` and
the Vue plugin into `dist/lib`. The library build expects Vue and Vuex to be
provided by the host; declarations are generated in `dist/types`. Include
`dist/lib/jigsaw.css` as well as importing the plugin. The editor loads
`xslt-polyfill` only when native XSLT is unavailable.

## Integrate

Register the default plugin exported by `src/jigsaw/index.ts` (or
`dist/lib/jigsaw.js`) with a Vuex store, as in `src/jigsaw/demo/main.ts`.
For a local package installation, import `jigsaw-xml-editor` and
`jigsaw-xml-editor/style.css`; the package remains private until the owner
chooses a license and distribution method.
The host supplies XML, XSD, XSL and configuration URLs, serves
`public/editor-xsl-transform.xsl` (also copied to `dist/lib`) at
`/editor-xsl-transform.xsl`, and handles
the editor's `save` event. Pass an optional `project-url` prop for the About
dialog; no private repository address is assumed. The browser must be allowed
to fetch the supplied files and, when needed, load the XSLT polyfill and
compile WebAssembly. See [the editor guide](src/jigsaw/readme.md) for
configuration, supported schema operations, CSP requirements and limitations.

## Design and limitations

The [editor guide](src/jigsaw/readme.md) describes supported mappings and
editing operations, namespace handling, browser fallback and deployment
requirements. In particular, Jigsaw supports only part of XSD; it does not
fully validate existing XML on load or validate all values and facets. XML
comments, processing instructions and document types are rejected, and
CDATA is serialized as text. Use trusted XML and stylesheets.

The XSLT fallback is intended for self-contained XSLT 1.0 stylesheets;
external includes, imports and `document()` resources failed in Chrome
testing. Some selections and edits are deliberately rejected to avoid
losing structure or attributes. See [the model overview](src/jigsaw/document/complex-document.md)
for how rendering and editing connect.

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

No project-wide license was present in the source repository; the editor is
therefore marked `UNLICENSED` pending the owner's choice. The JigsawMD-derived
assets retain their MIT notice in `src/jigsaw/assets/JigsawMD-LICENSE`; the
bundled XSLT polyfill is BSD-3-Clause, with its notice in
`third-party/xslt-polyfill-LICENSE`. Installed dependencies carry their own
licenses in `node_modules`.
