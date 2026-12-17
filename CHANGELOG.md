# Changelog

Release entries summarize the milestones included in each version. The
earlier dated sections describe pre-release development and use commit dates.

## Unreleased

## 1.2.1 — 2026-12-17

- Add opt-in item-wide empty-child cleanup on the original, new or both split sides, preserving required fields, whitespace, metadata and defaults safely; configure recipe cleanup on the original side.
- Fix configured item splits from optional fields omitted by insertion templates, preserving schema order and template defaults and keeping the caret in the split field.
- Let eligible structured items split from unmapped child fields using XML boundaries, preserving trailing content and attributes safely and using normal defaults at the end without creating optional empty fields.

## 1.2.0 — 2026-12-17

- Share schema-valid required-child construction across insertion templates, text/item splits, compatible merges and rich paste, preserving protected defaults and metadata and checking the staged document before committing.
- Allow semantic roles on multiple elements, with separate namespace-exact contextual command targets and required-child defaults; retain role-guided construction and existing single-target configuration behavior.
- Use semantic list-item and paragraph roles for schema-safe Enter transitions from paragraph to item to outside the list, respecting insertion templates, namespaces, metadata, caret placement and per-step undo/redo.
- Recognize element-only namespace wildcard XSLT matches when proving text mappings, making new empty DocBook paragraphs visible and editable without relaxing rendered-model checks.
- Make newly inserted JATS list paragraphs visible and immediately editable, preserving ordered/bulleted lists, selection and undo/redo without placeholder text in saved XML.
- Defer closed breadcrumb table-command planning until opening, avoiding repeated full-document validation while typing in cells or editing table structure.
- Add reproducible production-library benchmarks for the actual DITA, DocBook and JATS demos, with native/fallback phase timings and exact XML/history checks.
- Apply mapped inline formats to the whole word at a collapsed caret, preserving Unicode boundaries, existing markup, caret position and undo/redo; skip empty or ambiguous word ranges.
- Avoid rebuilding closed insertion menus and planning closed toolbar table commands on every keystroke, improving DocBook and JATS typing without deferring edit validation.
- Support nested table grids and CALS column counts, named columns and cell spans with schema-checked, metadata-preserving table commands.
- Map the DocBook and JATS demos to table controls, render their supported spans, and restore safe JATS cell text editing; label the optional-caption JATS wrapper “Table”.
- Add shared attribute configuration defaults with namespace-exact matching and field-by-field element overrides, including explicit false values.
- Label the elements and attributes used in the DITA, DocBook and JATS samples, with consistent shared ID, language and link labels.
- Add a substantial scholarly JATS demo using official Publishing 1.3 declarations with an explicit MathML-disabled profile and generic presentation.
- Index global schema declarations once per parse instead of repeatedly scanning the full schema, reducing DocBook startup time.
- Support notation metadata and namespace-only imports within explicitly located schema graphs; reject abstract heads with no concrete substitution members.
- Add a larger technical DocBook demo using the unmodified OASIS 5.0 XSD, generic presentation and namespace-preserving editing.
- Stop exploring insertion-default choices once ambiguity is established, checking direct paragraph defaults first to avoid recursive schema expansion.
- Support token and XML name-list datatypes and validate ID references, including forward references, for standard document schemas.
- Add local release preparation commands for patch, minor and major versions, with changelog rotation, synchronized npm manifests and a guarded release commit.
- Isolate editor chrome in Shadow DOM while preserving light-DOM XSL output and public events.
- Reset inline direct-attribute controls against generic host button styles.
- Hide Attributes panel grouping labels when only one element section is visible.
- Remove the "Add:" prefix from context and breadcrumb insertion actions.

## 1.1.1 — 2026-12-16

- Preserve single and repeated spaces during typing by preventing editable text from collapsing whitespace.

## 1.1.0 — 2026-12-16

- Group unconfigured, schema-valid insertions under More in Insert and breadcrumb menus; context menus show configured insertions only.
- Added schema-checked block movement in the toolbar and context menu with undo and selection preservation.
- Put Attributes first in the context menu and group applicable movement and indentation actions.
- Omitted inline formatting actions from the context menu; toolbar and shortcuts remain available.
- Group absent unconfigured attributes behind a panel-wide More toggle while showing configured and present attributes without materializing defaults.
- Extend the Attributes panel between the toolbar and breadcrumbs, with independent scrolling.
- Add consistent icons and expanded-state styling to More controls.
- Separate Insert and breadcrumb menu action groups consistently with context menus.
- Label Insert groups vertically and group table commands and search controls.
- Use matching vertical element labels in the Attributes panel and context menus.
- Omit breadcrumb inline and link actions already represented in the toolbar.
- Move and indentation commands target the nearest applicable ancestor.
- Added schema-checked preferred first/last insertion positions per parent and child.
- Retain the original empty paragraph when Enter creates a following section.
- Added an opt-in, multi-element `blockContainer` role for safe block editing
  inside mixed-content elements without changing XSD validation. Fixed keyboard
  and placeholder routing for nested editing hosts, and enabled creating a
  following DITA section from its final empty paragraph.
- Show a localized About-style loading status while the editor initializes.
- Gave the demo pages a consistent README-inspired layout without changing the
  rendered documents' styling.
- Moved the fullscreen viewport toggle from the logo menu to the end of the toolbar,
  with distinct enter and exit icons.
- Map provably safe XSL presentation content to its inner editing surface,
  including empty nested headings, without inserting placeholder text into XML.
- Reduced repeated document-wide ID scans while planning table edits; complete
  staged plans still receive full schema and ID validation.
- Reduced allocations during schema validation and staged editing of large tables.
- Reduced repeated insertion eligibility checks and model lookups for large documents.
- Exported the immutable English message catalog as a translation template.
- Added schema-checked fixed values for supported simple element and attribute
  types, preserving optional attribute absence and equivalent value spellings.
- Rich paste recognizes Google Docs, Word and Pages list structures and
  flattens unsupported nesting into separate list items when needed.
- Supported proven identity text output in direct presentation wrappers, including
  an XML paragraph rendered as a `div` containing a `p`.
- Supported safe HTML presentation wrappers inside mapped editing surfaces and
  optional `processContents="skip"` wildcards when no wildcard element is present.

## 1.0.0 — 2026-12-15

- Moved the editor guide into focused documentation and added npm installation instructions.
- Updated the DITA topic demo to use the official OASIS 1.3 Base grammar, adding named model groups, limited group redefinition, optional attribute defaults, XML name types and ID uniqueness checks; wildcard content remains unsupported.
- Added an article-styled DITA topic demo with an explicitly limited, independently authored example schema.
- Removed the unused experimental `schema2` implementation and its tests.
- Extended adjacent-block drag selection and editing to compatible mapped text blocks such as recipe steps, preserving separator whitespace.
- Mouse drags can select adjacent paragraphs and editable list items for schema-checked editing.
- Rich paste can replace selections across adjacent paragraphs as one undoable edit.
- Rich paste preserves schema-compatible nested lists and simplifies unsupported nesting without dropping text.
- Rich paste maps compatible tables, header cells and spans, with text-preserving fallback.
- Added accessible Enter/Exit fullscreen logo-menu actions that fill the viewport while keeping browser controls visible.
- Automatically load XSD includes and imports with same-origin-only shared headers and redirect rejection.
- Added explicitly host-supplied same-namespace XSD includes without external fetching.
- Added same-schema named and nested XSD attribute groups, with schema-checked attribute editing.
- Added revision-scoped host publication errors with accessible navigation to mapped XML elements.
- Added schema-checked row and column deletion that adjusts spanning cells and preserves surviving cell content.
- Added schema-checked replacement and inline formatting across adjacent paragraph selections, with undo and redo.
- Rich paste falls back to paragraphs for headings that cannot safely form sections at the cursor.
- Updated warning and error notifications with stronger backgrounds and white text.
- Rich-text paste ignores unmapped clipboard attributes and styles, handles common word-processor wrappers, and preserves text when inline roles are unavailable.
- Added schema-checked rich-text paste using configured roles, including required section wrappers, with atomic undo and explicit refusal of unsupported markup.
- Moved disabled table and section menu explanations behind inline help icons.
- Removed the block-style selector; inserting a compatible block over a fully selected block replaces it without discarding its content.
- Replaced the CMS chooser event with capability-gated link and image search shown above manual URL entry; dialog actions now have button styling.
- Insert elements, images and tables near the caret at a schema-valid sibling boundary.
- Added schema-checked image dialogs and optional asynchronous host link/image choosers and search.
- Added live XML access, document and dirty-state events, and revision-aware host save acknowledgements.
- Close open toolbar menus when the editing view is clicked.
- Made article code blocks editable, including schema-checked line breaks and whitespace-preserving history; the demo schema now names the element `<codeblock>` instead of `<pre>`.
- Added a node-level link role and accessible, schema-checked link dialog for insertion, editing and content-preserving removal.
- Typing `- ` or `1. ` at the start of a mapped paragraph creates a schema-checked bullet or ordered list.
- Inline context removal and active toolbar controls unwrap formatting without discarding text or nested markup.
- Added table picker, merge and directional split submenus, row/column breadcrumb actions, and schema-checked insertion across spans.
- Fixed Enter in ordinary section paragraphs to split the paragraph rather than attempting to create a section; Enter in a final empty list item exits into a paragraph when valid.
- Added recursive article sections with node-level section/heading roles, schema-checked indent/outdent, heading-to-paragraph splitting and sibling creation from a final empty paragraph.
- Added node-level `roles` for element configuration.
- Added paragraph-role defaults for required insertion choices and schema-checked, undoable list-to-paragraph toggling; removed the redundant Paragraph block-style option.
- Added directional, schema-checked cell merging and splitting in the context menu, plus article cell alignment choices.
- Added an opt-in table picker and schema-checked row/column commands; spanning cells and unsupported structures are protected.
- Added article table node labels and span-attribute help without dedicated table manipulation commands.
- Added an article demo configuration for labels, placeholders, attributes and formatting.
- Consolidated the recipe demo's styles in `demo/recipe/recipe.css`, without demo LESS imports.
- Renamed the article demo and its sample title to "Article demo".
- Organized each demo under `demo/recipe/` or `demo/article/`, with `recipe-demo.html` and `article-demo.html` entry pages and a demo index; old root-level demo and fixture URLs were removed.
- Added an editable article demo with recursive complex content, context-specific element declarations, `xs:anyURI` and `xs:positiveInteger` support.
- Mapped article table cells with explicit leading attribute copies while preserving XSLT attribute and XML editing safety checks.
- Fixed the ingredient name placeholder being hidden by the demo stylesheet.
- Added localized, visual-only placeholders for empty editable elements; demo ingredient names and amounts show hints.
- Added arrow-key navigation between visible editing fields and structured items, with visual Up/Down movement.
- Added schema-validated XML insertion templates for new nodes and split items; demo ingredients include an amount.
- Refresh open attribute fields after host-derived changes and undo/redo while retaining unrelated drafts and focus.
- Added schema-validated host change hooks with atomic derived attribute edits and a guarded title-to-slug demo.
- Grouped demo source and fixtures under `demo/` without changing the demo's browser URLs.
- Backspacing an empty sole text child can remove its schema-optional item and move the caret to the preceding item's last mapped field, without discarding other XML content.
- Centralized editor translations and added per-instance locale and custom catalog APIs with live, non-destructive language switching.
- Added lexical validation and lossless text editing for decimal, float, duration, dateTime, time and date attributes.
- Attribute panel ordering now follows declaration order in node configuration instead of `index`.
- Replaced the read-only attribute explanation with an accessible tooltip icon.
- Up and Down adjust editable integer attribute values using schema-checked, undoable steps.
- Update the open Settings dialog immediately when its language changes and localize the find limitation.
- Added hidden and read-only attribute configuration; the recipe demo hides its ID and locks its slug.
- Updated an open Attributes panel as document focus changes, preserving unchanged sections and drafts.
- Moved configured node instructions from Editor help to Document info.
- Limited editor height to the viewport with independent document and attribute-panel scrolling.
- Initialize newly added optional integer and boolean attributes with valid values respecting supported restrictions and configured choices.
- Moved the XSD validation limitation to Editor help and marked up its keyboard shortcuts as code.
- Matched attribute field spacing to Settings and gave disabled text/select fields theme-aware backgrounds.
- Added one ancestor-aware Attributes action to the toolbar and menus, with separate panel sections for each eligible element; the recipe demo includes step duration in minutes.
- Moved optional attribute presence controls beside labels and help, with localized state tooltips and consistent label/input spacing.
- Added schema-validated boolean attribute checkboxes, preserving lexical values and optional presence, and a published flag in the recipe demo.
- Added plain-text configured element and attribute help in context menus, and expandable attribute help beside full-width panel fields.
- Replaced document-view restricted-choice selects with keyboard-accessible contextual menus, including an action to open the owning element's Attributes panel.
- Map provably built-in default attribute-template dispatch, making configured recipe category labels directly selectable without changing the source stylesheet.
- Automatically map safe raw attribute `xsl:value-of` output in templates and modes, synchronizing repeated displays and their selection history; retain explicit markers and refuse ambiguous expressions.
- Changed document editing focus to a thin, subtly rounded dark-green dashed outline without changing text-selection or toolbar colors; kept theme-aware contrast and stronger forced-color feedback.
- Replaced document-view attribute text inputs with borderless contenteditable text, preserving validation, caret history, composition and save; restricted choices initially used selects, with plain-text-only paste and accessible focus/error feedback.
- Added editor-owned relative XML/XSD/XSL and optional editor-config resource loading, shared request headers, explicit content precedence, cancellation and safe resource errors; updated the demo to supply URLs.
- Replaced Document info's heading outline with a localized block-node count table using XML identities, namespace-aware friendly labels, editor roles and conservative mapped-display classification.
- Fixed strict TypeScript registration/CSS imports and Node16/NodeNext declaration resolution; added clean tarball-install consumer regressions across four resolution modes.
- Added direct editing of exact mapped attribute displays, including configured selects, invalid-draft protection, composition, caret-aware undo/redo and keyboard save; transformed/ambiguous displays retain the panel fallback.
- Preserved stylesheet-root namespace bindings used only in XPath expressions when Firefox enriches XSLT.
- Added namespace-aware attribute panel `index` configuration with stable, display-only ordering; XML attribute order remains unchanged.
- Added typed, namespace-aware labeled choices and optional suggestions for simple node/attribute values, schema-checked restriction enforcement, preserved unlisted values and immediate select-based editing/history.
- Added a unified checked-artifact GitHub Actions test/release pipeline with npm trusted publishing, GitHub Packages, explicit partial-release recovery and package regressions; renamed the approved public package to `@soesah/jigsaw-xml`.
- Cleaned declaration output and limited it to the public entry point so packages do not retain obsolete Vue or test declarations.
- Added production-library Playwright coverage and CI for Chromium, Firefox and WebKit, testing native/fallback XSLT, schema-constrained edits, XML preservation, selections, composition and shortcuts without external services.
- Declared the editor XPath namespace explicitly in enriched stylesheets for Firefox's native XSLT compiler.
- Accepted WebKit's trailing placeholder break after plain-text input without treating it as XML or permitting unmapped line-break edits.
- Added cross-inline selections and partial-format toggling within a mapped block, plus deferred, single-history-action IME composition at formatting boundaries.
- Validated XML on load against the supported XSD subset, added string/integer value facets and simpleContent, and reused value checks for edits.
- Bundled the enrichment XSL stylesheet with the component, removing the host root-asset requirement.
- Preserved XML comments, processing instructions and CDATA across serialization/history; protected ambiguous edits and rejected DTDs before parsing.
- Added editor-scoped find, toolbar-focus, list and strikethrough shortcuts with keyboard help and composition/form-field guards.
- Added the `<jigsaw-xml>` custom element with document-content properties and
  bubbling save/error events. The demo uses the component directly.
- Rendered XSLT output into the element's light DOM with instance-scoped
  selection restoration and without a Vue or Vuex runtime dependency.
- Aligned the component's toolbar, dialogs and palettes with JigsawMD.
- Removed the obsolete framework-specific components, state store and build tooling.
- Split the toolbar and breadcrumbs into native, light-DOM control components.
- Renamed the element class to `JigsawXML`, retaining the former class and event-map exports as deprecated aliases.
- Matched the JigsawMD menu icons, toolbar grouping and interface font.
- Replaced the attribute dialog with an immediate-edit right-side panel and hid unavailable attribute actions.
- Restored schema-aware toolbar insertion and refined header-free context menus,
  including grandparent actions for inline content and viewport-safe positioning.
- Displayed blocked edits as severity-aware, two-second notifications inside the editor.
- Matched the JigsawMD About dialog's branding, version badge and accessible close control.
- Kept recipe Cook text separate from its presentation prefix and made empty inline editing targets caret-placeable without XML filler.
- Aligned Settings and Find/Replace forms, checkbox rows and action buttons with JigsawMD, and shortened the menu/dialog label to Document info.
- Added a schema-aware toolbar Delete menu and shared live-node eligibility checks with context menus.
- Moved the optional live word count to the end of the breadcrumb bar with localized, accessible updates.

## 2026-12-14 — Standalone editor and demo

- Prepared a standalone Vue 3/Vite repository, library build and recipe demo.
  The demo displays saved XML but does not persist it.
- Added an XSLT 1.0 polyfill fallback for browsers without native
  `XSLTProcessor`; the fallback requires WebAssembly and is not a replacement
  for all stylesheet features.
- Adapted the interface with JigsawMD-inspired menus, settings, document
  information, word count and configurable labels and help.
- Added schema-mapped text formatting and list controls, contextual insertion
  and deletion, breadcrumb and document context menus, and an attribute dialog.
  Optional editable attributes can be removed; rendered recipe summary values
  can open the corresponding attribute.
- Added guarded splitting for nested list items and configured structured
  items such as ingredients, and safe toggling of inline formatting.

## 2026-12-09–10 — Model and schema work

- Improved the standalone editor's text and structural editing, undo/redo
  and save handling.
- Preserved XML namespace information and added support for inherited
  particles and attributes from named `complexContent/extension` base types.

## Earlier retained history

- **2019:** Began the schema parser, XSL rendering and node identification;
  introduced the complex document model, node labels and Vue plugin.
- **2020–2023:** Continued complex-content and schema parser work, recursion
  handling, Vue 3 migration and tests.
- **2024–2026:** Updated dependencies and replaced the former Axios helper
  with fetch before the later standalone work.

The extracted history was filtered to editor-related paths and selected demo
assets, with rewritten commit identities and hashes and flattened merge
topology. It is not the full original history; historical revisions may not
build alone.

## Current boundaries

Schema support is partial, and editing operations are rejected when Jigsaw
cannot preserve the XML safely. Browser fallback support, external XSLT
resources, XSD constructs, selections, formatting boundaries and XML
round-tripping have important limits documented in the
[documentation hub](docs/jigsaw-xml.md). The repository is MIT-licensed.
