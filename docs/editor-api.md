# Custom element API and events

Import `@soesah/jigsaw-xml` to register `<jigsaw-xml>`. See the
[integration guide](integration.md) for resource loading and security.

## Properties and methods

| Member | Purpose |
| --- | --- |
| `xml`, `schema`, `stylesheet` | XML, XSD and XSLT text; set to `null` to clear an explicit override. |
| `config` | Optional editor configuration; set to `undefined` to clear its override. |
| `xmlUrl`, `schemaUrl`, `stylesheetUrl`, `configUrl` | URL properties reflected by the corresponding `*-url` attributes. |
| `schemaIncludes` | Optional map of XSD `schemaLocation` strings to supplied schema text. |
| `requestHeaders` | Shared request headers; see [resource loading](integration.md#supplying-inputs). |
| `saveStatus` | Display-only save feedback: `'saving'`, `'saved'`, `'error'` or `null`. |
| `projectUrl` | Optional HTTP(S) link shown in About. |
| `locale`, `translations` | Per-instance interface language and translation overrides. `locale` reflects the attribute. |
| `pickerCapabilities`, `changeHooks` | Host picker search and synchronous change-hook configuration. |
| `dirty` | Read-only comparison with the acknowledged or initial model. |
| `save()` | Emit a `save` event; throws before initialization. |
| `getCurrentXML()` | Serialize the live model without saving; throws before initialization. |
| `markSaved(revision)` | Acknowledge a successfully persisted save snapshot. |
| `setValidationErrors(revision, errors)` | Show publication feedback for a current revision. |

`ready`, `save`, `documentchange`, `dirtychange`, `error` and
`jigsaw-picker-search` are bubbling, composed events. `ready` fires after
successful initialization and the first render.

## Save, change and error events

`save` is a bubbling, composed `CustomEvent<{ xml: string, revision: number }>`.
After the host successfully persists that exact snapshot, call
`markSaved(revision)`. It returns `false` for unknown, already acknowledged,
older or invalidated revisions. Acknowledging an older in-flight save never
marks subsequent edits clean; if later content was already acknowledged, the
older acknowledgement is ignored. The host must also ensure its persistence
backend does not overwrite a newer save with an older one.

For publication failures, call `editor.setValidationErrors(revision, errors)`
with the revision sent to the CMS and an array such as
`[{ message: 'Title is required', path: [0] }, { message: 'Publication failed' }]`.
Each optional `path` is a zero-based sequence of **element-child** indexes from
the XML root (`[]` identifies the root); it must refer to the submitted XML,
not the rendered HTML. Errors for uniquely rendered elements are navigable;
others remain visible as text. Messages are displayed as text, not HTML.
The method returns `false` without changing the display if the revision is stale
or the editor is not ready. Invalid messages or paths throw; `[]` clears the
errors for the current revision. Any subsequent document change clears them.
This feedback does not persist or acknowledge a save.

`documentchange` bubbles and is composed with `{ xml, revision, dirty }` after
accepted changes, including undo/redo; refused and no-op edits do not emit it.
`dirtychange` bubbles and is composed with `{ dirty, revision }` only when
the dirty state changes. `dirty` compares current serialized XML with the last
acknowledged save (or the initially loaded model), so undoing back to that
content becomes clean. `revision` advances for each distinct model change and
is specific to this element. Reinitialization invalidates pending save
revisions and starts a clean baseline; before readiness `dirty` is false.
Reading XML or setting `saveStatus` does not acknowledge persistence.

`error` is a
bubbling, composed `CustomEvent<{ message: string, error: unknown, phase:
'initialize' | 'render' | 'edit', resource?: 'xml' | 'schema' | 'stylesheet' |
'config', status?: number }>`. Resource failures use phase `initialize`, identify
the resource, and include HTTP status when available. They do not expose request
headers, URL query strings or response bodies. A `ready` event fires after successful
initialization and the first render. The `save()` method emits `save`; calling
it before readiness throws.

During initialization, each editor displays a non-modal, localized About-style
loading status. It disappears when initialization succeeds, fails, is replaced,
or the element disconnects; errors continue through the existing error event.
`saveStatus` (`'saving'`, `'saved'`,
`'error'`, or `null`) is display-only, and `projectUrl` provides an optional
HTTP(S) About link. Changing document contents, resource URLs, editor config or
headers reinitializes the editor, aborting pending fetches and suppressing stale
results/errors. Disconnecting also cancels pending loading; reconnecting reloads.
Assign related properties together in the same JavaScript turn. Do not replace
them while there are unsaved edits unless discarding those edits is intended.
Each element manages its own editor instance.

### CMS link and image pickers

The link and image dialogs accept URLs directly. Hosts can enable search for
either kind; the editor displays the results and the user selects one:

```js
editor.pickerCapabilities = { link: true, image: true };
editor.addEventListener('jigsaw-picker-search', (event) => {
  const { kind, query, respondWith } = event.detail;
  respondWith(cms.search(kind, query)); // Promise<Array<{ url, label }>>
});
```

`kind` is `link` or `image`; `cms` is host-provided. Flags default to false;
changes apply the next time a dialog opens. The search event bubbles and is
composed. Call `respondWith` synchronously and at most once per event; return an
array or a promise of an array. A missing or failed provider is reported in the
dialog. Late results are ignored when the
dialog closes, a newer request starts, or the URL/search text changes. Result
URLs still pass the XML schema and configured-value checks on submit.

Assign `"roles": ["image"]` to an image node; its source defaults to the
unqualified `src` attribute. Override it with `imageAttribute: { name,
namespaceURI }` when needed. Image insertion is offered only where the schema
allows an empty image and all required attributes are editable; the dialog asks
for any additional required attributes. The dialog edits
the source without dropping existing XML; other image attributes remain
available through its Attributes button. The editor does not sanitize URLs or
HTML, or fetch CMS assets on the host's behalf.

For TypeScript consumers, the element class and event map are exported as
`JigsawXML` and `JigsawXMLEventMap`. `JigsawElement` and
`JigsawElementEventMap` are also exported as aliases.

### Host change hooks

Assign `changeHooks` to an array of synchronous callbacks. Each hook matches
an element and its **direct child** by local name and optional `namespaceURI`
(omitted means no namespace). It runs when an existing matching child's text,
including descendant text, changes in an accepted edit:

```js
editor.changeHooks = [{
  element: { name: 'recipe' },
  child: { name: 'title' },
  apply: ({ before, after }) => {
    const slug = before.element.attributes.find(a => a.name === 'slug' && a.namespaceURI === null);
    const slugify = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    if (!slug || slug.value !== slugify(before.child.text)) return [];
    return [{ type: 'setAttribute', name: 'slug', value: slugify(after.child.text) }];
  },
}];
```

`before` and `after` are deeply frozen snapshots with `element.name`,
`element.namespaceURI`, `element.attributes` (expanded names and values), and
`child.name`, `child.namespaceURI`, `child.text`. Both reflect the primary edit
before any derived operations. Return an array of `setAttribute` operations
(`name`, optional `namespaceURI`, `value`) or `removeAttribute` operations
(`name`, optional `namespaceURI`) targeting the matching element. Empty arrays
do nothing. Types `ChangeHook`, `ChangeSnapshot` and `ChangeOperation` are
exported. Reassign `changeHooks` to change callbacks without reinitializing the
editor; `[]` clears them.

The primary edit and all returned operations are checked against supported
schema and configured value constraints before committing as one undoable
action. Operations may update editor-hidden or read-only attributes: those
settings restrict user editing, not host code. Unknown or unsupported
attributes, duplicate updates to the same attribute, invalid values, invalid
output or thrown errors reject the entire edit through the `error` event
(`phase: 'edit'`). Full XSD validation is not available. Hooks do not run on
initialization, undo/redo, their own operations, or when the matched element or
child is inserted, removed or replaced; reentrant edits are rejected.

The demo follows the example above: it changes the slug only when the existing
slug equals the slugified **previous** title. An independently chosen slug is
left alone; equality cannot distinguish an intentional identical custom slug.

### Interface language

The editor defaults to English and includes Dutch. Set the per-instance
`locale` attribute or property to a BCP 47 language tag; the Settings dialog
can also change it. Changes update open controls without reloading the document
or discarding drafts and history. Removing the attribute restores English.
`lang` and text direction are applied to editor chrome, not the document.

```js
editor.locale = 'nl-BE';
editor.translations = {
  'nl-BE': { messages: { save: 'Bewaren' } },
  ar: { direction: 'rtl', messages: { save: 'Save' } },
};
```

`translations` is a per-instance catalog of partial message overrides; reassign
it to update the UI, or assign `{}` to clear it. Translation lookup
tries the exact custom locale, its custom base language, bundled Dutch when
applicable, and finally custom or bundled English. Other messages use English
until supplied. Locale tags are canonicalized; invalid tags, unknown keys and
missing or extra interpolation placeholders are rejected. Exported
`TranslationCatalog` and `TranslationKey` types describe the catalog; the
exported immutable `englishMessages` object lists all keys, default text and
interpolation placeholders. It can be copied as a starting point:

```js
import { englishMessages } from '@soesah/jigsaw-xml';

editor.translations = {
  fr: { messages: { ...englishMessages, save: 'Enregistrer' } },
};
```

Translate the remaining messages or supply only the keys you want to override.
Direction is inferred from common RTL scripts, which a custom catalog
may override with `direction: 'ltr'` or `'rtl'`.

XML text and host-configured names, choices and help are not translated;
placeholder locale dictionaries are resolved separately.
Underlying model diagnostics and public error payloads remain unchanged.
