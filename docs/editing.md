# Editing behavior

## Feature overview

The interface includes schema-aware insertion and deletion, an attribute
side panel, undo/redo, search and replace, word count, display settings and
configurable help. Rich-text controls use explicit roles on configured schema
nodes; non-list structured item splitting requires an explicit configuration.
The toolbar's **Enter fullscreen** button expands the editor to the browser
viewport while keeping browser controls visible. Use **Exit fullscreen** or Escape to exit; availability
depends on browser popover support and the host page.
The paragraph role resolves a required choice when exactly one viable branch
contains it, and lets list buttons turn compatible lists back into paragraphs.
Assign semantic roles to node entries; see the
[semantic role reference](roles.md#semantic-node-roles).
With a collapsed caret, mapped inline formatting applies to the whole word
inside or unambiguously beside the caret, using Unicode word boundaries and a
letter-and-number fallback when word segmentation is unavailable. The caret
stays at its original text offset. Empty content, punctuation, whitespace away
from a word and ambiguous boundaries do nothing; no empty inline is inserted.
An already active format still toggles off as before, and nonempty selections
retain their existing behavior. Toolbar actions and formatting shortcuts use
the same schema-checked command; other markup is preserved or the edit is
explicitly refused when it cannot be represented safely.
Configured tables also offer a size picker and schema-checked row and column
insertion and deletion. These operations adjust spanning cells when allowed by
the schema. Compatible adjacent cells can be
merged or directionally split from the context menu.
Cell alignment is an attribute when supplied by the schema.
Configured sections support schema-checked indent/outdent, heading-to-paragraph
splitting, and creating a sibling section from a final empty paragraph. The
article schema allows nested sections only after their parent's body blocks.
The toolbar's Insert menu lists schema-valid additions for the current element
and its ancestors, with a vertical label identifying each parent. Insertion
choices and table command availability are calculated when their menus open,
rather than rebuilding closed menus on every keystroke. Insert is hidden when
the context and its ancestors have no declared children; otherwise an empty
menu reports that no actions are currently available. Breadcrumb insertion
choices are likewise refreshed on opening. Commands revalidate the live model
when invoked. With an entire block
selected, inserting a compatible text block or list replaces it without dropping
its content, subject to schema and metadata checks.
Rich clipboard HTML can be mapped to configured XML roles, including nested lists,
tables, inline formatting and headings in required section wrappers. Unmapped attributes
are ignored; headings fall back to paragraphs when needed to preserve order,
and unsupported structures may be refused to preserve content. See
[rich-text paste](editing.md#rich-text-paste).
Mouse-drag selections across compatible adjacent editable blocks, such as
paragraphs, list items and recipe steps, support text replacement, rich paste
and formatting when the schema and XML metadata permit.
The Delete menu lists only removable elements in that same context. Toolbar,
breadcrumb and right-click deletion actions respect required nodes and minimum
occurrences, and are checked again when invoked.
Backspace can also remove an otherwise empty item when schema and content
checks permit, returning the caret to the preceding item's last mapped field.
In the editing view, Left/Right cross editable-field boundaries and Up/Down
follow the nearest visual line, including across structured items. Native
in-field movement, selections and modified shortcuts remain available.
The toolbar's Attributes button toggles a panel over the right side of the
document inside the editor. Valid edits are applied immediately; invalid values
remain in the panel until corrected and do not change the XML.
For nodes with the `link` role, the toolbar and Attributes action open a link
dialog instead. It edits the schema-checked destination and plain link text;
nested markup is preserved. See [links](editing.md#links).
Node configuration can supply labeled value choices, including restrictive
category selects or advisory suggestions. Existing unlisted values remain
intact and are clearly marked. See [value configuration](configuration.md#labeled-values-and-restrictions).

Empty editable elements can show visual-only, localized hints using a node
configuration `placeholder`, for example `{ "node": "amount", "name": "Amount",
"placeholder": { "en": "e.g. 200 g", "nl": "bijv. 200 g" } }`. Hints are not
part of the XML or undo history. See [placeholders](configuration.md#placeholders).
It can also provide schema-checked XML insertion templates for new elements;
see [insertion templates](configuration.md#insertion-templates).
Configured element and attribute help expands inline in context menus; attribute
help is also available beside full-width fields in the Attributes panel.
Raw attribute output and provably built-in attribute-template dispatch are
automatically mapped where their source is unambiguous, including recipe
servings, time and category; explicit markers are also supported.
Values are editable as borderless contenteditable text (or restricted-choice menus), with
schema/configured-choice checks and caret-aware history.
Choice menus include an action to open the owning element's attributes panel.
Invalid drafts never replace saved XML; see [stylesheet mappings](stylesheet.md#attribute-output-mapping).
The active document editing target uses a thin, subtly rounded dashed green
outline, without a focus background fill. `--document-focus` can adapt its color to host-rendered content;
light/dark defaults and a forced-color system highlight are included.
Blocked edits show an accessible warning at the editor's bottom right for two
seconds; unexpected edit failures use an error notification. The editor also
emits public error events.
The optional live word count appears at the end of the breadcrumb bar; save
status remains above the document.
Document info includes a friendly, namespace-aware table of block-level XML
node counts rather than a rendered heading outline; generated HTML is excluded.

## Editor controls and document information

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
an optional live word count. The toolbar's **Enter fullscreen** button expands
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
generated slug. See [Host change hooks](editor-api.md#host-change-hooks) for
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
form one undo action. Only the documented subset of XSD facets and datatypes is validated. Link and image dialogs require configured roles; source editing and image upload are not supplied.

### Inline and block formatting

Mapped editable text preserves whitespace so single, trailing and repeated spaces
remain visible and survive subsequent typing without becoming nonbreaking spaces
in saved XML. Wrapping still follows the host styles, including nonwrapping `pre`
code blocks. Host styles should preserve this whitespace behavior.

Move and section indent controls target the nearest ancestor that can perform
the requested action without violating the schema or crossing protected content.
Different directions can therefore target different ancestors.

Inline controls wrap nonempty selections across text and inline XML nodes within
one uniquely mapped editable block, or unwrap selected portions of existing
formats. A selection wholly inside the requested format removes it, including
across adjacent inline wrappers; other selections apply the format without
redundant wrappers where the schema permits. With a collapsed caret inside an
active inline format, its toolbar button removes the whole matching wrapper.
Breadcrumb menus omit inline and link actions represented by toolbar buttons;
other inline formats offer Remove rather than Delete, preserving text and nested
markup. Inline formatting actions are omitted from the context menu; use the
toolbar or shortcuts instead. Removal is refused if the wrapper has attributes or XML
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
For items containing paragraph-role children, Enter in a nonempty paragraph first
creates another paragraph when permitted. Enter in that final empty paragraph
consumes it and creates a following item using its insertion template. Enter in
an item containing only that empty paragraph exits to a paragraph, using the
paragraph insertion template.
These behaviors use `listItem` and `paragraph` roles, not element names,
`splitItems` or list-style conversion mappings. If another paragraph is not
allowed, Enter can instead split a compatible paragraph into a following item.
Exiting from the middle separates the preceding and following items into two
schema-valid lists; exiting from the first empty item places the paragraph before
the remaining list. Nonempty item content and trailing XML nodes are retained.
Transitions that would remove attributes, markup or XML metadata, duplicate an
ID while splitting a list, or violate required content are refused explicitly.
Each Enter is a separate undoable operation with its caret in the new paragraph.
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
URL entry is also available. The editor ignores stale results after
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
The table menu separates insertion, row actions and column actions into groups.
Commands are checked against the live schema and each is one undoable edit.
They require a rectangular table with one body section, at most one header
section and at least one row and cell per section. Inserting a row or column
extends spans crossing the insertion boundary and creates unspanned cells for
uncovered positions. Deletion shrinks spans crossing the removed row or column;
when a removed row anchors a surviving span, its cell moves to the next row.
The removed row's other cells or the removed column's unspanned cells are deleted.
Attributes on surviving tables, sections, rows and cells are preserved.
Unsupported structure prevents these operations; deleting rows or cells with
attributes other than managed span coordinates is refused rather than silently
discarding metadata. Merging header and ordinary cell types is also refused.
Deletion also refuses to discard XML comments, processing instructions and CDATA;
metadata inside a surviving spanning cell moves with it.
Insertion templates on sections and rows are refused. With `tableGrid`, wrapper
and grid templates may supply required metadata and attributes; their initial
grid rows are replaced by the requested size. Cell templates retain their
contents and must not introduce spans.
Generic insertion and deletion of mapped table sections, rows and cells are
withheld; use the table row/column commands to avoid an irregular grid.

For wrapped tables, assign `table` to the wrapper and `tableGrid` to its inner
grid. The wrapper's title, caption, ID and footnotes are not table rows and remain
untouched. The size picker creates the configured wrapper, not a bare grid.
HTML-style grids use `colspan`/`rowspan` and may have `th` or `td` in either
section. Direct rows without sections, multiple bodies, footers and column
groups remain unsupported for structural commands.

For CALS, set `tableModel: "cals"` on the table-role entry and map the inner
`tgroup` to `tableGrid`. Map `entry` to both cell roles. A wrapper template must
seed the required `tgroup/@cols` and any required title. Column edits update
`cols`; horizontal spans use `namest`/`nameend` and vertical spans use
`morerows`. Existing `colname` positions and ordered `colspec/@colnum` are
resolved before editing. Missing column specifications/names are generated
when column edits or named spans need them. Surviving specifications retain
their widths and other metadata. Removing a specification with non-coordinate
attributes or XML metadata is refused.

Each rectangular CALS `tgroup` is edited independently, including in an
`informaltable` or a table with multiple groups. Named `spanspec`/`spanname`,
section-local column specifications, `entrytbl`, footers, gaps/overlaps and
unresolved column names are explicitly refused. This is bounded CALS editing,
not support for every DocBook table model. Wrapped/CALS rich-table paste is
not mapped; use the size picker and cell editing instead.

Row breadcrumb menus offer row actions; cell breadcrumb menus offer column
actions. Their availability and failure explanations are checked when the menu
opens, not while typing with it closed; commands still validate the live model
when executed. The cell context menu offers merge and split direction submenus. Merging uses a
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
empty paragraph creates a following sibling section and focuses its constructed
heading, or a new mapped paragraph if no heading was constructed and the schema
permits it. Explicit section insertion templates are used first; a supplied
empty heading or paragraph receives focus. If neither is supplied, the editor
adds a paragraph only when that is valid. Unsafe templates or structures are
refused.
The original empty paragraph is retained. The whole change is refused if the
result would violate the schema.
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

The toolbar and context menu offer **Move block up** and **Move block down** for block
elements. Moves swap adjacent sibling blocks only after validating the whole
document and configured values, retaining node content and selection in one
undoable operation. The toolbar commands are disabled at a boundary, when schema order
forbids the move, or when intervening comments, processing instructions,
significant text or preserved whitespace make the move ambiguous. Mixed
containers must qualify for the `blockContainer` behavior described below.
Table structure uses the table-specific commands instead.
In the context menu, Attributes appears first when available, followed by
applicable indent, outdent and block-move commands; unavailable commands are
omitted. The toolbar retains disabled controls with explanations.
Insertion actions in context and breadcrumb menus show the element name beside
the add icon.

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
For an element whose mixed XSD type also allows block children, assign the
`blockContainer` role to enable block editing where its actual content permits
it. This role can be used on multiple element names and can coexist with
command roles such as `section`. It does not change the XSD type or relax
validation. The editor treats an instance as a block container only when its
direct children are configured block elements or ordinary XML whitespace.
Direct text, inline or unclassified children, CDATA, comments, processing
instructions, or whitespace under `xml:space="preserve"` retain the ordinary
mixed-content behavior instead. Unsafe structural edits are refused rather
than discarding that content. XSL output must still map editable blocks uniquely.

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
In a mixed block container, merging is also refused when any XML node separates
the blocks, including whitespace.
Selections across incompatible structures are refused; direct attribute editing
remains separate. Native IME behavior across blocks is not yet supported.

### Rich-text paste

When the clipboard provides HTML, the editor maps supported paragraphs,
headings, nested lists, tables, preformatted blocks, block quotes, links and inline formatting
to configured node roles. A heading can create a section and its required
heading and body when the schema requires that structure. Pasted content is
validated against the live schema and configured values, and is one undoable
change, including when replacing a selection across compatible adjacent blocks.
Fresh pasted elements use the same insertion templates, contextual targets and
role-guided required-child construction as insertion and splitting. This includes
paragraph-containing list items and table cells with a unique editable paragraph.
Matching empty structural defaults can be filled; protected template content is
never overwritten to force a paste. Compatible text-block merges use the same
additions-only completion without reapplying templates to existing elements.
Clipboard interpretation, heading hierarchy, list flattening and table geometry
remain specialized. Wrapped/CALS table paste is not supported; the existing
schema-valid text fallback may apply. Plain-text paste remains a text edit.
Existing text around the selection is retained when it can be placed
without losing XML metadata or violating the schema. If a heading cannot be
placed as a heading or section without moving existing content, it is pasted
as a paragraph where the schema permits. If no safe placement is found, the
paste is refused without changing the document.

Supported inline HTML includes `b`/`strong`, `i`/`em`, `u`, `s`/`strike`/`del`,
`code`, `sup`, `sub`, `a`, `span`, `font`, `o:p` and `br`. Bold, italic,
underline, strikethrough, superscript and subscript styles are also recognized.
Unmapped attributes and styles are ignored. Simple `span.class` clipboard
stylesheet rules are inspected for supported inline formatting; stylesheets
are never applied to the editor. Recognized Word list levels and Google Docs
list structures are mapped as lists; unsupported Word list markers are refused.
Leading Pages list-marker tabs are omitted, while other tabs are retained.
Formatting and links without an applicable role are reduced to their text.
Unsupported structures and elements, including images, are
refused with an edit error; the editor does not fetch clipboard resources.
Some word-processor clipboard HTML therefore still requires plain-text paste.
Clipboard links with unsafe URL schemes are refused.
Tables use the configured table roles and preserve supported header cells and
row/column spans when the schema permits. If a table cannot fit, its rows are
reduced to paragraphs or text with tab-separated cells; if that cannot be
placed safely either, the paste is refused. Nested lists use configured list
and item roles where the schema permits; otherwise nested items become sibling
items in the enclosing list, preserving text order. Text following a nested list
is appended to its last flattened item with a line break. If a list cannot be
placed, a schema-valid text fallback may be used. Lists inside pasted table
cells are reduced to text.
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
sections for the focused element and eligible ancestors. Vertical grouping labels
appear only when multiple sections have visible fields, updating with **More attributes**.
Configured attributes and unconfigured attributes actually present in XML are
shown directly; the panel-wide **More attributes** toggle reveals other
eligible unconfigured fields in all sections, including sections hidden because
they had no visible fields. Schema defaults alone do not
count as present, while explicitly present empty values and values equal to
defaults do. Attributes explicitly marked hidden remain hidden. Fields behind
the toggle also make the Attributes action available.
The editor is limited to the viewport height; the Attributes panel fills the
space between the toolbar and breadcrumbs. Long documents and panel contents
scroll independently while those controls remain available, including in
fullscreen and narrow layouts.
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
and undeclared XML metadata are read-only. Fixed attributes must match their
declared value; unsupported schema types and facets are rejected. Supported restrictions are checked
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
a timezone). Fixed attributes use their declared value; XSD defaults are not
materialized.
Its tooltip states whether the attribute is set in the document. Help opens below the field.
Required and read-only attributes cannot be removed.

Inline formatting can be removed from a selected portion of a mapped element,
or toggled off at the caret for subsequent plain typing. Markup or attributes
that cannot be split without loss remain protected. IME composition, including
at a newly toggled formatting boundary, stays in the DOM until composition ends;
then the complete value is checked and committed as one undo action. Synthetic
composition-event tests cover this path, but do not establish native OS IME
compatibility across browsers.

Right-click a mapped document element, or use the Context Menu key or Shift+F10
at the current selection, to open actions for that element and its immediate
parent. The menu provides attributes, schema-allowed insertion and deletion.
