# Editor configuration

The optional fourth input accepts either a node-entry array or an object with a
`nodes` array and optional `attributes`, `splitItems`, `insertPositions`,
`roleTargets` and `defaultChildren`. It supplies editor metadata; it does
not replace or relax the schema. See [semantic roles](roles.md) for mappings.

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

The toolbar Insert and breadcrumb menus show schema-valid configured nodes
directly and place schema-valid nodes without a matching configuration entry in
**More**. With no node entries, valid insertion choices remain available in
More. The right-click context menu shows configured insertion choices only,
except inline formats, which are available through the toolbar and shortcuts.
Grouping uses the element's expanded name, including wildcard namespace entries, and
does not change insertion eligibility or XML validation.
Use an attribute's local name and optional `namespaceURI` to distinguish
namespaced attributes, and optionally set the node's `namespaceURI` to target
a namespaced element. The Attributes panel shows visible configured attributes
in configuration order, followed by unconfigured attributes actually present in
the XML. One panel-wide **More attributes** toggle reveals other eligible
unconfigured attributes in every section. Sections with no visible fields are
hidden until the toggle reveals their fields. A schema default alone does not count
as present or create an XML attribute; an explicit empty value or a value equal
to the default does. Attributes marked `hidden` are omitted, even when present.
The Attributes command is available when the current element or an ancestor has
a visible field in either group or a configured node value. Stylesheet-provided
attribute editing surfaces and dedicated link/image dialogs are separate.
Ordering distinguishes attribute namespaces and is display-only: it never
reorders or changes XML attributes. Explicit node namespaces take precedence over
wildcard entries, as with labels and values.
Set `hidden: true` to omit an attribute from the panel, or `readOnly: true` to
show it without editing or presence controls. Both prevent direct editing and
leave the XML untouched. These are editor controls, not security or privacy
boundaries: hidden values remain in XML and may appear in stylesheet output.
The recipe demo hides `id` and makes `slug` read-only.

### Global attribute defaults

The object form accepts an `attributes` array for defaults shared by all
elements. Entries use the same fields as a node's attribute configuration:

```json
{
  "attributes": [
    { "attribute": "id", "name": "ID" },
    { "attribute": "id", "namespaceURI": "http://www.w3.org/XML/1998/namespace", "name": "XML ID" },
    { "attribute": "lang", "namespaceURI": "http://www.w3.org/XML/1998/namespace", "name": "Language" }
  ],
  "nodes": [{
    "node": "section",
    "name": "Section",
    "attributes": [{ "attribute": "id", "name": "Section ID", "readOnly": true }]
  }]
}
```

Resolution is field by field: an exact-namespace node entry takes precedence
over a node entry with an omitted namespace, then global defaults apply.
Explicit `false` overrides inherited `hidden`, `readOnly` and `restrictValues`.
Omitted fields inherit; attribute `name` is optional and ultimately falls back
to the XML name. Empty help is not shown. Global attribute matching is always
by exact local name and namespace URI: unqualified `id`, `xml:id` and an `id`
in another namespace are distinct. Prefix spelling does not select a namespace.
Duplicate global entries for the same expanded name are rejected.

Local attribute entries come first in panel order, followed by unmatched global
entries in their declared order. Global entries count as configured attributes
for visibility, but only where the schema declares that attribute; they neither
add XML attributes nor make undeclared attributes valid. Visibility, read-only
behavior and choice restrictions otherwise work just like node-local entries.
The original node-array form remains supported without global defaults.

Choices and their `restrictValues` flag inherit independently. An element may
set only `restrictValues: false` to turn inherited choices into suggestions.
Every effective choice policy must satisfy the applicable XSD declarations,
including on elements with no node entry. Global choices for undeclared
attributes fail initialization; metadata-only labels may describe attributes
that a particular schema does not use.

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
Optional presence and XSD-required attribute constraints apply. Adding an
absent boolean attribute uses `false`, or `true` when only true is configured.
Configuration cannot override XSD constraints.
Fixed declarations remain unsupported. Optional attribute defaults are checked
but not synthesized in the model or saved XML.

Use local names and `namespaceURI` to identify values. An omitted node namespace
acts as a wildcard for labels and values; an explicit URI or `null` scopes it
exactly and takes precedence over a wildcard entry. Attribute namespaces default
to `null`, independently of the element namespace. Conflicting value policies
at the same specificity are rejected. An array of node entries is also supported.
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
including their own configured templates and role-guided/contextual defaults.
Unsupported, ambiguous or invalid templates produce a console
configuration warning and fall back to ordinary insertion. Completion is
bounded, rejects recursive template construction, and does not invent required
attribute values. Supply those attributes in an applicable template. Alternatives
need a unique schema-valid completion or a uniquely preferred default branch.

Templates apply to newly created elements, including required descendants and
configured `splitItems` and elements constructed from rich clipboard HTML.
They do not rewrite existing, moved or wrapped XML. Plain-text paste retains the
normal text-editing path.
For a split item, split text is appended to the matching direct content child's
defaults. An omitted content child is constructed with its own defaults and
inserted only when its placement among the item's defaults is uniquely
schema-valid. Multiple matching children or unsafe combinations refuse the
split without changing XML. Insertion and its defaults are one undoable change.
Ordinary insertion focuses the first text-editable template element; splitting
focuses the corresponding content field in the new item.
The demo creates an empty `amount` alongside `name` for new ingredients.

Supplied content fills matching empty structural placeholders. Nonempty defaults,
attributes, CDATA, comments and processing instructions are not disposable
placeholders: a conflicting replacement is refused rather than losing XML.
Mixed/simple text defaults are retained before supplied text. When untouched
defaults must appear between supplied children, construction preserves both
relative orders and requires a unique schema-valid placement. Required-child
completion, splitting, compatible text-block merging and rich paste share this
additions-only planner. Roles suggest suitable content; contextual policies
resolve choices without changing schema requirements. Final document validation
also rejects duplicate IDs and invalid references before committing a change.
Specialized table geometry/span operations, section moves and block/list
conversions retain their dedicated planners and conservative refusal rules;
this is not automatic completion for every structural command.

### Preferred insertion positions

The object form can specify preferred positions for a parent and child by
expanded XML name:

```json
{ "nodes": [], "insertPositions": [
  { "parent": { "name": "section" }, "child": { "name": "title" }, "position": "first" }
] }
```

Each name is local; add `namespaceURI` to match a namespace (omitted means no
namespace). `position` is `first` or `last`. The preference takes precedence
over caret-based placement for that parent/child pair, but never overrides the
schema: if the preferred position is invalid, the nearest valid position is
used. Existing XML content and non-element nodes are preserved. Duplicate,
malformed or undeclared parent/child rules fail initialization. Fully selected
block replacement retains its existing behavior. Unconfigured insertions keep
their normal caret-based placement.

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

## Construction policies

Semantic roles describe existing XML; they do not have to identify a single
construction target. Existing configurations with one element per role need no
changes. With several members, commands use a unique schema-allowed candidate
or an explicit `roleTargets` entry:

```json
{
  "nodes": [
    { "node": "p", "name": "Paragraph", "roles": ["paragraph"] },
    { "node": "para", "name": "Alternative paragraph", "roles": ["paragraph"] }
  ],
  "roleTargets": [
    { "role": "paragraph", "target": { "name": "p" } },
    { "role": "paragraph", "parent": { "name": "item" }, "target": { "name": "para" } }
  ],
  "defaultChildren": [
    { "parent": { "name": "item" }, "child": { "name": "p" } }
  ]
}
```

The parent-specific command target overrides the global target. Neither target
changes how existing elements are classified. Each reference uses a local name
and optional exact `namespaceURI` (omitted/null means no namespace).
Contextual targets and defaults must reference declared parent/child
relationships. Duplicate policies for the same role/context or default parent
are errors.

The example deliberately chooses `para` for a paragraph command inside `item`,
but `p` for required-content completion there. `defaultChildren` is a preference
among schema-valid required children, not an instruction to insert optional
children or ignore other requirements. Without an explicit default, semantic
roles suggest appropriate content when unambiguous. A single paragraph mapping
retains its legacy default preference. Several suitable alternatives require
an explicit choice; the editor does not guess. Templates remain element-specific.

## Structured item splitting

List items with direct paragraphs use the `listItem` and `paragraph` semantic
roles for Enter behavior; no `splitItems` entry or list-style role is required.
New items and exit paragraphs reuse ordinary schema-driven insertion defaults
and templates. See [list Enter behavior](editing.md#inline-and-block-formatting).

For structured repeating items, `splitItems` can map `container`, `item` and
direct `content` child element names (each with an optional `namespaceURI`).
Enter in the mapped child splits it into a new sibling item if both items meet
the schema. Other children remain on the original item; required siblings on the
new item use normal construction defaults and templates. Items or content with
non-namespace attributes, ambiguous completions or unavailable required values
cannot be split this way. An optional split field need not appear in the item's
insertion template: it is added to the new item in a uniquely schema-valid
position when needed, without changing ordinary insertion.

An item identified by any `splitItems` entry is also eligible for parent-aware
Enter from an otherwise unsplittable, unmapped direct child. The `listItem`
semantic role provides the same eligibility without a `splitItems` entry.
This does not make arbitrary schema elements splittable. A matching explicit
content mapping retains its field-specific behavior; a refused explicit split
does not fall back to a different split of that item.

Parent-aware splitting uses XML child boundaries, independent of stylesheet
display order. In the middle, it preserves the leading child content on the
original item and supplies the trailing content and following siblings to a
new item. At the child's start the intact child can move to the new item; at its
end the original retains it and the new item uses normal defaults plus any
following siblings, without forcing an optional empty child. Empty children use
the end-boundary behavior. Required children are completed on both sides.
Focus follows trailing child content when present, otherwise the new item's
first editable default. Intact attributed children can move at boundaries;
splitting through attributed content, protected metadata, conflicting defaults
or invalid/ambiguous schema structures is refused. No text or attributes are
silently discarded or identity attributes duplicated. Accepted splits and
their defaults remain one undoable change.

### Optional empty-child cleanup after a split

Cleanup is opt-in. For example, the recipe demo removes an empty `amount`
from the original ingredient while retaining the new ingredient's template:

```json
{
  "container": { "name": "ingredients" },
  "item": { "name": "ingredient" },
  "content": { "name": "name" },
  "cleanupEmpty": {
    "children": [{ "name": "amount" }],
    "sides": "original"
  }
}
```

Set `sides` explicitly to `original`, `new` or `both`; `children` must be a
nonempty array of local names with optional exact `namespaceURI` values.
The policy belongs to the container/item pair, not the content field: it also
applies to other mapped fields and parent-aware splits initiated in `remark`.
Declare it on one mapping, or repeat an equivalent policy. Conflicting child
sets or sides for the same pair are configuration errors; omitting the policy
on another field inherits the item-wide policy rather than disabling it.

Only direct children containing no text, elements, meaningful attributes or
metadata are candidates. Whitespace, including user-entered spaces/newlines,
CDATA, comments, processing instructions and even empty non-namespace
attributes prevent removal. Namespace declarations alone do not. Cleanup never
changes normal insertion or non-selected sides and does not remove nonempty
template defaults.

Cleanup is planned on the staged split and checked against the complete schema
and configured values. Required children or unsafe removals stay in place
without rejecting an otherwise valid split. Jointly removable empty children
are tried together; if that is invalid, individual safe removals are attempted
in document order. This conservative policy does not search every possible
subset. If the new split field is removed, focus moves to the first retained
editable default. The split and accepted cleanup form one undoable action.
