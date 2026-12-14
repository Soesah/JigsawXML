import { JigsawEditor, EditorSelection } from '../jigsaw';
import { ComplexNode } from '../document/elements/complex-node';
import { AttributeField, attributeFields, attributeSignature } from '../document/attribute-edit';
import { blockRoles, inlineRoles, BlockRole, InlineRole } from '../node-config/node-configuration';
import { countDocumentWords } from '../util/word-count';
import { version } from '../../../package.json';
import { isText } from '../document/elements/complex-node-base';
import logo from '../assets/front-crafter.svg';

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

export class EditorControls {
  readonly element = node('div', undefined, 'jigsaw-controls');
  readonly breadcrumbs = node('nav', undefined, 'jigsaw-breadcrumbs');
  readonly dialogs = node('div', undefined, 'jigsaw-dialogs');
  private readonly toolbar = node('nav', undefined, 'jigsaw-toolbar');
  private readonly status = node('div', undefined, 'jigsaw-status');
  private readonly error = node('div', undefined, 'jigsaw-edit-error');
  private content: HTMLElement | null = null;
  private context: ComplexNode | null = null;
  private locale: 'en' | 'nl' = 'en';
  private theme: 'system' | 'light' | 'dark' = 'system';
  private spellcheck = true;
  private showWords = false;
  private saveStatus: 'saving' | 'saved' | 'error' | null = null;
  private projectUrl = '';
  private colorPreference: MediaQueryList | null = null;
  private colorListener = () => this.applyTheme();
  private savedRange: Range | null = null;
  private savedSelection: EditorSelection | null = null;
  private popup: HTMLElement | null = null;
  private inputHandler = () => { queueMicrotask(() => this.update()); };
  private mouseHandler = (event: MouseEvent) => {
    if (event.button === 2 && event.target instanceof Element &&
        event.target.closest('[data-editor-node-id]')) event.preventDefault();
  };
  private contextHandler = (event: MouseEvent) => this.openContextMenu(event);
  private keyHandler = (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.isComposing && event.key === 'Enter' &&
        !this.dialogs.querySelector('dialog[open]')) {
      event.preventDefault();
      event.stopPropagation();
      this.editor.save();
    } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      const target = document.getSelection()?.anchorNode;
      const element = target instanceof Element ? target : target?.parentElement;
      if (!element || !this.content?.contains(element)) return;
      const bounds = element.getBoundingClientRect();
      if (this.showContextMenu(element, bounds.left, bounds.bottom)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
  };
  private outsideHandler = (event: PointerEvent) => {
    if (this.popup && !this.popup.contains(event.target as Node)) this.closePopup();
  };
  private resizeHandler = () => {
    this.element.querySelectorAll<HTMLDetailsElement>('.jigsaw-menu[open]').forEach((menu) => this.positionMenu(menu));
    this.breadcrumbs.querySelectorAll<HTMLDetailsElement>('.jigsaw-menu[open]').forEach((menu) => this.positionMenu(menu));
  };

  constructor(private readonly editor: JigsawEditor) {
    this.toolbar.setAttribute('aria-label', 'Editor tools');
    this.breadcrumbs.setAttribute('aria-label', 'Document context');
    this.error.setAttribute('role', 'alert');
    this.status.setAttribute('role', 'status');
    this.element.append(this.toolbar, this.status, this.error);
    this.build();
  }

  connect(content: HTMLElement): void {
    this.content = content;
    content.spellcheck = this.spellcheck;
    content.addEventListener('contextmenu', this.contextHandler);
    content.addEventListener('mousedown', this.mouseHandler, true);
    content.addEventListener('input', this.inputHandler, true);
    content.parentElement?.addEventListener('keydown', this.keyHandler, true);
    document.addEventListener('pointerdown', this.outsideHandler);
    window.addEventListener('resize', this.resizeHandler);
    this.colorPreference = window.matchMedia?.('(prefers-color-scheme: dark)') ?? null;
    this.colorPreference?.addEventListener('change', this.colorListener);
    this.applyTheme();
  }

  dispose(): void {
    this.content?.removeEventListener('contextmenu', this.contextHandler);
    this.content?.removeEventListener('mousedown', this.mouseHandler, true);
    this.content?.removeEventListener('input', this.inputHandler, true);
    this.content?.parentElement?.removeEventListener('keydown', this.keyHandler, true);
    document.removeEventListener('pointerdown', this.outsideHandler);
    window.removeEventListener('resize', this.resizeHandler);
    this.colorPreference?.removeEventListener('change', this.colorListener);
    this.closePopup();
  }

  setContext(context: ComplexNode): void {
    this.context = context;
    this.update();
  }

  showError(message: string): void { this.error.textContent = message; }
  setSaveStatus(status: 'saving' | 'saved' | 'error' | null): void { this.saveStatus = status; this.updateStatus(); }
  setProjectUrl(url: string): void { this.projectUrl = url; }

  update(): void {
    const context = this.context ?? this.editor.document.root;
    this.toolbar.querySelectorAll<HTMLButtonElement>('[data-inline]').forEach((button) => {
      const role = button.dataset.inline as InlineRole;
      button.disabled = !this.editor.canApplyInline(role);
      button.setAttribute('aria-pressed', String(this.editor.isInlineActive(role)));
    });
    const undo = this.toolbar.querySelector<HTMLButtonElement>('[data-action="undo"]');
    const redo = this.toolbar.querySelector<HTMLButtonElement>('[data-action="redo"]');
    if (undo) undo.disabled = !this.editor.canUndo;
    if (redo) redo.disabled = !this.editor.canRedo;
    this.toolbar.querySelectorAll<HTMLOptionElement>('[data-block]').forEach((option) => {
      option.disabled = !this.editor.canConvertBlock(option.value as BlockRole | 'bulletList' | 'orderedList', context);
    });
    this.toolbar.querySelectorAll<HTMLButtonElement>('[data-list]').forEach((button) => {
      button.disabled = !this.editor.canConvertBlock(button.dataset.list as 'bulletList' | 'orderedList', context);
    });
    if (!this.breadcrumbs.contains(document.activeElement)) this.buildBreadcrumbs(context);
    this.updateStatus();
  }

  private updateStatus(): void {
    const parts: string[] = [];
    if (this.showWords) {
      const count = countDocumentWords(this.editor.document.root, this.locale);
      parts.push(`${this.label('Words', 'Woorden')}: ${count.words.toLocaleString(this.locale)}${count.approximate ? ' ≈' : ''}`);
    }
    if (this.saveStatus) {
      const labels = {
        saving: this.label('Saving', 'Bezig met opslaan'),
        saved: this.label('Saved', 'Opgeslagen'),
        error: this.label('Save failed', 'Opslaan mislukt'),
      };
      parts.push(labels[this.saveStatus]);
    }
    this.status.textContent = parts.join(' · ');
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

  private button(label: string, action: () => void, preserveSelection = false, icon?: string): HTMLButtonElement {
    const button = node('button', label);
    button.type = 'button';
    button.title = label;
    if (icon) {
      button.setAttribute('aria-label', label);
      button.replaceChildren(this.icon(icon));
      if (icon === 'save') button.append(document.createTextNode(` ${label}`));
    }
    if (preserveSelection) button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', action);
    return button;
  }

  private icon(name: string): SVGSVGElement {
    const paths: Record<string, string> = {
      save: 'M5 3h12l3 3v15H4V3zm3 0v6h8V3M8 21v-7h8v7',
      undo: 'M9 8 5 12l4 4M5 12h8c4 0 6 2 6 5',
      redo: 'm15 8 4 4-4 4m4-4h-8c-4 0-6 2-6 5',
      attributes: 'M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4',
      search: 'M16 16l4 4M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z',
      bold: 'M7 4h6a4 4 0 0 1 0 8H7zm0 8h7a4 4 0 0 1 0 8H7z',
      italic: 'M10 4h8M6 20h8M14 4l-4 16',
      underline: 'M7 4v7a5 5 0 0 0 10 0V4M5 20h14',
      strikethrough: 'M5 12h14M16 7c-.8-2-2.4-3-4.5-3-2.5 0-4 1.3-4 3.2 0 1.3.8 2.2 2.4 2.8M8 17c.7 2 2.4 3 4.7 3 2.3 0 3.8-1.2 3.8-3 0-1.2-.8-2-2.3-2.6',
      code: 'm8 7-5 5 5 5m8-10 5 5-5 5m-2-12-4 14',
      superscript: 'm4 10 8 10M12 10 4 20m11-14c0-2 4-2 4 0 0 1-1 2-4 5h4',
      subscript: 'm4 4 8 10M12 4 4 14m3 4c0-2 4-2 4 0 0 1-1 2-4 5h4',
      bulletList: 'M9 6h11M9 12h11M9 18h11M4 6h.1M4 12h.1M4 18h.1',
      orderedList: 'M10 6h10M10 12h10M10 18h10M3 5l1-1v4m-1 0h2M3 11c0-1 2-1 2 0s-2 2-2 3h2m-2 2h2l-1 1c2 0 2 2-1 2',
    };
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    return svg;
  }

  private build(): void {
    this.toolbar.replaceChildren();
    this.toolbar.setAttribute('aria-label', this.label('Editor tools', 'Bewerkingshulpmiddelen'));
    const menu = node('details', undefined, 'jigsaw-menu jigsaw-brand-menu');
    const summary = node('summary');
    summary.setAttribute('aria-label', this.label('Editor menu', 'Bewerkingsmenu'));
    summary.title = this.label('Editor menu', 'Bewerkingsmenu');
    const brand = node('img'); brand.src = logo; brand.alt = ''; brand.width = 28; brand.height = 28;
    summary.append(brand); menu.append(summary);
    const menuActions = node('div', undefined, 'jigsaw-menu-actions');
    menuActions.append(
      this.button(this.label('Settings', 'Instellingen'), () => { menu.open = false; this.openSettings(); }),
      this.button(this.label('Editor help', 'Bewerkingshulp'), () => { menu.open = false; this.openHelp(); }),
      this.button(this.label('Document information', 'Documentinformatie'), () => { menu.open = false; this.openInfo(); }),
      this.button(this.label('About', 'Over'), () => { menu.open = false; this.openAbout(); }),
    );
    menu.append(menuActions);
    menu.addEventListener('toggle', () => { if (menu.open) this.positionMenu(menu); });
    this.toolbar.append(menu);
    const formatting = node('div', undefined, 'jigsaw-toolbar-group');
    for (const role of inlineRoles) {
      if (!this.editor.nodeConfig.getMapping(role)) continue;
      const button = this.button(this.roleLabel(role), () => this.editor.applyInline(role), true, role);
      button.dataset.inline = role;
      formatting.append(button);
    }
    if (formatting.childElementCount) this.toolbar.append(formatting);
    const blocks = node('div', undefined, 'jigsaw-toolbar-group');
    const availableBlocks = blockRoles.filter((role) => this.editor.nodeConfig.getMapping(role));
    if (availableBlocks.length) {
      const select = node('select');
      select.setAttribute('aria-label', this.label('Block style', 'Blokstijl'));
      const placeholder = node('option', this.label('Block style', 'Blokstijl'));
      placeholder.value = '';
      select.append(placeholder);
      for (const role of availableBlocks) {
        const option = node('option', this.roleLabel(role));
        option.value = role;
        option.dataset.block = role;
        select.append(option);
      }
      select.addEventListener('change', () => {
        if (select.value) this.editor.convertBlock(select.value as BlockRole, this.context ?? this.editor.document.root);
        select.value = '';
      });
      blocks.append(select);
    }
    for (const role of ['bulletList', 'orderedList'] as const) {
      if (!this.editor.nodeConfig.getMapping(role) || !this.editor.nodeConfig.getMapping('listItem')) continue;
      const button = this.button(this.roleLabel(role), () => this.editor.convertBlock(role, this.context ?? this.editor.document.root), true, role);
      button.dataset.list = role;
      blocks.append(button);
    }
    if (blocks.childElementCount) this.toolbar.append(blocks);
    const history = node('div', undefined, 'jigsaw-toolbar-group');
    const undo = this.button(this.label('Undo', 'Ongedaan maken'), () => this.editor.undo(), false, 'undo');
    undo.dataset.action = 'undo';
    const redo = this.button(this.label('Redo', 'Opnieuw'), () => this.editor.redo(), false, 'redo');
    redo.dataset.action = 'redo';
    history.append(undo, redo); this.toolbar.append(history);
    const tools = node('div', undefined, 'jigsaw-toolbar-group');
    tools.append(
      this.button(this.label('Attributes', 'Attributen'), () => this.openAttributes(this.context ?? this.editor.document.root), true, 'attributes'),
      this.button(this.label('Find and replace', 'Zoeken en vervangen'), () => this.openFind(), false, 'search'));
    this.toolbar.append(tools);
    const save = this.button(this.label('Save', 'Opslaan'), () => this.editor.save(), false, 'save');
    save.className = 'jigsaw-save';
    this.toolbar.append(save);
    this.update();
  }

  private buildBreadcrumbs(context: ComplexNode): void {
    this.breadcrumbs.replaceChildren();
    context.getPath().forEach((item, index, path) => {
      if (index) this.breadcrumbs.append(node('span', ' / '));
      const details = node('details', undefined, 'jigsaw-menu');
      const summary = node('summary', this.editor.nodeConfig.getNodePrettyName(item.name));
      if (index === path.length - 1) summary.setAttribute('aria-current', 'location');
      const actions = node('div', undefined, 'jigsaw-menu-actions');
      this.contextActions(actions, item, () => { details.open = false; });
      details.append(summary, actions);
      details.addEventListener('toggle', () => { if (details.open) this.positionMenu(details); });
      this.breadcrumbs.append(details);
    });
  }

  private positionMenu(menu: HTMLDetailsElement): void {
    const actions = menu.querySelector<HTMLElement>('.jigsaw-menu-actions');
    if (!actions) return;
    actions.style.insetInlineStart = '0px';
    const bounds = actions.getBoundingClientRect();
    const offset = Math.min(0, window.innerWidth - 8 - bounds.right);
    const adjusted = Math.max(offset, 8 - bounds.left);
    actions.style.insetInlineStart = `${getComputedStyle(menu).direction === 'rtl' ? -adjusted : adjusted}px`;
  }

  private contextActions(container: HTMLElement, target: ComplexNode, done: () => void, role?: string): void {
    const add = (label: string, action: () => void) => {
      const button = this.button(label, () => {
        if (role) this.restoreSelection();
        action();
        done();
      }, true);
      if (role) button.setAttribute('role', role);
      container.append(button);
    };
    add(this.label('Attributes', 'Attributen'), () => this.openAttributes(target));
    for (const name of this.editor.getInsertableNames(target)) {
      add(`${this.label('Add:', 'Voeg toe:')} ${this.editor.nodeConfig.getNodePrettyName(name)}`, () => {
        if (!this.editor.insertChild(target, name)) this.editor.emit('editError', 'Insertion is no longer allowed in this context.');
      });
    }
    if (target.canBeRemoved()) {
      add(`${this.label('Delete', 'Verwijder')} ${this.editor.nodeConfig.getNodePrettyName(target.name)}`, () => {
        if (!this.editor.removeNode(target)) this.editor.emit('editError', 'Deletion is no longer allowed in this context.');
      });
    }
  }

  private openContextMenu(event: MouseEvent): void {
    if (event.target instanceof Element && this.showContextMenu(event.target, event.clientX, event.clientY)) event.preventDefault();
  }

  private showContextMenu(target: Element, x: number, y: number): boolean {
    const mapped = target.closest('[data-editor-node-id]');
    const id = mapped?.getAttribute('data-editor-node-id');
    const model = id && this.editor.document.root.getComplexNode(id);
    if (!mapped || !this.content?.contains(mapped) || !model) return false;
    this.rememberSelection();
    this.closePopup();
    const popup = node('div', undefined, 'jigsaw-context-menu');
    popup.setAttribute('role', 'menu');
    popup.setAttribute('aria-label', this.label('Document actions', 'Documentacties'));
    for (const item of [model, model.parentNode].filter((value): value is ComplexNode => !!value)) {
      const group = node('section');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', this.editor.nodeConfig.getNodePrettyName(item.name));
      group.append(node('strong', this.editor.nodeConfig.getNodePrettyName(item.name)));
      this.contextActions(group, item, () => this.closePopup(), 'menuitem');
      popup.append(group);
    }
    popup.style.left = `${Math.max(4, x)}px`;
    popup.style.top = `${Math.max(4, y)}px`;
    popup.addEventListener('keydown', (event) => {
      const buttons = Array.from(popup.querySelectorAll<HTMLButtonElement>('button'));
      if (event.key === 'Escape') { event.preventDefault(); this.closePopup(); this.restoreSelection(); }
      else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) && buttons.length) {
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
          : event.key === 'ArrowDown' ? (index + 1) % buttons.length : (index - 1 + buttons.length) % buttons.length;
        event.preventDefault();
        buttons[next].focus();
      }
    });
    this.dialogs.append(popup);
    this.popup = popup;
    const bounds = popup.getBoundingClientRect();
    popup.style.left = `${Math.max(4, Math.min(x, window.innerWidth - bounds.width - 4))}px`;
    popup.style.top = `${Math.max(4, Math.min(y, window.innerHeight - bounds.height - 4))}px`;
    popup.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    return true;
  }

  private closePopup(): void { this.popup?.remove(); this.popup = null; }

  private rememberSelection(): void {
    this.savedSelection = this.editor.captureSelection();
    const selection = document.getSelection();
    this.savedRange = this.savedSelection && selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
  }

  private restoreSelection(): void {
    const range = this.savedRange;
    if (!range?.startContainer.isConnected || !range.endContainer.isConnected) return;
    const element = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
    element?.closest<HTMLElement>('[contenteditable="true"]')?.focus({ preventScroll: true });
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  private dialog(title: string): { dialog: HTMLDialogElement; body: HTMLElement; close: () => void } {
    const dialog = node('dialog');
    dialog.setAttribute('aria-label', title);
    const header = node('header');
    const close = () => { dialog.close(); dialog.remove(); this.restoreSelection(); };
    header.append(node('h3', title), this.button(this.label('Close', 'Sluiten'), close));
    const body = node('div');
    dialog.append(header, body);
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(); });
    this.dialogs.append(dialog);
    return { dialog, body, close };
  }

  openAttributes(target: ComplexNode, focus?: Pick<AttributeField, 'name' | 'namespaceURI'>): void {
    if (this.editor.document.root.getComplexNode(target.uuid) !== target) {
      this.editor.emit('editError', 'This element is no longer available.');
      return;
    }
    this.rememberSelection();
    const original = attributeSignature(target);
    const fields = attributeFields(target).map((field) =>
      field.required && field.editable && !field.present ? { ...field, present: true } : field);
    const { dialog, body, close } = this.dialog(this.label('Attributes', 'Attributen'));
    body.append(node('p', 'Only string and integer values are checked; full XSD validation is not available.'));
    if (!fields.length) body.append(node('p', this.label('No attributes available.', 'Geen attributen beschikbaar.')));
    const form = node('form');
    const error = node('p');
    error.setAttribute('role', 'alert');
    let focusInput: HTMLInputElement | null = null;
    for (const field of fields) {
      const label = node('label');
      label.append(node('span', this.editor.nodeConfig.getAttributePrettyName(target.name, target.namespaceURI,
        field.name, field.namespaceURI, field.qualifiedName)));
      const input = node('input');
      input.type = 'text';
      input.value = field.value.replace(/\r/g, '\\r').replace(/\n/g, '\\n');
      input.disabled = !field.editable || !field.present || /[\r\n]/.test(field.value);
      input.required = field.required;
      input.addEventListener('input', () => { field.value = input.value; error.textContent = ''; });
      input.addEventListener('beforeinput', (event) => {
        const data = (event as InputEvent).data;
        if (data && /[\r\n]/.test(data)) {
          event.preventDefault(); error.textContent = this.label('Line breaks are not supported.', 'Regeleinden worden niet ondersteund.');
        }
      });
      input.addEventListener('paste', (event) => {
        if (!event.clipboardData || /[\r\n]/.test(event.clipboardData.getData('text/plain'))) {
          event.preventDefault(); error.textContent = this.label('Pasting line breaks is not supported.', 'Plakken met regeleinden wordt niet ondersteund.');
        }
      });
      input.addEventListener('drop', (event) => {
        event.preventDefault(); error.textContent = this.label('Dropping text into this field is not supported.', 'Slepen naar dit veld wordt niet ondersteund.');
      });
      label.append(input);
      form.append(label);
      if (field.namespaceURI) form.append(node('small', field.namespaceURI));
      if (field.reason) form.append(node('small', field.reason));
      if (field.editable && /[\r\n]/.test(field.value)) {
        form.append(node('small', this.label('Values containing line breaks cannot be edited here.',
          'Waarden met regeleinden kunnen hier niet worden bewerkt.')));
      }
      if (!field.required && field.editable) {
        const presence = node('label');
        const checkbox = node('input');
        checkbox.type = 'checkbox';
        checkbox.checked = field.present;
        checkbox.addEventListener('change', () => {
          field.present = checkbox.checked;
          input.disabled = !field.present || /[\r\n]/.test(field.value);
        });
        presence.append(checkbox, document.createTextNode(this.label(' Present', ' Aanwezig')));
        form.append(presence);
      }
      if (focus?.name === field.name && focus.namespaceURI === field.namespaceURI) focusInput = input;
    }
    const submit = node('button', this.label('Apply', 'Toepassen'));
    submit.type = 'submit';
    form.append(error, this.button(this.label('Cancel', 'Annuleren'), close), submit);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const result = this.editor.editAttributes(target, fields.filter((field) => field.editable)
        .map(({ name, namespaceURI, present, value }) => ({ name, namespaceURI, present, value })), original, this.savedSelection);
      if (result) error.textContent = result;
      else close();
    });
    body.append(form);
    dialog.showModal();
    if (focusInput) { (focusInput as HTMLInputElement).focus(); (focusInput as HTMLInputElement).select(); }
  }

  private applyTheme(): void {
    const dark = this.theme === 'dark' || (this.theme === 'system' && this.colorPreference?.matches);
    const host = this.element.parentElement;
    if (host) host.dataset.colorScheme = dark ? 'dark' : 'light';
  }

  private openSettings(): void {
    this.rememberSelection();
    const { dialog, body } = this.dialog(this.label('Settings', 'Instellingen'));
    const themeLabel = node('label', this.label('Appearance', 'Weergave'));
    const theme = node('select');
    for (const value of ['system', 'light', 'dark'] as const) {
      const option = node('option', value); option.value = value; theme.append(option);
    }
    theme.value = this.theme;
    theme.addEventListener('change', () => { this.theme = theme.value as typeof this.theme; this.applyTheme(); });
    themeLabel.append(theme);
    const languageLabel = node('label', this.label('Language', 'Taal'));
    const language = node('select');
    for (const [value, name] of [['en', 'English'], ['nl', 'Nederlands']]) {
      const option = node('option', name); option.value = value; language.append(option);
    }
    language.value = this.locale;
    language.addEventListener('change', () => { this.locale = language.value as 'en' | 'nl'; this.build(); });
    languageLabel.append(language);
    const checkbox = (text: string, checked: boolean, update: (value: boolean) => void) => {
      const label = node('label'); const input = node('input');
      input.type = 'checkbox'; input.checked = checked;
      input.addEventListener('change', () => update(input.checked));
      label.append(input, document.createTextNode(` ${text}`)); return label;
    };
    body.append(themeLabel, languageLabel,
      checkbox(this.label('Spellcheck', 'Spellingcontrole'), this.spellcheck, (value) => {
        this.spellcheck = value; if (this.content) this.content.spellcheck = value;
      }),
      checkbox(this.label('Show word count', 'Aantal woorden tonen'), this.showWords, (value) => {
        this.showWords = value; this.update();
      }));
    dialog.showModal();
  }

  private openHelp(): void {
    this.rememberSelection();
    const { dialog, body } = this.dialog(this.label('Editor help', 'Bewerkingshulp'));
    const entries = this.editor.nodeConfig.getNodeHelp();
    if (!entries.length) body.append(node('p', this.label('No node instructions configured.', 'Geen instructies voor elementen ingesteld.')));
    const list = node('dl');
    for (const entry of entries) list.append(node('dt', entry.name), node('dd', entry.help));
    body.append(list); dialog.showModal();
  }

  private openInfo(): void {
    this.rememberSelection();
    const { dialog, body } = this.dialog(this.label('Document information', 'Documentinformatie'));
    const count = countDocumentWords(this.editor.document.root, this.locale);
    body.append(node('p', `${this.label('Words', 'Woorden')}: ${count.words.toLocaleString(this.locale)}${count.approximate ? ' ≈' : ''}`),
      node('h4', this.label('Heading outline', 'Koppenoverzicht')));
    const headings = this.editor.xhtml.querySelectorAll('h1,h2,h3,h4,h5,h6');
    const list = node('ol');
    headings.forEach((heading) => list.append(node('li', `${heading.localName.toUpperCase()} ${heading.textContent?.trim() ?? ''}`)));
    if (headings.length) body.append(list);
    else body.append(node('p', this.label('No headings', 'Geen koppen')));
    dialog.showModal();
  }

  private openAbout(): void {
    this.rememberSelection();
    const { dialog, body } = this.dialog(this.label('About Jigsaw', 'Over Jigsaw'));
    body.append(node('p', `Jigsaw XML editor ${version}`), node('p', 'Created by Front Crafter · Carl Giesberts'));
    if (/^https?:\/\//i.test(this.projectUrl)) {
      const link = node('a', this.label('Project on GitHub', 'Project op GitHub'));
      link.href = this.projectUrl; link.target = '_blank'; link.rel = 'noopener noreferrer'; body.append(link);
    }
    dialog.showModal();
  }

  private openFind(): void {
    this.rememberSelection();
    const { dialog, body } = this.dialog(this.label('Find and replace', 'Zoeken en vervangen'));
    const form = node('form');
    const findLabel = node('label', this.label('Find text', 'Zoek tekst'));
    const find = node('input'); find.type = 'text'; findLabel.append(find);
    const replaceLabel = node('label', this.label('Replace with', 'Vervang door'));
    const replacement = node('input'); replacement.type = 'text'; replaceLabel.append(replacement);
    const caseLabel = node('label'); const caseSensitive = node('input'); caseSensitive.type = 'checkbox';
    caseLabel.append(caseSensitive, document.createTextNode(this.label(' Match case', ' Hoofdlettergevoelig')));
    const status = node('p'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    const preview = node('div', undefined, 'jigsaw-match-preview');
    let index = 0;
    const matches = () => this.editor.findText(find.value, { caseSensitive: caseSensitive.checked });
    const refresh = () => {
      const found = matches(); if (index >= found.length) index = 0;
      status.textContent = `${found.length} ${this.label('matches', 'resultaten')}${found.length ? ` (${index + 1} / ${found.length})` : ''}`;
      preview.replaceChildren();
      const match = found[index];
      if (!match) return;
      const model = this.editor.document.root.getComplexNode(match.nodeId);
      const text = model?.childNodes[match.textIndex];
      if (!model || !text || !isText(text)) return;
      preview.append(node('small', model.getPath().map((part) => this.editor.nodeConfig.getNodePrettyName(part.name)).join(' / ')),
        node('br'), document.createTextNode(text.value.slice(Math.max(0, match.start - 40), match.start)),
        node('mark', text.value.slice(match.start, match.end)),
        document.createTextNode(text.value.slice(match.end, match.end + 40)));
    };
    find.addEventListener('input', () => { index = 0; refresh(); });
    caseSensitive.addEventListener('change', () => { index = 0; refresh(); });
    const next = this.button(this.label('Find next', 'Volgende zoeken'), () => { const found = matches(); if (found.length) index = (index + 1) % found.length; refresh(); });
    const replace = this.button(this.label('Replace', 'Vervangen'), () => {
      const match = matches()[index]; if (match) this.editor.replaceText(match, replacement.value); index = 0; refresh();
    });
    const all = this.button(this.label('Replace all', 'Alles vervangen'), () => {
      this.editor.replaceAllText(find.value, replacement.value, { caseSensitive: caseSensitive.checked }); index = 0; refresh();
    });
    form.addEventListener('submit', (event) => { event.preventDefault(); next.click(); });
    form.append(findLabel, replaceLabel, caseLabel, node('p', 'Search is limited to individual XML text nodes.'), status, preview, next, replace, all);
    body.append(form); refresh(); dialog.showModal(); find.focus();
  }
}
