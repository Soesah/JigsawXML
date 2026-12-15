# Jigsaw

Jigsaw is a standalone browser editor for XML, displayed through an XSL
stylesheet and constrained by the structural rules understood from an XSD.
The XML model, not the transformed HTML, is the source of truth.

## Usage

Import the component and CSS, then set the `xml`, `schema`, `stylesheet` and
optional `config` properties as described in the [main README](../../README.md).
These properties are document contents. Alternatively, set `xml-url`,
`schema-url`, `stylesheet-url` and optional `config-url` attributes (or their
`xmlUrl`/`schemaUrl`/`stylesheetUrl`/`configUrl` properties) for editor-owned
relative resource loading. Editor config is the existing encompassing node,
mapping and value configuration; no fifth file is required. Shared request
headers can be assigned through `requestHeaders`. Explicit content overrides
its URL; set text content to `null`, or `config` to `undefined`, to clear that
override. Input changes/disconnection cancel pending fetches, and HTTP/JSON
failures report the affected resource without including credential data.
The `save` event carries
serialized XML in `event.detail.xml`; the host handles persistence. Initialization
and edit failures are reported through the `error` event as well as displayed
in the editor. Each element maintains its own state.

Set `locale` or the `locale` attribute to a BCP 47 language tag to change the
interface language; English and Dutch are bundled. The per-instance
`translations` property accepts partial catalogs and an optional text direction.
See [Interface language](../../README.md#interface-language) for fallback,
typed keys and examples. Configured labels, help and XML content remain host-owned.

## Demo pages

Run `npm run serve` (or `yarn serve`) and choose a demo at
<http://localhost:8484/>. The recipe page (`/recipe/recipe-demo.html`) gives the editor relative URLs for
the XML, XSD, XSL and editor configuration grouped under `demo/recipe/`.
It does not require the Go server or login.
The toolbar's Save button displays the serialized XML below the editor rather
than persisting it. Reloading restores the sample.

The article page (`/article/article-demo.html`) uses the supplied files grouped under `demo/article/` and a
configuration with labels, placeholders, attribute help, formatting and table roles.
Table cells support context-menu merge/split and a schema-defined alignment attribute.
Its sample image points to an external URL. Its `<codeblock>` maps directly to
an editable `<pre>`; Enter inserts a line break without splitting the XML node.

The DITA topic page (`/dita/dita-demo.html`) uses the OASIS DITA 1.3 Base
topic schema, with the editor's partial XSD support, not complete DITA validation.
See the [main README](../../README.md#run-the-demo)
for the official grammar and current compatibility limitations.

For CMS integration, `getCurrentXML()` reads the live model without saving.
Listen for bubbling `documentchange` (`xml`, `revision`, `dirty`) and
`dirtychange` (`dirty`, `revision`) events. After persisting a `save` event's
`xml`, call `markSaved(revision)` with that event's revision; stale acknowledgements
cannot mark newer edits clean. `saveStatus` remains display-only.
To show host publication errors, call `setValidationErrors(revision, errors)`.
Each error has a plain-text `message` and an optional `path` of zero-based XML
element-child indexes from the root (`[]` is the root). Rendered targets become
keyboard-accessible links. Unrendered targets remain text. The method returns
false for a stale revision or before readiness, and throws for invalid messages or
paths. A document change clears the list; pass an empty list to clear it explicitly.

The toolbar provides undo, redo, schema-aware insertion and removal, find and
replace, document word count and block-level XML node counts, and settings for
light/dark/system appearance, English/Dutch interface language, spellcheck and
an optional live word count. The logo menu's **Enter fullscreen** action expands
the editor to the browser viewport without hiding browser controls. Use
**Exit fullscreen** or Escape to
exit. This requires browser popover support and an editor host not already used
as a popover. Failures use the usual edit-error notification and event.
Settings last for the mounted editor instance. Spellcheck uses the document's
`xml:lang` when present. Ctrl/Cmd+Enter emits `save`. A host may pass
`saveStatus` to `"saving"`, `"saved"`, or `"error"`; this is display-only and
must reflect the host's actual persistence result.

The demo's host-supplied change hook updates the read-only recipe slug when the
title changes, but only while the existing slug matches the old title's
generated slug. See [Host change hooks](../../README.md#host-change-hooks) for
the API, schema checks, atomic history and matching limitations.

Document info lists block-level node types in a table with configured names,
expanded XML names and counts, plus the total and existing word count. Counts
come from XML elements, not generated HTML; repeated presentations count once.
Configured paragraph/heading/blockquote/code-block/list roles establish block
semantics, while configured inline roles are excluded. Other nodes count only
when their mapped displays are consistently block-level (`block`, `flow-root`,
`list-item`, `flex`, `grid` or `table`) and their XML parent is not mixed content.
Unrendered/unclassified nodes and conflicting inline/block displays are omitted
unless an explicit block role establishes their meaning. Namespace-colliding
local names remain separate rows. Reopening the dialog recomputes counts from
the current model, including edits and undo/redo.

Find and replace operates on XML text rather than rendered HTML. Matches are
literal and limited to individual mixed-content or string-typed XML text nodes;
it does not search attributes, numeric values or across element boundaries. Replacements preserve XML structure and
form one undo action. The editor does not validate XSD text facets or all
datatype constraints. Link, image and source-editing controls from JigsawMD are not offered:
XML schemas and XSL transformations do not define a general mapping for those
actions, and the editor cannot safely invent that mapping. No image upload
integration is supplied.

## Mapping text-editor controls

Each node entry can include an optional plain-text `help` string, for example
`{ "node": "step", "name": "Step", "help": "Describe one preparation step." }`.
The logo menu's Document info dialog lists configured node instructions above
the word count. Editor help lists keyboard shortcuts and the supported XSD
validation limitation. This works
with both the original array and the `nodes` array in the object form.
The same menu provides Document info, Settings and an About dialog.
It shows the Jigsaw package version and, when the host passes an HTTP(S) URL
using the `projectUrl` property, a project link.

Node entries may also specify attribute labels:
`{ "node": "recipe", "name": "Recipe", "attributes": [{ "attribute": "id", "name": "Recipe ID" }] }`.
An attribute may also specify a plain-text `help` string, such as
`{ "attribute": "servings", "name": "Servings", "help": "Enter the number of people served." }`.
An icon beside the field label expands that help below the full-width input.
Configured element help appears in the element's context and breadcrumb menus;
configured attribute help appears in its choice menu or its right-click/Shift+F10
context menu. Menu help expands in place, without changing the XML. Empty or
unconfigured help is not shown. Help text is displayed as text, not HTML.
Use an attribute's local name and optional `namespaceURI` to distinguish
namespaced attributes, and optionally set the node's `namespaceURI` to target
a namespaced element. Unconfigured attributes retain their XML names.
Configured attributes appear in declaration order in the `attributes` array,
followed by unconfigured fields in their original schema/metadata order.
Ordering distinguishes attribute namespaces and is display-only: it never
reorders or changes XML attributes. Explicit node namespaces take precedence over
legacy wildcard entries, as with labels and values.
Set `hidden: true` to omit an attribute from the panel, or `readOnly: true` to
show it without editing or presence controls. Both prevent direct editing and
leave the XML untouched. These are editor controls, not security or privacy
boundaries: hidden values remain in XML and may appear in stylesheet output.
The recipe demo hides `id` and makes `slug` read-only.

### Labeled values and restrictions

Node and attribute entries accept `values: [{ name, value }]`. `name` is a
human-readable label; `value` is an XML string or a safe JavaScript integer:

```json
{
  "nodes": [{
    "node": "recipe",
    "name": "Recipe",
    "attributes": [{
      "attribute": "category_id",
      "name": "Category",
      "values": [
        { "name": "Soup", "value": 1 },
        { "name": "Main course", "value": 2 }
      ]
    }]
  }]
}
```

Supplying `values` restricts edits to these choices by default and renders a
select for string/integer attributes in the attribute panel. `restrictValues: false` instead offers labeled
suggestions in a text field while permitting other schema-valid values.
The same options on a simple-text node add a **Value** picker to its Attributes
panel and constrain text editing, replacement and structural editing too.
Values are not labels in the saved XML.

All choices must satisfy the supported XSD type/facets. XML integer values are
compared numerically (`+01` and `1` denote the same choice); strings match exactly.
Boolean attributes compare `true` with `1` and `false` with `0`.
Existing lexical spellings are preserved until intentionally edited. Use strings
for integers outside JavaScript's safe integer range. Choices must be nonempty,
uniquely valued, named, single-line XML values; malformed, duplicate, undeclared
or schema-conflicting choices fail initialization explicitly. Value policies
require supported simple string/integer content or a boolean attribute, not mixed or complex markup.
Replacing ambiguous metadata-bearing content remains protected.

Existing schema-valid XML values outside a restricted list are **preserved** and
shown as a disabled current option with a notice. Opening the panel or editing
another field does not replace them. They can be removed if the attribute is
optional, or explicitly changed to a configured choice; undo restores them.
Optional presence and XSD-required attributes still behave normally. Adding an
absent boolean attribute uses `false`, or `true` when only true is configured.
Configuration cannot override XSD constraints.
Fixed declarations remain unsupported. Optional attribute defaults are checked
but not synthesized in the model or saved XML.

Use local names and `namespaceURI` to identify values. Omitted node namespace
retains legacy wildcard label behavior; an explicit URI or `null` scopes it
exactly and takes precedence over a wildcard entry. Attribute namespaces default
to `null`, independently of the element namespace. Conflicting value policies
at the same specificity are rejected. Legacy label arrays still work.
TypeScript exports `EditorConfiguration`, `NodeConfig`, `AttributeConfig`,
`ValueChoice` and `ValueConfiguration` from the package.

### Insertion templates

A node entry may provide `insertTemplate` as one XML string or an array of
strings concatenated without separators:

```json
{ "node": "ingredient", "name": "Ingredient",
  "insertTemplate": ["<ingredient>", "<name/><amount/></ingredient>"] }
```

The fragment must have exactly one root matching the inserted element's local
name and namespace URI. Declare namespaces on the root when needed; prefixes
need not match the document. XML document types, entity declarations and reserved
editor IDs are rejected. The supported XSD rules and configured value choices
are checked; missing required children are created as in normal insertion,
including the unique paragraph-role choice where applicable. Unsupported, ambiguous or invalid templates produce a console
configuration warning and fall back to ordinary insertion. Completion is
bounded and does not synthesize required attributes or choose between alternatives
without a unique paragraph-role branch.

Templates apply to newly created elements, including required descendants and
configured `splitItems`, not to existing, moved, wrapped or pasted content.
For a split item, the template must have exactly one matching direct content
child; split text is appended to that child's defaults. If it cannot be
combined safely, the split is refused. Insertion and its defaults are one
undoable change. Focus moves to the first text-editable template element.
The demo creates an empty `amount` alongside `name` for new ingredients.

### Placeholders

A node entry can specify a visual hint for an empty mapped text-editable element:

```json
{ "node": "name", "name": "Name",
  "placeholder": { "en": "e.g. Flour", "nl": "bijv. Bloem" } }
```

Use a nonempty string for every language or a nonempty object of BCP 47 locale
tags and nonempty strings. Lookup tries the exact locale, its base language,
then English; if none exists, no hint is shown. Namespace-specific entries take
precedence over wildcard node entries. Locale changes update hints immediately.

Hints appear for safely mapped empty elements, including existing and newly
inserted elements. They disappear during composition and when text is entered,
and return when emptied. They are visual and exposed as accessible descriptions,
not editable or selectable XML content, and never enter saved XML or history.

### Semantic node roles

The `config` property can contain an array of node entries or an object with a
`nodes` array. Assign semantic roles to the matching entries:

```json
{
  "nodes": [
    { "node": "paragraph", "name": "Paragraph", "roles": ["paragraph"] },
    { "node": "strong", "name": "Strong", "roles": ["bold"] },
    { "node": "emphasis", "name": "Emphasis", "roles": ["italic"] },
    { "node": "link", "name": "Link", "roles": ["link"] },
    { "node": "list", "name": "List", "roles": ["bulletList"] },
    { "node": "ordered-list", "name": "Ordered list", "roles": ["orderedList"] },
    { "node": "item", "name": "Item", "roles": ["listItem"] }
  ]
}
```

Use the element's local name in `node` and an optional `namespaceURI` (omit or
use `null` for no namespace). A node can have multiple roles, but each role may
be assigned only once. The removed top-level `mappings` and `table` properties
are rejected: migrate their entries to node `roles` before upgrading.
Unknown or duplicate roles, malformed entries and role mappings to elements
absent from the XSD fail initialization. Controls are shown only for configured
roles and operations are checked against the live model and schema. An editable XSL
result must map uniquely to the XML element with matching text and child
structure. The [recipe](../../demo/recipe/config.json) and
[article](../../demo/article/config.json) configurations show examples.

| Role | Purpose and constraints |
| --- | --- |
| `bold` | Inline bold formatting; wraps or unwraps compatible content. |
| `italic` | Inline italic formatting. |
| `underline` | Inline underline formatting. |
| `strikethrough` | Inline strikethrough formatting. |
| `code` | Inline code formatting, distinct from `codeBlock`. |
| `superscript` | Inline superscript formatting. |
| `subscript` | Inline subscript formatting. |
| `paragraph` | Basic body block; selects a unique preferred required-choice branch and supports list removal and section/list Enter behavior. |
| `heading1` | Designates a level-one heading block. |
| `heading2` | Designates a level-two heading block; not automatically a section heading. |
| `heading3` | Designates a level-three heading block. |
| `heading4` | Designates a level-four heading block. |
| `heading5` | Designates a level-five heading block. |
| `heading6` | Designates a level-six heading block. |
| `blockquote` | Designates a block quote. |
| `codeBlock` | Preformatted block; Enter inserts a newline for a string-valued mapped block. Its XSL/CSS must preserve whitespace. |
| `bulletList` | Bulleted-list conversion and `- ` shortcut; requires `listItem` for its control and `paragraph` for the shortcut and removal. |
| `orderedList` | Numbered-list conversion and `1. ` shortcut; requires `listItem` for its control and `paragraph` for the shortcut and removal. |
| `listItem` | Content element within configured lists; supports item splitting and, with `paragraph`, exiting a list from its final empty item. |
| `link` | Link insertion, editing and content-preserving removal; requires a declared destination attribute. See [Links](#links). |
| `image` | Image insertion and editing; requires a declared source attribute. See [Images and CMS pickers](#images-and-cms-pickers). |
| `section` | Structural section for indent/outdent and section Enter behavior; must be configured with `sectionHeading`. See [Section commands](#section-commands). |
| `sectionHeading` | Direct section heading; configured with `section`. Heading-to-paragraph splitting also needs `paragraph`. |
| `table` | Table container and size picker; requires all six table roles. See [Table commands](#table-commands). |
| `tableHeader` | Header section of the mapped table; requires the complete table role set. |
| `tableBody` | Body section of the mapped table; requires the complete table role set. |
| `tableRow` | Row inside a mapped header or body; requires the complete table role set. |
| `tableHeaderCell` | Header cell inside a mapped row; requires the complete table role set. |
| `tableCell` | Body cell inside a mapped row; requires the complete table role set. |

Configuration rejects an incomplete table role set or an unpaired `section` and
`sectionHeading`. Those two roles must identify distinct elements; when
`paragraph` is configured, it must differ from both. Incomplete list role sets
are accepted, but their dependent commands are unavailable.

### Inline and block formatting

Inline controls wrap nonempty selections across text and inline XML nodes within
one uniquely mapped editable block, or unwrap selected portions of existing
formats. A selection wholly inside the requested format removes it, including
across adjacent inline wrappers; other selections apply the format without
redundant wrappers where the schema permits. With a collapsed caret inside an
active inline format, its toolbar button removes the whole matching wrapper.
Inline context and breadcrumb menus offer Remove rather than Delete, preserving
text and nested markup. Removal is refused if the wrapper has attributes or XML
metadata, or if the resulting document violates the schema. Typing and plain-text paste across
inline nodes use their shared editable block. Unsafe selections and unwrapping
elements with attributes are rejected rather than losing XML. Selections across
other separate blocks without a shared editable mapping remain unsupported. Selecting
all text in an editable block and inserting a compatible text block or configured
list replaces that block, preserving its inline content and XML metadata. The
new list contains one item. The editor refuses replacements that would discard
attributes, ignore an insertion template, or violate the schema. Partial
selections retain ordinary insertion behavior.
Clicking the active list button converts its items to paragraph-role elements,
preserving item order and inline content. List and item attributes prevent this
conversion, as do incompatible paragraph or parent schemas. The `paragraph` role
also resolves a required choice when exactly one viable branch contains it;
other ambiguous choices remain unavailable.
Enter in a final empty list item exits the list into a paragraph when the schema
permits; other list items split normally. An unsafe exit is refused without
discarding XML metadata or changing the document.
Typing `- ` or `1. ` at the start of a mapped paragraph converts it to a
bulleted or numbered list when the configured list and item roles and schema
permit it. The marker is removed and the remaining content is retained.
Paste and composition do not trigger this shortcut.
Every operation rechecks current schema constraints and is undoable.

### Links

The `link` role enables a link dialog in the toolbar and link context menus.
Select plain text within one mapped text node to insert a link, or place the
caret in an existing link to edit or remove it. The Attributes action also
opens this dialog inside a link. URL and text changes are applied together as
one schema-checked undo step. Removal unwraps the link without dropping its
content; it is refused when other attributes cannot be preserved.

The destination defaults to the unqualified `href` attribute. For another
attribute, set `linkAttribute` on the same node entry, for example
`"linkAttribute": { "name": "target", "namespaceURI": "urn:links" }`.
The attribute must be declared and editable in the schema and configuration.
Link text containing nested elements or multiple XML text/metadata nodes is
read-only in the dialog; its destination can still be edited. The destination
is checked against the supported XSD restrictions and configured choices, not
against a separate URL or scheme policy. XML and stylesheets are trusted
integration inputs, not sanitized HTML.

### Images and CMS pickers

Assign the `image` role to an image node. Its source attribute defaults to
unqualified `src`; set `imageAttribute` to an expanded name to override it.
Insert or edit the image through its schema-checked dialog; insertion is
available for empty image elements whose required attributes are editable.
Additional required attributes are entered in the dialog.
Other existing attributes are available through the dialog's Attributes button.

To enable search at the top of either dialog, set `pickerCapabilities` to an
object such as `{ link: true, image: true }`; unspecified flags default to
false. Changes take effect when the next dialog opens. The bubbling, composed
`jigsaw-picker-search` event provides `{ kind, query, respondWith }`. During
dispatch, call `respondWith` once with an array of `{ url, label }` items or a
promise of one. The editor displays the results and the user chooses one; manual
URL entry remains available. The former `jigsaw-picker-open` event is no longer
dispatched. The editor ignores stale results after
closing the dialog, newer requests or changes to the URL/search text. The host
owns searching and storage; URL values remain subject to XSD and
configured-value validation when applied.

### Table commands

Assign all six table roles to enable a table picker and row/column commands for
schemas with separate header and body sections:

```json
{
  "nodes": [
    { "node": "table", "name": "Table", "roles": ["table"] },
    { "node": "thead", "name": "Header", "roles": ["tableHeader"] },
    { "node": "tbody", "name": "Body", "roles": ["tableBody"] },
    { "node": "row", "name": "Row", "roles": ["tableRow"] },
    { "node": "thcell", "name": "Header cell", "roles": ["tableHeaderCell"] },
    { "node": "cell", "name": "Cell", "roles": ["tableCell"] }
  ]
}
```

Partial table role sets are rejected. The picker creates 2–12 rows (including one header row) and 1–12 columns; the
default selection is 3 by 3. The grid opens from the Insert table submenu.
Commands are checked against the live schema and each is one undoable edit.
They require a rectangular table with one body section, at most one header
section and at least one row and cell per section. Inserting a row or column
extends spans crossing the insertion boundary and creates unspanned cells for
uncovered positions. Deletion shrinks spans crossing the removed row or column;
when a removed row anchors a surviving span, its cell moves to the next row.
The removed row's other cells or the removed column's unspanned cells are deleted.
Unrecognized structural attributes, insertion templates on table elements, or
unsupported structure also prevent these operations.
Deletion also refuses to discard XML comments, processing instructions and CDATA;
metadata inside a surviving spanning cell moves with it.
Generic insertion and deletion of mapped table sections, rows and cells are
withheld; use the table row/column commands to avoid an irregular grid.

Row breadcrumb menus offer row actions; cell breadcrumb menus offer column
actions. The cell context menu offers merge and split direction submenus. Merging uses a
single adjacent cell in the same header or body section; the cells must have
matching edges and form a rectangle. Their content is kept in document order,
without inserting whitespace. Merging is refused if the removed cell has
non-span attributes, or if schema constraints would be violated. Splitting
keeps content and attributes in the top-left cell, splitting into rows or
columns while preserving the other dimension of a two-dimensional span.
Both operations support existing spans, require a complete
rectangular grid of at most 100 rows per section and 100 columns. A split can
create at most 1,000 cells. Each operation is one undoable edit and neither
crosses a section boundary. Unsupported or unsafe actions are disabled with
an explanation.
Disabled table and section menu actions show a help icon beside the relevant
option. Activate it to read the reason without closing the menu; the same
control is available by keyboard and touch.

Alignment is edited in the Attributes panel when declared by the schema. The
article demo declares optional `align` on both kinds of cell and configures
`left`, `center` and `right` choices; its stylesheet applies those values.

### Section commands

Assign `section` and `sectionHeading` roles to distinct node entries and
`paragraph` to the basic body element:

```json
{
  "nodes": [
    { "node": "section", "name": "Section", "roles": ["section"] },
    { "node": "heading", "name": "Heading", "roles": ["sectionHeading"] },
    { "node": "paragraph", "name": "Paragraph", "roles": ["paragraph"] }
  ]
}
```

The heading and paragraph must be direct children of the section and accepted
by the schema. Enter in a section heading splits it at the caret into the
heading and a new paragraph immediately after it. Enter in a section's final,
empty paragraph creates a following sibling section and focuses its heading.
The empty paragraph is removed if the schema permits; otherwise it is retained.
Enter in a non-empty or non-terminal section paragraph splits it normally.
Splits that would lose XML metadata, split a Unicode surrogate pair or violate
schema or configured values are refused without modifying the document.

The toolbar and context menu indent a section under its preceding section
sibling, or outdent the last nested section to immediately after its parent.
Outdenting earlier nested siblings is disabled to preserve their order. XML
metadata or significant whitespace at a move boundary also prevents the move.
Moves across `xml:*` attributes or namespace declarations on the added or
removed ancestor are refused to preserve inherited XML context.
Moves preserve the section subtree and selection, validate the resulting
document and are one undoable operation. The article schema accepts nested
sections only after all body blocks; the recipe has no section roles.

## Editing

In the editing view, unmodified Left/Right move between visible editable
fields at their boundaries, including directly mapped attribute values.
Up/Down use the nearest horizontal caret position on the adjacent visual line,
falling back to the previous/next editable field in display order. Native
movement inside a multiline field, Shift selections, modified shortcuts and
composition remain unchanged. Restricted-choice controls keep their Up/Down
menu behavior; read-only and hidden targets are skipped. The Attributes panel
retains its own keyboard controls.

Mapped XSD string and mixed-content elements support text editing and paste.
Enter splits a compatible mixed-content block; Backspace and
Delete merge adjacent compatible blocks at their boundaries when the schema
allows it. When a focused child cannot split, Enter also tries its ancestors;
a mapped list item can split into two items if both halves satisfy the schema.
Splitting attributed elements or incompatible required structures is rejected.
Backspace that empties the sole text child of an unadorned structured item can
remove that item as one undoable edit, if its parent permits removal and the
preceding item has an unambiguous editable destination. The caret moves to the
end of that item's last rendered mapped field. Extra children, attributes,
comments, CDATA, significant whitespace, incompatible siblings and ambiguous
or unavailable destinations prevent automatic cleanup; ordinary text deletion
still applies when valid.
Undo and redo cover accepted text and structural edits, including keyboard
shortcuts.
Mouse drags can select across adjacent compatible mapped editable blocks in the
same parent, including paragraphs, list items and recipe steps. Blocks must
share a schema definition and namespace; blocks without paragraph or list-item
roles also require block-level editing surfaces and an element-only parent. Formatting whitespace between
blocks is preserved. Typing, deletion, plain-text and rich-text paste, and
inline formatting apply as one undoable edit when the result preserves XML
metadata and satisfies the schema. Formatting can retain attributes on each
block, but a merge is refused if it would discard attributes or other metadata.
Selections across incompatible structures are refused; direct attribute editing
remains separate. Native IME behavior across blocks is not yet supported.

### Rich-text paste

When the clipboard provides HTML, the editor maps supported paragraphs,
headings, nested lists, tables, preformatted blocks, block quotes, links and inline formatting
to configured node roles. A heading can create a section and its required
heading and body when the schema requires that structure. Pasted content is
validated against the live schema and configured values, and is one undoable
change, including when replacing a selection across compatible adjacent blocks.
Existing text around the selection is retained when it can be placed
without losing XML metadata or violating the schema. If a heading cannot be
placed as a heading or section without moving existing content, it is pasted
as a paragraph where the schema permits. If no safe placement is found, the
paste is refused without changing the document.

Supported inline HTML includes `b`/`strong`, `i`/`em`, `u`, `s`/`strike`/`del`,
`code`, `sup`, `sub`, `a`, `span`, `font`, `o:p` and `br`. Bold, italic,
underline, strikethrough, superscript and subscript styles are also recognized.
Unmapped attributes and styles are ignored, including word-processor metadata;
clipboard stylesheet and document metadata are not applied;
formatting and links without an applicable role are reduced to their text.
Unsupported structures and elements, including images, are
refused with an edit error; the editor does not fetch clipboard resources.
Some word-processor clipboard HTML therefore still requires plain-text paste.
Clipboard links with unsafe URL schemes are refused.
Tables use the configured table roles and preserve supported header cells and
row/column spans when the schema permits. If a table cannot fit, its rows are
reduced to paragraphs or text with tab-separated cells; if that cannot be
placed safely either, the paste is refused. Nested lists use configured list
and item roles where the schema permits; otherwise their text is retained in
order with line breaks. Lists inside pasted table cells are reduced to text.
Unsupported HTML is never silently replaced by its plain-text representation.
When HTML is unavailable, plain-text paste retains its existing behavior.
Direct attribute values always accept plain text only.

### Keyboard and insertion

Within the editor, Ctrl/Cmd+F opens Find and replace, Alt+F10 focuses the
toolbar and Escape returns to the saved document selection when its menus are
closed. Ctrl/Cmd+Shift+X toggles mapped strikethrough; Ctrl/Cmd+Shift+7 or 8
applies a mapped numbered or bulleted list when allowed by the schema.
Ctrl/Cmd+B, I and U toggle their configured inline formats; Ctrl/Cmd+Z,
Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y provide history navigation. Ctrl/Cmd+Enter
emits save. Shortcuts do not intercept IME composition or dialog/form fields;
unconfigured commands and browser combinations with Alt remain untouched.
The toolbar's insertion menu lists actions for the focused node and its
ancestors. Each breadcrumb opens the same actions without changing the current
selection. New elements, images and tables use the nearest schema-valid sibling
boundary to a collapsed caret within their parent; they do not split existing
content. If no applicable caret is available, insertion uses the last valid
position. Delete is offered only where the schema permits it. Insertion is
limited to unambiguously constructible children of non-mixed elements; use
mapped formatting controls for inline text.

The Attributes toolbar button and context menus open one panel containing
separately labeled sections for the focused element and eligible ancestors.
The editor is limited to the viewport height; long documents and the Attributes
panel scroll independently while the toolbar and breadcrumbs remain available.
While the panel is open, it follows document focus and retains unchanged
ancestor fields and uncommitted drafts when navigating between elements.
Declared `xs:string`, `xs:anyURI`, `xs:integer`, `xs:positiveInteger`, `xs:boolean`, `xs:decimal`, `xs:float`,
`xs:duration`, `xs:dateTime`, `xs:time` and `xs:date` attributes can be added
or edited. The latter six use text controls and XML Schema 1.0 lexical checks,
preserving precision, spelling and optional timezones instead of converting
through JavaScript numbers or dates. `xs:float` accepts its standard lexical
forms, including `INF`, `-INF` and `NaN`; it represents an XSD 32-bit float,
but the editor does not calculate with it. Facets and configured choices for
these six types are explicitly unsupported, as are elements of these types.
Boolean attributes use a checkbox, accept `true`, `false`, `1` and `0`, and
retain their original spelling until changed. An optional attribute's presence
is separate from its checkbox value. Configured boolean choices restrict which
checkbox changes are available; a current value outside the choices is preserved
until changed. Unconfigured boolean output opens the Attributes panel instead of
allowing free-text editing. Integers must use XSD integer syntax. Existing `xml:lang` can also be edited. Namespace declarations
and undeclared XML metadata are read-only. Fixed declarations remain
unsupported; unsupported schema types and facets are rejected. Supported restrictions are checked
for edited string/integer/boolean values. Declared `xs:language` values are
checked; an undeclared `xml:lang` retains its existing permissive handling. Attribute changes are
undoable, and opening the panel retains the document selection. Valid changes
are applied immediately; invalid values stay in the panel until corrected.
For editable integer text fields, Up and Down adjust the value by one, subject
to the same schema and configured-value checks; each accepted step is undoable.
Values containing line breaks are read-only in the single-line input so they
cannot be silently changed or truncated.
Use the check icon beside an optional attribute's label to add or remove it.
When adding an absent attribute, the editor chooses an initial value accepted by
its supported restrictions and configured choices when one can be determined
(such as `0` for an unconstrained integer, decimal or float, `false` for a boolean,
`P0D` for a duration, or local date and midnight for dates and dateTimes without
a timezone). This does not materialize XSD defaults or support fixed declarations.
Its tooltip states whether the attribute is set in the document. Help opens below the field.
Required and read-only attributes cannot be removed.

The bundled enrichment automatically maps a raw `<xsl:value-of select="@name"/>`
(including prefixed names) in supported text-bearing HTML elements, or
`<xsl:value-of select="."/>` when the current node is an attribute. This works
inside attribute templates, conditional output and modes. The editor adds an
inline `span` around each recognized value in the rendered output; account for
that span in host CSS selectors. The model owner and expanded attribute name are
derived from the actual source attribute, not guessed from its displayed text.
An attribute template with an exact `@name` or `@prefix:name` match may also
use `<xsl:apply-templates select="."/>` to reach the default-mode built-in
attribute template, provided no default-mode rule could match that attribute.
The current node's expanded name is checked again at runtime. Restrictive
configured values then display their labels as a directly editable choice menu.
Repeated automatic outputs are synchronized on each edit and support caret-aware
undo/redo. Only present, editable attributes without line breaks are interactive.

Automatic mapping is deliberately limited to direct `@name`/`@prefix:name`,
attribute-context `.` and the proven built-in dispatch above in supported
text-bearing literal HTML. For dispatch, includes/imports or unrecognized
default-mode match patterns (including wildcards for attributes, predicates and
`node()`) prevent inference; custom attribute templates, alternate modes and
parameterized dispatches remain unmapped. A default-mode attribute rule with
the same local name also prevents mapping even when its namespace differs,
because some processors may match it. It does not infer arbitrary XPath,
transformed output, output in `xsl:attribute`, variables, dynamic
`xsl:element`/`xsl:copy`, or non-HTML output. `cook` in
the summary remains an editable mapped element when its text matches the model.
Missing or unsupported attributes and ambiguous element mappings stay noneditable.
To preserve XSLT attribute construction order, template-root element mapping
is conservatively disabled when attribute creation or copying could precede
content, including through called/applied templates. Eligible raw attribute
values inside it can still be mapped independently.

Existing stylesheets can alternatively mark a rendered value with
`data-jigsaw-edit-attribute="local-name"`:

```xml
<span data-jigsaw-edit-attribute="servings"><xsl:value-of select="@servings"/></span>
```

The nearest mapped ancestor must identify its owning XML element. For a
namespaced attribute, also set `data-jigsaw-edit-attribute-namespace` to its
namespace URI. A unique plain-text marker whose text exactly equals the raw XML
attribute becomes a labeled, borderless plain-text contenteditable surface, or
a button for restricted configured choices. Activating that value opens a
keyboard-accessible choice menu with the current choice marked and an action to
open the owning element's Attributes panel. Unknown current values are shown
without changing XML until a new value is chosen. Its typography follows the rendered
stylesheet; a keyboard focus ring and invalid-draft underline remain visible.
Advisory value suggestions remain available in the attribute panel. Keep units,
labels and generated text outside the marker. Duplicate manual markers,
transformed or nested manual displays retain the attribute-panel button instead
of guessing how to reverse the transformation. Missing/read-only attributes remain
noninteractive; fixed declarations are still unsupported at load.

Valid input updates the XML immediately, preserving namespaces and lexical
values. Schema/configuration-invalid intermediate input stays local, is marked
invalid and reports an edit warning; it never enters saved XML or undo history.
Escape or leaving the field discards an invalid draft. Optional empty string
values remain present attributes; use the panel to remove them. Composition is
deferred until it ends. Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z (or Ctrl/Cmd+Y) use editor
history and restore the attribute caret; Ctrl/Cmd+Enter saves only when the
current draft is valid. Paste uses plain text only; line breaks, formatting,
cross-boundary replacements and drops are refused without changing XML.
Empty values remain keyboard-editable when the schema allows them.
The recipe's servings/time attributes are strings in its XSD, so time labels
such as `30 min` remain valid; integer schemas enforce integer lexical values.

For structured repeating items, `splitItems` can map `container`, `item` and
direct `content` child element names (each with an optional `namespaceURI`).
Enter in the mapped child splits it into a new sibling item if both items meet
the schema. Other children remain on the original item; items or content with
non-namespace attributes, or schemas requiring additional children on the new
item, cannot be split this way.

Inline formatting can be removed from a selected portion of a mapped element,
or toggled off at the caret for subsequent plain typing. Markup or attributes
that cannot be split without loss remain protected. IME composition, including
at a newly toggled formatting boundary, stays in the DOM until composition ends;
then the complete value is checked and committed as one undo action. Synthetic
composition-event tests cover this path, but do not establish native OS IME
compatibility across browsers.

XSL output must map each editable XML element to one rendered element, with
the same text and directly mapped element children. Generated wrappers,
duplicate mappings and transformations that change the text are not editable.

Right-click a mapped document element, or use the Context Menu key or Shift+F10
at the current selection, to open actions for that element and its immediate
parent. The menu provides attributes, schema-allowed insertion and deletion.

Jigsaw uses the browser's native `XSLTProcessor` when available. Otherwise it
loads `xslt-polyfill` and waits for its WebAssembly engine before starting the
editor. The fallback is a stopgap for XSLT 1.0, not full XSLT support. In
Chrome testing, external `xsl:include`, `xsl:import` and `document()` resources
failed with the fallback; use self-contained stylesheets. The included recipe
and enrichment stylesheets are self-contained.

The fallback requires the polyfill script to be permitted by `script-src` and
WebAssembly compilation to be allowed (for example, `'wasm-unsafe-eval'` in
Chrome's `script-src`). The host and deployment proxy control the CSP.
The fallback script is loaded only when needed and is approximately 1.46 MB
(525 KB gzipped). Initialization and transform failures are displayed in the
editor. Reload the page after correcting a failed polyfill initialization.
The host can supply XML, XSD, XSL and editor configuration contents or their
resource URLs. URL loading assumes the resources can be fetched normally;
XSL imports/includes and XSLT `document()` are not implemented.
XSD includes/imports and limited group redefinitions are loaded automatically, resolving locations against the
referring schema URL (or the document base URI for direct schema contents).
The host may override individual resources using `schemaIncludes`, a map of
literal `schemaLocation` strings to XSD text. Same-origin requests receive
`requestHeaders`; cross-origin requests omit headers and credentials and need
CORS permission. Resource redirects are rejected. Up to 100 referenced schemas
are supported; cycles, missing locations/resources, duplicate declarations,
chameleon schemas, `xml:base`, mismatched import/include namespaces and differing
form defaults within a nonempty namespace are rejected. Set a new override object to
reinitialize, or `undefined` to clear the map. This does not change the four
primary XML, schema, stylesheet and config inputs.
The enrichment stylesheet is bundled with the component and needs no
host-provided URL.

XSD support is partial. Initialization validates roots, declared attributes,
required values, child order/occurrences and supported typed content before
rendering. Structural checks use the parser's supported element, sequence, choice,
occurrence and substitution-group rules, including recursive complex content.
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
string unions are supported; `xs:ID` attributes must be unique across the document.
ID-typed element content is unsupported. Optional attribute defaults are checked
but not inserted into the model. A content model containing an `xs:any`
wildcard with `processContents="skip"` is explicitly refused when used; other
wildcards are rejected.
`complexContent/restriction`, pattern and whitespace
facets, other built-in types, identity constraints, fixed values,
nillability and cyclic or unimported base types are not supported. Unsupported
constraints fail initialization explicitly, rather than passing as unconstrained
values. This is not full XSD validation.
Elements are matched by namespace URI and local name, including qualified or unqualified
local declarations; schema references must resolve in the same or an imported namespace.
Existing declared attributes and XML-namespace
attributes such as `xml:lang` are preserved, as are namespace declarations and
`xsi:schemaLocation`/`xsi:noNamespaceSchemaLocation` metadata. `xsi:type` and
`xsi:nil` are not supported.
Local declarations with the same expanded name are resolved in their parent
context; declarations that remain ambiguous within one parent are refused.
Ambiguous insertion choices are disabled.
Insertion is unavailable when required content or attributes cannot be
constructed unambiguously. XML comments, processing instructions and CDATA are
preserved through save and history. Single-section CDATA text is editable;
ambiguous text/metadata boundaries remain read-only, and formatting/splitting
that would discard metadata is refused. Document types and entity declarations
are rejected before parsing rather than resolved. The editor reserves the `editor` prefix in XSL stylesheets and the
`node-id` attribute in `https://www.front-crafter.nl/jigsaw` in XML.
Use trusted XML and stylesheets.
