import { JigsawEditor } from '../jigsaw-editor';
import { ComplexNode } from '../document/elements/complex-node';
import { attributeFields } from '../document/attribute-edit';
import { button, node, positionMenu } from './control-dom';

export type ContextAction =
  | { type: 'attributes' | 'delete'; target: ComplexNode }
  | { type: 'insert'; target: ComplexNode; name: string };

export function appendContextActions(container: HTMLElement, editor: JigsawEditor, target: ComplexNode,
  locale: 'en' | 'nl', onAction: (action: ContextAction) => void, role?: string): void {
  const label = (english: string, dutch: string) => locale === 'nl' ? dutch : english;
  const add = (text: string, action: ContextAction) => {
    const icon = action.type === 'insert' ? 'add' : action.type;
    const control = button(text, () => onAction(action), true, icon, true);
    if (role) control.setAttribute('role', role);
    container.append(control);
  };
  if (attributeFields(target).some((field) => field.editable || field.present)) {
    add(label('Attributes', 'Attributen'), { type: 'attributes', target });
  }
  for (const name of editor.getInsertableNames(target)) {
    add(`${label('Add:', 'Voeg toe:')} ${editor.nodeConfig.getNodePrettyName(name)}`, { type: 'insert', target, name });
  }
  if (target.canBeRemoved()) {
    add(`${label('Delete', 'Verwijder')} ${editor.nodeConfig.getNodePrettyName(target.name)}`, { type: 'delete', target });
  }
}

export class EditorBreadcrumbs extends HTMLElement {
  private readonly nav = node('nav', undefined, 'jigsaw-breadcrumbs');

  render(editor: JigsawEditor, context: ComplexNode, locale: 'en' | 'nl'): void {
    this.nav.setAttribute('aria-label', 'Document context');
    this.nav.replaceChildren();
    context.getPath().forEach((item, index, path) => {
      if (index) this.nav.append(node('span', ' / '));
      const details = node('details', undefined, 'jigsaw-menu');
      const summary = node('summary', editor.nodeConfig.getNodePrettyName(item.name));
      if (index === path.length - 1) summary.setAttribute('aria-current', 'location');
      const actions = node('div', undefined, 'jigsaw-menu-actions');
      appendContextActions(actions, editor, item, locale, (detail) => {
        this.dispatchEvent(new CustomEvent<ContextAction>('jigsaw-context-action', { detail, bubbles: true, composed: true }));
        details.open = false;
      });
      if (!actions.childElementCount) {
        const label = node('span', editor.nodeConfig.getNodePrettyName(item.name), 'jigsaw-breadcrumb-label');
        if (index === path.length - 1) label.setAttribute('aria-current', 'location');
        this.nav.append(label);
        return;
      }
      details.append(summary, actions);
      details.addEventListener('toggle', () => { if (details.open) positionMenu(details); });
      this.nav.append(details);
    });
    if (context.schema.isComplexType && !context.mixed && !context.elementChildNodes.length &&
        !context.acceptsChildren(context.childNodes)) {
      for (const name of editor.getInsertableNames(context)) {
        const label = locale === 'nl' ? 'Voeg toe:' : 'Add:';
        const add = button(`${label} ${editor.nodeConfig.getNodePrettyName(name)}`, () => {
          this.dispatchEvent(new CustomEvent<ContextAction>('jigsaw-context-action', {
            detail: { type: 'insert', target: context, name }, bubbles: true, composed: true,
          }));
        }, true, 'add', true);
        this.nav.append(add);
      }
    }
    if (!this.contains(this.nav)) this.append(this.nav);
  }
}

if (!customElements.get('jigsaw-editor-breadcrumbs')) customElements.define('jigsaw-editor-breadcrumbs', EditorBreadcrumbs);

declare global {
  interface HTMLElementTagNameMap { 'jigsaw-editor-breadcrumbs': EditorBreadcrumbs }
}
