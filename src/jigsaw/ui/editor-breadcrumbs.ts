import { BlockMoveDirection, JigsawEditor } from '../jigsaw-editor';
import { ComplexNode } from '../document/elements/complex-node';
import { button, helpToggle, menuActionHelp, node, positionMenu } from './control-dom';
import { attributePanelTargets } from './attribute-targets';
import { Localization, TranslationKey } from '../i18n';
import { TableAction } from '../document/table-edit';
import { tableFailureKey } from './editor-toolbar';

export type ContextAction =
  | { type: 'attributes' | 'delete' | 'unwrap' | 'link'; target: ComplexNode }
  | { type: 'table'; target: ComplexNode; action: TableAction }
  | { type: 'move'; target: ComplexNode; direction: BlockMoveDirection }
  | { type: 'insert'; target: ComplexNode; name: string };

export function appendContextActions(container: HTMLElement, editor: JigsawEditor, target: ComplexNode,
  locale: 'en' | 'nl', onAction: (action: ContextAction) => void, role?: string, onHelpToggle?: () => void,
  includeAttributes = true, translate?: (key: TranslationKey) => string,
  bind?: (element: HTMLElement, refresh: () => void) => void): void {
  const localization = new Localization(); localization.locale = locale;
  const label = translate ?? ((key: TranslationKey) => localization.text(key));
  const add = (text: () => string, action: ContextAction, disabled = false) => {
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
    container.append(control);
  };
  if (editor.isLinkNode(target)) {
    add(() => label("editLink"), { type: 'link', target });
  } else if (editor.isImageNode(target)) {
    add(() => label("editImage"), { type: 'attributes', target });
  } else if (includeAttributes && attributePanelTargets(editor, target).length) {
    add(() => label("attributes"), { type: 'attributes', target });
  }
  if (role && editor.moveBlockTarget(target) === target) {
    for (const direction of ['up', 'down'] as const) {
      add(() => label(direction === 'up' ? 'moveUp' : 'moveDown'),
        { type: 'move', target, direction }, !editor.canMoveBlock(direction, target));
    }
  }
  for (const name of editor.getInsertableNames(target)) {
    add(() => `${label("add")} ${editor.nodeConfig.getNodePrettyName(name)}`, { type: 'insert', target, name });
  }
  if (editor.isInlineNode(target)) {
    add(() => `${label("remove")} ${editor.nodeConfig.getNodePrettyName(target.name)}`, { type: 'unwrap', target });
  } else if (editor.canRemoveNode(target)) {
    add(() => `${label("delete")} ${editor.nodeConfig.getNodePrettyName(target.name)}`, { type: 'delete', target });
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
    container.append(toggle, content);
  }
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
      appendContextActions(actions, editor, item, locale, (detail) => {
        this.dispatchEvent(new CustomEvent<ContextAction>('jigsaw-context-action', { detail, bubbles: true, composed: true }));
        details.open = false;
      }, undefined, () => positionMenu(details), true, translate);
      const mapping = editor.nodeConfig.getTableMapping();
      if (mapping) {
        const is = (target: ComplexNode | null, role: { name: string; namespaceURI: string | null }) =>
          !!target && target.schema.name === role.name && target.namespaceURI === role.namespaceURI;
        const row = is(item, mapping.row) ? item : item.parentNode;
        const part = row?.parentNode ?? null;
        const inTable = is(row ?? null, mapping.row) &&
          (is(part, mapping.header) || is(part, mapping.body)) && is(part?.parentNode ?? null, mapping.table);
        const tableActions = inTable && item === row ? ['addRowBefore', 'addRowAfter', 'deleteRow'] as const
          : inTable && (is(item, mapping.cell) || is(item, mapping.headerCell))
            ? ['addColumnBefore', 'addColumnAfter', 'deleteColumn'] as const : [];
        for (const action of tableActions) {
          const failure = editor.tableFailure(action, item);
          const control = button(label(action), () => {
            this.dispatchEvent(new CustomEvent<ContextAction>('jigsaw-context-action', {
              detail: { type: 'table', target: item, action }, bubbles: true, composed: true,
            }));
            details.open = false;
          }, true);
          control.disabled = !!failure;
          const help = menuActionHelp(control, false, () => positionMenu(details));
          if (failure) {
            control.title = label(tableFailureKey[failure]);
          }
          help.update(label('helpForName').replace('{name}', label(action)),
            failure ? label(tableFailureKey[failure]) : null);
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
          actions.style.width = '';
          actions.style.width = `${actions.getBoundingClientRect().width}px`;
          positionMenu(details);
        } else actions.style.width = '';
      });
      this.path.append(details);
    });
    if (context.schema.isComplexType && !context.mixed && !context.elementChildNodes.length &&
        !context.acceptsChildren(context.childNodes)) {
      for (const name of editor.getInsertableNames(context)) {
        const add = button(`${label("add")} ${editor.nodeConfig.getNodePrettyName(name)}`, () => {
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
