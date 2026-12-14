import { JigsawEditor } from '../jigsaw-editor';
import { ComplexNode } from '../document/elements/complex-node';
import { blockRoles, inlineRoles, BlockRole, InlineRole, TextEditorRole } from '../node-config/node-configuration';
import { SchemaAttributeUse } from '../schema/definition/schema-definition';
import { attributeFields } from '../document/attribute-edit';
import { button, createIcon, node, positionMenu } from './control-dom';
import logo from '../assets/front-crafter.svg';

type Locale = 'en' | 'nl';
export type ToolbarAction =
  | { type: 'settings' | 'help' | 'info' | 'about' | 'undo' | 'redo' | 'attributes' | 'find' | 'save' }
  | { type: 'inline'; role: InlineRole }
  | { type: 'insert'; target: ComplexNode; name: string }
  | { type: 'delete'; target: ComplexNode }
  | { type: 'block'; role: BlockRole | 'bulletList' | 'orderedList' };

export class EditorToolbar extends HTMLElement {
  private readonly toolbar = node('nav', undefined, 'jigsaw-toolbar');
  private locale: Locale = 'en';

  render(editor: JigsawEditor, locale: Locale): void {
    this.locale = locale;
    const mappedSchema = (role: TextEditorRole) => {
      const mapping = editor.nodeConfig.getMapping(role);
      return mapping && editor.document.schema.elements.find((element) =>
        element.name === mapping.name && element.namespaceURI === mapping.namespaceURI);
    };
    const canCreateMappedNode = (role: TextEditorRole) => {
      const schema = mappedSchema(role);
      return !!schema && !schema.attributes.some((attribute) => attribute.use === SchemaAttributeUse.Required);
    };
    this.toolbar.replaceChildren();
    this.toolbar.setAttribute('aria-label', this.label('Editor tools', 'Bewerkingshulpmiddelen'));
    this.toolbar.setAttribute('aria-keyshortcuts', 'Alt+F10');
    const menu = node('details', undefined, 'jigsaw-menu jigsaw-brand-menu');
    const summary = node('summary');
    summary.setAttribute('aria-label', this.label('Editor menu', 'Bewerkingsmenu'));
    summary.title = this.label('Editor menu', 'Bewerkingsmenu');
    const brand = node('img'); brand.src = logo; brand.alt = ''; brand.width = 28; brand.height = 28;
    summary.append(brand); menu.append(summary);
    const menuActions = node('div', undefined, 'jigsaw-menu-actions');
    for (const [en, nl, type] of [
      ['Settings', 'Instellingen', 'settings'], ['Editor help', 'Bewerkingshulp', 'help'],
      ['Document info', 'Documentinformatie', 'info'], ['About', 'Over', 'about'],
    ] as const) {
      menuActions.append(button(this.label(en, nl), () => { menu.open = false; this.action({ type }); }, false, type, true));
    }
    menu.append(menuActions);
    menu.addEventListener('toggle', () => { if (menu.open) positionMenu(menu); });
    this.toolbar.append(menu);
    const formatting = node('div', undefined, 'jigsaw-toolbar-group');
    for (const role of inlineRoles) {
      if (!mappedSchema(role)) continue;
      const control = button(this.roleLabel(role), () => this.action({ type: 'inline', role }), true, role);
      control.dataset.inline = role;
      formatting.append(control);
    }
    if (formatting.childElementCount) this.toolbar.append(formatting);
    const blocks = node('div', undefined, 'jigsaw-toolbar-group');
    blocks.dataset.group = 'blocks';
    const availableBlocks = blockRoles.filter(canCreateMappedNode);
    if (availableBlocks.length) {
      const select = node('select');
      select.dataset.action = 'block-style';
      select.setAttribute('aria-label', this.label('Block style', 'Blokstijl'));
      const placeholder = node('option', this.label('Block style', 'Blokstijl'));
      placeholder.value = '';
      select.append(placeholder);
      for (const role of availableBlocks) {
        const option = node('option', this.roleLabel(role));
        option.value = role; option.dataset.block = role; select.append(option);
      }
      select.addEventListener('change', () => {
        if (select.value) this.action({ type: 'block', role: select.value as BlockRole });
        select.value = '';
      });
      blocks.append(select);
    }
    for (const role of ['bulletList', 'orderedList'] as const) {
      if (!canCreateMappedNode(role) || !canCreateMappedNode('listItem')) continue;
      const control = button(this.roleLabel(role), () => this.action({ type: 'block', role }), true, role);
      control.dataset.list = role; blocks.append(control);
    }
    if (blocks.childElementCount) this.toolbar.append(blocks);
    const history = node('div', undefined, 'jigsaw-toolbar-group');
    const undo = button(this.label('Undo', 'Ongedaan maken'), () => this.action({ type: 'undo' }), false, 'undo');
    undo.dataset.action = 'undo';
    const redo = button(this.label('Redo', 'Opnieuw'), () => this.action({ type: 'redo' }), false, 'redo');
    redo.dataset.action = 'redo';
    history.append(undo, redo,
      button(this.label('Find and replace', 'Zoeken en vervangen'), () => this.action({ type: 'find' }), false, 'search'));
    this.toolbar.append(history);
    const tools = node('div', undefined, 'jigsaw-toolbar-group');
    tools.append(this.contextMenu('insert', this.label('Insert', 'Invoegen')),
      this.contextMenu('delete', this.label('Delete', 'Verwijder')));
    const attributes = button(this.label('Attributes', 'Attributen'), () => this.action({ type: 'attributes' }), true, 'attributes');
    attributes.dataset.action = 'attributes';
    attributes.setAttribute('aria-expanded', 'false');
    tools.append(attributes);
    this.toolbar.append(tools);
    const save = button(this.label('Save', 'Opslaan'), () => this.action({ type: 'save' }));
    save.className = 'jigsaw-save';
    save.setAttribute('aria-label', this.label('Save', 'Opslaan'));
    save.setAttribute('aria-keyshortcuts', 'Control+Enter Meta+Enter');
    this.toolbar.append(save);
    this.toolbar.querySelectorAll<HTMLDetailsElement>('details').forEach((current) => {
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
    menu.addEventListener('toggle', () => { if (menu.open) positionMenu(menu); });
    menu.addEventListener('keydown', (event) => {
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

  update(editor: JigsawEditor, context: ComplexNode): void {
    const targets = context.getPath().reverse();
    const insert = this.toolbar.querySelector<HTMLDetailsElement>('[data-action="insert"]');
    const insertActions = insert?.querySelector<HTMLElement>('.jigsaw-menu-actions');
    if (insert && insertActions) {
      const entries = targets.flatMap((target) =>
        editor.getInsertableNames(target).map((name) => ({ target, name })));
      const signature = JSON.stringify(entries.map(({ target, name }) => [target.uuid, name]));
      if (insertActions.dataset.entries !== signature) {
        insertActions.replaceChildren(...entries.map(({ target, name }) => {
          const label = `${editor.nodeConfig.getNodePrettyName(name)} (${editor.nodeConfig.getNodePrettyName(target.name)})`;
          return button(label, () => {
            insert.open = false;
            this.action({ type: 'insert', target, name });
          }, true, 'add', true);
        }));
        insertActions.dataset.entries = signature;
      }
      insert.hidden = !entries.length;
      if (insert.hidden) insert.open = false;
    }
    const remove = this.toolbar.querySelector<HTMLDetailsElement>('[data-action="delete"]');
    const removeActions = remove?.querySelector<HTMLElement>('.jigsaw-menu-actions');
    if (remove && removeActions) {
      const entries = targets.filter((target) => editor.canRemoveNode(target));
      const signature = JSON.stringify(entries.map((target) => target.uuid));
      if (removeActions.dataset.entries !== signature) {
        removeActions.replaceChildren(...entries.map((target) => {
          const label = editor.nodeConfig.getNodePrettyName(target.name);
          const control = button(label, () => {
            remove.open = false;
            this.action({ type: 'delete', target });
          }, true, 'delete', true);
          control.dataset.contextAction = 'delete';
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
    const undo = this.toolbar.querySelector<HTMLButtonElement>('[data-action="undo"]');
    const redo = this.toolbar.querySelector<HTMLButtonElement>('[data-action="redo"]');
    if (undo) undo.disabled = !editor.canUndo;
    if (redo) redo.disabled = !editor.canRedo;
    const attributes = this.toolbar.querySelector<HTMLButtonElement>('[data-action="attributes"]');
    if (attributes) {
      attributes.disabled = attributes.getAttribute('aria-expanded') !== 'true' &&
        !attributeFields(context).some((field) => field.editable || field.present) &&
        !editor.nodeConfig.getNodeValues(context.name, context.namespaceURI);
    }
    const options = this.toolbar.querySelectorAll<HTMLOptionElement>('[data-block]');
    options.forEach((option) => {
      option.disabled = !editor.canConvertBlock(option.value as BlockRole, context);
    });
    const select = this.toolbar.querySelector<HTMLSelectElement>('[data-action="block-style"]');
    if (select) select.hidden = !Array.from(options).some((option) => !option.disabled);
    this.toolbar.querySelectorAll<HTMLButtonElement>('[data-list]').forEach((control) => {
      control.disabled = !editor.canConvertBlock(control.dataset.list as 'bulletList' | 'orderedList', context);
    });
    const blocks = this.toolbar.querySelector<HTMLElement>('[data-group="blocks"]');
    if (blocks) blocks.hidden = !Array.from(blocks.children).some((child) => child instanceof HTMLElement && !child.hidden);
  }

  private action(detail: ToolbarAction): void {
    this.dispatchEvent(new CustomEvent<ToolbarAction>('jigsaw-toolbar-action', { detail, bubbles: true, composed: true }));
  }

  private label(english: string, dutch: string): string { return this.locale === 'nl' ? dutch : english; }
  private roleLabel(role: string): string {
    const labels: Record<string, [string, string]> = {
      bold: ['Bold', 'Vet'], italic: ['Italic', 'Cursief'], underline: ['Underline', 'Onderstrepen'],
      strikethrough: ['Strikethrough', 'Doorhalen'], code: ['Inline code', 'Inline code'],
      superscript: ['Superscript', 'Superscript'], subscript: ['Subscript', 'Subscript'],
      paragraph: ['Paragraph', 'Alinea'], blockquote: ['Block quote', 'Citaat'],
      codeBlock: ['Code block', 'Codeblok'], bulletList: ['Bulleted list', 'Opsomming'],
      orderedList: ['Numbered list', 'Genummerde lijst'],
    };
    const heading = /^heading([1-6])$/.exec(role);
    if (heading) return `${this.label('Heading', 'Kop')} ${heading[1]}`;
    const pair = labels[role];
    return pair ? this.label(pair[0], pair[1]) : role;
  }
}

if (!customElements.get('jigsaw-editor-toolbar')) customElements.define('jigsaw-editor-toolbar', EditorToolbar);

declare global {
  interface HTMLElementTagNameMap { 'jigsaw-editor-toolbar': EditorToolbar }
}
