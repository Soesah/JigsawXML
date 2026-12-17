# Stylesheets and rendering

The host supplies a self-contained XSLT stylesheet via `stylesheet` or
`stylesheet-url`; the renderer maps its output back to the XML model. See
[integration](integration.md) for CSP and trust requirements.

## Attribute output mapping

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
Direct controls stay in the document's light DOM. Their scoped reset prevents
generic page button sizing and positioning rules from changing the inline value;
target `.jigsaw-content .jigsaw-direct-attribute` explicitly for intentional customization.
Advisory value suggestions remain available in the attribute panel. Keep units,
labels and generated text outside the marker. Duplicate manual markers,
transformed or nested manual displays retain the attribute-panel button instead
of guessing how to reverse the transformation. Missing/read-only attributes remain
noninteractive; supported fixed attributes can only be changed to an equivalent value.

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

## Editable element mapping

XSL output must map each editable XML element to one rendered element, with
the same text and XML child order. Noninteractive HTML presentation wrappers
around mapped child elements are supported when they preserve that structure.
When a template root contains a single, provably safe content surface, the
editor maps the XML element to that inner element rather than its outer
presentation container. The surface may contain text when it consists solely
of an identity `xsl:apply-templates` or `xsl:value-of select="."` that the
editor can prove safe. For example, the `p` is the editable element here:

```xml
<xsl:template match="paragraph">
  <div><p><xsl:apply-templates/></p></div>
</xsl:template>
```

Headings and other noninteractive text-bearing HTML elements can also serve as
surfaces. A newly inserted empty text-capable XML element does not need a
persistent text node or placeholder character: if its stylesheet emits a safe
empty surface, the editor can focus it and accept typing. A stylesheet that
omits that surface for empty content cannot make the empty element editable.
Empty output must also have a provable identity instruction; an empty result
from conditional or generated content is not enough to establish an editing
surface. Leading static attribute copies are supported.

Custom text-dispatch rules, generated text, interactive or hidden wrappers,
duplicate mappings, reordered children and text-transforming output remain
noneditable. The identity check is conservative; complex stylesheets can be
refused even if their visible text happens to match.

## Native and fallback processors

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
