import { JigsawEditor, EditorSelection } from '../jigsaw-editor';
import { ComplexNode } from '../document/elements/complex-node';
import { AttributeField, attributeFields } from '../document/attribute-edit';
import { countDocumentWords } from '../util/word-count';
import { isText } from '../document/elements/complex-node-base';
import { button, helpToggle, menuActionHelp, node, positionMenu, submenu, verticalGroup } from './control-dom';
import './editor-toolbar';
import { ToolbarAction, sectionFailureKey, tableFailureKey } from './editor-toolbar';
import { appendContextActions, ContextAction } from './editor-breadcrumbs';
import { attributePanelTargets } from './attribute-targets';
import { Localization, TranslationKey } from '../i18n';
import { JigsawPickerKind } from '../picker';
import { PointerSelection } from './pointer-selection';
import { openFindDialog } from './find-dialog';
import { LinkImageDialogs } from './link-image-dialogs';
import { AttributePanelView } from './attribute-panel-view';
import { matchingChoice } from '../node-config/node-configuration';
import { EditorInfoDialogs } from './editor-info-dialogs';
import { EditorSettingsDialog } from './editor-settings-dialog';

const attributeTargetSelector = '[data-jigsaw-attribute-owner], [data-jigsaw-edit-attribute][role="button"], [data-jigsaw-auto-name][role="button"]';
let nextAttributeInputId = 0;

export class EditorControls {
  readonly element = node('div', undefined, 'jigsaw-controls');
  readonly breadcrumbs = node('jigsaw-editor-breadcrumbs');
  readonly dialogs = node('div', undefined, 'jigsaw-dialogs');
  private readonly toolbar = node('jigsaw-editor-toolbar');
  private readonly status = node('div', undefined, 'jigsaw-status');
  private readonly error = node('div', undefined, 'jigsaw-edit-notification');
  private readonly validation = node('section', undefined, 'jigsaw-validation');
  private get host(): HTMLElement | null {
    const root = this.element.getRootNode();
    return root instanceof ShadowRoot ? root.host as HTMLElement : this.element.parentElement;
  }
  private get activeElement(): Element | null {
    const root = this.element.getRootNode();
    return (root instanceof ShadowRoot ? root.activeElement : null) ?? document.activeElement;
  }
  private notificationTimer: ReturnType<typeof setTimeout> | null = null;
  private content: HTMLElement | null = null;
  private pointerSelection: PointerSelection | null = null;
  private context: ComplexNode | null = null;
  private get locale(): 'en' | 'nl' { return this.localization.language; }
  get language(): 'en' | 'nl' { return this.locale; }
  private readonly localized = new WeakMap<Element, () => void>();
  private theme: 'system' | 'light' | 'dark' = 'system';
  private spellcheck = true;
  private showWords = false;
  private saveStatus: 'saving' | 'saved' | 'error' | null = null;
  private projectUrl = '';
  private colorPreference: MediaQueryList | null = null;
  private colorListener = () => this.applyTheme();
  private viewportPlaceholder: HTMLElement | null = null;
  private viewportScroll: { x: number; y: number } | null = null;
  private viewportAncestorScroll: { element: Element; x: number; y: number }[] = [];
  private viewportKeyHandler = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || !this.viewportPlaceholder ||
        !this.host || !event.composedPath().includes(this.host) ||
        this.dialogs.querySelector('dialog[open]') || this.popup || this.attributePanel ||
        this.element.querySelector('details[open]') || this.breadcrumbs.querySelector('details[open]')) return;
    event.preventDefault();
    event.stopPropagation();
    this.leaveViewport();
  };
  private viewportToggleHandler = () => {
    const host = this.content?.parentElement;
    if (this.viewportPlaceholder && host && !host.matches(':popover-open')) this.leaveViewport();
  };
  private lastContentSelection: { selection: EditorSelection; range: Range } | null = null;
  private viewportSelectionHandler = () => {
    const selection = document.getSelection();
    if (!selection?.rangeCount || !this.content?.contains(selection.anchorNode) ||
        !this.content.contains(selection.focusNode)) return;
    const modelSelection = this.editor.captureSelection();
    if (modelSelection) this.lastContentSelection = { selection: modelSelection, range: selection.getRangeAt(0).cloneRange() };
  };
  private savedRange: Range | null = null;
  private savedSelection: EditorSelection | null = null;
  private readonly linkImageDialogs: LinkImageDialogs;
  private readonly attributePanelView: AttributePanelView;
  private readonly infoDialogs: EditorInfoDialogs;
  private readonly settingsDialog: EditorSettingsDialog;
  private popup: HTMLElement | null = null;
  private popupOpener: HTMLButtonElement | null = null;
  private popupAnchor = { x: 0, y: 0 };
  private readonly popupPointers = new WeakSet<Event>();
  private attributePanel: HTMLElement | null = null;
  private attributeTarget: ComplexNode | null = null;
  private attributeOpener: HTMLElement | null = null;
  private inputHandler = () => { queueMicrotask(() => this.update()); };
  private contentPointerHandler = () => {
    this.toolbar.querySelectorAll<HTMLDetailsElement>('details[open]').forEach(menu => { menu.open = false; });
  };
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
    const target = event.composedPath()[0] ?? event.target;
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
        this.dialogs.querySelector('dialog[open]') ||
        (this.popupOpener && target instanceof Node && this.popup?.contains(target)) ||
        (target instanceof Element && target.closest(`input, textarea, select, ${attributeTargetSelector}`))) return;
    const handled = () => { event.preventDefault(); event.stopPropagation(); };
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key === 'F10' &&
        target instanceof Node && this.content?.contains(target)) {
      handled();
      this.rememberSelection();
      this.toolbar.querySelector<HTMLElement>('summary, button:not(:disabled)')?.focus();
    } else if (event.key === 'Escape' && target instanceof Node && this.toolbar.contains(target) &&
        !this.toolbar.querySelector('details[open]')) {
      handled();
      this.restoreSelection();
    } else if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f' && !event.shiftKey) {
      handled();
      this.openFind();
    } else if ((event.ctrlKey || event.metaKey) && !event.altKey && event.shiftKey &&
        ['Digit7', 'Digit8', 'KeyX'].includes(event.code)) {
      const role = event.code === 'Digit7' ? 'orderedList' : event.code === 'Digit8' ? 'bulletList' : 'strikethrough';
      if (!this.editor.nodeConfig.getMappings(role).length) return;
      handled();
      if (role === 'strikethrough') this.editor.applyInline(role);
      else this.editor.convertBlock(role, this.context ?? this.editor.document.root);
    } else if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key === 'Enter' && !this.attributePanel) {
      event.preventDefault();
      event.stopPropagation();
      this.editor.save();
    } else if (!this.attributePanel?.contains(target as Node) &&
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
    const target = event.composedPath()[0] ?? event.target;
    if (!this.popupOpener || (target instanceof Node && this.popup?.contains(target))) return;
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
      case 'viewport': {
        const selection = document.getSelection();
        if (selection?.rangeCount && this.content?.contains(selection.anchorNode) &&
            this.content.contains(selection.focusNode)) this.rememberSelection();
        else {
          const previous = this.lastContentSelection;
          this.savedSelection = previous?.range.startContainer.isConnected && previous.range.endContainer.isConnected
            ? previous.selection : null;
          this.savedRange = this.savedSelection && previous ? previous.range.cloneRange() : null;
        }
        if (this.viewportPlaceholder) this.leaveViewport();
        else this.enterViewport();
        if (!this.restoreSelection()) this.toolbar.querySelector<HTMLElement>('[data-action="viewport"]')?.focus({ preventScroll: true });
        break;
      }
      case 'help': this.openHelp(); break;
      case 'info': this.openInfo(); break;
      case 'about': this.openAbout(); break;
      case 'undo': this.runHistory('undo'); break;
      case 'redo': this.runHistory('redo'); break;
      case 'attributes': {
        const link = this.editor.linkContext(context);
        if (link) {
          this.closeAttributePanel(false);
          this.openLink(link);
        } else if (this.attributePanel) this.closeAttributePanel();
        else {
          const live = this.editor.document.root.getComplexNode(context.uuid);
          if (live && attributePanelTargets(this.editor, live).length) this.openAttributes(live);
          else this.editor.emit('editError', this.label("noAttributesHere"));
        }
        break;
      }
      case 'link': this.openLink(this.editor.linkContext(context)); break;
      case 'find': this.openFind(); break;
      case 'save': this.editor.save(); break;
      case 'inline': this.editor.applyInline(action.role); break;
      case 'block': this.editor.convertBlock(action.role, context); break;
      case 'move': {
        if (!this.editor.captureSelection()) {
          const previous = this.lastContentSelection;
          const target = this.editor.moveBlockTarget(context, action.direction);
          if (previous && target?.getComplexNode(previous.selection.id)) {
            this.savedSelection = previous.selection;
            this.savedRange = previous.range;
            this.restoreSelection();
          }
        }
        this.editor.moveBlock(action.direction, context);
        break;
      }
      case 'section': {
        const failure = this.editor.editSection(action.action, context);
        if (failure) this.editor.emit('editError', this.label(sectionFailureKey[failure]));
        break;
      }
      case 'table': {
        const failure = this.editor.editTable(action.action, context, action.rows, action.columns);
        if (failure) this.editor.emit('editError', this.label(tableFailureKey[failure]));
        break;
      }
      case 'insert': this.performContextAction(action); break;
      case 'delete': this.performContextAction(action); break;
      case 'unwrap': this.performContextAction(action); break;
    }
  };
  private breadcrumbAction = (event: Event) => {
    event.stopPropagation();
    this.performContextAction((event as CustomEvent<ContextAction>).detail);
  };

  constructor(private readonly editor: JigsawEditor,
    private readonly restoreRenderedSelection?: (selection: EditorSelection) => boolean,
    private readonly localization = new Localization(),
    private readonly localeChanged?: (locale: string) => void,
    private readonly supportsPickerSearch: (kind: JigsawPickerKind) => boolean = () => false) {
    this.linkImageDialogs = new LinkImageDialogs({
      editor,
      eventTarget: this.element,
      localization: this.localization,
      createDialog: (key) => this.dialog(key),
      label: this.label,
      translatedNode: (tag, key) => this.translatedNode(tag, key),
      button: (label, action) => this.button(label, action),
      localize: (element, refresh) => this.localized.set(element, refresh),
      rememberSelection: () => this.rememberSelection(),
      getSelection: () => this.savedSelection,
      restoreSelection: () => this.restoreSelection(),
      supportsPickerSearch: this.supportsPickerSearch,
      nextId: () => ++nextAttributeInputId,
      openAttributes: (target, focus, bypassSemantic) => this.openAttributes(target, focus, bypassSemantic),
    });
    this.attributePanelView = new AttributePanelView({
      editor,
      localization: this.localization,
      label: this.label,
      localize: (element, refresh) => this.localized.set(element, refresh),
      activeElement: () => this.activeElement,
      getSelection: () => this.savedSelection,
      nextId: () => ++nextAttributeInputId,
    });
    this.infoDialogs = new EditorInfoDialogs({
      editor,
      localization: this.localization,
      content: () => this.content,
      projectUrl: () => this.projectUrl,
      createDialog: (key) => this.dialog(key),
      label: this.label,
      translatedNode: (tag, key) => this.translatedNode(tag, key),
      localize: (element, refresh) => this.localized.set(element, refresh),
      rememberSelection: () => this.rememberSelection(),
    });
    this.settingsDialog = new EditorSettingsDialog({
      localization: this.localization,
      getTheme: () => this.theme,
      setTheme: (theme) => { this.theme = theme; },
      getSpellcheck: () => this.spellcheck,
      setSpellcheck: (value) => { this.spellcheck = value; },
      getShowWords: () => this.showWords,
      setShowWords: (value) => { this.showWords = value; },
      content: () => this.content,
      createDialog: (key) => this.dialog(key),
      label: this.label,
      localize: (element, refresh) => this.localized.set(element, refresh),
      rememberSelection: () => this.rememberSelection(),
      applyTheme: () => this.applyTheme(),
      update: () => this.update(),
      changeLocale: (locale) => {
        if (this.localeChanged) this.localeChanged(locale);
        else { this.localization.locale = locale; this.relocalize(); }
      },
    });
    this.error.setAttribute('role', 'status');
    this.error.setAttribute('aria-live', 'polite');
    this.error.setAttribute('aria-atomic', 'true');
    this.status.setAttribute('role', 'status');
    this.validation.setAttribute('aria-live', 'polite');
    this.validation.hidden = true;
    this.toolbar.addEventListener('jigsaw-toolbar-action', this.toolbarAction);
    this.breadcrumbs.addEventListener('jigsaw-context-action', this.breadcrumbAction);
    this.element.append(this.toolbar, this.status, this.validation, this.error);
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
    this.pointerSelection = new PointerSelection(content, this.editor);
    content.spellcheck = this.spellcheck;
    content.addEventListener('contextmenu', this.contextHandler);
    content.addEventListener('pointerdown', this.contentPointerHandler, true);
    content.addEventListener('mousedown', this.mouseHandler, true);
    content.addEventListener('keydown', this.attributeContextKeyHandler, true);
    content.addEventListener('input', this.inputHandler, true);
    content.parentElement?.addEventListener('keydown', this.keyHandler, true);
    document.addEventListener('pointerdown', this.outsideHandler);
    document.addEventListener('scroll', this.scrollHandler, true);
    document.addEventListener('keydown', this.viewportKeyHandler, true);
    document.addEventListener('selectionchange', this.viewportSelectionHandler);
    content.parentElement?.addEventListener('toggle', this.viewportToggleHandler);
    window.addEventListener('resize', this.resizeHandler);
    this.colorPreference = window.matchMedia?.('(prefers-color-scheme: dark)') ?? null;
    this.colorPreference?.addEventListener('change', this.colorListener);
    this.applyTheme();
    this.updateViewportControl();
  }

  dispose(): void {
    this.pointerSelection?.dispose();
    this.pointerSelection = null;
    this.content?.removeEventListener('contextmenu', this.contextHandler);
    this.content?.removeEventListener('pointerdown', this.contentPointerHandler, true);
    this.content?.removeEventListener('mousedown', this.mouseHandler, true);
    this.content?.removeEventListener('keydown', this.attributeContextKeyHandler, true);
    this.content?.removeEventListener('input', this.inputHandler, true);
    this.content?.parentElement?.removeEventListener('keydown', this.keyHandler, true);
    document.removeEventListener('pointerdown', this.outsideHandler);
    document.removeEventListener('scroll', this.scrollHandler, true);
    document.removeEventListener('keydown', this.viewportKeyHandler, true);
    document.removeEventListener('selectionchange', this.viewportSelectionHandler);
    this.content?.parentElement?.removeEventListener('toggle', this.viewportToggleHandler);
    window.removeEventListener('resize', this.resizeHandler);
    this.colorPreference?.removeEventListener('change', this.colorListener);
    this.clearNotification();
    this.closePopup();
    this.closeAttributePanel(false);
    this.leaveViewport();
    this.lastContentSelection = null;
    this.content = null;
  }

  setContext(context: ComplexNode): void {
    this.context = context;
    const active = this.activeElement;
    if (this.attributePanel && this.attributeTarget !== context && this.content?.contains(active) &&
        this.editor.document.root.getComplexNode(context.uuid) === context) {
      this.attributeTarget = context;
      this.attributeOpener = active instanceof HTMLElement ? active : null;
      this.rememberSelection();
      this.attributePanelView.render(this.attributePanel.querySelector(':scope > div')!, context, undefined, this.attributePanel);
    }
    this.update();
  }

  showError(message: string, severity: 'warning' | 'error' = 'warning'): void {
    this.clearNotification();
    if (!message) return;
    this.error.dataset.severity = severity;
    this.error.setAttribute('role', severity === 'error' ? 'alert' : 'status');
    this.error.setAttribute('aria-live', severity === 'error' ? 'assertive' : 'polite');
    const title = severity === 'error' ? this.label("editFailed")
      : this.label("editNotAllowed");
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

  setValidationErrors(errors: ReadonlyArray<{ message: string; target: ComplexNode | null }>): void {
    this.validation.replaceChildren();
    this.validation.hidden = !errors.length;
    if (!errors.length) return;
    this.validation.setAttribute('aria-label', this.label('validationErrors'));
    this.validation.append(this.translatedNode('strong', 'validationErrors'));
    const list = node('ul');
    for (const error of errors) {
      const item = node('li');
      const findTarget = () => Array.from(this.content?.querySelectorAll<HTMLElement>('[data-editor-node-id]') ?? [])
        .filter(element => element.dataset.editorNodeId === error.target?.uuid);
      if (error.target && findTarget().length === 1) {
        item.append(this.button(error.message, () => {
          const targets = findTarget();
          if (targets.length !== 1) {
            this.showError(this.label('validationTargetUnavailable'));
            return;
          }
          const target = targets[0];
          if (!target.hasAttribute('tabindex') && !target.isContentEditable) target.tabIndex = -1;
          target.focus();
          target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }));
      } else item.textContent = error.message;
      list.append(item);
    }
    this.validation.append(list);
  }

  relocalize(): void {
    const active = this.activeElement;
    const toolbarControls = Array.from(this.toolbar.querySelectorAll<HTMLElement>('button, select, summary'));
    const toolbarIndex = toolbarControls.indexOf(active as HTMLElement);
    const toolbarMenus = Array.from(this.toolbar.querySelectorAll<HTMLDetailsElement>('details')).map(menu => menu.open);
    const breadcrumbControls = Array.from(this.breadcrumbs.querySelectorAll<HTMLElement>('button, summary'));
    const breadcrumbIndex = breadcrumbControls.indexOf(active as HTMLElement);
    const openMenus = Array.from(this.breadcrumbs.querySelectorAll<HTMLDetailsElement>('details')).map(menu => menu.open);
    this.build();
    if (toolbarIndex >= 0) {
      this.toolbar.querySelectorAll<HTMLDetailsElement>('details').forEach((menu, index) => { menu.open = !!toolbarMenus[index]; });
      this.toolbar.querySelectorAll<HTMLElement>('button, select, summary')[toolbarIndex]?.focus({ preventScroll: true });
    }
    if (breadcrumbIndex >= 0) {
      this.breadcrumbs.render(this.editor, this.context ?? this.editor.document.root, this.locale, this.label);
      this.breadcrumbs.querySelectorAll<HTMLDetailsElement>('details').forEach((menu, index) => { menu.open = !!openMenus[index]; });
      this.breadcrumbs.querySelectorAll<HTMLElement>('button, summary')[breadcrumbIndex]?.focus({ preventScroll: true });
    }
    for (const chrome of [this.element, this.breadcrumbs, this.dialogs]) {
      chrome.lang = this.localization.locale;
      chrome.dir = this.localization.direction;
    }
    this.dialogs.querySelectorAll('*').forEach(element => this.localized.get(element)?.());
    this.validation.setAttribute('aria-label', this.label('validationErrors'));
    this.validation.querySelectorAll('*').forEach(element => this.localized.get(element)?.());
    if (this.popup) this.positionPopup();
  }

  update(): void {
    if (this.attributeTarget) {
      const current = this.editor.document.root.getComplexNode(this.attributeTarget.uuid);
      if (!current) this.closeAttributePanel(false);
      else {
        this.attributeTarget = current;
        this.attributePanelView.render(
          this.attributePanel!.querySelector(':scope > div')!, current, undefined, this.attributePanel!);
      }
    }
    const rootNode = this.editor.document.root;
    const context = this.context ? rootNode.getComplexNode(this.context.uuid) ?? rootNode : rootNode;
    this.context = context;
    this.toolbar.update(this.editor, context);
    const activeElement = this.activeElement;
    if (!this.breadcrumbs.contains(activeElement)) this.breadcrumbs.render(this.editor, context, this.locale, this.label);
    this.updateStatus();
  }

  private updateStatus(): void {
    let words = '';
    if (this.showWords) {
      const count = countDocumentWords(this.editor.document.root, this.locale);
      words = `${this.label("words")}: ${count.words.toLocaleString(this.localization.locale)}${count.approximate ? ' ≈' : ''}`;
    }
    this.breadcrumbs.setWordCount(words);
    let status = '';
    if (this.saveStatus) {
      const labels = {
        saving: this.label("saving"),
        saved: this.label("saved"),
        error: this.label("saveFailed"),
      };
      status = labels[this.saveStatus];
    }
    if (this.status.textContent !== status) this.status.textContent = status;
    this.positionNotification();
  }

  private label = (key: TranslationKey): string => this.localization.text(key);

  private translatedNode<K extends keyof HTMLElementTagNameMap>(tag: K, key: TranslationKey,
    className?: string): HTMLElementTagNameMap[K] {
    const element = node(tag, this.label(key), className);
    this.localized.set(element, () => { element.textContent = this.label(key); });
    return element;
  }

  private button(label: string, action: () => void, preserveSelection = false, icon?: string,
    showLabel = false): HTMLButtonElement {
    return button(label, action, preserveSelection, icon, showLabel);
  }

  private build(): void {
    this.toolbar.render(this.editor, this.locale, this.label);
    this.toolbar.setAttributesOpen(!!this.attributePanel);
    this.updateViewportControl();
    this.update();
  }

  private performContextAction(action: ContextAction): void {
    if (action.type === 'attributes') { this.openAttributes(action.target); return; }
    if (action.type === 'link') { this.openLink(action.target); return; }
    const inserted = action.type === 'insert' && this.editor.document.schema.childElements(action.target.schema)
      .find(child => child.name === action.name);
    if (inserted && this.editor.nodeConfig.hasRole(inserted.name, inserted.namespaceURI, 'image')) {
      this.openImage(null, action.target, inserted.name);
      return;
    }
    const active = this.activeElement;
    const restoreFocus = this.breadcrumbs.contains(active);
    const target = action.type === 'move' ? action.target :
      this.editor.document.root.getComplexNode(action.target.uuid) ?? action.target;
    if (action.type === 'unwrap') {
      if (!this.editor.unwrapInline(target) && !this.editor.changeHookFailed) {
        this.editor.emit('editError', this.label('inlineCannotRemove'));
      }
    } else if (action.type === 'table') {
      const error = this.editor.editTable(action.action, target);
      if (error) this.editor.emit('editError', this.label(tableFailureKey[error]));
    } else if (action.type === 'insert') {
      this.editor.insertChild(target, action.name);
    } else if (action.type === 'move') {
      this.editor.moveBlock(action.direction, target);
    } else if (!this.editor.removeNode(target) && !this.editor.changeHookFailed) {
      this.editor.emit('editError', 'Deletion is no longer allowed in this context.');
    }
    this.breadcrumbs.render(this.editor, this.context ?? this.editor.document.root, this.locale, this.label);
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
    }, role, () => this.positionPopup(), includeAttributes, this.label,
    (element, refresh) => this.localized.set(element, refresh));
  }

  private openContextMenu(event: MouseEvent): void {
    if (!(event.target instanceof Element)) return;
    const anchor = event.target.closest<HTMLElement>(attributeTargetSelector);
    if ((anchor && this.showAttributeContextMenu(anchor, event.clientX, event.clientY)) ||
        this.showContextMenu(event.target, event.clientX, event.clientY)) event.preventDefault();
  }

  private labelContextGroup(group: HTMLElement): void {
    const { caption } = verticalGroup(group, group.getAttribute('aria-label')!);
    this.localized.set(caption, () => {
      const label = group.getAttribute('aria-label')!;
      caption.title = label;
      caption.querySelector('span')!.textContent = label;
    });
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
    this.localized.set(popup, () => popup.setAttribute('aria-label', anchor.getAttribute('aria-label') ?? field.qualifiedName));
    const group = node('section', undefined, 'jigsaw-context-group');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', this.editor.nodeConfig.getNodePrettyName(target.name, target.namespaceURI));
    if (help) {
      const { toggle, content } = helpToggle(this.label("help"), help, true, () => this.positionPopup());
      this.bindHelpToggle(toggle);
      group.append(toggle, content);
    }
    this.appendAttributeAction(group, target, () => {
      this.closePopup();
      restore();
      this.openAttributes(target, field);
    });
    if (!group.querySelector('button')) return false;
    this.labelContextGroup(group);
    popup.append(group);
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
    popup.setAttribute('aria-label', this.label("documentActions"));
    this.localized.set(popup, () => popup.setAttribute('aria-label', this.label("documentActions")));
    if (attributePanelTargets(this.editor, model).length) {
      const group = node('section', undefined, 'jigsaw-context-group');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', this.editor.nodeConfig.getNodePrettyName(model.name, model.namespaceURI));
      const control = button(this.label('attributes'), () => {
        this.restoreSelection();
        this.performContextAction({ type: 'attributes', target: model });
        this.closePopup();
      }, true, 'attributes', true);
      control.setAttribute('role', 'menuitem');
      control.dataset.contextAction = 'attributes';
      this.localized.set(control, () => {
        control.title = this.label('attributes');
        control.setAttribute('aria-label', control.title);
        control.querySelector('span')!.textContent = control.title;
      });
      group.append(control);
      this.labelContextGroup(group);
      popup.append(group);
    }
    const movementGroups = new Map<ComplexNode, HTMLElement>();
    const movementGroup = (target: ComplexNode) => {
      let group = movementGroups.get(target);
      if (!group) {
        group = node('section', undefined, 'jigsaw-context-group');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', this.editor.nodeConfig.getNodePrettyName(target.name, target.namespaceURI));
        movementGroups.set(target, group);
      }
      return group;
    };
    for (const action of ['indentSection', 'outdentSection'] as const) {
      const section = this.editor.sectionMoveTarget(action, model);
      if (!section) continue;
      const control = button(this.label(action), () => {
        this.restoreSelection();
        const error = this.editor.sectionMoveTarget(action, model) === section
          ? this.editor.editSection(action, model) : this.editor.sectionFailure(action, model) ?? 'context';
        if (error) this.editor.emit('editError', this.label(sectionFailureKey[error]));
        this.closePopup();
      }, true, action, true);
      control.setAttribute('role', 'menuitem');
      this.localized.set(control, () => {
        control.title = this.label(action);
        control.setAttribute('aria-label', control.title);
        control.querySelector('span')!.textContent = control.title;
      });
      movementGroup(section).append(control);
    }
    for (const direction of ['up', 'down'] as const) {
      const target = this.editor.moveBlockTarget(model, direction);
      if (!target) continue;
      const key = direction === 'up' ? 'moveUp' : 'moveDown';
      const control = button(this.label(key), () => {
        this.restoreSelection();
        if (this.editor.moveBlockTarget(model, direction) === target) this.editor.moveBlock(direction, model);
        else this.editor.emit('editError', this.label('moveBlockUnavailable'));
        this.closePopup();
      }, true, key, true);
      control.setAttribute('role', 'menuitem');
      this.localized.set(control, () => {
        control.title = this.label(key);
        control.setAttribute('aria-label', control.title);
        control.querySelector('span')!.textContent = control.title;
      });
      movementGroup(target).append(control);
    }
    for (const movement of movementGroups.values()) { this.labelContextGroup(movement); popup.append(movement); }
    const inline = getComputedStyle(mapped).display.startsWith('inline') ||
      (model.parentNode?.mixed && !this.editor.isBlockContainer(model.parentNode));
    const tableMapping = this.editor.tableMapping(model);
    const cell = tableMapping && [...model.getPath()].reverse().find(item =>
      [tableMapping.cell, tableMapping.headerCell].some(mapping =>
        item.name.split(':').pop() === mapping.name && item.namespaceURI === mapping.namespaceURI));
    const sameName = (item: ComplexNode | null, mapping: { name: string; namespaceURI: string | null }) =>
      !!item && item.name.split(':').pop() === mapping.name && item.namespaceURI === mapping.namespaceURI;
    const cellRow = cell?.parentNode ?? null;
    const cellSection = cellRow?.parentNode ?? null;
    const cellTable = cellSection?.parentNode ?? null;
    if (cell && tableMapping && sameName(cellRow, tableMapping.row) &&
        (sameName(cellSection, tableMapping.header) || sameName(cellSection, tableMapping.body)) &&
        sameName(cellTable, tableMapping.grid ?? tableMapping.table)) {
      const group = node('section', undefined, 'jigsaw-context-group');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', this.label('table'));
      this.localized.set(group, () => group.setAttribute('aria-label', this.label('table')));
      for (const action of ['addRowBefore', 'addRowAfter', 'deleteRow',
        'addColumnBefore', 'addColumnAfter', 'deleteColumn'] as const) {
        const failure = this.editor.tableFailure(action, cell);
        const control = button(this.label(action), () => {
          this.restoreSelection();
          const error = this.editor.editTable(action, cell);
          if (error) this.editor.emit('editError', this.label(tableFailureKey[error]));
          this.closePopup();
        }, true);
        control.setAttribute('role', 'menuitem');
        control.disabled = !!failure;
        const help = menuActionHelp(control, true, () => this.positionPopup());
        const refresh = () => {
          control.textContent = this.label(action);
          control.title = failure ? this.label(tableFailureKey[failure]) : this.label(action);
          help.update(this.localization.text('helpForName', { name: this.label(action) }),
            failure ? this.label(tableFailureKey[failure]) : null);
        };
        this.localized.set(control, refresh);
        refresh();
        group.append(help.row);
      }
      for (const [label, choices] of [
        ['mergeCells', ['mergeLeft', 'mergeRight', 'mergeUp', 'mergeDown']],
        ['splitCell', ['splitRows', 'splitColumns']],
      ] as const) {
        const nested = submenu(this.label(label), true);
        const failures: TranslationKey[] = [];
        for (const action of choices) {
          const failure = this.editor.tableFailure(action, cell);
          if (failure) failures.push(tableFailureKey[failure]);
          const control = button(this.label(action), () => {
            this.restoreSelection();
            const error = this.editor.editTable(action, cell);
            if (error) this.editor.emit('editError', this.label(tableFailureKey[error]));
            this.closePopup();
          }, true);
          control.setAttribute('role', 'menuitem');
          control.disabled = !!failure;
          const help = menuActionHelp(control, true, () => {
            this.positionPopup();
            nested.reposition();
          });
          const refresh = () => {
            control.textContent = this.label(action);
            control.title = failure ? this.label(tableFailureKey[failure]) : this.label(action);
            help.update(this.localization.text('helpForName', { name: this.label(action) }),
              failure ? this.label(tableFailureKey[failure]) : null);
          };
          this.localized.set(control, refresh);
          refresh();
          nested.panel.append(help.row);
        }
        nested.trigger.disabled = failures.length === choices.length;
        const help = menuActionHelp(nested.trigger, true, () => this.positionPopup());
        nested.container.prepend(help.row);
        const refresh = () => {
          nested.trigger.textContent = this.label(label);
          nested.trigger.title = this.label(label);
          nested.trigger.setAttribute('aria-label', this.label(label));
          nested.panel.setAttribute('aria-label', this.label(label));
          help.update(this.localization.text('helpForName', { name: this.label(label) }),
            nested.trigger.disabled ? [...new Set(failures)].map(key => this.label(key)).join(' ') : null);
        };
        this.localized.set(nested.trigger, refresh);
        refresh();
        group.append(nested.container);
      }
      this.labelContextGroup(group);
      popup.append(group);
    }
    const targets = [model, model.parentNode, ...(inline ? [model.parentNode?.parentNode] : [])];
    for (const item of targets.filter((value): value is ComplexNode => !!value)) {
      const group = node('section', undefined, 'jigsaw-context-group');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', this.editor.nodeConfig.getNodePrettyName(item.name, item.namespaceURI));
      this.contextActions(group, item, () => this.closePopup(), 'menuitem', false);
      if (group.querySelector('button')) { this.labelContextGroup(group); popup.append(group); }
    }
    if (!popup.childElementCount) return false;
    this.showPopup(popup, x, y, () => this.restoreSelection());
    return true;
  }

  openAttributeChoices(target: ComplexNode, field: AttributeField, opener: HTMLButtonElement,
    choose: (value: string) => void): void {
    if (this.popup && this.popupOpener === opener) { this.closePopup(); opener.focus(); return; }
    if (this.editor.document.root.getComplexNode(target.uuid) !== target || !field.valueOptions?.restrictValues) {
      this.editor.emit('editError', this.label("thisAttributeIsNoLongerAvailable"));
      return;
    }
    this.closePopup();
    this.element.querySelectorAll<HTMLDetailsElement>('details[open]').forEach(menu => { menu.open = false; });
    this.breadcrumbs.querySelectorAll<HTMLDetailsElement>('details[open]').forEach(menu => { menu.open = false; });
    const popup = node('div', undefined, 'jigsaw-context-menu');
    popup.setAttribute('role', 'menu');
    popup.setAttribute('aria-label', opener.getAttribute('aria-label') ?? field.qualifiedName);
    this.localized.set(popup, () => popup.setAttribute('aria-label', opener.getAttribute('aria-label') ?? field.qualifiedName));
    const selected = matchingChoice(field.valueOptions, field.value, field.type);
    if (selected < 0) {
      const current = node('button');
      const refresh = () => { current.textContent = this.localization.text("currentValue", { value: field.value }); };
      this.localized.set(current, refresh); refresh();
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
      const { toggle, content } = helpToggle(this.label("help"), help, true, () => this.positionPopup());
      this.bindHelpToggle(toggle);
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
    const control = button(this.label("attributes"), open, true, 'attributes', true);
    this.localized.set(control, () => {
      control.title = this.label("attributes");
      control.setAttribute('aria-label', control.title);
      control.querySelector('span')!.textContent = control.title;
    });
    control.dataset.contextAction = 'attributes';
    control.setAttribute('role', 'menuitem');
    container.append(control);
  }

  private bindHelpToggle(toggle: HTMLButtonElement): void {
    this.localized.set(toggle, () => {
      toggle.title = this.label("help");
      toggle.setAttribute('aria-label', toggle.title);
      const text = toggle.querySelector('span');
      if (text) text.textContent = toggle.title;
    });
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
      const buttons = Array.from(popup.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
        .filter(control => !control.closest('[hidden]'));
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation(); this.closePopup(); restore();
      }
      else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) && buttons.length) {
        const active = this.activeElement;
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
      popup.querySelector<HTMLButtonElement>('button:not(:disabled):not(.jigsaw-help-toggle)') ??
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
    const active = this.activeElement;
    panel.remove();
    this.attributePanel = null;
    this.attributeTarget = null;
    this.attributePanelView.reset();
    this.host?.removeAttribute('data-attributes-open');
    this.toolbar.setAttributesOpen(false);
    this.toolbar.update(this.editor, this.context ?? this.editor.document.root);
    if (restore && !this.content?.contains(active) && !this.restoreSelection()) {
      const restored = this.savedSelection && this.restoreRenderedSelection?.(this.savedSelection);
      if (!restored && this.attributeOpener?.isConnected) this.attributeOpener.focus({ preventScroll: true });
    }
    this.attributeOpener = null;
  }

  private runHistory(action: 'undo' | 'redo'): void {
    this.editor[action]();
    this.update();
  }

  private dialog(key: TranslationKey): { dialog: HTMLDialogElement; body: HTMLElement; close: () => void } {
    const title = this.label(key);
    const dialog = node('dialog');
    dialog.setAttribute('aria-label', title);
    const header = node('header');
    const close = () => { dialog.close(); dialog.remove(); this.restoreSelection(); };
    const closeButton = this.button(this.label("close"), close, false, 'close');
    closeButton.className = 'jigsaw-dialog-close';
    const heading = node('h3', title);
    header.append(heading, closeButton);
    const body = node('div');
    dialog.append(header, body);
    this.localized.set(dialog, () => {
      const current = this.label(key);
      dialog.setAttribute('aria-label', current);
      heading.textContent = current;
      closeButton.title = this.label("close");
      closeButton.setAttribute('aria-label', closeButton.title);
    });
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(); });
    this.dialogs.append(dialog);
    return { dialog, body, close };
  }

  openAttributes(target: ComplexNode, focus?: Pick<AttributeField, 'name' | 'namespaceURI'>,
    bypassSemantic = false): void {
    if (this.editor.document.root.getComplexNode(target.uuid) !== target) {
      this.editor.emit('editError', 'This element is no longer available.');
      return;
    }
    const link = !bypassSemantic && this.editor.linkContext(target);
    if (link) {
      this.openLink(link);
      return;
    }
    const image = !bypassSemantic && this.editor.imageContext(target);
    if (image) {
      this.openImage(image);
      return;
    }
    const targets = attributePanelTargets(this.editor, target);
    if (!targets.length) {
      this.editor.emit('editError', this.label("noAttributesHere"));
      return;
    }
    this.closeAttributePanel(false);
    const active = this.activeElement;
    this.attributeOpener = active instanceof HTMLElement && !this.popup?.contains(active) ? active
      : this.content?.querySelector<HTMLElement>('[contenteditable="true"]') ?? null;
    this.rememberSelection();
    const panel = node('aside', undefined, 'jigsaw-attribute-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', this.label("attributes"));
    panel.tabIndex = -1;
    this.attributePanel = panel;
    this.attributeTarget = target;
    this.host?.setAttribute('data-attributes-open', '');
    this.toolbar.setAttributesOpen(true);
    const close = () => this.closeAttributePanel();
    const header = node('header');
    const closeButton = this.button(this.label("close"), close, false, 'close');
    closeButton.className = 'jigsaw-dialog-close';
    const moreButton = this.button(this.label('moreAttributes'), () => {
      this.attributePanelView.toggleMore(panel);
    }, false, 'more', true);
    moreButton.className = 'jigsaw-attribute-more-toggle';
    const actions = node('div', undefined, 'jigsaw-attribute-header-actions');
    actions.append(moreButton, closeButton);
    header.append(node('h3', this.label("attributes")), actions);
    this.localized.set(panel, () => {
      const title = this.label("attributes");
      panel.setAttribute('aria-label', title);
      header.querySelector('h3')!.textContent = title;
      closeButton.title = this.label("close");
      closeButton.setAttribute('aria-label', closeButton.title);
      moreButton.querySelector('span')!.textContent = this.label('moreAttributes');
      moreButton.title = this.label('moreAttributes');
      moreButton.setAttribute('aria-label', this.label('moreAttributes'));
    });
    const body = node('div');
    body.id = `jigsaw-attribute-body-${++nextAttributeInputId}`;
    moreButton.setAttribute('aria-controls', body.id);
    panel.append(header, body);
    panel.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
    });
    this.dialogs.append(panel);
    const focusInput = this.attributePanelView.render(body, target, focus, panel);
    const availableInput = Array.from(body.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      'input:not(:disabled), select:not(:disabled)')).find(input => !input.closest('[hidden]'));
    const initial = (focusInput && !focusInput.disabled ? focusInput : null) ?? availableInput ??
      (!moreButton.hidden ? moreButton : closeButton);
    initial.focus();
    if (initial === focusInput && focusInput instanceof HTMLInputElement && focusInput.type === 'text') focusInput.select();
  }

  private openLink(target: ComplexNode | null): void {
    this.linkImageDialogs.openLink(target);
  }

  private openImage(target: ComplexNode | null, parent?: ComplexNode, name?: string): void {
    this.linkImageDialogs.openImage(target, parent, name);
  }

  private applyTheme(): void {
    const dark = this.theme === 'dark' || (this.theme === 'system' && this.colorPreference?.matches);
    const host = this.host;
    if (host) host.dataset.colorScheme = dark ? 'dark' : 'light';
  }

  private enterViewport(): void {
    const host = this.content?.parentElement;
    if (!host || this.viewportPlaceholder) return;
    if (host.hasAttribute('popover') || typeof host.showPopover !== 'function') {
      this.editor.emit('editError', new Error(this.label("fullscreenUnavailable")));
      return;
    }
    const style = getComputedStyle(host);
    const placeholder = node('div');
    placeholder.setAttribute('aria-hidden', 'true');
    for (const property of ['width', 'height', 'box-sizing', 'margin-top', 'margin-right', 'margin-bottom',
      'margin-left', 'min-width', 'max-width', 'min-height', 'max-height', 'flex', 'order', 'align-self',
      'justify-self', 'grid-area', 'position', 'top', 'right', 'bottom', 'left']) {
      placeholder.style.setProperty(property, style.getPropertyValue(property));
    }
    placeholder.style.display = style.display.startsWith('inline') ? 'inline-block' : 'block';
    const view = host.ownerDocument.defaultView;
    this.viewportScroll = view ? { x: view.scrollX, y: view.scrollY } : null;
    this.viewportAncestorScroll = [];
    for (let ancestor = host.parentElement; ancestor; ancestor = ancestor.parentElement) {
      if (ancestor !== host.ownerDocument.body && ancestor !== host.ownerDocument.documentElement) {
        this.viewportAncestorScroll.push({ element: ancestor, x: ancestor.scrollLeft, y: ancestor.scrollTop });
      }
    }
    host.before(placeholder);
    this.viewportPlaceholder = placeholder;
    host.setAttribute('popover', 'manual');
    host.dataset.jigsawViewport = '';
    try {
      host.showPopover();
      this.updateViewportControl();
    } catch (error) {
      this.leaveViewport();
      const reason = error instanceof Error ? ` ${error.message}` : '';
      this.editor.emit('editError', new Error(`${this.label("fullscreenFailed")}${reason}`));
    }
  }

  private leaveViewport(): void {
    const placeholder = this.viewportPlaceholder;
    if (!placeholder) return;
    this.viewportPlaceholder = null;
    const host = this.content?.parentElement;
    if (host) {
      host.removeAttribute('popover');
      delete host.dataset.jigsawViewport;
    }
    placeholder.remove();
    const scroll = this.viewportScroll;
    this.viewportScroll = null;
    if (host?.isConnected) {
      for (const { element, x, y } of this.viewportAncestorScroll) {
        element.scrollLeft = x;
        element.scrollTop = y;
      }
      if (scroll) host.ownerDocument.defaultView?.scrollTo(scroll.x, scroll.y);
    }
    this.viewportAncestorScroll = [];
    this.updateViewportControl();
  }

  private openSettings(): void {
    this.settingsDialog.open();
  }

  private updateViewportControl(): void {
    const host = this.content?.parentElement;
    if (!host) return;
    const active = !!this.viewportPlaceholder;
    const unavailable = !active && (host.hasAttribute('popover') || typeof host.showPopover !== 'function');
    this.toolbar.setViewportState(active, unavailable);
  }

  private openHelp(): void {
    this.infoDialogs.openHelp();
  }

  private openInfo(): void {
    this.infoDialogs.openInfo();
  }

  private openAbout(): void {
    this.infoDialogs.openAbout();
  }

  private openFind(): void {
    openFindDialog({
      editor: this.editor,
      createDialog: (key) => this.dialog(key),
      label: this.label,
      translatedNode: (tag, key) => this.translatedNode(tag, key),
      button: (label, action) => this.button(label, action),
      localize: (element, refresh) => this.localized.set(element, refresh),
      rememberSelection: () => this.rememberSelection(),
    });
  }
}
