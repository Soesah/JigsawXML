# Semantic role reference

## Semantic node roles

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
use `null` for no namespace). A node can have multiple roles, and each role can
classify multiple different expanded names. Duplicate membership for the same
element is invalid. Assign roles on node entries; top-level `mappings` and
`table` properties are not supported.
Unknown roles, duplicate memberships, malformed entries and role mappings to elements
absent from the XSD fail initialization. Controls are shown only for configured
roles and operations are checked against the live model and schema. An editable XSL
result must map uniquely to the XML element with matching text and child
structure. The [recipe](https://github.com/Soesah/JigsawXML/blob/develop/demo/recipe/config.json) and
[article](https://github.com/Soesah/JigsawXML/blob/develop/demo/article/config.json) configurations show examples.

Membership describes existing XML independently of what a command creates.
`roleTargets` selects global or parent-specific command targets when a role has
multiple members; a unique schema-allowed member can also resolve a contextual
command. Ambiguous choices are unavailable, never selected by configuration order.
`defaultChildren` resolves required-content choices independently of command
targets. Roles still guide construction: paragraph-like content is preferred
where uniquely appropriate, list styles suggest items, and table sections suggest
rows. These are hints, not permission to bypass the schema.
See [construction policies](configuration.md#construction-policies).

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
| `listItem` | List content element; supports item splitting and, with `paragraph`, paragraph/item/exit Enter transitions without list-style mappings. See [Editing](editing.md#inline-and-block-formatting). |
| `link` | Link insertion, editing and content-preserving removal; requires a declared destination attribute. See [Links](editing.md#links). |
| `image` | Image insertion and editing; requires a declared source attribute. See [Images and CMS pickers](editing.md#images-and-cms-pickers). |
| `section` | Structural section for indent/outdent and section Enter behavior; must be configured with `sectionHeading`. See [Section commands](editing.md#section-commands). |
| `sectionHeading` | Direct section heading; configured with `section`. Heading-to-paragraph splitting also needs `paragraph`. |
| `blockContainer` | Opt-in editing classification for a container whose mixed XSD content can consist of blocks. Multiple elements may have this role; see [Editing](editing.md#editing). |
| `table` | Table container and size picker; requires all six table roles. See [Table commands](editing.md#table-commands). |
| `tableHeader` | Header section of the mapped table; requires the complete table role set. |
| `tableBody` | Body section of the mapped table; requires the complete table role set. |
| `tableRow` | Row inside a mapped header or body; requires the complete table role set. |
| `tableHeaderCell` | Header cell inside a mapped row; requires the complete table role set. |
| `tableCell` | Body cell inside a mapped row; requires the complete table role set. |
| `tableGrid` | Optional inner grid beneath the table wrapper, such as DocBook `tgroup` or JATS `table`. Header/body sections belong to this node. |

Configuration rejects an incomplete table role set or an unpaired `section` and
`sectionHeading`. Those two roles must identify distinct elements; when
`paragraph` is configured, it must differ from both. Incomplete list role sets
are accepted; list-style conversion requires its dependent roles, but list-item
Enter behavior does not require `bulletList` or `orderedList`.

The `table` node may set `tableModel: "cals"` when `tableGrid` is configured.
This opts into CALS column counts, named columns and spans rather than HTML
`colspan`/`rowspan`. A CALS `entry` may carry both `tableHeaderCell` and
`tableCell`; other table structure roles must identify distinct elements.
The mapped `table` is the insertion wrapper. Existing grids of the same
expanded name can also be edited under another schema-valid wrapper, such as
DocBook `informaltable`. See [table commands](editing.md#table-commands) for
the supported structures and refusal rules.
