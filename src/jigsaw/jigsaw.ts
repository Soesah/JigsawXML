import { HTTPService } from './services/http.service';
import { VNodeRenderer } from './renderer/vnode-renderer';
import { EventEmitter } from './core/event-emitter';
import { EDITOR_NAMESPACE } from './core/info';
import { ComplexDocument } from './document/complex-document';
import {
  NodeConfiguration,
  NodeConfig,
} from './node-config/node-configuration';
import { DOMSelection } from './selection/selection';
import { KeyUtil } from './util/key.util';
import { EditTextCommand } from './document/commands/edit-text.command';
import { ComplexNode, ComplexNodes } from './document/elements/complex-node';
import { ComplexText } from './document/elements/complex-text';
import { isElement, isText } from './document/elements/complex-node-base';
import { ComplexAttribute } from './document/elements/complex-attribute';
import { createInsertableNode, insertionIndex } from './document/insertable-nodes';
import { ensureXsltProcessor, transformDocument } from './util/xslt';
import { SchemaType } from './schema/definition/schema-definition';
import { toRaw } from 'vue';

interface EditorSnapshot {
  root: ComplexNode;
  selection: { id: string; offset: number } | null;
}

export interface TextSearchOptions {
  /** Defaults to true; false uses JavaScript Unicode case folding, not locale rules. */
  caseSensitive?: boolean;
}

/** A literal, non-overlapping match in one model text node; offsets are UTF-16. */
export interface TextSearchMatch {
  readonly nodeId: string;
  readonly textIndex: number;
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

interface TextMatchContext {
  document: ComplexDocument;
  root: ComplexNode;
  parent: ComplexNode;
  node: ComplexText;
  value: string;
}

export class JigsawEditor extends EventEmitter {
  public document!: ComplexDocument;
  public nodeConfig!: NodeConfiguration;
  public enrichedXSL!: Document;
  public xhtml!: Document;
  public renderer!: VNodeRenderer;
  public readonly ready: Promise<void>;

  private http: HTTPService = new HTTPService();
  private undoStack: EditorSnapshot[] = [];
  private redoStack: EditorSnapshot[] = [];
  private pendingInput: EditorSnapshot | null = null;
  private composing = false;
  private compositionRecorded = false;
  private textMatches = new WeakMap<TextSearchMatch, TextMatchContext>();

  constructor(
    file: string,
    stylesheet: string,
    schema: string,
    config: string,
  ) {
    super();
    this.ready = this.load(file, stylesheet, schema, config);
  }

  public getPath() {
    return [this.document.root];
  }

  public getXHTML(): Document {
    if (this.enrichedXSL && this.document) {
      this.xhtml = transformDocument(this.enrichedXSL, this.document.getXML(true), 'render the XML document');
      return this.xhtml;
    } else {
      throw new Error('Error transforming XHTML');
    }
  }

  public getRenderer(): VNodeRenderer {
    if (this.document) {
      return new VNodeRenderer(this.document);
    } else {
      throw new Error('Jigsaw Renderer unable to initialize');
    }
  }

  public handleSelectionChange(evt: Event) {
    const selection = new DOMSelection(document.getSelection());

    this.emit('changedSelection', selection);

    const el = selection.getNode();
    if (el && el !== document) {
      const id = (el as Element).closest?.('[data-editor-node-id]')?.getAttribute('data-editor-node-id');
      if (id) {
        const node = this.document.getComplexNode(id);
        this.emit('changedFocus', node);

        return;
      }
    }

  }

  public handleDomEvent(evt: KeyboardEvent) {
    const el = evt.currentTarget as HTMLElement;
    if ((evt.ctrlKey || evt.metaKey) && !evt.altKey && !evt.isComposing) {
      const key = evt.key.toLowerCase();
      if (key === 'z' || key === 'y') {
        evt.preventDefault();
        evt.stopPropagation();
        if (key === 'y' || evt.shiftKey) this.redo();
        else this.undo();
        return;
      }
    }
    const key = evt.keyCode || ({ Enter: KeyUtil.EnterKey, Backspace: KeyUtil.BackspaceKey,
      Delete: KeyUtil.DeleteKey, Tab: KeyUtil.TabKey } as Record<string, number>)[evt.key];
    const id = el.getAttribute('data-editor-node-id');
    if (!id) return;
    evt.stopPropagation();
    const node = this.document.getComplexNode(id);
    this.emit('changedFocus', node);
    if (key === KeyUtil.TabKey) return;
    if (![KeyUtil.EnterKey, KeyUtil.BackspaceKey, KeyUtil.DeleteKey].includes(key)) return;
    const selection = document.getSelection();
    if (!selection || !selection.rangeCount) {
      if (key === KeyUtil.EnterKey) evt.preventDefault();
      return;
    }
    if (!selection.isCollapsed && key !== KeyUtil.EnterKey) return;
    const range = selection.getRangeAt(0);
    if (!el.contains(range.startContainer) && range.startContainer !== el) return;
    if (key === KeyUtil.EnterKey) {
      evt.preventDefault();
    }
    let target: Element | null = el;
    while (target) {
      const targetId = target.getAttribute('data-editor-node-id');
      if (!targetId) break;
      if (!target.contains(range.endContainer) && target !== range.endContainer) {
        target = target.parentElement?.closest('[data-editor-node-id]') ?? null;
        continue;
      }
      const candidate = this.document.getComplexNode(targetId);
      const prefix = range.cloneRange();
      prefix.selectNodeContents(target);
      prefix.setEnd(range.startContainer, range.startOffset);
      const offset = prefix.toString().length;
      if (target.textContent !== this.textValue(candidate)) break;
      if (key === KeyUtil.EnterKey) {
        prefix.setEnd(range.endContainer, range.endOffset);
        if (this.splitTextNode(candidate, offset, prefix.toString().length)) return;
      } else {
        const previous = key === KeyUtil.BackspaceKey;
        if (offset !== (previous ? 0 : this.textValue(candidate).length)) return;
        if (this.mergeTextNode(candidate, previous)) {
          evt.preventDefault();
          return;
        }
      }
      target = target.parentElement?.closest('[data-editor-node-id]') ?? null;
    }
    if (key !== KeyUtil.EnterKey) evt.preventDefault();
  }

  public handleInput(evt: Event) {
    evt.stopPropagation();
    const el = evt.currentTarget as HTMLElement;
    const id = el.getAttribute('data-editor-node-id');
    if (!id) return;
    const node = this.document.getComplexNode(id);
    const updates: Array<{ node: ComplexNode; children: Array<string | ComplexNode> }> = [];
    const collect = (model: ComplexNode, dom: Element): boolean => {
      const elements = model.childNodes.filter(isElement);
      const children: Array<string | ComplexNode> = [];
      let elementIndex = 0;
      let text = '';
      const flush = () => { if (text) children.push(text); text = ''; };
      for (const child of Array.from(dom.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE) {
          text += child.textContent ?? '';
        } else if (child instanceof Element && child.tagName === 'BR' && dom.childNodes.length === 1) {
          continue;
        } else if (child instanceof Element) {
          const index = elements.findIndex((element, i) =>
            i >= elementIndex && child.getAttribute('data-editor-node-id') === element.uuid,
          );
          if (index < 0) return false;
          flush();
          const element = elements[index];
          elementIndex = index + 1;
          if (!collect(element, child)) return false;
          children.push(element);
        } else return false;
      }
      flush();
      const remaining = children.filter((child): child is ComplexNode => child instanceof ComplexNode);
      if (remaining.length !== elements.length && !model.acceptsChildren(remaining)) return false;
      updates.push({ node: model, children });
      return true;
    };
    if (!collect(node, el)) {
      this.pendingInput = null;
      this.emit('changedDocument', { id, offset: 0 });
      this.emit('editError', 'This edit would change unsupported document structure.');
      return;
    }
    const signature = (children: Array<string | ComplexNode>) => JSON.stringify(children.map((child) =>
      typeof child === 'string' ? ['text', child] : ['element', child.uuid]));
    const changed = updates.some((update) => signature(update.children) !== signature(
      update.node.childNodes.map((child) => isText(child) ? child.value : child),
    ));
    if (!changed) {
      this.pendingInput = null;
      return;
    }
    if (!this.composing || !this.compositionRecorded) {
      this.recordHistory(this.pendingInput ?? this.snapshot());
      if (this.composing) this.compositionRecorded = true;
    }
    this.pendingInput = null;
    const command = new EditTextCommand();
    updates.forEach((update) => {
      const existing = update.node.childNodes.filter(isText);
      let index = 0;
      const children: ComplexNodes[] = update.children.map((child) => {
        if (typeof child !== 'string') return child;
        const text = existing[index++] ?? new ComplexText('', update.node, 0);
        command.execute(text, this.document, child);
        return text;
      });
      update.node.setChildNodes(children);
    });
    this.emit('editError', null);
  }

  public handleBeforeInput(evt: InputEvent) {
    evt.stopPropagation();
    if (evt.inputType === 'historyUndo' || evt.inputType === 'historyRedo') {
      evt.preventDefault();
      if (evt.inputType === 'historyUndo') this.undo();
      else this.redo();
      return;
    }
    const element = evt.currentTarget as HTMLElement;
    const selection = document.getSelection();
    if (selection?.rangeCount) {
      const range = selection.getRangeAt(0);
      if (!element.contains(range.startContainer) || !element.contains(range.endContainer)) {
        evt.preventDefault();
        this.emit('editError', 'The selection must be inside one editable element.');
        return;
      }
    }
    this.pendingInput = this.snapshot();
  }

  public handleCompositionStart() {
    this.composing = true;
    this.compositionRecorded = false;
  }

  public handleCompositionEnd() {
    this.composing = false;
    this.compositionRecorded = false;
  }

  public handlePaste(evt: ClipboardEvent) {
    evt.preventDefault();
    evt.stopPropagation();
    const element = evt.currentTarget as HTMLElement;
    const selection = document.getSelection();
    const text = evt.clipboardData?.getData('text/plain');
    if (text === undefined || !selection || !selection.rangeCount) {
      this.emit('editError', 'Unable to paste plain text.');
      return;
    }

    const range = selection.getRangeAt(0);
    if (!element.contains(range.startContainer) || !element.contains(range.endContainer)) {
      this.emit('editError', 'The selection must be inside one editable element.');
      return;
    }
    this.pendingInput = this.snapshot();
    range.deleteContents();
    const inserted = document.createTextNode(text);
    range.insertNode(inserted);
    range.setStartAfter(inserted);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    this.handleInput({ currentTarget: element, stopPropagation() {} } as unknown as Event);
  }

  public getInsertableNames(parent: ComplexNode): string[] {
    parent = toRaw(parent);
    if (toRaw(this.document.root).getComplexNode(parent.uuid) !== parent) return [];
    return this.document.schema.elements
      .filter((schema) => {
        const child = createInsertableNode(this.document.schema, schema.name, parent, [], schema.namespaceURI);
        return this.document.schema.elements.filter((item) => item.name === schema.name).length === 1 &&
          child !== null && insertionIndex(parent, child) !== null;
      })
      .map((schema) => schema.name);
  }

  public insertChild(parent: ComplexNode, name: string): boolean {
    parent = toRaw(parent);
    if (toRaw(this.document.root).getComplexNode(parent.uuid) !== parent) return false;
    if (!this.getInsertableNames(parent).includes(name)) return false;
    const schema = this.document.schema.elements.find((element) => element.name === name)!;
    const child = createInsertableNode(this.document.schema, name, parent, [], schema.namespaceURI);
    const index = child && insertionIndex(parent, child);
    if (!child || index === null) return false;
    const children = [...parent.childNodes];
    children.splice(index, 0, child);
    this.recordHistory(this.snapshot());
    parent.setChildNodes(children);
    this.emit('changedDocument', { id: child.uuid, offset: 0 });
    this.emit('changedFocus', child);
    return true;
  }

  public removeNode(node: ComplexNode): boolean {
    node = toRaw(node);
    if (toRaw(this.document.root).getComplexNode(node.uuid) !== node) return false;
    const parent = node.parentNode;
    if (!parent || !parent.canRemoveChild(node)) return false;
    this.recordHistory(this.snapshot());
    parent.setChildNodes(parent.childNodes.filter((child) => child !== node));
    this.emit('changedDocument', { id: parent.uuid, offset: 0 });
    this.emit('changedFocus', parent);
    return true;
  }

  /**
   * Call after ready. Searches only direct text of mixed or xs:string elements, like the renderer.
   * Never searches attributes or across text-node/element boundaries.
   * Returned matches belong to this editor and must not be copied before replacement.
   */
  public findText(query: string, options: TextSearchOptions = {}): TextSearchMatch[] {
    if (!query) return [];
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      options.caseSensitive === false ? 'giu' : 'gu');
    const matches: TextSearchMatch[] = [];
    const contexts = this.textMatches ??= new WeakMap<TextSearchMatch, TextMatchContext>();
    const visit = (parent: ComplexNode) => {
      parent.childNodes.forEach((node, textIndex) => {
        if (!isText(node)) {
          visit(node);
          return;
        }
        if (!parent.mixed && parent.schema.type !== SchemaType.String) return;
        pattern.lastIndex = 0;
        let found: RegExpExecArray | null;
        while ((found = pattern.exec(node.value))) {
          const match: TextSearchMatch = Object.freeze({
            nodeId: parent.uuid, textIndex, start: found.index,
            end: found.index + found[0].length, text: found[0],
          });
          contexts.set(match, {
            document: this.document, root: this.document.root, parent, node, value: node.value,
          });
          matches.push(match);
        }
      });
    };
    visit(this.document.root);
    return matches;
  }

  /**
   * Returns false for stale/foreign matches, no-ops, invalid XML text or active IME input.
   * Only mixed or xs:string content is editable. Preserves schema structure; XSD facets are unsupported.
   */
  public replaceText(match: TextSearchMatch, replacement: string): boolean {
    return this.replaceTextMatches([match], replacement) > 0;
  }

  /** Replaces a fresh search in one undo action; returns the number of changed occurrences. */
  public replaceAllText(query: string, replacement: string, options: TextSearchOptions = {}): number {
    return this.replaceTextMatches(this.findText(query, options), replacement);
  }

  private replaceTextMatches(matches: TextSearchMatch[], replacement: string): number {
    if (this.composing || /[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(replacement)) return 0;
    const updates = new Map<ComplexText, { value: string; matches: TextSearchMatch[] }>();
    let count = 0;
    for (const match of matches) {
      const context = this.textMatches?.get(match);
      if (!context || context.document !== this.document || context.root !== this.document.root ||
          this.document.root.getComplexNode(match.nodeId) !== context.parent ||
          (!context.parent.mixed && context.parent.schema.type !== SchemaType.String) ||
          context.parent.childNodes[match.textIndex] !== context.node ||
          context.node.parentNode !== context.parent || context.node.value !== context.value ||
          context.value.slice(match.start, match.end) !== match.text) return 0;
      if (match.text === replacement) continue;
      const update = updates.get(context.node) ?? { value: context.value, matches: [] };
      update.matches.push(match);
      updates.set(context.node, update);
      count++;
    }
    if (!count) return 0;
    // Work backwards within each text node so earlier offsets remain valid.
    updates.forEach((update) => {
      update.matches.sort((a, b) => b.start - a.start).forEach((match) => {
        update.value = update.value.slice(0, match.start) + replacement + update.value.slice(match.end);
      });
    });
    this.recordHistory(this.snapshot());
    this.pendingInput = null;
    const command = new EditTextCommand();
    updates.forEach((update, node) => command.execute(node, this.document, update.value));
    const first = matches.find((match) => match.text !== replacement)!;
    const parent = this.textMatches.get(first)!.parent;
    const offset = parent.childNodes.slice(0, first.textIndex).reduce((length, child) =>
      length + (isText(child) ? child.value.length : this.textValue(child).length), 0);
    this.emit('changedFocus', parent);
    this.emit('changedDocument', { id: parent.uuid, offset: offset + first.start + replacement.length });
    return count;
  }

  public save() {
    this.emit('save', new XMLSerializer().serializeToString(this.document.getXML()));
  }

  private textValue(node: ComplexNode): string {
    return node.childNodes.map((child) =>
      isText(child) ? child.value : this.textValue(child),
    ).join('');
  }

  private cloneNode(node: ComplexNode, parent: ComplexNode | null): ComplexNode {
    const copy = new ComplexNode(node.name, parent, node.schema, node.index, node.namespaceURI);
    copy.uuid = node.uuid;
    copy.setAttributes(node.attributes.map((attr) => new ComplexAttribute(attr.name, attr.value, attr.schema, attr.namespaceURI)));
    copy.setChildNodes(node.childNodes.map((child) => isText(child)
      ? new ComplexText(child.value, copy, child.index)
      : this.cloneNode(child, copy)));
    return copy;
  }

  public get canUndo(): boolean {
    return (this.undoStack?.length ?? 0) > 0;
  }

  public get canRedo(): boolean {
    return (this.redoStack?.length ?? 0) > 0;
  }

  private snapshot(): EditorSnapshot {
    const selection = document.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    const element = range?.startContainer.nodeType === Node.ELEMENT_NODE
      ? range.startContainer as Element : range?.startContainer.parentElement;
    const mapped = element?.closest('[data-editor-node-id]');
    const id = mapped?.getAttribute('data-editor-node-id');
    let position: EditorSnapshot['selection'] = null;
    if (range && mapped && id) {
      const prefix = range.cloneRange();
      prefix.selectNodeContents(mapped);
      prefix.setEnd(range.startContainer, range.startOffset);
      position = { id, offset: prefix.toString().length };
    }
    return { root: this.cloneNode(this.document.root, null), selection: position };
  }

  private recordHistory(snapshot: EditorSnapshot) {
    (this.undoStack ??= []).push(snapshot);
    this.redoStack = [];
    this.emit('changedHistory');
  }

  private restore(snapshot: EditorSnapshot) {
    this.document.root = snapshot.root;
    this.pendingInput = null;
    this.emit('editError', null);
    const target = snapshot.selection ?? { id: snapshot.root.uuid, offset: 0 };
    const node = this.document.root.getComplexNode(target.id) ?? this.document.root;
    this.emit('changedFocus', node);
    this.emit('changedDocument', { id: node.uuid, offset: Math.min(target.offset, this.textValue(node).length) });
    this.emit('changedHistory');
  }

  public undo() {
    const previous = this.undoStack?.pop();
    if (!previous) return;
    (this.redoStack ??= []).push(this.snapshot());
    this.restore(previous);
  }

  public redo() {
    const next = this.redoStack?.pop();
    if (!next) return;
    (this.undoStack ??= []).push(this.snapshot());
    this.restore(next);
  }

  private splitChildren(node: ComplexNode, offset: number): [ComplexNodes[], ComplexNodes[]] | null {
    const left: ComplexNodes[] = [];
    const right: ComplexNodes[] = [];
    let remaining = offset;
    for (const child of node.childNodes) {
      const length = isText(child) ? child.value.length : this.textValue(child).length;
      if (isText(child)) {
        const split = Math.max(0, Math.min(remaining, length));
        if (split) left.push(new ComplexText(child.value.slice(0, split), node, 0));
        if (split < length) right.push(new ComplexText(child.value.slice(split), node, 0));
      } else if (remaining <= 0) {
        right.push(this.cloneNode(child, node));
      } else if (remaining >= length) {
        left.push(this.cloneNode(child, node));
      } else {
        if (child.hasAttributes) return null;
        const halves = this.splitChildren(child, remaining);
        if (!halves || !child.acceptsChildren(halves[0]) || !child.acceptsChildren(halves[1])) return null;
        const first = new ComplexNode(child.name, node, child.schema, 0, child.namespaceURI);
        first.setAttributes(child.attributes.map((attr) => new ComplexAttribute(attr.name, attr.value, attr.schema, attr.namespaceURI)));
        first.uuid = child.uuid;
        first.setChildNodes(halves[0]);
        const second = new ComplexNode(child.name, node, child.schema, 0, child.namespaceURI);
        second.setAttributes(child.attributes.map((attr) => new ComplexAttribute(attr.name, attr.value, attr.schema, attr.namespaceURI)));
        second.setChildNodes(halves[1]);
        left.push(first);
        right.push(second);
      }
      remaining -= length;
    }
    return [left, right];
  }

  private splitTextNode(node: ComplexNode, start: number, end: number): boolean {
    const parent = node.parentNode;
    if (!parent || parent.mixed || !node.mixed || node.hasAttributes) return false;
    const tail = this.splitChildren(node, end);
    if (!tail) return false;
    const prefix = new ComplexNode(node.name, null, node.schema, 0, node.namespaceURI);
    prefix.setChildNodes(tail[0]);
    const head = this.splitChildren(prefix, start);
    if (!head || !node.acceptsChildren(head[0]) || !node.acceptsChildren(tail[1])) return false;
    const next = new ComplexNode(node.name, parent, node.schema, node.index + 1, node.namespaceURI);
    next.setAttributes(node.attributes.map((attr) => new ComplexAttribute(attr.name, attr.value, attr.schema, attr.namespaceURI)));
    const children = [...parent.childNodes];
    children.splice(node.index + 1, 0, next);
    if (!parent.acceptsChildren(children)) return false;
    this.recordHistory(this.snapshot());
    node.setChildNodes(head[0]);
    next.setChildNodes(tail[1]);
    parent.setChildNodes(children);
    this.emit('changedDocument', { id: next.uuid, offset: 0 });
    return true;
  }

  private mergeTextNode(node: ComplexNode, previous: boolean): boolean {
    const parent = node.parentNode;
    if (!parent || parent.mixed || !node.mixed) return false;
    const siblings = parent.elementChildNodes;
    const other = siblings[siblings.indexOf(node) + (previous ? -1 : 1)];
    if (!other || other.schema !== node.schema || !other.mixed) return false;
    const between = parent.childNodes.slice(Math.min(node.index, other.index) + 1, Math.max(node.index, other.index));
    if (between.some((child) => !isText(child) || child.value.trim() !== '')) return false;
    if (JSON.stringify(node.attributes.map((a) => [a.namespaceURI, a.name, a.value])) !==
        JSON.stringify(other.attributes.map((a) => [a.namespaceURI, a.name, a.value]))) return false;
    const first = previous ? other : node;
    const second = previous ? node : other;
    const offset = this.textValue(first);
    const children = [...first.childNodes, ...second.childNodes];
    const siblingsAfter = parent.childNodes.filter((child) => child !== second);
    if (!first.acceptsChildren(children) || !parent.acceptsChildren(siblingsAfter)) return false;
    this.recordHistory(this.snapshot());
    first.setChildNodes(children);
    parent.setChildNodes(siblingsAfter);
    this.emit('changedDocument', { id: first.uuid, offset: offset.length });
    return true;
  }

  private async load(
    file: string,
    stylesheet: string,
    schema: string,
    configfile: string,
  ) {
    const xml = await this.http.getDocument(file);
    const xsl = await this.http.getDocument(stylesheet);
    const xsd = await this.http.getDocument(schema);
    const config = await this.http.getJSON(configfile);
    await ensureXsltProcessor();

    // create a complex document representation of the xml
    this.document = new ComplexDocument(xml, xsd);
    this.nodeConfig = new NodeConfiguration(config as NodeConfig[]);

    // enrich the xsl to output uuids
    this.enrichedXSL = await this.enrichStylesheet(xsl);
    this.getXHTML();

    this.emit('initialized');
  }

  private async enrichStylesheet(xsl: Document): Promise<Document> {
    const checkPrefix = (element: Element) => {
      const editorPrefix = element.lookupNamespaceURI('editor');
      if (editorPrefix && editorPrefix !== EDITOR_NAMESPACE) {
        throw new Error('The stylesheet prefix "editor" is reserved for Jigsaw.');
      }
      Array.from(element.children).forEach(checkPrefix);
    };
    checkPrefix(xsl.documentElement);
    const exsl = await this.http.getDocument('/editor-xsl-transform.xsl');
    const result = transformDocument(exsl, xsl, 'enrich the XSL stylesheet');
    if (result.documentElement.namespaceURI !== 'http://www.w3.org/1999/XSL/Transform' ||
        !['stylesheet', 'transform'].includes(result.documentElement.localName)) {
      throw new Error('Failed to enrich the XSL stylesheet: the result is not an XSL stylesheet.');
    }
    return result;
  }
}
