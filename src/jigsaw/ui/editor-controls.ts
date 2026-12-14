import { JigsawEditor, EditorSelection } from '../jigsaw-editor';
import { ComplexNode } from '../document/elements/complex-node';
import { AttributeField, attributeFields, attributeSignature, initialAttributeValue } from '../document/attribute-edit';
import { countDocumentWords } from '../util/word-count';
import { countBlockNodes } from '../util/block-node-count';
import { version } from '../../../package.json';
import { isText } from '../document/elements/complex-node-base';
import { button, createIcon, helpToggle, node, positionMenu } from './control-dom';
import './editor-toolbar';
import { ToolbarAction } from './editor-toolbar';
import { appendContextActions, ContextAction } from './editor-breadcrumbs';
import logo from '../assets/front-crafter.svg';
import { valueControl } from './value-control';
import { matchingChoice } from '../node-config/node-configuration';
import { SchemaType } from '../schema/definition/schema-definition';
import { attributePanelTargets, attributeSectionLabel } from './attribute-targets';

const attributeTargetSelector = '[data-jigsaw-attribute-owner], [data-jigsaw-edit-attribute][role="button"], [data-jigsaw-auto-name][role="button"]';
let nextAttributeInputId = 0;

export class EditorControls {
  readonly element = node('div', undefined, 'jigsaw-controls');
  readonly breadcrumbs = node('jigsaw-editor-breadcrumbs');
  readonly dialogs = node('div', undefined, 'jigsaw-dialogs');
  private readonly toolbar = node('jigsaw-editor-toolbar');
  private readonly status = node('div', undefined, 'jigsaw-status');
  private readonly error = node('div', undefined, 'jigsaw-edit-notification');
  private notificationTimer: ReturnType<typeof setTimeout> | null = null;
  private content: HTMLElement | null = null;
  private context: ComplexNode | null = null;
  private locale: 'en' | 'nl' = 'en';
  get language(): 'en' | 'nl' { return this.locale; }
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
  private popupOpener: HTMLButtonElement | null = null;
  private popupAnchor = { x: 0, y: 0 };
  private readonly popupPointers = new WeakSet<Event>();
  private attributePanel: HTMLElement | null = null;
  private attributeTarget: ComplexNode | null = null;
  private attributeOpener: HTMLElement | null = null;
  private attributeSections = new Map<string, { owner: ComplexNode; section: HTMLElement; signature: string }>();
  private inputHandler = () => { queueMicrotask(() => this.update()); };
  private mouseHandler = (event: MouseEvent) => {
    if (event.button === 2 && event.target instanceof Element &&
        event.target.closest(`[data-editor-node-id], ${attributeTargetSelector}`)) event.preventDefault();
  };
  private contextHandler = (event: MouseEvent) => this.openContextMenu(event);
  private attributeContextKeyHandler = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing ||
        !(event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) ||
        !(event.target instanceof Element)) return;
    const anchor = event.target.closest<HTMLElement>(attributeTargetSelector);
    if (!anchor) return;
    const bounds = anchor.getBoundingClientRect();
    if (this.showAttributeContextMenu(anchor, bounds.left, bounds.bottom)) {
      event.preventDefault(); event.stopPropagation();
    }
  };
  private keyHandler = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
        this.dialogs.querySelector('dialog[open]') ||
        (this.popupOpener && event.target instanceof Node && this.popup?.contains(event.target)) ||
        (event.target instanceof Element && event.target.closest(`input, textarea, select, ${attributeTargetSelector}`))) return;
    const handled = () => { event.preventDefault(); event.stopPropagation(); };
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key === 'F10' &&
        event.target instanceof Node && this.content?.contains(event.target)) {
      handled();
      this.rememberSelection();
      this.toolbar.querySelector<HTMLElement>('summary, button:not(:disabled)')?.focus();
    } else if (event.key === 'Escape' && event.target instanceof Node && this.toolbar.contains(event.target) &&
        !this.toolbar.querySelector('details[open]')) {
      handled();
      this.restoreSelection();
    } else if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f' && !event.shiftKey) {
      handled();
      this.openFind();
    } else if ((event.ctrlKey || event.metaKey) && !event.altKey && event.shiftKey &&
        ['Digit7', 'Digit8', 'KeyX'].includes(event.code)) {
      const role = event.code === 'Digit7' ? 'orderedList' : event.code === 'Digit8' ? 'bulletList' : 'strikethrough';
      if (!this.editor.nodeConfig.getMapping(role)) return;
      handled();
      if (role === 'strikethrough') this.editor.applyInline(role);
      else this.editor.convertBlock(role, this.context ?? this.editor.document.root);
    } else if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key === 'Enter' && !this.attributePanel) {
      event.preventDefault();
      event.stopPropagation();
      this.editor.save();
    } else if (!this.attributePanel?.contains(event.target as Node) &&
        (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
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
    const fromOpener = event.target instanceof Node && this.popupOpener?.contains(event.target);
    if (this.popup && !this.popupPointers.has(event) && !fromOpener) this.closePopup();
  };
  private resizeHandler = () => {
    this.element.querySelectorAll<HTMLDetailsElement>('.jigsaw-menu[open]').forEach(positionMenu);
    this.breadcrumbs.querySelectorAll<HTMLDetailsElement>('.jigsaw-menu[open]').forEach(positionMenu);
    this.positionPopup();
    this.positionNotification();
  };
  private scrollHandler = (event: Event) => {
    if (!this.popupOpener || (event.target instanceof Node && this.popup?.contains(event.target))) return;
    const opener = this.popupOpener;
    this.closePopup();
    opener.focus({ preventScroll: true });
  };
  private toolbarAction = (event: Event) => {
    event.stopPropagation();
    const action = (event as CustomEvent<ToolbarAction>).detail;
    const context = this.context ?? this.editor.document.root;
    switch (action.type) {
      case 'settings': this.openSettings(); break;
      case 'help': this.openHelp(); break;
      case 'info': this.openInfo(); break;
      case 'about': this.openAbout(); break;
      case 'undo': this.runHistory('undo'); break;
      case 'redo': this.runHistory('redo'); break;
      case 'attributes': {
        if (this.attributePanel) this.closeAttributePanel();
        else {
          const live = this.editor.document.root.getComplexNode(context.uuid);
          if (live && attributePanelTargets(this.editor, live).length) this.openAttributes(live);
          else this.editor.emit('editError', this.label('No attributes are available here.', 'Hier zijn geen attributen beschikbaar.'));
        }
        break;
      }
      case 'find': this.openFind(); break;
      case 'save': this.editor.save(); break;
      case 'inline': this.editor.applyInline(action.role); break;
      case 'block': this.editor.convertBlock(action.role, context); break;
      case 'insert': this.performContextAction(action); break;
      case 'delete': this.performContextAction(action); break;
    }
  };
  private breadcrumbAction = (event: Event) => {
    event.stopPropagation();
    this.performContextAction((event as CustomEvent<ContextAction>).detail);
  };

  constructor(private readonly editor: JigsawEditor,
    private readonly restoreRenderedSelection?: (selection: EditorSelection) => boolean) {
    this.error.setAttribute('role', 'status');
    this.error.setAttribute('aria-live', 'polite');
    this.error.setAttribute('aria-atomic', 'true');
    this.status.setAttribute('role', 'status');
    this.toolbar.addEventListener('jigsaw-toolbar-action', this.toolbarAction);
    this.breadcrumbs.addEventListener('jigsaw-context-action', this.breadcrumbAction);
    this.element.append(this.toolbar, this.status, this.error);
    const incomplete = (current: ComplexNode): ComplexNode | null => {
      if (current.schema.isComplexType && !current.mixed && !current.elementChildNodes.length &&
          !current.acceptsChildren(current.childNodes) && this.editor.getInsertableNames(current).length) return current;
      for (const child of current.elementChildNodes) {
        const result = incomplete(child);
        if (result) return result;
      }
      return null;
    };
    this.context = incomplete(editor.document.root);
    this.build();
  }

  connect(content: HTMLElement): void {
    this.content = content;
    content.spellcheck = this.spellcheck;
    content.addEventListener('contextmenu', this.contextHandler);
    content.addEventListener('mousedown', this.mouseHandler, true);
    content.addEventListener('keydown', this.attributeContextKeyHandler, true);
    content.addEventListener('input', this.inputHandler, true);
    content.parentElement?.addEventListener('keydown', this.keyHandler, true);
    document.addEventListener('pointerdown', this.outsideHandler);
    document.addEventListener('scroll', this.scrollHandler, true);
    window.addEventListener('resize', this.resizeHandler);
    this.colorPreference = window.matchMedia?.('(prefers-color-scheme: dark)') ?? null;
    this.colorPreference?.addEventListener('change', this.colorListener);
    this.applyTheme();
  }

  dispose(): void {
    this.content?.removeEventListener('contextmenu', this.contextHandler);
    this.content?.removeEventListener('mousedown', this.mouseHandler, true);
    this.content?.removeEventListener('keydown', this.attributeContextKeyHandler, true);
    this.content?.removeEventListener('input', this.inputHandler, true);
    this.content?.parentElement?.removeEventListener('keydown', this.keyHandler, true);
    document.removeEventListener('pointerdown', this.outsideHandler);
    document.removeEventListener('scroll', this.scrollHandler, true);
    window.removeEventListener('resize', this.resizeHandler);
    this.colorPreference?.removeEventListener('change', this.colorListener);
    this.clearNotification();
    this.closePopup();
    this.closeAttributePanel(false);
  }

  setContext(context: ComplexNode): void {
    this.context = context;
    const root = this.element.getRootNode();
    const active = root instanceof ShadowRoot ? root.activeElement : document.activeElement;
    if (this.attributePanel && this.attributeTarget !== context && this.content?.contains(active) &&
        this.editor.document.root.getComplexNode(context.uuid) === context) {
      this.attributeTarget = context;
      this.attributeOpener = active instanceof HTMLElement ? active : null;
      this.rememberSelection();
      this.renderAttributeSections(this.attributePanel.querySelector(':scope > div')!, context);
    }
    this.update();
  }

  showError(message: string, severity: 'warning' | 'error' = 'warning'): void {
    this.clearNotification();
    if (!message) return;
    this.error.dataset.severity = severity;
    this.error.setAttribute('role', severity === 'error' ? 'alert' : 'status');
    this.error.setAttribute('aria-live', severity === 'error' ? 'assertive' : 'polite');
    const title = severity === 'error' ? this.label('Edit failed', 'Bewerking mislukt')
      : this.label('Edit not allowed', 'Bewerking niet toegestaan');
    this.error.append(node('strong', `${title}: `), node('span', message));
    this.positionNotification();
    this.notificationTimer = setTimeout(() => this.clearNotification(), 2000);
  }

  private clearNotification(): void {
    if (this.notificationTimer !== null) clearTimeout(this.notificationTimer);
    this.notificationTimer = null;
    this.error.replaceChildren();
  }

  private positionNotification(): void {
    this.error.style.bottom = `${this.breadcrumbs.getBoundingClientRect().height + 12}px`;
  }
  setSaveStatus(status: 'saving' | 'saved' | 'error' | null): void { this.saveStatus = status; this.updateStatus(); }
  setProjectUrl(url: string): void { this.projectUrl = url; }

  update(): void {
    if (this.attributeTarget) {
      const current = this.editor.document.root.getComplexNode(this.attributeTarget.uuid);
      if (current !== this.attributeTarget) {
        this.closeAttributePanel(false);
        if (current) this.openAttributes(current);
      }
    }
    const rootNode = this.editor.document.root;
    const context = this.context ? rootNode.getComplexNode(this.context.uuid) ?? rootNode : rootNode;
    this.context = context;
    this.toolbar.update(this.editor, context);
    const root = this.breadcrumbs.getRootNode();
    const activeElement = root instanceof ShadowRoot ? root.activeElement : document.activeElement;
    if (!this.breadcrumbs.contains(activeElement)) this.breadcrumbs.render(this.editor, context, this.locale);
    this.updateStatus();
  }

  private updateStatus(): void {
    let words = '';
    if (this.showWords) {
      const count = countDocumentWords(this.editor.document.root, this.locale);
      words = `${this.label('Words', 'Woorden')}: ${count.words.toLocaleString(this.locale)}${count.approximate ? ' ≈' : ''}`;
    }
    this.breadcrumbs.setWordCount(words);
    let status = '';
    if (this.saveStatus) {
      const labels = {
        saving: this.label('Saving', 'Bezig met opslaan'),
        saved: this.label('Saved', 'Opgeslagen'),
        error: this.label('Save failed', 'Opslaan mislukt'),
      };
      status = labels[this.saveStatus];
    }
    if (this.status.textContent !== status) this.status.textContent = status;
    this.positionNotification();
  }

  private label(english: string, dutch: string): string { return this.locale === 'nl' ? dutch : english; }

  private button(label: string, action: () => void, preserveSelection = false, icon?: string): HTMLButtonElement {
    return button(label, action, preserveSelection, icon);
  }

  private build(): void {
    this.toolbar.render(this.editor, this.locale);
    this.toolbar.setAttributesOpen(!!this.attributePanel);
    this.update();
  }

  private performContextAction(action: ContextAction): void {
    if (action.type === 'attributes') { this.openAttributes(action.target); return; }
    const root = this.breadcrumbs.getRootNode();
    const active = root instanceof ShadowRoot ? root.activeElement : document.activeElement;
    const restoreFocus = this.breadcrumbs.contains(active);
    const target = this.editor.document.root.getComplexNode(action.target.uuid) ?? action.target;
    if (action.type === 'insert') {
      if (!this.editor.insertChild(target, action.name)) this.editor.emit('editError', 'Insertion is no longer allowed in this context.');
    } else if (!this.editor.removeNode(target)) {
      this.editor.emit('editError', 'Deletion is no longer allowed in this context.');
    }
    this.breadcrumbs.render(this.editor, this.context ?? this.editor.document.root, this.locale);
    if (restoreFocus) {
      const current = this.breadcrumbs.querySelector<HTMLElement>('[aria-current]');
      if (current) { current.tabIndex = -1; current.focus(); }
    }
  }

  private contextActions(container: HTMLElement, target: ComplexNode, done: () => void, role?: string,
    includeAttributes = true): void {
    appendContextActions(container, this.editor, target, this.locale, (action) => {
      if (role) this.restoreSelection();
      this.performContextAction(action);
      done();
    }, role, () => this.positionPopup(), includeAttributes);
  }

  private openContextMenu(event: MouseEvent): void {
    if (!(event.target instanceof Element)) return;
    const anchor = event.target.closest<HTMLElement>(attributeTargetSelector);
    if ((anchor && this.showAttributeContextMenu(anchor, event.clientX, event.clientY)) ||
        this.showContextMenu(event.target, event.clientX, event.clientY)) event.preventDefault();
  }

  private showAttributeContextMenu(anchor: HTMLElement, x: number, y: number): boolean {
    const ownerId = anchor.dataset.jigsawAttributeOwner ?? anchor.dataset.jigsawAutoOwner ??
      anchor.parentElement?.closest('[data-editor-node-id]')?.getAttribute('data-editor-node-id') ?? '';
    const target = this.editor.document.root.getComplexNode(ownerId);
    const name = anchor.dataset.jigsawAttributeName ?? anchor.dataset.jigsawAutoName ?? anchor.dataset.jigsawEditAttribute;
    const namespace = anchor.dataset.jigsawAttributeNamespace ?? anchor.dataset.jigsawAutoNamespace ??
      anchor.dataset.jigsawEditAttributeNamespace;
    const field = target && attributeFields(target, this.editor.nodeConfig).find(candidate =>
      candidate.name === name && candidate.namespaceURI === (namespace || null));
    if (!target || !field || field.hidden || !this.content?.contains(anchor)) return false;
    if (anchor instanceof HTMLButtonElement && anchor.getAttribute('aria-haspopup') === 'menu') {
      anchor.focus({ preventScroll: true });
      anchor.click();
      return true;
    }
    const help = this.editor.nodeConfig.getAttributeHelp(target.name, target.namespaceURI, field.name, field.namespaceURI);
    this.rememberSelection();
    const selected = this.savedSelection;
    const restore = () => {
      if (!selected || !this.restoreRenderedSelection?.(selected)) anchor.focus({ preventScroll: true });
    };
    this.closePopup();
    const popup = node('div', undefined, 'jigsaw-context-menu');
    popup.setAttribute('role', 'menu');
    popup.setAttribute('aria-label', anchor.getAttribute('aria-label') ?? field.qualifiedName);
    if (help) {
      const { toggle, content } = helpToggle(this.label('Help', 'Hulp'), help, true, () => this.positionPopup());
      popup.append(toggle, content);
    }
    this.appendAttributeAction(popup, target, () => {
      this.closePopup();
      restore();
      this.openAttributes(target, field);
    });
    this.showPopup(popup, x, y, restore);
    return true;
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
    const inline = getComputedStyle(mapped).display.startsWith('inline') || model.parentNode?.mixed;
    const targets = [model, model.parentNode, ...(inline ? [model.parentNode?.parentNode] : [])];
    for (const item of targets.filter((value): value is ComplexNode => !!value)) {
      const group = node('section', undefined, 'jigsaw-context-group');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', this.editor.nodeConfig.getNodePrettyName(item.name, item.namespaceURI));
      this.contextActions(group, item, () => this.closePopup(), 'menuitem', item === model);
      if (group.querySelector('button')) popup.append(group);
    }
    if (!popup.childElementCount) return false;
    this.showPopup(popup, x, y, () => this.restoreSelection());
    return true;
  }

  openAttributeChoices(target: ComplexNode, field: AttributeField, opener: HTMLButtonElement,
    choose: (value: string) => void): void {
    if (this.popup && this.popupOpener === opener) { this.closePopup(); opener.focus(); return; }
    if (this.editor.document.root.getComplexNode(target.uuid) !== target || !field.valueOptions?.restrictValues) {
      this.editor.emit('editError', this.label('This attribute is no longer available.', 'Dit attribuut is niet meer beschikbaar.'));
      return;
    }
    this.closePopup();
    this.element.querySelectorAll<HTMLDetailsElement>('details[open]').forEach(menu => { menu.open = false; });
    this.breadcrumbs.querySelectorAll<HTMLDetailsElement>('details[open]').forEach(menu => { menu.open = false; });
    const popup = node('div', undefined, 'jigsaw-context-menu');
    popup.setAttribute('role', 'menu');
    popup.setAttribute('aria-label', opener.getAttribute('aria-label') ?? field.qualifiedName);
    const selected = matchingChoice(field.valueOptions, field.value, field.type);
    if (selected < 0) {
      const current = node('button', this.label(`Current value: ${field.value}`, `Huidige waarde: ${field.value}`));
      current.type = 'button'; current.disabled = true;
      current.setAttribute('role', 'menuitemradio');
      current.setAttribute('aria-checked', 'true');
      popup.append(current);
    }
    field.valueOptions.values.forEach((choice, index) => {
      const item = button(choice.name, () => {
        this.closePopup();
        opener.focus({ preventScroll: true });
        if (index !== selected) choose(choice.value);
      });
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(index === selected));
      popup.append(item);
    });
    const group = node('div', undefined, 'jigsaw-context-group');
    const help = this.editor.nodeConfig.getAttributeHelp(target.name, target.namespaceURI, field.name, field.namespaceURI);
    if (help) {
      const { toggle, content } = helpToggle(this.label('Help', 'Hulp'), help, true, () => this.positionPopup());
      group.append(toggle, content);
    }
    this.appendAttributeAction(group, target, () => {
      this.closePopup();
      opener.focus({ preventScroll: true });
      this.openAttributes(target, field);
    });
    popup.append(group);
    const bounds = opener.getBoundingClientRect();
    this.popupOpener = opener;
    opener.setAttribute('aria-expanded', 'true');
    this.showPopup(popup, bounds.left, bounds.bottom, () => opener.focus({ preventScroll: true }),
      event => {
        if ((event.ctrlKey || event.metaKey) && !event.altKey && ['z', 'y', 'enter'].includes(event.key.toLowerCase())) {
          event.preventDefault(); event.stopPropagation();
          this.closePopup();
          opener.focus({ preventScroll: true });
          if (event.key === 'Enter') this.editor.save();
          else this.editor[event.key.toLowerCase() === 'y' || event.shiftKey ? 'redo' : 'undo']();
        }
      });
  }

  private appendAttributeAction(container: HTMLElement, target: ComplexNode, open: () => void): void {
    if (!attributePanelTargets(this.editor, target).length) return;
    const control = button(this.label('Attributes', 'Attributen'), open, true, 'attributes', true);
    control.dataset.contextAction = 'attributes';
    control.setAttribute('role', 'menuitem');
    container.append(control);
  }

  private showPopup(popup: HTMLElement, x: number, y: number, restore: () => void,
    onKeydown?: (event: KeyboardEvent) => void): void {
    popup.addEventListener('pointerdown', (event) => this.popupPointers.add(event));
    popup.addEventListener('focusout', (event) => {
      if (event.relatedTarget !== this.popupOpener &&
          (!(event.relatedTarget instanceof Node) || !popup.contains(event.relatedTarget))) this.closePopup();
    });
    popup.addEventListener('keydown', (event) => {
      onKeydown?.(event);
      if (event.defaultPrevented) return;
      const buttons = Array.from(popup.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation(); this.closePopup(); restore();
      }
      else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) && buttons.length) {
        const root = popup.getRootNode();
        const active = root instanceof ShadowRoot ? root.activeElement : document.activeElement;
        const index = buttons.findIndex((control) => control === active);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
          : event.key === 'ArrowDown' ? (index + 1) % buttons.length : (index - 1 + buttons.length) % buttons.length;
        event.preventDefault();
        buttons[next].focus();
      }
    });
    this.dialogs.append(popup);
    this.popup = popup;
    this.popupAnchor = { x, y };
    popup.style.left = '4px';
    popup.style.top = '4px';
    popup.style.width = `${popup.getBoundingClientRect().width}px`;
    this.positionPopup();
    popup.querySelectorAll<HTMLButtonElement>('button').forEach((control) => { control.tabIndex = -1; });
    (popup.querySelector<HTMLButtonElement>('button[aria-checked="true"]:not(:disabled)') ??
      popup.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus({ preventScroll: true });
  }

  private positionPopup(): void {
    if (!this.popup) return;
    if (this.popupOpener) {
      const anchor = this.popupOpener.getBoundingClientRect();
      this.popupAnchor = { x: anchor.left, y: anchor.bottom };
    }
    this.popup.style.left = '4px';
    this.popup.style.top = '4px';
    const bounds = this.popup.getBoundingClientRect();
    this.popup.style.left = `${Math.max(4, Math.min(this.popupAnchor.x, window.innerWidth - bounds.width - 4))}px`;
    this.popup.style.top = `${Math.max(4, Math.min(this.popupAnchor.y, window.innerHeight - bounds.height - 4))}px`;
  }

  dismissPopup(): void { this.closePopup(); }

  private closePopup(): void {
    this.popupOpener?.setAttribute('aria-expanded', 'false');
    this.popupOpener = null;
    this.popup?.remove();
    this.popup = null;
  }

  private rememberSelection(): void {
    this.savedSelection = this.editor.captureSelection();
    const selection = document.getSelection();
    this.savedRange = this.savedSelection && selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
  }

  private restoreSelection(): boolean {
    const range = this.savedRange;
    if (!range?.startContainer.isConnected || !range.endContainer.isConnected) return false;
    const element = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
    const editable = element?.closest<HTMLElement>('[contenteditable="true"][data-editor-node-id]');
    if (!editable || editable.dataset.editorNodeId !== this.savedSelection?.id ||
        !editable.contains(range.endContainer)) return false;
    editable.focus({ preventScroll: true });
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return true;
  }

  private closeAttributePanel(restore = true): void {
    const panel = this.attributePanel;
    if (!panel) return;
    const root = panel.getRootNode();
    const active = root instanceof ShadowRoot ? root.activeElement : document.activeElement;
    panel.remove();
    this.attributePanel = null;
    this.attributeTarget = null;
    this.attributeSections.clear();
    this.element.parentElement?.removeAttribute('data-attributes-open');
    this.toolbar.setAttributesOpen(false);
    this.toolbar.update(this.editor, this.context ?? this.editor.document.root);
    if (restore && !this.content?.contains(active) && !this.restoreSelection()) {
      const restored = this.savedSelection && this.restoreRenderedSelection?.(this.savedSelection);
      if (!restored && this.attributeOpener?.isConnected) this.attributeOpener.focus({ preventScroll: true });
    }
    this.attributeOpener = null;
  }

  private runHistory(action: 'undo' | 'redo'): void {
    const targetId = this.attributeTarget?.uuid;
    this.closeAttributePanel(false);
    this.editor[action]();
    const target = targetId && this.editor.document.root.getComplexNode(targetId);
    if (target) this.openAttributes(target);
  }

  private dialog(title: string): { dialog: HTMLDialogElement; body: HTMLElement; close: () => void } {
    const dialog = node('dialog');
    dialog.setAttribute('aria-label', title);
    const header = node('header');
    const close = () => { dialog.close(); dialog.remove(); this.restoreSelection(); };
    const closeButton = this.button(this.label('Close', 'Sluiten'), close, false, 'close');
    closeButton.className = 'jigsaw-dialog-close';
    header.append(node('h3', title), closeButton);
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
    const targets = attributePanelTargets(this.editor, target);
    if (!targets.length) {
      this.editor.emit('editError', this.label('No attributes are available here.', 'Hier zijn geen attributen beschikbaar.'));
      return;
    }
    this.closeAttributePanel(false);
    const root = this.element.getRootNode();
    const active = root instanceof ShadowRoot ? root.activeElement : document.activeElement;
    this.attributeOpener = active instanceof HTMLElement && !this.popup?.contains(active) ? active
      : this.content?.querySelector<HTMLElement>('[contenteditable="true"]') ?? null;
    this.rememberSelection();
    const panel = node('aside', undefined, 'jigsaw-attribute-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', this.label('Attributes', 'Attributen'));
    panel.tabIndex = -1;
    this.attributePanel = panel;
    this.attributeTarget = target;
    this.element.parentElement?.setAttribute('data-attributes-open', '');
    this.toolbar.setAttributesOpen(true);
    const close = () => this.closeAttributePanel();
    const header = node('header');
    const closeButton = this.button(this.label('Close', 'Sluiten'), close, false, 'close');
    closeButton.className = 'jigsaw-dialog-close';
    header.append(node('h3', this.label('Attributes', 'Attributen')), closeButton);
    const body = node('div');
    panel.append(header, body);
    panel.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
    });
    this.dialogs.append(panel);
    const focusInput = this.renderAttributeSections(body, target, focus);
    const initial = (focusInput && !focusInput.disabled ? focusInput : null) ??
      body.querySelector<HTMLInputElement | HTMLSelectElement>('input:not(:disabled), select:not(:disabled)') ?? closeButton;
    initial.focus();
    if (initial === focusInput && focusInput instanceof HTMLInputElement && focusInput.type === 'text') focusInput.select();
  }

  private renderAttributeSections(body: HTMLElement, target: ComplexNode,
    focus?: Pick<AttributeField, 'name' | 'namespaceURI'>): HTMLInputElement | HTMLSelectElement | null {
    const sections: HTMLElement[] = [];
    let focusInput: HTMLInputElement | HTMLSelectElement | null = null;
    for (const owner of attributePanelTargets(this.editor, target)) {
      let state = this.attributeSections.get(owner.uuid);
      if (state && (state.owner !== owner || state.signature !== attributeSignature(owner))) {
        if (state.section.querySelector('[aria-invalid="true"]')) {
          this.editor.emit('editError', 'This element or its attributes have changed. Reopen the panel.');
        }
        this.attributeSections.delete(owner.uuid);
        state = undefined;
      }
      if (!state) {
        const section = node('section', undefined, 'jigsaw-attribute-section');
        const name = attributeSectionLabel(this.editor, owner);
        section.setAttribute('role', 'group');
        section.setAttribute('aria-label', name);
        section.append(node('h4', name));
        state = { owner, section, signature: attributeSignature(owner) };
        this.attributeSections.set(owner.uuid, state);
        const input = this.renderAttributeSection(section, owner, state, owner === target ? focus : undefined);
        if (input) focusInput = input;
      }
      sections.push(state.section);
    }
    if (!sections.length) sections.push(node('p', this.label('No attributes available.', 'Geen attributen beschikbaar.')));
    body.replaceChildren(...sections);
    return focusInput;
  }

  private renderAttributeSection(body: HTMLElement, target: ComplexNode,
    state: { signature: string }, focus?: Pick<AttributeField, 'name' | 'namespaceURI'>): HTMLInputElement | HTMLSelectElement | null {
    const fields = attributeFields(target, this.editor.nodeConfig).filter(field => !field.hidden).sort((left, right) => {
      const index = (field: AttributeField) => this.editor.nodeConfig.getAttributeOrder(
        target.name, target.namespaceURI, field.name, field.namespaceURI);
      const a = index(left);
      const b = index(right);
      if (a === undefined) return b === undefined ? 0 : 1;
      return b === undefined ? -1 : a - b;
    });
    if (!fields.length) body.append(node('p', this.label('No attributes available.', 'Geen attributen beschikbaar.')));
    const form = node('form');
    const error = node('p');
    error.setAttribute('role', 'alert');
    const errors = new Map<string, string>();
    const controls = new Map<AttributeField, Array<HTMLInputElement | HTMLSelectElement>>();
    const update = (source: HTMLInputElement | HTMLSelectElement, changed: AttributeField) => {
      const start = source instanceof HTMLInputElement && source.type === 'text' ? source.selectionStart : null;
      const end = source instanceof HTMLInputElement && source.type === 'text' ? source.selectionEnd : null;
      const key = `${changed.namespaceURI ?? ''}\0${changed.name}`;
      const values = attributeFields(target, this.editor.nodeConfig).filter((field) => field.editable).map((field) => {
        const value = field.name === changed.name && field.namespaceURI === changed.namespaceURI ? changed : field;
        return { name: value.name, namespaceURI: value.namespaceURI, present: value.present, value: value.value };
      });
      if (!values.some((value) => value.name === changed.name && value.namespaceURI === changed.namespaceURI)) {
        values.push({ name: changed.name, namespaceURI: changed.namespaceURI, present: changed.present, value: changed.value });
      }
      const result = this.editor.editAttributes(target, values, state.signature, this.savedSelection);
      if (result) { errors.set(key, result); source.setAttribute('aria-invalid', 'true'); }
      else {
        state.signature = attributeSignature(target);
        errors.delete(key);
        controls.get(changed)?.forEach((control) => control.removeAttribute('aria-invalid'));
      }
      error.textContent = [...errors.values()].join(' ');
      if (source.isConnected && !source.disabled) {
        source.focus({ preventScroll: true });
        if (source instanceof HTMLInputElement && start !== null && end !== null) source.setSelectionRange(start, end);
      }
      return result;
    };
    let focusInput: HTMLInputElement | HTMLSelectElement | null = null;
    const nodeOptions = this.editor.nodeConfig.getNodeValues(target.name, target.namespaceURI);
    if (nodeOptions) {
      const label = node('label');
      label.append(node('span', this.label('Value', 'Waarde')));
      const { control, extra, refresh } = valueControl(nodeOptions, this.editor.textValue(target), target.schema.valueType, this.locale);
      control.disabled = target.childNodes.length > 1 || target.childNodes.some(child => !isText(child));
      control.addEventListener(control instanceof HTMLSelectElement ? 'change' : 'input', () => {
        const result = this.editor.setNodeValue(target, control.value, this.savedSelection);
        error.textContent = result ?? '';
        control.setAttribute('aria-invalid', String(!!result));
        if (!result) refresh(control.value);
        control.focus({ preventScroll: true });
      });
      label.append(control);
      form.append(label, extra);
    }
    for (const field of fields) {
      const label = node('label');
      const prettyName = this.editor.nodeConfig.getAttributePrettyName(target.name, target.namespaceURI,
        field.name, field.namespaceURI, field.qualifiedName);
      label.append(node('span', prettyName));
      const { control: input, extra, refresh } = valueControl(field.valueOptions, field.value, field.type, this.locale);
      const booleanInput = input instanceof HTMLInputElement && input.type === 'checkbox' ? input : null;
      const allowedBoolean = (value: string) => !field.valueOptions?.restrictValues ||
        matchingChoice(field.valueOptions, value, SchemaType.Boolean) >= 0;
      const updateDisabled = () => {
        input.disabled = !field.editable || (!field.present && !field.required) ||
          (!!booleanInput && !allowedBoolean(booleanInput.checked ? 'false' : 'true')) ||
          (!!(input instanceof HTMLInputElement && input.type === 'text') && /[\r\n]/.test(field.value));
      };
      refresh(field.value, field.present);
      controls.set(field, [input]);
      updateDisabled();
      input.required = field.required && !booleanInput;
      input.addEventListener(input instanceof HTMLSelectElement || booleanInput ? 'change' : 'input', () => {
        const previous = field.value;
        field.value = booleanInput ? String(booleanInput.checked) : input.value;
        if (field.required) field.present = true;
        const result = update(input, field);
        if (result && booleanInput) field.value = previous;
        refresh(field.value, field.present);
        updateDisabled();
      });
      if (input instanceof HTMLInputElement) input.addEventListener('keydown', (event) => {
        if (input.type !== 'text' || field.type !== SchemaType.Number ||
            input.disabled || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
            (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') ||
            input.getAttribute('aria-invalid') === 'true' || !/^[ \t\r\n]*[+-]?\d+[ \t\r\n]*$/.test(input.value)) return;
        event.preventDefault();
        const previous = field.value;
        field.value = (BigInt(input.value.trim()) + (event.key === 'ArrowUp' ? 1n : -1n)).toString();
        input.value = field.value;
        if (update(input, field)) {
          field.value = previous;
          input.value = previous;
          input.removeAttribute('aria-invalid');
        } else {
          refresh(field.value, field.present);
        }
      });
      input.addEventListener('beforeinput', (event) => {
        const data = (event as InputEvent).data;
        if (data && /[\r\n]/.test(data)) {
          event.preventDefault(); error.textContent = this.label('Line breaks are not supported.', 'Regeleinden worden niet ondersteund.');
        }
      });
      input.addEventListener('paste', (event) => {
        const clipboard = (event as ClipboardEvent).clipboardData;
        if (!clipboard || /[\r\n]/.test(clipboard.getData('text/plain'))) {
          event.preventDefault(); error.textContent = this.label('Pasting line breaks is not supported.', 'Plakken met regeleinden wordt niet ondersteund.');
        }
      });
      input.addEventListener('drop', (event) => {
        event.preventDefault(); error.textContent = this.label('Dropping text into this field is not supported.', 'Slepen naar dit veld wordt niet ondersteund.');
      });
      const help = this.editor.nodeConfig.getAttributeHelp(target.name, target.namespaceURI, field.name, field.namespaceURI);
      const wrapper = node('div', undefined, 'jigsaw-attribute-field');
      const heading = node('div', undefined, 'jigsaw-attribute-field-heading');
      const actions = node('div', undefined, 'jigsaw-attribute-field-actions');
      input.id = `jigsaw-attribute-input-${++nextAttributeInputId}`;
      label.htmlFor = input.id;
      if (booleanInput) { label.classList.add('jigsaw-attribute-boolean'); label.prepend(input); }
      heading.append(label);
      const configurationReadOnly = field.reason === 'This attribute is read-only in the editor configuration.';
      if (configurationReadOnly) {
        const description = this.label('This attribute is read-only in the editor configuration.',
          'Dit attribuut is alleen-lezen in de editorconfiguratie.');
        const indicator = node('span', undefined, 'jigsaw-attribute-readonly');
        indicator.tabIndex = 0;
        indicator.title = description;
        indicator.setAttribute('role', 'img');
        indicator.setAttribute('aria-label', description);
        indicator.append(createIcon('lock'));
        actions.append(indicator);
      }
      if (!field.required && field.editable) {
        const checkbox = node('input');
        checkbox.className = 'jigsaw-attribute-presence';
        controls.get(field)!.push(checkbox);
        checkbox.type = 'checkbox';
        checkbox.checked = field.present;
        checkbox.setAttribute('aria-label', this.label(`Presence of ${prettyName}`, `Aanwezigheid van ${prettyName}`));
        const describePresence = () => {
          const description = field.present ? this.label('Set in the document', 'Ingesteld in het document') :
            this.label('Not set in the document', 'Niet ingesteld in het document');
          checkbox.title = description;
          checkbox.setAttribute('aria-description', description);
        };
        describePresence();
        checkbox.addEventListener('change', () => {
          const previousPresent = field.present;
          const previousValue = field.value;
          field.present = checkbox.checked;
          if (field.present) field.value = initialAttributeValue(target, field) ?? field.value;
          if (update(checkbox, field)) {
            field.present = previousPresent;
            field.value = previousValue;
            checkbox.checked = previousPresent;
          }
          describePresence();
          if (!booleanInput) input.value = field.value;
          refresh(field.value, field.present);
          updateDisabled();
        });
        actions.append(checkbox);
      }
      let helpContent: HTMLElement | undefined;
      if (help) {
        const { toggle, content } = helpToggle(this.label(`Help for ${prettyName}`, `Hulp voor ${prettyName}`), help);
        actions.append(toggle);
        helpContent = content;
      }
      if (actions.childElementCount) {
        heading.dataset.actions = String(actions.childElementCount);
        heading.append(actions);
      }
      wrapper.append(heading);
      if (!booleanInput) wrapper.append(input);
      if (helpContent) wrapper.append(helpContent);
      form.append(wrapper, extra);
      if (field.namespaceURI) form.append(node('small', field.namespaceURI));
      if (field.reason && !configurationReadOnly) form.append(node('small', field.reason));
      if (field.editable && input instanceof HTMLInputElement && input.type === 'text' && /[\r\n]/.test(field.value)) {
        form.append(node('small', this.label('Values containing line breaks cannot be edited here.',
          'Waarden met regeleinden kunnen hier niet worden bewerkt.')));
      }
      if (focus?.name === field.name && focus.namespaceURI === field.namespaceURI) focusInput = input;
    }
    form.append(error);
    form.addEventListener('submit', (event) => event.preventDefault());
    body.append(form);
    return focusInput;
  }

  private applyTheme(): void {
    const dark = this.theme === 'dark' || (this.theme === 'system' && this.colorPreference?.matches);
    const host = this.element.parentElement;
    if (host) host.dataset.colorScheme = dark ? 'dark' : 'light';
  }

  private openSettings(): void {
    this.rememberSelection();
    const { dialog, body } = this.dialog(this.label('Settings', 'Instellingen'));
    const form = node('form', undefined, 'jigsaw-dialog-form');
    form.addEventListener('submit', (event) => event.preventDefault());
    const themeLabel = node('label');
    const themeText = node('span', this.label('Appearance', 'Weergave'));
    themeLabel.append(themeText);
    const theme = node('select');
    for (const [value, en, nl] of [
      ['system', 'System', 'Systeem'], ['light', 'Light', 'Licht'], ['dark', 'Dark', 'Donker'],
    ] as const) {
      const option = node('option', this.label(en, nl)); option.value = value; theme.append(option);
    }
    theme.value = this.theme;
    theme.addEventListener('change', () => { this.theme = theme.value as typeof this.theme; this.applyTheme(); });
    themeLabel.append(theme);
    const languageLabel = node('label');
    const languageText = node('span', this.label('Language', 'Taal'));
    languageLabel.append(languageText);
    const language = node('select');
    for (const [value, name] of [['en', 'English'], ['nl', 'Nederlands']]) {
      const option = node('option', name); option.value = value; language.append(option);
    }
    language.value = this.locale;
    languageLabel.append(language);
    const checkbox = (text: string, checked: boolean, update: (value: boolean) => void) => {
      const label = node('label', undefined, 'jigsaw-checkbox-label'); const input = node('input');
      input.type = 'checkbox'; input.checked = checked;
      input.addEventListener('change', () => update(input.checked));
      label.append(input, node('span', text)); return label;
    };
    const spellcheck = checkbox(this.label('Enable spellcheck', 'Spellingcontrole inschakelen'), this.spellcheck, (value) => {
        this.spellcheck = value; if (this.content) this.content.spellcheck = value;
      });
    const wordCount = checkbox(this.label('Show word count', 'Aantal woorden tonen'), this.showWords, (value) => {
        this.showWords = value; this.update();
      });
    language.addEventListener('change', () => {
      this.locale = language.value as 'en' | 'nl';
      this.build();
      const title = this.label('Settings', 'Instellingen');
      dialog.setAttribute('aria-label', title);
      dialog.querySelector('header h3')!.textContent = title;
      const close = dialog.querySelector<HTMLButtonElement>('.jigsaw-dialog-close')!;
      close.title = this.label('Close', 'Sluiten');
      close.setAttribute('aria-label', close.title);
      themeText.textContent = this.label('Appearance', 'Weergave');
      languageText.textContent = this.label('Language', 'Taal');
      const options = [['System', 'Systeem'], ['Light', 'Licht'], ['Dark', 'Donker']] as const;
      options.forEach(([en, nl], index) => { theme.options[index].textContent = this.label(en, nl); });
      spellcheck.querySelector('span')!.textContent = this.label('Enable spellcheck', 'Spellingcontrole inschakelen');
      wordCount.querySelector('span')!.textContent = this.label('Show word count', 'Aantal woorden tonen');
    });
    form.append(themeLabel, languageLabel, spellcheck, wordCount);
    body.append(form);
    dialog.showModal();
    theme.focus();
  }

  private openHelp(): void {
    this.rememberSelection();
    const { dialog, body } = this.dialog(this.label('Editor help', 'Bewerkingshulp'));
    body.append(node('p', this.label('String, integer and boolean values and supported restrictions are checked; full XSD validation is not available.',
      'Tekst, gehele getallen, booleaanse waarden en ondersteunde beperkingen worden gecontroleerd; volledige XSD-validatie is niet beschikbaar.')));
    body.append(node('p', this.label('Decimal, float, duration, date and time attribute formats are also checked.',
      'Ook de notatie van decimale getallen, floats, duren, datums en tijden in attributen wordt gecontroleerd.')));
    body.append(node('h4', this.label('Keyboard shortcuts', 'Sneltoetsen')));
    const shortcuts = node('dl');
    for (const [keys, en, nl] of [
      ['Ctrl/Cmd+Enter', 'Save', 'Opslaan'],
      ['Ctrl/Cmd+F', 'Find and replace', 'Zoeken en vervangen'],
      ['Alt+F10 / Escape', 'Focus toolbar / return to document', 'Werkbalk activeren / terug naar document'],
      ['Ctrl/Cmd+Z / Shift+Z', 'Undo / redo', 'Ongedaan maken / opnieuw'],
      ['Ctrl/Cmd+B / I / U', 'Bold / italic / underline (when configured)', 'Vet / cursief / onderstrepen (indien ingesteld)'],
      ['Ctrl/Cmd+Shift+X', 'Strikethrough (when configured)', 'Doorhalen (indien ingesteld)'],
      ['Ctrl/Cmd+Shift+7 / 8', 'Numbered / bulleted list (when configured)', 'Genummerde lijst / opsomming (indien ingesteld)'],
      ['Shift+F10', 'Document context menu', 'Documentcontextmenu'],
    ]) {
      const term = node('dt');
      term.append(node('code', keys));
      shortcuts.append(term, node('dd', this.label(en, nl)));
    }
    body.append(shortcuts); dialog.showModal();
  }

  private openInfo(): void {
    this.rememberSelection();
    const { dialog, body } = this.dialog(this.label('Document info', 'Documentinformatie'));
    const instructions = this.editor.nodeConfig.getNodeHelp();
    body.append(node('h4', this.label('Node instructions', 'Elementinstructies')));
    if (!instructions.length) body.append(node('p', this.label('No node instructions configured.', 'Geen instructies voor elementen ingesteld.')));
    else {
      const list = node('dl');
      for (const entry of instructions) list.append(node('dt', entry.name), node('dd', entry.help));
      body.append(list);
    }
    const count = countDocumentWords(this.editor.document.root, this.locale);
    body.append(node('p', `${this.label('Words', 'Woorden')}: ${count.words.toLocaleString(this.locale)}${count.approximate ? ' ≈' : ''}`));
    const entries = countBlockNodes(this.editor.document.root, this.editor.nodeConfig, this.content);
    const table = node('table', undefined, 'jigsaw-node-count-table');
    table.append(node('caption', this.label('Block-level nodes', 'Blokniveau-elementen')));
    const head = node('thead');
    const headers = node('tr');
    for (const text of [this.label('Node', 'Element'), this.label('XML name', 'XML-naam'), this.label('Count', 'Aantal')]) {
      const cell = node('th', text);
      cell.scope = 'col';
      headers.append(cell);
    }
    head.append(headers);
    const rows = node('tbody');
    for (const entry of entries) {
      const row = node('tr');
      const label = node('th', entry.label);
      label.scope = 'row';
      const name = node('td');
      name.append(node('code', entry.namespaceURI ? `{${entry.namespaceURI}}${entry.name}` : entry.name));
      row.append(label, name, node('td', entry.count.toLocaleString(this.locale)));
      rows.append(row);
    }
    if (!entries.length) {
      const cell = node('td', this.label('No block-level nodes identified.', 'Geen blokniveau-elementen gevonden.'));
      cell.colSpan = 3;
      const row = node('tr'); row.append(cell); rows.append(row);
    }
    const footer = node('tfoot');
    const total = node('tr');
    const label = node('th', this.label('Total', 'Totaal'));
    label.scope = 'row'; label.colSpan = 2;
    total.append(label, node('td', entries.reduce((sum, entry) => sum + entry.count, 0).toLocaleString(this.locale)));
    footer.append(total);
    table.append(head, rows, footer);
    body.append(table);
    dialog.showModal();
  }

  private openAbout(): void {
    this.rememberSelection();
    const title = this.label('About JigsawXML', 'Over JigsawXML');
    const { dialog, body } = this.dialog(title);
    const closeButton = dialog.querySelector<HTMLButtonElement>('.jigsaw-dialog-close')!;
    body.className = 'jigsaw-about-content';
    const brand = node('div', undefined, 'jigsaw-about-brand');
    const image = node('img'); image.src = logo; image.alt = 'Front Crafter'; image.width = 56; image.height = 56;
    const text = node('div', undefined, 'jigsaw-about-brand-text');
    text.append(node('h3', title, 'jigsaw-about-name'),
      node('p', `${this.label('Version', 'Versie')} ${version}`, 'jigsaw-about-version'));
    brand.append(image, text);
    body.append(closeButton, brand, node('p', this.label(
      'Created by Front Crafter · Carl Giesberts', 'Gemaakt door Front Crafter · Carl Giesberts')));
    const addLink = (label: string, url: string) => {
      const link = node('a', label);
      link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer'; body.append(link);
    };
    const repository = 'https://github.com/Soesah/JigsawXML';
    addLink(this.label('JigsawXML on GitHub', 'JigsawXML op GitHub'), repository);
    if (/^https?:\/\//i.test(this.projectUrl) && this.projectUrl !== repository) {
      addLink(this.label('Project website', 'Projectwebsite'), this.projectUrl);
    }
    dialog.replaceChildren(body);
    dialog.showModal();
    closeButton.focus();
  }

  private openFind(): void {
    this.rememberSelection();
    const { dialog, body } = this.dialog(this.label('Find and replace', 'Zoeken en vervangen'));
    const form = node('form', undefined, 'jigsaw-dialog-form');
    const findLabel = node('label', this.label('Find text', 'Zoek tekst'));
    const find = node('input'); find.type = 'text'; findLabel.append(find);
    const replaceLabel = node('label', this.label('Replace with', 'Vervang door'));
    const replacement = node('input'); replacement.type = 'text'; replaceLabel.append(replacement);
    const caseLabel = node('label', undefined, 'jigsaw-checkbox-label');
    const caseSensitive = node('input'); caseSensitive.type = 'checkbox';
    caseLabel.append(caseSensitive, node('span', this.label('Match case', 'Hoofdlettergevoelig')));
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
    next.className = 'jigsaw-primary';
    const replace = this.button(this.label('Replace', 'Vervangen'), () => {
      const match = matches()[index]; if (match) this.editor.replaceText(match, replacement.value); index = 0; refresh();
    });
    const all = this.button(this.label('Replace all', 'Alles vervangen'), () => {
      this.editor.replaceAllText(find.value, replacement.value, { caseSensitive: caseSensitive.checked }); index = 0; refresh();
    });
    form.addEventListener('submit', (event) => { event.preventDefault(); next.click(); });
    const buttons = node('div', undefined, 'jigsaw-dialog-buttons');
    buttons.append(next, replace, all);
    form.append(findLabel, replaceLabel, caseLabel, node('p', this.label('Search is limited to individual XML text nodes.',
      'Zoeken is beperkt tot afzonderlijke XML-tekstknooppunten.')), status, preview, buttons);
    body.append(form); refresh(); dialog.showModal(); find.focus();
  }
}
