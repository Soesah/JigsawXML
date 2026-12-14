import { EditorSelection, JigsawEditor } from './jigsaw-editor';
import { EditorEvent } from './core/event-emitter';
import { DOMRenderer } from './renderer/dom-renderer';
import { ComplexNode } from './document/elements/complex-node';
import { AttributeField } from './document/attribute-edit';
import { EditorControls } from './ui/editor-controls';

export interface JigsawSaveDetail { xml: string }
export interface JigsawErrorDetail { message: string; error: unknown; phase: 'initialize' | 'render' | 'edit' }
export interface JigsawXMLEventMap {
  save: CustomEvent<JigsawSaveDetail>;
  error: CustomEvent<JigsawErrorDetail>;
  ready: CustomEvent<void>;
}

export class JigsawXML extends HTMLElement {
  private documents = { xml: '', schema: '', stylesheet: '', config: [] as unknown };
  private supplied = new Set<'xml' | 'schema' | 'stylesheet'>();
  private editor: JigsawEditor | null = null;
  private controls: EditorControls | null = null;
  private content: HTMLElement | null = null;
  private renderAlert: HTMLElement | null = null;
  private status: 'saving' | 'saved' | 'error' | null = null;
  private url = '';
  private generation = 0;
  private scheduled = false;
  private selectionListener = () => {
    const active = document.activeElement;
    if (active instanceof Element && active.matches('[data-jigsaw-attribute-owner]') && this.content?.contains(active)) return;
    const selection = document.getSelection();
    if (selection?.anchorNode && this.content?.contains(selection.anchorNode)) {
      this.editor?.handleSelectionChange(new Event('selectionchange'));
    }
  };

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

  get xml(): string { return this.documents.xml; }
  set xml(value: string) { this.documents.xml = value; this.supplied.add('xml'); this.schedule(); }
  get schema(): string { return this.documents.schema; }
  set schema(value: string) { this.documents.schema = value; this.supplied.add('schema'); this.schedule(); }
  get stylesheet(): string { return this.documents.stylesheet; }
  set stylesheet(value: string) { this.documents.stylesheet = value; this.supplied.add('stylesheet'); this.schedule(); }
  get config(): unknown { return this.documents.config; }
  set config(value: unknown) { this.documents.config = value; this.schedule(); }
  get saveStatus(): 'saving' | 'saved' | 'error' | null { return this.status; }
  set saveStatus(value: 'saving' | 'saved' | 'error' | null) {
    this.status = value;
    this.controls?.setSaveStatus(value);
  }
  get projectUrl(): string { return this.url; }
  set projectUrl(value: string) { this.url = value; this.controls?.setProjectUrl(value); }

  connectedCallback(): void {
    for (const property of ['xml', 'schema', 'stylesheet', 'config', 'saveStatus', 'projectUrl'] as const) {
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
    this.dispose();
  }

  save(): void {
    if (!this.editor) throw new Error('Jigsaw is not ready.');
    this.editor.save();
  }

  private schedule(): void {
    this.generation++;
    if (!this.isConnected || this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      if (!this.isConnected) return;
      void this.initialize(this.generation);
    });
  }

  private dispose(): void {
    document.removeEventListener('selectionchange', this.selectionListener);
    this.controls?.dispose();
    this.controls = null;
    this.editor = null;
    this.content = null;
    this.renderAlert = null;
  }

  private async initialize(generation: number): Promise<void> {
    this.dispose();
    this.replaceChildren();
    if (this.supplied.size < 3) return;
    try {
      if (typeof this.documents.xml !== 'string' || typeof this.documents.schema !== 'string' ||
          typeof this.documents.stylesheet !== 'string') {
        throw new TypeError('XML, schema and stylesheet must be strings.');
      }
      const editor = new JigsawEditor({ ...this.documents });
      await editor.ready;
      if (!this.isConnected || generation !== this.generation) return;
      this.editor = editor;
      const controls = new EditorControls(editor, (selection) => this.restoreSelection(selection));
      this.controls = controls;
      controls.setSaveStatus(this.status);
      controls.setProjectUrl(this.url);
      const content = document.createElement('div');
      content.className = 'jigsaw-content';
      this.content = content;
      this.append(controls.element, content, controls.breadcrumbs, controls.dialogs);
      controls.connect(content);
      editor.on('save', (event) => {
        this.dispatchEvent(new CustomEvent<JigsawSaveDetail>('save', {
          detail: { xml: String(event.data) }, bubbles: true, composed: true,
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
      editor.on('changedDocument', (event) => {
        this.render(event);
        controls.update();
      });
      document.addEventListener('selectionchange', this.selectionListener);
      if (!this.render()) return;
      controls.update();
      this.dispatchEvent(new CustomEvent('ready', { bubbles: true, composed: true }));
    } catch (error) {
      if (!this.isConnected || generation !== this.generation) return;
      this.reportError(error, 'initialize');
    }
  }

  private reportError(error: unknown, phase: JigsawErrorDetail['phase']): void {
    const message = error instanceof Error ? error.message : String(error);
    if (phase !== 'edit') {
      const alert = phase === 'render' && this.renderAlert ? this.renderAlert : document.createElement('div');
      alert.setAttribute('role', 'alert');
      alert.textContent = `Editor ${phase} failed: ${message}`;
      this.appendChild(alert);
      if (phase === 'render') this.renderAlert = alert;
    }
    this.dispatchEvent(new CustomEvent<JigsawErrorDetail>('error', {
      detail: { message, error, phase }, bubbles: true, composed: true,
    }));
  }

  private render(event?: EditorEvent): boolean {
    if (!this.editor || !this.content || !this.controls) return false;
    const editor = this.editor;
    const controls = this.controls;
    try {
      const renderer = new DOMRenderer(editor.document);
      const element = renderer.render(editor.getXHTML().documentElement, {
        keydown: editor.handleDomEvent.bind(editor),
        input: editor.handleInput.bind(editor),
        paste: editor.handlePaste.bind(editor),
        beforeInput: editor.handleBeforeInput.bind(editor),
        compositionStart: editor.handleCompositionStart.bind(editor),
        compositionEnd: editor.handleCompositionEnd.bind(editor),
        editAttribute: (node: ComplexNode, field: AttributeField) => controls.openAttributes(node, field),
        attributeLabel: (node, field) => `${controls.language === 'nl' ? 'Bewerk' : 'Edit'} ${editor.nodeConfig.getAttributePrettyName(
          node.name, node.namespaceURI, field.name, field.namespaceURI, field.qualifiedName)}`,
        directAttribute: {
          change: (node, field, value, before, after) => editor.setAttributeValue(node, field, value, before, after),
          command: command => { if (command === 'save') editor.save(); else editor[command](); },
          focus: node => editor.emit('changedFocus', node),
          error: message => editor.emit('editError', message),
        },
        locale: controls.language,
      }, editor.nodeConfig);
      this.content.replaceChildren(element);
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
      const inputs = Array.from(this.content?.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-jigsaw-attribute-owner]') ?? [])
        .filter(input => input.dataset.jigsawAttributeOwner === data.id &&
          input.dataset.jigsawAttributeName === data.attribute!.name &&
          (input.dataset.jigsawAttributeNamespace || null) === data.attribute!.namespaceURI);
      if (inputs.length !== 1) return false;
      const input = inputs[0];
      input.focus();
      if (input instanceof HTMLInputElement) input.setSelectionRange(
        Math.min(data.offset, input.value.length), Math.min(data.selectionEnd ?? data.offset, input.value.length));
      return true;
    }
    const elements = Array.from(this.content?.querySelectorAll<HTMLElement>('[data-editor-node-id]') ?? [])
      .filter((candidate) => candidate.dataset.editorNodeId === data.id);
    if (elements.length !== 1) return false;
    const element = elements[0];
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
    const pointAt = (position: number, preferNext = false): [Node, number] => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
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
      return last ? [last, last.textContent?.length ?? 0] : [element, 0];
    };
    const [start, startOffset] = pointAt(data.offset, data.selectionEnd !== undefined && data.selectionEnd > data.offset);
    const [end, endOffset] = pointAt(data.selectionEnd ?? data.offset);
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
