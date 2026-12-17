import { BlockMoveDirection, JigsawEditor, SectionAction, SectionFailure } from '../jigsaw-editor';
import { ComplexNode } from '../document/elements/complex-node';
import { inlineRoles, BlockRole, InlineRole, TextEditorRole } from '../node-config/node-configuration';
import { SchemaAttributeUse } from '../schema/definition/schema-definition';
import { attributePanelTargets } from './attribute-targets';
import { button, createIcon, menuActionHelp, node, positionMenu, submenu, verticalGroup } from './control-dom';
import logo from '../assets/front-crafter.svg';
import { Localization, TranslationKey } from '../i18n';
import { TableAction, TableFailure } from '../document/table-edit';

type Locale = 'en' | 'nl';
export type ToolbarAction =
  | { type: 'settings' | 'help' | 'info' | 'about' | 'undo' | 'redo' | 'attributes' | 'find' | 'save' | 'link' | 'viewport' }
  | { type: 'inline'; role: InlineRole }
  | { type: 'insert'; target: ComplexNode; name: string }
  | { type: 'delete' | 'unwrap'; target: ComplexNode }
  | { type: 'table'; action: TableAction; rows?: number; columns?: number }
  | { type: 'section'; action: SectionAction }
  | { type: 'move'; direction: BlockMoveDirection }
  | { type: 'block'; role: BlockRole | 'bulletList' | 'orderedList' };

export const tableFailureKey: Record<TableFailure, TranslationKey> = {
  context: 'tableContext', spans: 'tableSpans', structure: 'tableStructure',
  schema: 'tableSchema', metadata: 'tableMetadata', boundary: 'tableBoundary',
  attributes: 'tableAttributes', geometry: 'tableGeometry', size: 'tableSizeLimit',
};
export const sectionFailureKey: Record<SectionFailure, TranslationKey> = {
  context: 'sectionContext', boundary: 'sectionBoundary', schema: 'sectionSchema',
};

function mappedSchema(editor: JigsawEditor, role: TextEditorRole) {
  const mapping = editor.nodeConfig.getMapping(role);
  return mapping && editor.document.schema.elements.find((element) =>
    element.name === mapping.name && element.namespaceURI === mapping.namespaceURI);
}

export function hasInlineToolbarControl(editor: JigsawEditor, name: string, namespaceURI: string | null): boolean {
  return [...inlineRoles, 'link' as const].some(role => {
    const mapping = editor.nodeConfig.getMapping(role);
    return mapping?.name === name && mapping.namespaceURI === namespaceURI &&
      (role === 'link' || !!mappedSchema(editor, role));
  });
}

export class EditorToolbar extends HTMLElement {
  private readonly toolbar = node('nav', undefined, 'jigsaw-toolbar');
  private readonly tableHelp = new WeakMap<HTMLButtonElement, ReturnType<typeof menuActionHelp>>();
  private locale: Locale = 'en';
  private translator?: (key: TranslationKey) => string;
  private readonly localization = new Localization();
  private editor?: JigsawEditor;
  private context?: ComplexNode;
  private insertionTargets: ComplexNode[] = [];

  constructor() {
    super();
    this.toolbar.addEventListener('toggle', event => {
      const menu = event.target;
      if (menu instanceof HTMLDetailsElement && menu.open &&
          menu.matches('[data-action="insert"], [data-action="table"]') && this.editor && this.context) {
        this.update(this.editor, this.context);
      }
    }, true);
  }

  render(editor: JigsawEditor, locale: Locale, translate?: (key: TranslationKey) => string): void {
    this.locale = locale;
    this.localization.locale = locale;
    this.translator = translate;
    const canCreateMappedNode = (role: TextEditorRole) => {
      const schema = mappedSchema(editor, role);
      return !!schema && !schema.attributes.some((attribute) => attribute.use === SchemaAttributeUse.Required);
    };
    this.toolbar.replaceChildren();
    this.toolbar.setAttribute('aria-label', this.label("editorTools"));
    this.toolbar.setAttribute('aria-keyshortcuts', 'Alt+F10');
    const menu = node('details', undefined, 'jigsaw-menu jigsaw-brand-menu');
    const summary = node('summary');
    summary.setAttribute('aria-label', this.label("editorMenu"));
    summary.title = this.label("editorMenu");
    const brand = node('img'); brand.src = logo; brand.alt = ''; brand.width = 28; brand.height = 28;
    summary.append(brand); menu.append(summary);
    const menuActions = node('div', undefined, 'jigsaw-menu-actions');
    for (const [key, type] of [
      ['settings', 'settings'], ['editorHelp', 'help'],
      ['documentInfo', 'info'], ['about', 'about'],
    ] as const) {
      const control = button(this.label(key), () => { menu.open = false; this.action({ type }); }, false, type, true);
      menuActions.append(control);
    }
    menu.append(menuActions);
    menu.addEventListener('toggle', () => { if (menu.open) positionMenu(menu); });
    menu.addEventListener('keydown', event => {
      if (event.key === 'Escape' && menu.open) {
        event.preventDefault(); event.stopPropagation();
        menu.open = false; summary.focus();
      }
    });
    this.toolbar.append(menu);
    const formatting = node('div', undefined, 'jigsaw-toolbar-group');
    for (const role of inlineRoles) {
      if (!mappedSchema(editor, role)) continue;
      const control = button(this.roleLabel(role), () => this.action({ type: 'inline', role }), true, role);
      control.dataset.inline = role;
      formatting.append(control);
    }
    if (editor.nodeConfig.getMapping('link')) {
      const control = button(this.label('link'), () => this.action({ type: 'link' }), true, 'link');
      control.dataset.action = 'link';
      formatting.append(control);
    }
    if (formatting.childElementCount) this.toolbar.append(formatting);
    const blocks = node('div', undefined, 'jigsaw-toolbar-group');
    blocks.dataset.group = 'blocks';
    for (const role of ['bulletList', 'orderedList'] as const) {
      if (!canCreateMappedNode(role) || !canCreateMappedNode('listItem')) continue;
      const control = button(this.roleLabel(role), () => this.action({ type: 'block', role }), true, role);
      control.dataset.list = role; blocks.append(control);
    }
    if (blocks.childElementCount) this.toolbar.append(blocks);
    const sections = node('div', undefined, 'jigsaw-toolbar-group');
    if (editor.nodeConfig.getMapping('section') && editor.nodeConfig.getMapping('sectionHeading')) {
      for (const action of ['indentSection', 'outdentSection'] as const) {
        const control = button(this.label(action), () => this.action({ type: 'section', action }), true, action);
        control.dataset.sectionAction = action;
        sections.append(control);
      }
    }
    for (const direction of ['up', 'down'] as const) {
      const key = direction === 'up' ? 'moveUp' : 'moveDown';
      const control = button(this.label(key), () => this.action({ type: 'move', direction }), true, key);
      control.dataset.moveBlock = direction;
      sections.append(control);
    }
    this.toolbar.append(sections);
    const history = node('div', undefined, 'jigsaw-toolbar-group');
    history.dataset.group = 'history';
    const undo = button(this.label("undo"), () => this.action({ type: 'undo' }), false, 'undo');
    undo.dataset.action = 'undo';
    const redo = button(this.label("redo"), () => this.action({ type: 'redo' }), false, 'redo');
    redo.dataset.action = 'redo';
    history.append(undo, redo);
    this.toolbar.append(history);
    const search = node('div', undefined, 'jigsaw-toolbar-group');
    search.dataset.group = 'search';
    search.append(button(this.label("findAndReplace"), () => this.action({ type: 'find' }), false, 'search'));
    this.toolbar.append(search);
    const tools = node('div', undefined, 'jigsaw-toolbar-group');
    tools.append(this.contextMenu('insert', this.label("insert")),
      this.contextMenu('delete', this.label("delete")));
    if (editor.nodeConfig.getTableMapping()) tools.append(this.tableMenu());
    const attributes = button(this.label("attributes"), () => this.action({ type: 'attributes' }), true, 'attributes');
    attributes.dataset.action = 'attributes';
    attributes.setAttribute('aria-expanded', 'false');
    tools.append(attributes);
    this.toolbar.append(tools);
    const save = button(this.label("save"), () => this.action({ type: 'save' }));
    save.className = 'jigsaw-save';
    save.setAttribute('aria-label', this.label("save"));
    save.setAttribute('aria-keyshortcuts', 'Control+Enter Meta+Enter');
    const viewport = button(this.label('enterFullscreen'), () => this.action({ type: 'viewport' }), true, 'viewport');
    viewport.dataset.action = 'viewport';
    viewport.setAttribute('aria-pressed', 'false');
    const end = node('div', undefined, 'jigsaw-toolbar-end');
    end.append(save, viewport);
    this.toolbar.append(end);
    this.toolbar.querySelectorAll<HTMLDetailsElement>('details.jigsaw-menu').forEach((current) => {
      current.querySelector('summary')?.addEventListener('click', () => {
        if (!current.open) this.toolbar.querySelectorAll<HTMLDetailsElement>('details[open]').forEach((other) => {
          if (other !== current) other.open = false;
        });
      });
    });
    this.replaceChildren(this.toolbar);
  }

  private contextMenu(type: 'insert' | 'delete', label: string): HTMLDetailsElement {
    const menu = node('details', undefined, 'jigsaw-menu jigsaw-command-menu');
    menu.dataset.action = type;
    const summary = node('summary');
    summary.append(createIcon(type === 'insert' ? 'add' : 'delete'), node('span', label));
    summary.setAttribute('aria-label', label);
    summary.addEventListener('mousedown', (event) => event.preventDefault());
    menu.append(summary, node('div', undefined, 'jigsaw-menu-actions'));
    menu.addEventListener('toggle', () => {
      if (menu.open) positionMenu(menu);
      else {
        menu.querySelectorAll<HTMLElement>('.jigsaw-submenu-panel').forEach(panel => { panel.hidden = true; });
        menu.querySelectorAll<HTMLElement>('.jigsaw-submenu-trigger').forEach(trigger => trigger.setAttribute('aria-expanded', 'false'));
      }
    });
    menu.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && menu.open) {
        event.preventDefault(); event.stopPropagation();
        menu.open = false; summary.focus();
      }
    });
    return menu;
  }

  private tableMenu(): HTMLDetailsElement {
    const menu = node('details', undefined, 'jigsaw-menu jigsaw-command-menu');
    menu.dataset.action = 'table';
    const summary = node('summary');
    summary.append(createIcon('table'), node('span', this.label('table')));
    summary.setAttribute('aria-label', this.label('table'));
    summary.addEventListener('mousedown', event => event.preventDefault());
    const actions = node('div', undefined, 'jigsaw-menu-actions');
    const send = (action: TableAction, rows?: number, columns?: number) => {
      menu.open = false;
      this.action({ type: 'table', action, rows, columns });
    };
    const insert = submenu(this.label('insertTable'), false, 'table');
    insert.trigger.dataset.tableAction = 'insert';
    const insertHelp = menuActionHelp(insert.trigger, false, () => positionMenu(menu));
    insert.container.prepend(insertHelp.row);
    this.tableHelp.set(insert.trigger, insertHelp);
    const insertionGroup = node('section', undefined, 'jigsaw-context-group');
    insertionGroup.append(insert.container);
    actions.append(insertionGroup);
    const size = node('p', undefined, 'jigsaw-table-size');
    size.setAttribute('aria-live', 'polite');
    const grid = node('div', undefined, 'jigsaw-table-grid');
    grid.setAttribute('role', 'grid');
    grid.setAttribute('aria-label', this.label('insertTable'));
    const cells: HTMLButtonElement[][] = [];
    const updateSize = (row: number, column: number) => {
      size.textContent = this.label('tableSize').replace('{rows}', String(row)).replace('{columns}', String(column));
      cells.forEach((line, r) => line.forEach((control, c) => {
        control.dataset.selected = String(r + 2 <= row && c + 1 <= column);
        control.tabIndex = r + 2 === row && c + 1 === column ? 0 : -1;
        control.setAttribute('aria-selected', String(control.tabIndex === 0));
      }));
    };
    for (let row = 2; row <= 12; row++) {
      const line = node('div', undefined, 'jigsaw-table-grid-row');
      line.setAttribute('role', 'row');
      const controls: HTMLButtonElement[] = [];
      cells.push(controls);
      for (let column = 1; column <= 12; column++) {
        const label = this.label('tableSize').replace('{rows}', String(row)).replace('{columns}', String(column));
        const control = button(label, () => send('insert', row, column), true);
        control.setAttribute('role', 'gridcell');
        control.setAttribute('aria-label', label);
        control.textContent = '';
        control.addEventListener('pointerenter', () => updateSize(row, column));
        control.addEventListener('focus', () => updateSize(row, column));
        control.addEventListener('keydown', event => {
          const direction = getComputedStyle(grid).direction === 'rtl' ? -1 : 1;
          const nextRow = Math.max(2, Math.min(12, row + (event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0)));
          const nextColumn = Math.max(1, Math.min(12, column + (event.key === 'ArrowRight' ? direction : event.key === 'ArrowLeft' ? -direction : 0)));
          if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
          event.preventDefault();
          cells[nextRow - 2][nextColumn - 1].focus();
        });
        controls.push(control); line.append(control);
      }
      grid.append(line);
    }
    updateSize(3, 3);
    insert.panel.append(size, grid);
    for (const [label, groupActions] of [
      ['tableRowActions', ['addRowBefore', 'addRowAfter', 'deleteRow']],
      ['tableColumnActions', ['addColumnBefore', 'addColumnAfter', 'deleteColumn']],
    ] as const) {
      const group = node('section', undefined, 'jigsaw-context-group');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', this.label(label));
      for (const action of groupActions) {
        const control = button(this.label(action), () => send(action), true, action, true);
        control.dataset.tableAction = action;
        const help = menuActionHelp(control, false, () => positionMenu(menu));
        this.tableHelp.set(control, help);
        group.append(help.row);
      }
      actions.append(group);
    }
    menu.append(summary, actions);
    menu.addEventListener('toggle', () => { if (menu.open) positionMenu(menu); else insert.close(); });
    menu.addEventListener('keydown', event => {
      if (event.key === 'Escape' && menu.open) {
        event.preventDefault(); event.stopPropagation();
        menu.open = false; summary.focus();
      }
    });
    return menu;
  }

  setAttributesOpen(open: boolean): void {
    const control = this.toolbar.querySelector<HTMLButtonElement>('[data-action="attributes"]');
    if (control) {
      control.setAttribute('aria-expanded', String(open));
      if (open) control.disabled = false;
    }
  }

  setViewportState(active: boolean, unavailable: boolean): void {
    const control = this.toolbar.querySelector<HTMLButtonElement>('[data-action="viewport"]');
    if (!control) return;
    control.disabled = unavailable;
    const label = this.label(active ? 'exitFullscreen' : 'enterFullscreen');
    control.setAttribute('aria-label', label);
    control.setAttribute('aria-pressed', String(active));
    control.replaceChildren(createIcon(active ? 'viewportExit' : 'viewport'));
    control.title = unavailable ? this.label('fullscreenUnavailable') : label;
    if (unavailable) control.setAttribute('aria-description', this.label('fullscreenUnavailable'));
    else control.removeAttribute('aria-description');
  }

  update(editor: JigsawEditor, context: ComplexNode): void {
    this.editor = editor;
    this.context = context;
    this.toolbar.querySelectorAll<HTMLButtonElement>('[data-move-block]').forEach(control => {
      const direction = control.dataset.moveBlock as BlockMoveDirection;
      const available = editor.canMoveBlock(direction, context);
      control.disabled = !available;
      control.title = this.label(available ? direction === 'up' ? 'moveUp' : 'moveDown' : 'moveBlockUnavailable');
      if (available) control.removeAttribute('aria-description');
      else control.setAttribute('aria-description', this.label('moveBlockUnavailable'));
    });
    this.toolbar.querySelectorAll<HTMLButtonElement>('[data-section-action]').forEach(control => {
      const action = control.dataset.sectionAction as SectionAction;
      const failure = editor.sectionFailure(action, context);
      control.disabled = !!failure;
      control.title = failure ? this.label(sectionFailureKey[failure]) : this.label(action);
      if (failure) control.setAttribute('aria-description', this.label(sectionFailureKey[failure]));
      else control.removeAttribute('aria-description');
    });
    const table = this.toolbar.querySelector<HTMLDetailsElement>('[data-action="table"]');
    if (table?.open) {
      table.querySelectorAll<HTMLButtonElement>('[data-table-action]').forEach(control => {
        const action = control.dataset.tableAction as TableAction;
        const failure = editor.tableFailure(action, context);
        const reason = failure && failure !== 'context' ? this.label(tableFailureKey[failure]) : null;
        control.disabled = !!failure;
        control.title = reason ?? control.textContent ?? '';
        const name = this.label(action === 'insert' ? 'insertTable' : action);
        this.tableHelp.get(control)?.update(this.label('helpForName').replace('{name}', name), reason);
      });
    }
    const targets = context.getPath().reverse();
    const insert = this.toolbar.querySelector<HTMLDetailsElement>('[data-action="insert"]');
    const insertActions = insert?.querySelector<HTMLElement>('.jigsaw-menu-actions');
    if (insert?.open && insertActions) {
      const entries = targets.flatMap((target) => {
        const definitions = editor.document.schema.childElements(target.schema);
        return editor.getInsertableNames(target).map((name) => {
          const definition = definitions.find(child => child.name === name)!;
          return { target, name, namespaceURI: definition.namespaceURI,
            configured: editor.nodeConfig.hasNodeConfiguration(name, definition.namespaceURI) };
        });
      });
      const signature = JSON.stringify(entries.map(({ target, name, namespaceURI, configured }) =>
        [target.uuid, name, namespaceURI, configured]));
      if (insertActions.dataset.entries !== signature || targets.length !== this.insertionTargets.length ||
          targets.some((target, index) => !target.isSameInstance(this.insertionTargets[index]))) {
        const make = ({ target, name, namespaceURI }: typeof entries[number]) => {
          const label = editor.nodeConfig.getNodePrettyName(name, namespaceURI);
          const fullLabel = `${label} (${editor.nodeConfig.getNodePrettyName(target.name, target.namespaceURI)})`;
          const control = button(fullLabel, () => {
            insert.open = false;
            this.action({ type: 'insert', target, name });
          }, true, 'add', true);
          control.querySelector('span')!.textContent = label;
          return control;
        };
        const groupByTarget = (items: typeof entries) => targets.flatMap(target => {
          const matching = items.filter(entry => entry.target === target);
          if (!matching.length) return [];
          const group = node('section', undefined, 'jigsaw-context-group jigsaw-insert-group');
          const parentLabel = editor.nodeConfig.getNodePrettyName(target.name, target.namespaceURI);
          group.setAttribute('role', 'group');
          group.setAttribute('aria-label', parentLabel);
          const { content } = verticalGroup(group, parentLabel);
          content.classList.add('jigsaw-insert-options');
          content.append(...matching.map(make));
          return [group];
        });
        const common = groupByTarget(entries.filter(entry => entry.configured));
        const other = entries.filter(entry => !entry.configured);
        if (other.length) {
          const more = submenu(this.label('more'), false, 'more');
          more.panel.append(...groupByTarget(other));
          const group = node('section', undefined, 'jigsaw-context-group');
          group.append(more.container);
          insertActions.replaceChildren(...common, group);
        } else insertActions.replaceChildren(...common.length ? common : [node('p', this.label('noActionsAvailable'))]);
        insertActions.dataset.entries = signature;
        this.insertionTargets = targets;
      }
    }
    if (insert) insert.hidden = !targets.some(target => editor.document.schema.childElements(target.schema).length);
    const remove = this.toolbar.querySelector<HTMLDetailsElement>('[data-action="delete"]');
    const removeActions = remove?.querySelector<HTMLElement>('.jigsaw-menu-actions');
    if (remove && removeActions) {
      const entries = targets.filter((target) => editor.isInlineNode(target) || editor.canRemoveNode(target));
      const signature = JSON.stringify(entries.map((target) => target.uuid));
      if (removeActions.dataset.entries !== signature) {
        removeActions.replaceChildren(...entries.map((target) => {
          const inline = editor.isInlineNode(target);
          const label = inline ? `${this.label('remove')} ${editor.nodeConfig.getNodePrettyName(target.name)}`
            : editor.nodeConfig.getNodePrettyName(target.name);
          const control = button(label, () => {
            remove.open = false;
            this.action({ type: inline ? 'unwrap' : 'delete', target });
          }, true, 'delete', true);
          control.dataset.contextAction = inline ? 'remove' : 'delete';
          return control;
        }));
        removeActions.dataset.entries = signature;
      }
      remove.hidden = !entries.length;
      if (remove.hidden) remove.open = false;
    }
    this.toolbar.querySelectorAll<HTMLButtonElement>('[data-inline]').forEach((control) => {
      const role = control.dataset.inline as InlineRole;
      control.disabled = !editor.canApplyInline(role);
      control.setAttribute('aria-pressed', String(editor.isInlineActive(role)));
    });
    const link = this.toolbar.querySelector<HTMLButtonElement>('[data-action="link"]');
    if (link) {
      const active = !!editor.linkContext(context);
      link.disabled = !active && !editor.canInsertLink();
      link.setAttribute('aria-pressed', String(active));
      link.title = this.label(active ? 'editLink' : 'insertLink');
      link.setAttribute('aria-label', link.title);
    }
    const undo = this.toolbar.querySelector<HTMLButtonElement>('[data-action="undo"]');
    const redo = this.toolbar.querySelector<HTMLButtonElement>('[data-action="redo"]');
    if (undo) undo.disabled = !editor.canUndo;
    if (redo) redo.disabled = !editor.canRedo;
    const attributes = this.toolbar.querySelector<HTMLButtonElement>('[data-action="attributes"]');
    if (attributes) {
      attributes.disabled = attributes.getAttribute('aria-expanded') !== 'true' &&
        !attributePanelTargets(editor, context).length;
    }
    this.toolbar.querySelectorAll<HTMLButtonElement>('[data-list]').forEach((control) => {
      const role = control.dataset.list as 'bulletList' | 'orderedList';
      control.disabled = !editor.canConvertBlock(role, context);
      const active = editor.isListActive(role, context);
      control.setAttribute('aria-pressed', String(active));
      const reason = active && control.disabled ? this.label('listCannotConvert') : '';
      control.title = reason || this.roleLabel(role);
      if (reason) control.setAttribute('aria-description', reason);
      else control.removeAttribute('aria-description');
    });
    const blocks = this.toolbar.querySelector<HTMLElement>('[data-group="blocks"]');
    if (blocks) blocks.hidden = !Array.from(blocks.children).some((child) => child instanceof HTMLElement && !child.hidden);
  }

  private action(detail: ToolbarAction): void {
    this.dispatchEvent(new CustomEvent<ToolbarAction>('jigsaw-toolbar-action', { detail, bubbles: true, composed: true }));
  }

  private label(key: TranslationKey): string {
    return this.translator?.(key) ?? this.localization.text(key);
  }
  private roleLabel(role: string): string {
    const labels: Record<string, TranslationKey> = {
      bold: 'bold', italic: 'italic', underline: 'underline', strikethrough: 'strikethrough', code: 'inlineCode',
      superscript: 'superscript', subscript: 'subscript', paragraph: 'paragraph', blockquote: 'blockQuote',
      codeBlock: 'codeBlock', bulletList: 'bulletedList', orderedList: 'numberedList',
    };
    const heading = /^heading([1-6])$/.exec(role);
    if (heading) return `${this.label("heading")} ${heading[1]}`;
    const key = labels[role];
    return key ? this.label(key) : role;
  }
}

if (!customElements.get('jigsaw-editor-toolbar')) customElements.define('jigsaw-editor-toolbar', EditorToolbar);

declare global {
  interface HTMLElementTagNameMap { 'jigsaw-editor-toolbar': EditorToolbar }
}
