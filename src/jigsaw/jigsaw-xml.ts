import { EditorSelection, JigsawEditor } from './jigsaw-editor';
import { EditorEvent } from './core/event-emitter';
import { DOMRenderer } from './renderer/dom-renderer';
import { ComplexNode } from './document/elements/complex-node';
import { AttributeField } from './document/attribute-edit';
import { EditorControls } from './ui/editor-controls';
import { loadResource, parseResourceConfig, ResourceKind, ResourceLoadError } from './services/resource-loader';
import { restoreTextSelection } from './util/text-selection';
import { isApprovedPresentationWrapper } from './util/presentation-wrapper';
import { Localization, TranslationCatalog } from './i18n';
import { ChangeHook, normalizeChangeHooks } from './change-hook';
import { installEditableNavigation } from './ui/editable-navigation';
import { JigsawPickerCapabilities, JigsawPickerSearchDetail } from './picker';
import { resolveSchemaResources } from './schema/schema-resources';
import { createAboutBrand } from './ui/about-brand';
import chromeStyles from './jigsaw-xml.css?inline';

let nextPlaceholderId = 0;

export interface JigsawSaveDetail { xml: string; revision: number }
export interface JigsawChangeDetail { xml: string; revision: number; dirty: boolean }
export interface JigsawDirtyChangeDetail { dirty: boolean; revision: number }
export interface JigsawValidationError { message: string; path?: readonly number[] }
export interface JigsawErrorDetail {
  message: string; error: unknown; phase: 'initialize' | 'render' | 'edit';
  resource?: ResourceKind;
  status?: number;
}
export interface JigsawXMLEventMap {
  save: CustomEvent<JigsawSaveDetail>;
  documentchange: CustomEvent<JigsawChangeDetail>;
  dirtychange: CustomEvent<JigsawDirtyChangeDetail>;
  'jigsaw-picker-search': CustomEvent<JigsawPickerSearchDetail>;
  error: CustomEvent<JigsawErrorDetail>;
  ready: CustomEvent<void>;
}

export class JigsawXML extends HTMLElement {
  static observedAttributes = ['xml-url', 'schema-url', 'stylesheet-url', 'config-url', 'locale'];
  private readonly chrome = this.attachShadow({ mode: 'open' });
  private readonly chromeStyle = document.createElement('style');
  private readonly contentSlot = document.createElement('slot');
  private readonly localization = new Localization();
  private hooks: readonly ChangeHook[] = [];
  private pickerSearch: JigsawPickerCapabilities = {};
  private includedSchemas: Readonly<Record<string, string>> = {};
  private readonly localizedAttributes = new WeakMap<HTMLElement, () => void>();
  private reflectingLocale = false;
  private documents = { xml: '', schema: '', stylesheet: '', config: [] as unknown };
  private loaded: Partial<typeof this.documents> = {};
  private supplied = new Set<ResourceKind>();
  private headers = new Headers();
  private headersError: Error | null = null;
  private loading: AbortController | null = null;
  private loadingPanel: { element: HTMLElement; refresh: () => void } | null = null;
  private editor: JigsawEditor | null = null;
  private controls: EditorControls | null = null;
  private content: HTMLElement | null = null;
  private renderAlert: HTMLElement | null = null;
  private status: 'saving' | 'saved' | 'error' | null = null;
  private url = '';
  private generation = 0;
  private readyGeneration = -1;
  private scheduled = false;
  private revisionSequence = 0;
  private currentRevision = 0;
  private currentXML = '';
  private savedXML = '';
  private acknowledgedRevision = 0;
  private pendingSaves = new Map<number, string>();
  private selectionListener = () => {
    const active = document.activeElement;
    if (active instanceof Element && active.matches('[data-jigsaw-attribute-owner]') && this.content?.contains(active)) return;
    const selection = document.getSelection();
    if (selection?.anchorNode && this.content?.contains(selection.anchorNode)) {
      this.editor?.handleSelectionChange(new Event('selectionchange'));
    }
  };

  constructor() {
    super();
    this.chromeStyle.textContent = chromeStyles
      .replace(/jigsaw-xml(\[[^\]]+\](?::popover-open)?)/g, ':host($1)')
      .replaceAll('jigsaw-xml', ':host');
    this.chrome.append(this.chromeStyle, this.contentSlot);
  }

  addEventListener<K extends keyof JigsawXMLEventMap>(
    type: K, listener: (this: JigsawXML, event: JigsawXMLEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener<K extends keyof HTMLElementEventMap>(
    type: K, listener: (this: HTMLElement, event: HTMLElementEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions): void;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions): void {
    if (listener) super.addEventListener(type, listener, options);
  }

  get xml(): string { return this.supplied.has('xml') ? this.documents.xml : this.loaded.xml ?? ''; }
  set xml(value: string | null) {
    this.documents.xml = value === null ? '' : value; this.setSupplied('xml', value !== null);
  }
  get schema(): string { return this.supplied.has('schema') ? this.documents.schema : this.loaded.schema ?? ''; }
  set schema(value: string | null) {
    this.documents.schema = value === null ? '' : value; this.setSupplied('schema', value !== null);
  }
  get stylesheet(): string { return this.supplied.has('stylesheet') ? this.documents.stylesheet : this.loaded.stylesheet ?? ''; }
  set stylesheet(value: string | null) {
    this.documents.stylesheet = value === null ? '' : value; this.setSupplied('stylesheet', value !== null);
  }
  get config(): unknown { return this.supplied.has('config') ? this.documents.config : this.loaded.config ?? []; }
  set config(value: unknown) { this.documents.config = value; this.setSupplied('config', value !== undefined); }
  get schemaIncludes(): Readonly<Record<string, string>> { return { ...this.includedSchemas }; }
  set schemaIncludes(value: Readonly<Record<string, string>> | undefined) {
    if (value !== undefined && (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.entries(value).some(([name, text]) => !name || typeof text !== 'string'))) {
      throw new TypeError('Schema includes must map schema locations to XML strings.');
    }
    this.includedSchemas = Object.fromEntries(Object.entries(value ?? {}));
    this.schedule();
  }
  get xmlUrl(): string { return this.getAttribute('xml-url') ?? ''; }
  set xmlUrl(value: string | null) { this.setURL('xml-url', value); }
  get schemaUrl(): string { return this.getAttribute('schema-url') ?? ''; }
  set schemaUrl(value: string | null) { this.setURL('schema-url', value); }
  get stylesheetUrl(): string { return this.getAttribute('stylesheet-url') ?? ''; }
  set stylesheetUrl(value: string | null) { this.setURL('stylesheet-url', value); }
  get configUrl(): string { return this.getAttribute('config-url') ?? ''; }
  set configUrl(value: string | null) { this.setURL('config-url', value); }
  get requestHeaders(): Headers { return new Headers(this.headers); }
  set requestHeaders(value: HeadersInit | undefined) {
    try { this.headers = new Headers(value); this.headersError = null; }
    catch { this.headersError = new TypeError('Invalid request headers.'); }
    this.schedule();
  }
  get saveStatus(): 'saving' | 'saved' | 'error' | null { return this.status; }
  set saveStatus(value: 'saving' | 'saved' | 'error' | null) {
    this.status = value;
    this.controls?.setSaveStatus(value);
  }
  get projectUrl(): string { return this.url; }
  set projectUrl(value: string) { this.url = value; this.controls?.setProjectUrl(value); }
  get changeHooks(): readonly ChangeHook[] { return this.hooks; }
  set changeHooks(value: readonly ChangeHook[]) {
    const hooks = normalizeChangeHooks(value);
    if (this.editor) this.editor.changeHooks = hooks;
    this.hooks = hooks;
  }
  get pickerCapabilities(): JigsawPickerCapabilities { return { ...this.pickerSearch }; }
  set pickerCapabilities(value: JigsawPickerCapabilities) {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.entries(value).some(([key, enabled]) =>
          !['link', 'image'].includes(key) || typeof enabled !== 'boolean')) {
      throw new TypeError('Picker capabilities must contain only boolean link and image search flags.');
    }
    this.pickerSearch = { ...value };
  }
  get locale(): string { return this.localization.locale; }
  set locale(value: string) {
    this.localization.locale = value;
    this.reflectingLocale = true;
    try { this.setAttribute('locale', this.localization.locale); }
    finally { this.reflectingLocale = false; }
    this.relocalizeAttributes();
    this.loadingPanel?.refresh();
    this.controls?.relocalize();
  }
  get translations(): TranslationCatalog { return this.localization.translations; }
  set translations(value: TranslationCatalog) {
    this.localization.translations = value;
    this.relocalizeAttributes();
    this.loadingPanel?.refresh();
    this.controls?.relocalize();
  }

  connectedCallback(): void {
    for (const property of ['xml', 'schema', 'stylesheet', 'config', 'xmlUrl', 'schemaUrl',
      'stylesheetUrl', 'configUrl', 'requestHeaders', 'saveStatus', 'projectUrl', 'locale', 'translations', 'changeHooks',
      'pickerCapabilities', 'schemaIncludes'] as const) {
      if (Object.prototype.hasOwnProperty.call(this, property)) {
        const value = Reflect.get(this, property);
        Reflect.deleteProperty(this, property);
        Reflect.set(this, property, value);
      }
    }
    this.schedule();
  }

  disconnectedCallback(): void {
    this.generation++;
    this.loading?.abort();
    this.dispose();
  }

  attributeChangedCallback(name: string, previous: string | null, value: string | null): void {
    if (name === 'locale') {
      if (this.reflectingLocale || previous === value) return;
      try { this.locale = value ?? 'en'; }
      catch (error) {
        this.reflectingLocale = true;
        try { if (previous === null) this.removeAttribute(name); else this.setAttribute(name, previous); }
        finally { this.reflectingLocale = false; }
        throw error;
      }
      if (value === null) {
        this.reflectingLocale = true;
        try { this.removeAttribute('locale'); } finally { this.reflectingLocale = false; }
      }
      return;
    }
    if (previous !== value) this.schedule();
  }

  private setURL(name: string, value: string | null): void {
    if (value === null) this.removeAttribute(name);
    else this.setAttribute(name, value);
  }

  private relocalizeAttributes(): void {
    this.content?.querySelectorAll<HTMLElement>('*').forEach(element => this.localizedAttributes.get(element)?.());
  }

  private setSupplied(resource: ResourceKind, supplied: boolean): void {
    if (supplied) this.supplied.add(resource);
    else this.supplied.delete(resource);
    this.schedule();
  }

  save(): void {
    if (!this.editor) throw new Error('Jigsaw is not ready.');
    this.editor.save();
  }

  getCurrentXML(): string {
    if (!this.editor) throw new Error('Jigsaw is not ready.');
    return new XMLSerializer().serializeToString(this.editor.document.getXML());
  }

  get dirty(): boolean { return !!this.editor && this.currentXML !== this.savedXML; }

  markSaved(revision: number): boolean {
    if (!this.editor || revision < this.acknowledgedRevision || !this.pendingSaves.has(revision)) return false;
    const wasDirty = this.dirty;
    this.savedXML = this.pendingSaves.get(revision)!;
    this.acknowledgedRevision = revision;
    for (const pending of this.pendingSaves.keys()) if (pending <= revision) this.pendingSaves.delete(pending);
    this.emitDirtyChange(wasDirty);
    return true;
  }

  setValidationErrors(revision: number, errors: readonly JigsawValidationError[]): boolean {
    if (!this.editor || this.readyGeneration !== this.generation || revision !== this.currentRevision) return false;
    if (!Array.isArray(errors)) throw new TypeError('Validation errors must be an array.');
    const resolved = errors.map(error => {
      if (!error || typeof error.message !== 'string' || !error.message.trim() ||
          (error.path !== undefined && (!Array.isArray(error.path) ||
            error.path.some((index: unknown) => typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0)))) {
        throw new TypeError('Each validation error needs a message and an optional element index path.');
      }
      let target: ComplexNode | null = error.path === undefined ? null : this.editor!.document.root;
      for (const index of error.path ?? []) {
        target = target?.elementChildNodes[index] ?? null;
        if (!target) throw new RangeError('Validation error path does not identify an XML element.');
      }
      return { message: error.message, target };
    });
    this.controls?.setValidationErrors(resolved);
    return true;
  }

  private emitDirtyChange(previous: boolean): void {
    if (previous !== this.dirty) this.dispatchEvent(new CustomEvent<JigsawDirtyChangeDetail>('dirtychange', {
      detail: { dirty: this.dirty, revision: this.currentRevision }, bubbles: true, composed: true,
    }));
  }

  private schedule(): void {
    this.generation++;
    this.loading?.abort();
    if (!this.isConnected || this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      if (!this.isConnected) return;
      void this.initialize(this.generation);
    });
  }

  private dispose(): void {
    this.clearLoadingPanel();
    document.removeEventListener('selectionchange', this.selectionListener);
    this.controls?.dispose();
    this.controls = null;
    this.editor = null;
    this.readyGeneration = -1;
    this.pendingSaves.clear();
    this.currentXML = '';
    this.savedXML = '';
    this.content = null;
    this.renderAlert = null;
  }

  private showLoadingPanel(): void {
    const element = document.createElement('div');
    element.className = 'jigsaw-loading';
    const body = document.createElement('div');
    body.className = 'jigsaw-about-content';
    const brand = createAboutBrand(this.localization, false);
    const creator = document.createElement('p');
    const status = document.createElement('p');
    status.className = 'jigsaw-loading-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    body.append(brand.element, creator, status);
    element.append(body);
    const refresh = () => {
      element.lang = this.localization.locale;
      brand.refresh();
      creator.textContent = this.localization.text('createdByFrontCrafterCarlGiesberts');
      status.textContent = this.localization.text('loading');
    };
    this.loadingPanel = { element, refresh };
    refresh();
    this.chrome.append(element);
  }

  private clearLoadingPanel(): void {
    this.loadingPanel?.element.remove();
    this.loadingPanel = null;
  }

  private async initialize(generation: number): Promise<void> {
    this.dispose();
    this.replaceChildren();
    this.chrome.replaceChildren(this.chromeStyle, this.contentSlot);
    this.loaded = {};
    const resources = ['xml', 'schema', 'stylesheet', 'config'] as const;
    const urls = { xml: this.xmlUrl, schema: this.schemaUrl, stylesheet: this.stylesheetUrl, config: this.configUrl };
    if (resources.some(resource => resource !== 'config' && !this.supplied.has(resource) && !urls[resource].trim())) return;
    const controller = new AbortController();
    this.loading = controller;
    this.showLoadingPanel();
    try {
      if (this.headersError) throw this.headersError;
      const documents = { ...this.documents, config: this.supplied.has('config') ? this.documents.config : [] as unknown };
      const pending = resources.filter(resource => !this.supplied.has(resource) && urls[resource].trim());
      if (pending.length) {
        await Promise.all(pending.map(async resource => {
          const text = await loadResource(resource, urls[resource], this.baseURI, this.headers, controller.signal,
            this.ownerDocument.location?.origin ?? 'null');
          if (resource === 'config') documents.config = parseResourceConfig(text);
          else documents[resource] = text;
        }));
      }
      if (controller.signal.aborted || !this.isConnected || generation !== this.generation) return;
      if (typeof documents.xml !== 'string' || typeof documents.schema !== 'string' ||
          typeof documents.stylesheet !== 'string') {
        throw new TypeError('XML, schema and stylesheet must be strings.');
      }
      const schemaBase = this.supplied.has('schema') ? this.baseURI : new URL(urls.schema, this.baseURI).href;
      const resolvedSchemas = await resolveSchemaResources(documents.schema, schemaBase,
        this.ownerDocument.location?.origin ?? 'null', this.headers, controller.signal, this.includedSchemas);
      if (controller.signal.aborted || !this.isConnected || generation !== this.generation) return;
      const editor = new JigsawEditor(resolvedSchemas ? { ...documents, resolvedSchemas } : documents);
      await editor.ready;
      if (!this.isConnected || generation !== this.generation) return;
      editor.changeHooks = this.hooks;
      this.loaded = documents;
      this.editor = editor;
      const controls = new EditorControls(editor, (selection) => this.restoreSelection(selection),
        this.localization, locale => { this.locale = locale; }, kind => this.pickerSearch[kind] === true);
      this.controls = controls;
      controls.setSaveStatus(this.status);
      controls.setProjectUrl(this.url);
      const content = document.createElement('div');
      content.className = 'jigsaw-content';
      installEditableNavigation(content);
      this.content = content;
      this.append(content);
      this.chrome.replaceChildren(this.chromeStyle, controls.element, this.contentSlot, controls.breadcrumbs, controls.dialogs);
      controls.connect(content);
      controls.relocalize();
      editor.on('save', (event) => {
        const xml = String(event.data);
        const revision = this.currentRevision;
        this.pendingSaves.set(revision, xml);
        this.dispatchEvent(new CustomEvent<JigsawSaveDetail>('save', {
          detail: { xml, revision }, bubbles: true, composed: true,
        }));
      });
      editor.on('editError', (event) => {
        controls.showError(event.data == null ? '' : event.data instanceof Error ? event.data.message : String(event.data),
          event.data instanceof Error ? 'error' : 'warning');
        if (event.data != null) this.reportError(event.data, 'edit');
      });
      editor.on('changedFocus', (event) => controls.setContext(event.data as ComplexNode));
      editor.on('changedSelection', () => controls.update());
      editor.on('changedHistory', () => controls.update());
      const trackChange = () => {
        if (this.editor !== editor) return;
        const previousDirty = this.dirty;
        const xml = this.getCurrentXML();
        if (xml === this.currentXML) return;
        controls.setValidationErrors([]);
        this.currentXML = xml;
        this.currentRevision = ++this.revisionSequence;
        const detail = { xml, revision: this.currentRevision, dirty: this.dirty };
        this.emitDirtyChange(previousDirty);
        this.dispatchEvent(new CustomEvent<JigsawChangeDetail>('documentchange', {
          detail, bubbles: true, composed: true,
        }));
      };
      editor.on('changedContent', trackChange);
      editor.on('changedDocument', (event) => {
        if (this.editor !== editor) return;
        this.render(event);
        controls.update();
        trackChange();
      });
      document.addEventListener('selectionchange', this.selectionListener);
      if (!this.render()) return;
      this.currentXML = this.getCurrentXML();
      this.savedXML = this.currentXML;
      this.currentRevision = ++this.revisionSequence;
      this.acknowledgedRevision = this.currentRevision;
      this.readyGeneration = generation;
      controls.update();
      this.clearLoadingPanel();
      this.dispatchEvent(new CustomEvent('ready', { bubbles: true, composed: true }));
    } catch (error) {
      if (controller.signal.aborted || !this.isConnected || generation !== this.generation) return;
      controller.abort();
      this.reportError(error, 'initialize');
    } finally {
      if (this.loading === controller) {
        this.loading = null;
        this.clearLoadingPanel();
      }
    }
  }

  private reportError(error: unknown, phase: JigsawErrorDetail['phase']): void {
    const message = error instanceof Error ? error.message : String(error);
    if (phase !== 'edit') {
      this.clearLoadingPanel();
      const alert = phase === 'render' && this.renderAlert ? this.renderAlert : document.createElement('div');
      alert.setAttribute('role', 'alert');
      alert.textContent = `Editor ${phase} failed: ${message}`;
      this.chrome.appendChild(alert);
      if (phase === 'render') this.renderAlert = alert;
    }
    this.dispatchEvent(new CustomEvent<JigsawErrorDetail>('error', {
      detail: { message, error, phase, ...(error instanceof ResourceLoadError
        ? { resource: error.resource, ...(error.status === undefined ? {} : { status: error.status }) } : {}) },
      bubbles: true, composed: true,
    }));
  }

  private render(event?: EditorEvent): boolean {
    if (!this.editor || !this.content || !this.controls) return false;
    const editor = this.editor;
    const controls = this.controls;
    try {
      const renderer = new DOMRenderer(editor.document, editor.presentationToken);
      const descriptions = document.createElement('div');
      descriptions.className = 'jigsaw-placeholder-descriptions';
      const placeholders = new Map<HTMLElement, {
        update: () => void; start: () => void; end: () => void; insert: () => void;
      }>();
      const element = renderer.render(editor.getXHTML().documentElement, {
        keydown: editor.handleDomEvent.bind(editor),
        input: editor.handleInput.bind(editor),
        paste: editor.handlePaste.bind(editor),
        beforeInput: editor.handleBeforeInput.bind(editor),
        compositionStart: editor.handleCompositionStart.bind(editor),
        compositionEnd: editor.handleCompositionEnd.bind(editor),
        registerPlaceholder: (element, node) => {
          const description = document.createElement('span');
          do { description.id = `jigsaw-placeholder-${++nextPlaceholderId}`; }
          while (document.getElementById(description.id));
          descriptions.append(description);
          const originalDescription = element.getAttribute('aria-describedby');
          let composing = false;
          const update = () => {
            const emptyContent = (container: Element): boolean => !container.textContent &&
              Array.from(container.children).every(child => child instanceof HTMLBRElement ||
                (isApprovedPresentationWrapper(child) && emptyContent(child)));
            const empty = emptyContent(element);
            element.toggleAttribute('data-jigsaw-placeholder-active',
              !composing && empty && element.hasAttribute('data-jigsaw-placeholder'));
          };
          const refresh = () => {
            const value = editor.nodeConfig.getNodePlaceholder(node.schema.name, node.namespaceURI, this.locale);
            if (value) {
              element.setAttribute('data-jigsaw-placeholder', value);
              description.textContent = value;
              element.setAttribute('aria-describedby', [originalDescription, description.id].filter(Boolean).join(' '));
            } else {
              element.removeAttribute('data-jigsaw-placeholder');
              description.textContent = '';
              if (originalDescription === null) element.removeAttribute('aria-describedby');
              else element.setAttribute('aria-describedby', originalDescription);
            }
            update();
          };
          placeholders.set(element, {
            update,
            start: () => { composing = true; update(); },
            end: () => { composing = false; queueMicrotask(update); },
            insert: () => {
              element.removeAttribute('data-jigsaw-placeholder-active');
              queueMicrotask(update);
            },
          });
          this.localizedAttributes.set(element, refresh);
          refresh();
        },
        editAttribute: (node: ComplexNode, field: AttributeField) => controls.openAttributes(node, field),
        attributeLabel: (node, field) => this.localization.text("editName", {
          name: editor.nodeConfig.getAttributePrettyName(node.name, node.namespaceURI, field.name, field.namespaceURI, field.qualifiedName),
        }),
        registerAttributeLocalization: (element, node, field, refresh) => {
          this.localizedAttributes.set(element, () => {
            element.setAttribute('aria-label', this.localization.text("editName", {
              name: editor.nodeConfig.getAttributePrettyName(node.name, node.namespaceURI, field.name, field.namespaceURI, field.qualifiedName),
            }));
            refresh?.();
          });
        },
        directAttribute: {
          change: (node, field, value, before, after) => editor.setAttributeValue(node, field, value, before, after),
          command: command => { if (command === 'save') editor.save(); else editor[command](); },
          focus: node => editor.emit('changedFocus', node),
          error: message => editor.emit('editError', message),
          choices: (node, field, anchor, choose) => controls.openAttributeChoices(node, field, anchor, choose),
          translate: this.localization.text.bind(this.localization),
        },
        locale: () => controls.language,
      }, editor.nodeConfig);
      const affectedPlaceholders = (event: Event) => {
        const target = event.target instanceof Element ? event.target : null;
        const selection = document.getSelection();
        const anchor = selection?.anchorNode;
        const selected = anchor instanceof Element ? anchor : anchor?.parentElement;
        const affected = new Set<HTMLElement>();
        if (target instanceof HTMLElement && placeholders.has(target)) affected.add(target);
        if (target && selected && target.contains(selected)) {
          for (let current: Element | null = selected; current && target.contains(current); current = current.parentElement) {
            if (current instanceof HTMLElement && placeholders.has(current)) affected.add(current);
          }
        }
        return [...affected].map(item => placeholders.get(item)!);
      };
      const composingPlaceholders = new Set<{ end: () => void }>();
      element.addEventListener('beforeinput', event => {
        if ((event as InputEvent).inputType.startsWith('insert')) {
          affectedPlaceholders(event).forEach(placeholder => placeholder.insert());
        }
      }, true);
      element.addEventListener('input', event => {
        affectedPlaceholders(event).forEach(placeholder => queueMicrotask(placeholder.update));
      }, true);
      element.addEventListener('compositionstart', event => {
        affectedPlaceholders(event).forEach(placeholder => {
          composingPlaceholders.add(placeholder);
          placeholder.start();
        });
      }, true);
      element.addEventListener('compositionend', () => {
        composingPlaceholders.forEach(placeholder => placeholder.end());
        composingPlaceholders.clear();
      }, true);
      controls.dismissPopup();
      this.content.replaceChildren(element);
      this.querySelector(':scope > .jigsaw-placeholder-descriptions')?.remove();
      this.content.after(descriptions);
      this.renderAlert?.remove();
      this.renderAlert = null;
      const language = editor.document.root.attributes.find((attribute) =>
        attribute.namespaceURI === 'http://www.w3.org/XML/1998/namespace' &&
        attribute.name.split(':').pop() === 'lang')?.value;
      if (language) this.content.lang = language;
      else this.content.removeAttribute('lang');
      if (event?.data) this.restoreSelection(event.data);
      return true;
    } catch (error) {
      this.reportError(error, 'render');
      return false;
    }
  }

  private restoreSelection(data: EditorSelection & {
    caretBoundary?: { id: string; side: 'before' | 'after' } }): boolean {
    if (data.attribute) {
      const inputs = Array.from(this.content?.querySelectorAll<HTMLElement>('[data-jigsaw-attribute-owner]') ?? [])
        .filter(input => input.dataset.jigsawAttributeOwner === data.id &&
          input.dataset.jigsawAttributeName === data.attribute!.name &&
          (input.dataset.jigsawAttributeNamespace || null) === data.attribute!.namespaceURI &&
          (input.dataset.jigsawAttributeSource || undefined) === data.attribute!.source &&
          (data.attribute!.source === undefined ||
            Number(input.dataset.jigsawAttributeOccurrence ?? 0) === data.attribute!.occurrence));
      if (inputs.length !== 1) return false;
      const input = inputs[0];
      input.focus();
      if (input instanceof HTMLInputElement) input.setSelectionRange(
        Math.min(data.offset, input.value.length), Math.min(data.selectionEnd ?? data.offset, input.value.length));
      else if (input.isContentEditable) restoreTextSelection(input, data.offset, data.selectionEnd);
      return true;
    }
    const elements = Array.from(this.content?.querySelectorAll<HTMLElement>('[data-editor-node-id]') ?? [])
      .filter((candidate) => candidate.dataset.editorNodeId === data.id);
    if (elements.length !== 1) return false;
    const element = elements[0];
    const endElements = data.endId
      ? Array.from(this.content?.querySelectorAll<HTMLElement>('[data-editor-node-id]') ?? [])
        .filter(candidate => candidate.dataset.editorNodeId === data.endId)
      : [element];
    if (endElements.length !== 1 || (data.endId && !(element.compareDocumentPosition(endElements[0]) & Node.DOCUMENT_POSITION_FOLLOWING))) {
      return false;
    }
    const endElement = endElements[0];
    element.focus();
    const range = document.createRange();
    if (data.caretBoundary) {
      const boundary = data.caretBoundary;
      const anchor = Array.from(element.children).find((child) =>
        child.getAttribute('data-editor-node-id') === boundary.id);
      if (anchor) {
        const text = document.createTextNode('');
        element.insertBefore(text, boundary.side === 'before' ? anchor : anchor.nextSibling);
        range.setStart(text, 0);
        range.collapse(true);
        const selection = document.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        return true;
      }
    }
    const pointAt = (target: HTMLElement, position: number, preferNext = false): [Node, number] => {
      const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
      let text = walker.nextNode();
      let last: Node | null = null;
      let remaining = Math.max(0, position);
      while (text) {
        const length = text.textContent?.length ?? 0;
        if (remaining < length || (remaining === length && !preferNext)) return [text, remaining];
        if (remaining === length) {
          const next = walker.nextNode();
          return next ? [next, 0] : [text, length];
        }
        remaining -= length;
        last = text;
        text = walker.nextNode();
      }
      return last ? [last, last.textContent?.length ?? 0] : [target, 0];
    };
    const [start, startOffset] = pointAt(element, data.offset,
      data.endId !== undefined || (data.selectionEnd !== undefined && data.selectionEnd > data.offset));
    const [end, endOffset] = pointAt(endElement, data.selectionEnd ?? data.offset);
    range.setStart(start, startOffset);
    range.setEnd(end, endOffset);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return true;
  }
}

if (!customElements.get('jigsaw-xml')) customElements.define('jigsaw-xml', JigsawXML);

declare global {
  interface HTMLElementTagNameMap { 'jigsaw-xml': JigsawXML }
}
