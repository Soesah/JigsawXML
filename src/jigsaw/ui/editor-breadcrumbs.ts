import { BlockMoveDirection, JigsawEditor } from '../jigsaw-editor';
import { ComplexNode } from '../document/elements/complex-node';
import { button, helpToggle, menuActionHelp, node, positionMenu, submenu } from './control-dom';
import { attributePanelTargets } from './attribute-targets';
import { Localization, TranslationKey } from '../i18n';
import { TableAction } from '../document/table-edit';
import { inlineRoles } from '../node-config/node-configuration';
import { hasInlineToolbarControl, tableFailureKey } from './editor-toolbar';

export type ContextAction =
  | { type: 'attributes' | 'delete' | 'unwrap' | 'link'; target: ComplexNode }
  | { type: 'table'; target: ComplexNode; action: TableAction }
  | { type: 'move'; target: ComplexNode; direction: BlockMoveDirection }
  | { type: 'insert'; target: ComplexNode; name: string };

export function appendContextActions(container: HTMLElement, editor: JigsawEditor, target: ComplexNode,
  locale: 'en' | 'nl', onAction: (action: ContextAction) => void, role?: string, onHelpToggle?: () => void,
  includeAttributes = true, translate?: (key: TranslationKey) => string,
  bind?: (element: HTMLElement, refresh: () => void) => void, deferInsertions = false): () => void {
  const localization = new Localization(); localization.locale = locale;
  const label = translate ?? ((key: TranslationKey) => localization.text(key));
  const attributes = role ? container : node('section', undefined, 'jigsaw-context-group');
  const insertions = role ? container : node('section', undefined, 'jigsaw-context-group');
  const removal = role ? container : node('section', undefined, 'jigsaw-context-group');
  const helpGroup = role ? container : node('section', undefined, 'jigsaw-context-group');
  const add = (text: () => string, action: ContextAction, disabled = false, destination = container) => {
    const icon = action.type === 'insert' ? 'add' : action.type === 'unwrap' ? 'delete' :
      action.type === 'move' ? action.direction === 'up' ? 'moveUp' : 'moveDown' : action.type;
    const control = button(text(), () => onAction(action), true, icon, true);
    control.disabled = disabled;
    if (disabled) control.setAttribute('aria-description', label('moveBlockUnavailable'));
    bind?.(control, () => {
      control.title = text();
      control.setAttribute('aria-label', control.title);
      control.querySelector('span')!.textContent = control.title;
      if (disabled) control.setAttribute('aria-description', label('moveBlockUnavailable'));
    });
    control.dataset.contextAction = action.type;
    if (role) control.setAttribute('role', role);
    destination.append(control);
  };
  if (includeAttributes && !editor.isLinkNode(target) && !editor.isImageNode(target) &&
      attributePanelTargets(editor, target).length) {
    add(() => label("attributes"), { type: 'attributes', target }, false, attributes);
  }
  if (editor.isLinkNode(target) && (role || !hasInlineToolbarControl(editor, target.schema.name, target.namespaceURI))) {
    add(() => label("editLink"), { type: 'link', target }, false, attributes);
  } else if (editor.isImageNode(target)) {
    add(() => label("editImage"), { type: 'attributes', target }, false, attributes);
  }
  const populateInsertions = () => {
    if (deferInsertions) insertions.replaceChildren();
    const definitions = editor.document.schema.childElements(target.schema);
    const insertable = editor.getInsertableNames(target).map(name => {
      const definition = definitions.find(child => child.name === name)!;
      return { name, namespaceURI: definition.namespaceURI,
        configured: editor.nodeConfig.hasNodeConfiguration(name, definition.namespaceURI) };
    });
    let more: ReturnType<typeof submenu> | undefined;
    for (const { name, namespaceURI, configured } of insertable) {
      if (role && !configured) continue;
      if (!role && hasInlineToolbarControl(editor, name, namespaceURI)) continue;
      if (role && inlineRoles.some(inlineRole => {
        const mapping = editor.nodeConfig.getMapping(inlineRole);
        return mapping?.name === name && mapping.namespaceURI === namespaceURI;
      })) continue;
      if (!role && !configured && !more) {
        more = submenu(label('more'), false, 'more');
        bind?.(more.trigger, () => {
          more!.trigger.querySelector('span')!.textContent = label('more');
          more!.trigger.title = label('more');
          more!.trigger.setAttribute('aria-label', label('more'));
          more!.panel.setAttribute('aria-label', label('more'));
        });
      }
      add(() => editor.nodeConfig.getNodePrettyName(name, namespaceURI),
        { type: 'insert', target, name }, false, !role && !configured ? more!.panel : insertions);
    }
    if (more) insertions.append(more.container);
    if (deferInsertions) insertions.hidden = !insertions.childElementCount;
  };
  if (!deferInsertions) populateInsertions();
  if (editor.isInlineNode(target)) {
    if (!role && !hasInlineToolbarControl(editor, target.schema.name, target.namespaceURI)) {
      add(() => `${label("remove")} ${editor.nodeConfig.getNodePrettyName(target.name, target.namespaceURI)}`, { type: 'unwrap', target }, false, removal);
    }
  } else if (editor.canRemoveNode(target)) {
    add(() => `${label("delete")} ${editor.nodeConfig.getNodePrettyName(target.name)}`, { type: 'delete', target }, false, removal);
  }
  const help = editor.nodeConfig.getContextNodeHelp(target.name, target.namespaceURI);
  if (help) {
    const { toggle, content } = helpToggle(label("help"), help, true, onHelpToggle);
    bind?.(toggle, () => {
      toggle.title = label("help");
      toggle.setAttribute('aria-label', toggle.title);
      toggle.querySelector('span')!.textContent = toggle.title;
    });
    if (!role) toggle.removeAttribute('role');
    helpGroup.append(toggle, content);
  }
  if (!role) for (const group of [attributes, insertions, removal, helpGroup]) {
    if (group.childElementCount || (deferInsertions && group === insertions &&
        editor.document.schema.childElements(target.schema).length)) container.append(group);
  }
  return populateInsertions;
}

export class EditorBreadcrumbs extends HTMLElement {
  private readonly nav = node('nav', undefined, 'jigsaw-breadcrumbs');
  private readonly path = node('div', undefined, 'jigsaw-breadcrumb-path');
  private readonly wordCount = node('span', undefined, 'jigsaw-word-count');
  private readonly internalPointers = new WeakSet<Event>();
  private readonly outsidePointer = (event: PointerEvent) => {
    if (!this.internalPointers.has(event)) this.closeMenus();
  };

  constructor() {
    super();
    this.wordCount.hidden = true;
    this.wordCount.setAttribute('role', 'status');
    this.wordCount.setAttribute('aria-live', 'polite');
    this.wordCount.setAttribute('aria-atomic', 'true');
    this.nav.append(this.path, this.wordCount);
    this.addEventListener('pointerdown', (event) => {
      this.internalPointers.add(event);
      const menu = event.composedPath().find((item): item is HTMLDetailsElement =>
        item instanceof HTMLDetailsElement && this.nav.contains(item));
      this.closeMenus(menu);
    });
    this.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      const open = this.nav.querySelector<HTMLDetailsElement>('details[open]');
      if (!open) return;
      event.preventDefault();
      event.stopPropagation();
      this.closeMenus();
      open.querySelector<HTMLElement>('summary')?.focus();
    });
    this.addEventListener('focusout', (event) => {
      if (!(event.relatedTarget instanceof Node) || !this.contains(event.relatedTarget)) this.closeMenus();
    });
  }

  connectedCallback(): void { document.addEventListener('pointerdown', this.outsidePointer); }
  disconnectedCallback(): void { document.removeEventListener('pointerdown', this.outsidePointer); }

  private closeMenus(except?: HTMLDetailsElement): void {
    this.nav.querySelectorAll<HTMLDetailsElement>('details[open]').forEach((menu) => {
      if (menu !== except) menu.open = false;
    });
  }

  setWordCount(text: string): void {
    if (this.wordCount.textContent !== text) this.wordCount.textContent = text;
    this.wordCount.hidden = !text;
  }

  render(editor: JigsawEditor, context: ComplexNode, locale: 'en' | 'nl',
    translate?: (key: TranslationKey) => string): void {
    const localization = new Localization(); localization.locale = locale;
    const label = translate ?? ((key: TranslationKey) => localization.text(key));
    this.nav.setAttribute('aria-label', label("documentContext"));
    this.path.replaceChildren();
    context.getPath().forEach((item, index, path) => {
      if (index) this.path.append(node('span', ' / '));
      const details = node('details', undefined, 'jigsaw-menu');
      const summary = node('summary', editor.nodeConfig.getNodePrettyName(item.name, item.namespaceURI));
      if (index === path.length - 1) summary.setAttribute('aria-current', 'location');
      const actions = node('div', undefined, 'jigsaw-menu-actions');
      const emptyStatus = node('p', label('noActionsAvailable'));
      const populateInsertions = appendContextActions(actions, editor, item, locale, (detail) => {
        this.dispatchEvent(new CustomEvent<ContextAction>('jigsaw-context-action', { detail, bubbles: true, composed: true }));
        details.open = false;
      }, undefined, () => positionMenu(details), true, translate, undefined, true);
      const refreshTableActions: (() => void)[] = [];
      const mapping = editor.nodeConfig.getTableMapping();
      if (mapping) {
        const is = (target: ComplexNode | null, role: { name: string; namespaceURI: string | null }) =>
          !!target && target.schema.name === role.name && target.namespaceURI === role.namespaceURI;
        const row = is(item, mapping.row) ? item : item.parentNode;
        const part = row?.parentNode ?? null;
        const inTable = is(row ?? null, mapping.row) &&
          (is(part, mapping.header) || is(part, mapping.body)) &&
          is(part?.parentNode ?? null, mapping.grid ?? mapping.table);
        const tableActions = inTable && item === row ? ['addRowBefore', 'addRowAfter', 'deleteRow'] as const
          : inTable && (is(item, mapping.cell) || is(item, mapping.headerCell))
            ? ['addColumnBefore', 'addColumnAfter', 'deleteColumn'] as const : [];
        for (const action of tableActions) {
          const control = button(label(action), () => {
            this.dispatchEvent(new CustomEvent<ContextAction>('jigsaw-context-action', {
              detail: { type: 'table', target: item, action }, bubbles: true, composed: true,
            }));
            details.open = false;
          }, true);
          const help = menuActionHelp(control, false, () => positionMenu(details));
          refreshTableActions.push(() => {
            const failure = editor.tableFailure(action, item);
            control.disabled = !!failure;
            control.title = label(failure ? tableFailureKey[failure] : action);
            help.update(label('helpForName').replace('{name}', label(action)),
              failure ? label(tableFailureKey[failure]) : null);
          });
          actions.append(help.row);
        }
      }
      if (!actions.childElementCount) {
        const label = node('span', editor.nodeConfig.getNodePrettyName(item.name, item.namespaceURI), 'jigsaw-breadcrumb-label');
        if (index === path.length - 1) label.setAttribute('aria-current', 'location');
        this.path.append(label);
        return;
      }
      details.append(summary, actions);
      summary.addEventListener('click', () => { if (!details.open) this.closeMenus(details); });
      details.addEventListener('toggle', () => {
        if (details.open) {
          this.closeMenus(details);
          populateInsertions();
          refreshTableActions.forEach(refresh => refresh());
          emptyStatus.remove();
          if (!actions.querySelector('button')) actions.append(emptyStatus);
          actions.style.width = '';
          actions.style.width = `${actions.getBoundingClientRect().width}px`;
          positionMenu(details);
        } else {
          actions.style.width = '';
          actions.querySelectorAll<HTMLElement>('.jigsaw-submenu-panel').forEach(panel => { panel.hidden = true; });
          actions.querySelectorAll<HTMLElement>('.jigsaw-submenu-trigger').forEach(trigger => trigger.setAttribute('aria-expanded', 'false'));
        }
      });
      this.path.append(details);
    });
    if (context.schema.isComplexType && !context.mixed && !context.elementChildNodes.length &&
        !context.acceptsChildren(context.childNodes)) {
      for (const name of editor.getInsertableNames(context)) {
        const add = button(editor.nodeConfig.getNodePrettyName(name), () => {
          this.dispatchEvent(new CustomEvent<ContextAction>('jigsaw-context-action', {
            detail: { type: 'insert', target: context, name }, bubbles: true, composed: true,
          }));
        }, true, 'add', true);
        this.path.append(add);
      }
    }
    if (!this.contains(this.nav)) this.append(this.nav);
  }
}

if (!customElements.get('jigsaw-editor-breadcrumbs')) customElements.define('jigsaw-editor-breadcrumbs', EditorBreadcrumbs);

declare global {
  interface HTMLElementTagNameMap { 'jigsaw-editor-breadcrumbs': EditorBreadcrumbs }
}
