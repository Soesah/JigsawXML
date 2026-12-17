import { HTTPService } from './services/http.service';
import { readTextSelection, restoreTextSelection } from './util/text-selection';
import { isBlockContainer } from './util/block-container';
import { isApprovedPresentationWrapper, presentationParts } from './util/presentation-wrapper';
import { EventEmitter } from './core/event-emitter';
import { EDITOR_NAMESPACE } from './core/info';
import { ComplexDocument } from './document/complex-document';
import {
  NodeConfiguration,
  InlineRole,
  inlineRoles,
  BlockRole,
  TableRole,
  ElementMapping,
  EditorRole,
  validateConfiguredValue,
} from './node-config/node-configuration';
import { DOMSelection } from './selection/selection';
import { KeyUtil } from './util/key.util';
import { EditTextCommand } from './document/commands/edit-text.command';
import { ComplexNode, ComplexNodes } from './document/elements/complex-node';
import { ComplexText } from './document/elements/complex-text';
import { ComplexComment } from './document/elements/complex-comment';
import { ComplexProcessingInstruction } from './document/elements/complex-processing-instruction';
import { isProcessingInstruction, isElement, isText } from './document/elements/complex-node-base';
import { ComplexAttribute } from './document/elements/complex-attribute';
import { createInsertableNode, insertionIndex } from './document/insertable-nodes';
import { wordRangeAtCaret } from './util/word-range';
import { firstEditableTemplateNode, prepareInsertionTemplate } from './document/insertion-template';
import { completeChildren, supplyChildren } from './document/child-construction';
import { flattenRichListItem, parseRichPaste, RichBlock, RichInline, RichList, RichPaste, RichPasteError } from './document/rich-paste';
import { planTable, validMappedTableGeometry, TableAction, TableFailure, TablePlan } from './document/table-edit';
import { validTableGeometry } from './document/table-cells';
import { ensureXsltProcessor, transformDocument } from './util/xslt';
import { markBuiltinAttributeDispatch } from './util/xslt-attribute-dispatch';
import { markTextWrappers } from './util/xslt-text-wrapper';
import { UUIDUtil } from './util/uuid.util';
import { markAttributeCopyOutputs } from './util/xslt-attribute-copy';
import { SchemaAttributeUse, SchemaType } from './schema/definition/schema-definition';
import { SchemaElement } from './schema/definition/schema-element';
import { AttributeField, AttributeValue, attributeFields, attributeSignature, buildAttributes } from './document/attribute-edit';
import { parseXMLDocument } from './util/dom.util';
import { resolveSchemaIncludes } from './schema/schema-includes';
import type { ResolvedSchemas } from './schema/schema-resources';
import editorStylesheet from './assets/editor-xsl-transform.xsl?raw';
import { validateDocument } from './schema/schema-validation';
import { validateElementValue } from './schema/definition/schema-simple-type';
import { ChangeHook, ChangeOperation, ChangeSnapshot, ExpandedName, normalizeChangeHooks } from './change-hook';

export interface JigsawDocuments {
  xml: string;
  stylesheet: string;
  schema: string;
  schemaIncludes?: Readonly<Record<string, string>>;
  resolvedSchemas?: ResolvedSchemas;
  config: unknown;
}

export interface EditorSelection {
  id: string;
  offset: number;
  selectionEnd?: number;
  endId?: string;
  attribute?: { name: string; namespaceURI: string | null; source?: string; occurrence?: number };
}

interface EditorSnapshot {
  root: ComplexNode;
  selection: EditorSelection | null;
}

interface UnlistPlan {
  parent: ComplexNode;
  list: ComplexNode;
  children: ComplexNodes[];
  replacements: Array<{ item: ComplexNode; paragraph: ComplexNode }>;
  focus: ComplexNode;
}

interface BlockReplacementPlan {
  parent: ComplexNode;
  current: ComplexNode;
  replacement: ComplexNode;
  content: ComplexNode;
}
interface SelectedBlock { node: ComplexNode; mapped: boolean }

export type SectionAction = 'indentSection' | 'outdentSection';
export type BlockMoveDirection = 'up' | 'down';
export type SectionFailure = 'context' | 'boundary' | 'schema';
interface SectionMovePlan {
  action: SectionAction;
  section: ComplexNode;
  source: ComplexNode;
  target: ComplexNode;
  sourceChildren: ComplexNodes[];
  targetChildren: ComplexNodes[];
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

type InlinePlan =
  | { kind: 'wrap'; parent: ComplexNode; children: ComplexNodes[]; start: number; end: number }
  | { kind: 'unwrap'; parent: ComplexNode; children: ComplexNodes[]; start: number; end: number;
      caretBoundary?: { id: string; side: 'before' | 'after' } };

interface AdjacentBlockSelection {
  parent: ComplexNode;
  blocks: ComplexNode[];
  start: number;
  end: number;
}

export interface LinkInsertion {
  parent: ComplexNode;
  source: ComplexText;
  start: number;
  end: number;
  link: ComplexNode;
  original: string;
}

export interface ImageInsertion {
  parent: ComplexNode;
  image: ComplexNode;
  original: string;
}

export class JigsawEditor extends EventEmitter {
  public document!: ComplexDocument;
  public nodeConfig!: NodeConfiguration;
  public enrichedXSL!: Document;
  public readonly presentationToken = UUIDUtil.uuid4();
  public xhtml!: Document;
  public readonly ready: Promise<void>;

  private http: HTTPService = new HTTPService();
  private undoStack: EditorSnapshot[] = [];
  private redoStack: EditorSnapshot[] = [];
  private pendingInput: EditorSnapshot | null = null;
  private expectedTextInput: { element: HTMLElement; text: string } | null = null;
  private rejectedCrossBlockInput: EditorSnapshot | null = null;
  private inputTarget: HTMLElement | null = null;
  private composing = false;
  private compositionElement: HTMLElement | null = null;
  private codeBlockComposition: { id: string; value: string; data?: string } | null = null;
  private inlineBoundary: { parentId: string; id: string; side: 'before' | 'after' } | null = null;
  private hookFailure = false;
  private textMatches = new WeakMap<TextSearchMatch, TextMatchContext>();
  private hooks: readonly ChangeHook[] = [];
  private runningHooks = false;
  private templateCache = new Map<SchemaElement, Element | null>();

  get changeHookFailed(): boolean { return this.hookFailure; }
  get changeHooks(): readonly ChangeHook[] { return this.hooks ?? []; }
  set changeHooks(value: readonly ChangeHook[]) {
    if (this.runningHooks) throw new Error('Change hooks cannot be replaced while running.');
    this.hooks = normalizeChangeHooks(value);
  }

  constructor(documents: JigsawDocuments);
  constructor(file: string, stylesheet: string, schema: string, config: string);
  constructor(
    file: string | JigsawDocuments,
    stylesheet?: string,
    schema?: string,
    config?: string,
  ) {
    super();
    if (typeof file === 'string') {
      if (typeof stylesheet !== 'string' || typeof schema !== 'string' || typeof config !== 'string') {
        throw new TypeError('XML, stylesheet, schema and configuration URLs are required.');
      }
      this.ready = this.loadURLs(file, stylesheet, schema, config);
    } else {
      this.ready = this.loadDocuments(file);
    }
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
    if (evt.defaultPrevented || evt.isComposing || evt.keyCode === 229 || this.composing) return;
    this.hookFailure = false;
    const host = evt.currentTarget as HTMLElement;
    const selectionRange = document.getSelection()?.rangeCount ? document.getSelection()!.getRangeAt(0) : null;
    const selectionElement = selectionRange && (selectionRange.commonAncestorContainer instanceof Element
      ? selectionRange.commonAncestorContainer : selectionRange.commonAncestorContainer.parentElement);
    const mapped = selectionElement?.closest<HTMLElement>('[data-editor-node-id][contenteditable="true"]');
    const el = mapped && host.contains(mapped) && selectionRange &&
      mapped.contains(selectionRange.startContainer) && mapped.contains(selectionRange.endContainer) &&
      this.document.root.getComplexNode(mapped.dataset.editorNodeId ?? '') ? mapped : host;
    if ((evt.ctrlKey || evt.metaKey) && !evt.altKey && !evt.isComposing) {
      const key = evt.key.toLowerCase();
      if (key === 'z' || key === 'y') {
        evt.preventDefault();
        evt.stopPropagation();
        if (key === 'y' || evt.shiftKey) this.redo();
        else this.undo();
        return;
      }
      const inlineRole: Partial<Record<string, InlineRole>> = { b: 'bold', i: 'italic', u: 'underline' };
      const role = inlineRole[key];
      if (role && !evt.shiftKey && this.nodeConfig.getMappings(role).length) {
        evt.preventDefault();
        evt.stopPropagation();
        this.applyInline(role);
        return;
      }
    }
    const key = evt.keyCode || ({ Enter: KeyUtil.EnterKey, Backspace: KeyUtil.BackspaceKey,
      Delete: KeyUtil.DeleteKey, Tab: KeyUtil.TabKey } as Record<string, number>)[evt.key];
    const activeSelection = document.getSelection();
    if (activeSelection?.rangeCount && !activeSelection.isCollapsed && !evt.ctrlKey && !evt.metaKey && !evt.altKey) {
      const paragraphs = this.adjacentBlockSelection(activeSelection.getRangeAt(0));
      const remove = key === KeyUtil.BackspaceKey || key === KeyUtil.DeleteKey;
      const insert = Array.from(evt.key).length === 1 && evt.key >= ' ';
      if (paragraphs && (remove || insert)) {
        evt.preventDefault();
        evt.stopPropagation();
        if (!this.replaceAdjacentBlockSelection(paragraphs, remove ? '' : evt.key) && !this.hookFailure) {
          this.emit('editError', 'These blocks cannot be edited together without losing content or violating the schema.');
        }
        return;
      }
    }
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
      if (this.matchesRole(node, 'codeBlock')) {
        this.insertCodeBlockText(node, el, range, '\n');
        return;
      }
      const list = node.parentNode;
      if (selection.isCollapsed && this.matchesRole(node, 'paragraph') && list &&
          this.matchesRole(list, 'listItem') && list.elementChildNodes.at(-1) === node &&
          this.textValue(node) === '') {
        if (this.matchesRenderedModel(node, el) && this.advanceEmptyListParagraph(node)) return;
        if (!this.hookFailure) this.emit('editError',
          'This empty list paragraph cannot advance or exit the list without losing content or violating the schema.');
        return;
      }
      if (selection.isCollapsed && this.matchesRole(node, 'listItem') &&
          this.nodeConfig.getMappings('paragraph').length && list &&
          list.elementChildNodes.at(-1) === node &&
          node.childNodes.every(child => isText(child) && child.value === '')) {
        if (this.matchesRenderedModel(node, el) && this.exitEmptyListItem(node)) return;
        if (!this.hookFailure) this.emit('editError', 'This list item cannot be converted to a paragraph without changing the document structure.');
        return;
      }
      const section = node.parentNode;
      if (selection.isCollapsed && this.matchesRole(node, 'paragraph') && section &&
          this.matchesRole(section, 'section') && section.elementChildNodes.at(-1) === node &&
          node.childNodes.every(child => isText(child) && child.value === '')) {
        if (this.matchesRenderedModel(node, el) && this.insertSectionAfterEmptyParagraph(node)) return;
        if (!this.hookFailure) this.emit('editError',
          'A new section cannot be created here; the section or its editable content is not safely constructible or permitted.');
        return;
      }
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
        if (this.matchesRole(candidate, 'sectionHeading') && candidate.parentNode &&
            this.matchesRole(candidate.parentNode, 'section')) {
          if (selection.isCollapsed && this.matchesRenderedModel(candidate, target) &&
              this.splitSectionHeading(candidate, offset)) return;
          if (!this.hookFailure) this.emit('editError', 'This heading cannot be split into a paragraph without changing the document structure.');
          return;
        }
        if (this.splitTextNode(candidate, offset, prefix.toString().length) || this.hookFailure) return;
        if (target === el) {
          if (this.splitConfiguredItem(candidate, offset, prefix.toString().length) || this.hookFailure) return;
          const item = candidate.parentNode;
          const container = item?.parentNode;
          if (item && container && this.nodeConfig?.canSplitItem(
            { name: container.schema.name, namespaceURI: container.namespaceURI },
            { name: item.schema.name, namespaceURI: item.namespaceURI },
            { name: candidate.schema.name, namespaceURI: candidate.namespaceURI })) break;
          if (item && this.matchesRenderedModel(candidate, target) &&
              (this.splitTextNode(item, offset, prefix.toString().length, candidate) || this.hookFailure)) return;
        }
      } else {
        const previous = key === KeyUtil.BackspaceKey;
        if (offset !== (previous ? 0 : this.textValue(candidate).length)) return;
        if (this.mergeTextNode(candidate, previous)) {
          evt.preventDefault();
          return;
        }
        if (this.hookFailure) { evt.preventDefault(); return; }
        if (previous && candidate === node && !this.textValue(candidate) &&
            this.removeEmptyContainer(candidate, el, this.snapshot())) {
          evt.preventDefault();
          return;
        }
        if (this.hookFailure) { evt.preventDefault(); return; }
      }
      target = target.parentElement?.closest('[data-editor-node-id]') ?? null;
    }
    if (key !== KeyUtil.EnterKey) evt.preventDefault();
    this.emit('editError', key === KeyUtil.EnterKey
      ? 'A new item is not allowed at this position.'
      : 'These elements cannot be merged without changing the document structure.');
  }

  public handleInput(evt: Event) {
    evt.stopPropagation();
    if (this.rejectedCrossBlockInput) {
      if (!this.composing) this.restoreRejectedCrossBlockInput();
      return;
    }
    const element = this.inputTarget ?? evt.currentTarget as HTMLElement;
    this.inputTarget = null;
    if (this.composing) {
      this.compositionElement = element;
      return;
    }
    this.commitInput(element, evt instanceof InputEvent ? evt.inputType : '');
  }

  private commitInput(el: HTMLElement, inputType: string): void {
    this.hookFailure = false;
    const expectedInput = this.expectedTextInput;
    this.expectedTextInput = null;
    if (expectedInput?.element === el && inputType === 'insertText') {
      const actual = el.textContent ?? '';
      const expected = expectedInput.text;
      // Browsers may interchange spaces and NBSP while normalizing editable DOM.
      if (actual !== expected && actual.length === expected.length &&
          actual.split('').every((character, index) => character === expected[index] ||
            (character === '\u00a0' && expected[index] === ' ') ||
            (character === ' ' && expected[index] === '\u00a0'))) {
        const selection = readTextSelection(el);
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let offset = 0;
        while (walker.nextNode()) {
          const text = walker.currentNode as Text;
          const value = expected.slice(offset, offset + text.length);
          if (text.data !== value) text.data = value;
          offset += text.length;
        }
        if (selection) restoreTextSelection(el, selection.offset, selection.selectionEnd);
      }
    }
    const id = el.getAttribute('data-editor-node-id');
    if (!id) return;
    const node = this.document.getComplexNode(id);
    const composition = this.codeBlockComposition;
    this.codeBlockComposition = null;
    if (inputType === 'insertCompositionText' && composition?.id === id && composition.data &&
        el.childNodes.length === 1 && el.firstChild instanceof Text &&
        el.textContent === composition.value.slice(0, -1) + composition.data) {
      el.firstChild.data = composition.value + composition.data;
      const range = document.createRange();
      range.setStart(el.firstChild, el.firstChild.length);
      range.collapse(true);
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    const updates: Array<{ node: ComplexNode; children: Array<string | ComplexNode> }> = [];
    const collect = (model: ComplexNode, dom: Element): boolean => {
      if (!model.supportsDOMTextEditing) return false;
      const elements = model.childNodes.filter(isElement);
      const children: Array<string | ComplexNode> = [];
      let elementIndex = 0;
      let text = '';
      const flush = () => { if (text) children.push(text); text = ''; };
      const readChildren = (container: Element): boolean => {
        for (const child of Array.from(container.childNodes)) {
          if (child.nodeType === Node.TEXT_NODE) {
            text += child.textContent ?? '';
          } else if (child instanceof Element && child.tagName === 'BR' && !child.hasAttributes() &&
              (container.childNodes.length === 1 || (child === container.lastChild &&
                ['insertText', 'insertReplacementText', 'insertCompositionText', 'insertFromPaste'].includes(inputType)))) {
            continue;
          } else if (child instanceof Element && isApprovedPresentationWrapper(child)) {
            if (!readChildren(child)) return false;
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
        return true;
      };
      if (!readChildren(dom)) return false;
      flush();
      const remaining = children.filter((child): child is ComplexNode => child instanceof ComplexNode);
      if (elements.some((child) => !remaining.includes(child) && child.hasXMLMetadata)) return false;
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
    if (inputType === 'deleteContentBackward' && updates.length === 1 &&
        updates[0].node === node && updates[0].children.length === 0 && this.textValue(node) !== '' &&
        this.removeEmptyContainer(node, el, this.pendingInput ?? this.snapshot())) {
      return;
    }
    if (this.hookFailure) {
      const selection = this.pendingInput?.selection ?? { id, offset: 0 };
      this.pendingInput = null;
      this.emit('changedDocument', selection);
      return;
    }
    for (const update of updates) {
      const value = update.children.map((child) => typeof child === 'string' ? child : this.textValue(child)).join('');
      const error = this.nodeValueError(update.node, value);
      if (error) {
        const selection = this.pendingInput?.selection ?? { id, offset: 0 };
        this.pendingInput = null;
        this.emit('changedDocument', selection);
        this.emit('editError', `Element '${update.node.name}' ${error}.`);
        return;
      }
    }
    const signature = (children: Array<string | ComplexNode>) => JSON.stringify(children.map((child) =>
      typeof child === 'string' ? ['text', child] : ['element', child.uuid]));
    const changed = updates.some((update) => signature(update.children) !== signature(
      update.node.childNodes.flatMap((child): Array<string | ComplexNode> =>
        isText(child) ? [child.value] : isElement(child) ? [child] : []),
    ));
    if (!changed) {
      this.pendingInput = null;
      return;
    }
    const applyUpdates = (root: ComplexNode) => {
      updates.forEach((update) => {
        const current = root.getComplexNode(update.node.uuid)!;
        const existing = current.childNodes.filter(isText);
        let index = 0;
        const children: ComplexNodes[] = update.children.map((child) => {
          if (typeof child !== 'string') return root.getComplexNode(child.uuid)!;
          const text = existing[index++] ?? new ComplexText('', current, 0);
          text.value = child;
          return text;
        });
        if (!children.length && existing.length === 1 && existing[0].cdata) {
          existing[0].value = '';
          children.push(existing[0]);
        }
        current.setChildNodes(children);
      });
    };
    const derived = this.prepareChangeHooks(applyUpdates);
    if ('error' in derived) {
      const selection = this.pendingInput?.selection ?? { id, offset: 0 };
      this.pendingInput = null;
      this.emit('changedDocument', selection);
      this.emit('editError', derived.error);
      return;
    }
    const selection = derived.changes.length ? this.captureSelection() : null;
    this.recordHistory(this.pendingInput ?? this.snapshot());
    this.pendingInput = null;
    applyUpdates(this.document.root);
    this.applyChangeHooks(derived.changes);
    this.emit('editError', null);
    if (derived.changes.length) this.emit('changedDocument', selection ?? { id, offset: 0 });
    else this.emit('changedContent', null);
  }

  public handleBeforeInput(evt: InputEvent) {
    evt.stopPropagation();
    this.hookFailure = false;
    this.inputTarget = null;
    this.expectedTextInput = null;
    if (this.composing && /^(format|history)/.test(evt.inputType)) return;
    const format: Partial<Record<string, InlineRole>> = {
      formatBold: 'bold', formatItalic: 'italic', formatUnderline: 'underline', formatStrikeThrough: 'strikethrough',
    };
    const role = format[evt.inputType];
    if (role) {
      evt.preventDefault();
      if (this.nodeConfig.getMappings(role).length) this.applyInline(role);
      else this.emit('editError', 'This formatting is not configured for this document.');
      return;
    }
    if (evt.inputType === 'historyUndo' || evt.inputType === 'historyRedo') {
      evt.preventDefault();
      if (evt.inputType === 'historyUndo') this.undo();
      else this.redo();
      return;
    }
    let element = evt.currentTarget as HTMLElement;
    const selection = document.getSelection();
    const boundary = this.inlineBoundary;
    if (boundary) {
      this.inlineBoundary = null;
      const position = selection?.rangeCount && selection.isCollapsed ? selection.getRangeAt(0).startContainer : null;
      const adjacent = position instanceof Text && position.data === '' && position.parentElement === element
        ? boundary.side === 'after' ? position.previousSibling : position.nextSibling : null;
      const parent = this.document.root.getComplexNode(boundary.parentId);
      const anchor = parent?.elementChildNodes.find((child) => child.uuid === boundary.id);
      if (parent && anchor && element.getAttribute('data-editor-node-id') === parent.uuid &&
          adjacent instanceof Element && adjacent.getAttribute('data-editor-node-id') === anchor.uuid) {
        if (evt.inputType === 'insertText' && evt.data !== null && evt.cancelable &&
            !this.composing && !evt.isComposing) {
          evt.preventDefault();
          const index = anchor.index + (boundary.side === 'after' ? 1 : 0);
          const offset = parent.childNodes.slice(0, index).reduce((sum, child) =>
            sum + (isText(child) ? child.value.length : isElement(child) ? this.textValue(child).length : 0), 0);
          const children = [...parent.childNodes];
          children.splice(index, 0, new ComplexText(evt.data, parent, index));
          const value = evt.data;
          const derived = this.prepareChangeHooks(root => {
            const current = root.getComplexNode(parent.uuid)!;
            const staged = [...current.childNodes];
            staged.splice(index, 0, new ComplexText(value, current, index));
            current.setChildNodes(staged);
          });
          if ('error' in derived) { this.emit('editError', derived.error); return; }
          this.recordHistory(this.snapshot());
          parent.setChildNodes(children);
          this.applyChangeHooks(derived.changes);
          this.emit('editError', null);
          this.emit('changedDocument', { id: parent.uuid, offset: offset + evt.data.length });
          return;
        }
      }
    }
    if (selection?.rangeCount) {
      const range = selection.getRangeAt(0);
      const target = this.editingTarget(element, range);
      if (!target) {
        evt.preventDefault();
        this.pendingInput = null;
        const paragraphs = this.adjacentBlockSelection(range);
        const insert = evt.inputType === 'insertText' || evt.inputType === 'insertReplacementText';
        const remove = ['deleteContentBackward', 'deleteContentForward', 'deleteByCut', 'deleteContent'].includes(evt.inputType);
        if (paragraphs && evt.cancelable && !evt.isComposing && !this.composing &&
            (remove || (insert && evt.data !== null))) {
          if (this.replaceAdjacentBlockSelection(paragraphs, insert ? evt.data! : '') || this.hookFailure) return;
        } else if (!evt.cancelable) {
          this.rejectedCrossBlockInput = this.snapshot();
        }
        this.emit('editError', paragraphs
          ? 'These blocks cannot be edited together without losing content or violating the schema.'
          : 'The selection must be inside one mapped editable block.');
        return;
      }
      element = target;
    }
    if ((evt.inputType === 'insertParagraph' || evt.inputType === 'insertLineBreak') && evt.cancelable &&
        !evt.isComposing && !this.composing && selection?.rangeCount) {
      const id = element.getAttribute('data-editor-node-id');
      const node = id && this.document.root.getComplexNode(id);
      if (node && this.matchesRole(node, 'codeBlock')) {
        evt.preventDefault();
        this.insertCodeBlockText(node, element, selection.getRangeAt(0), '\n');
        return;
      }
    }
    if (evt.inputType === 'insertText' && evt.data && evt.cancelable && !evt.isComposing && !this.composing &&
        selection?.rangeCount && selection.isCollapsed) {
      const id = element.getAttribute('data-editor-node-id');
      const node = id && this.document.root.getComplexNode(id);
      if (node && this.matchesRole(node, 'codeBlock') && this.textValue(node).endsWith('\n')) {
        const range = selection.getRangeAt(0);
        const prefix = range.cloneRange();
        prefix.selectNodeContents(element);
        prefix.setEnd(range.startContainer, range.startOffset);
        if (prefix.toString().length === this.textValue(node).length) {
          evt.preventDefault();
          this.insertCodeBlockText(node, element, range, evt.data);
          return;
        }
      }
    }
    if (evt.inputType === 'insertText' && evt.data && evt.cancelable && !evt.isComposing && !this.composing &&
        selection?.rangeCount && selection.isCollapsed && this.tryListShortcut(evt, element, selection.getRangeAt(0))) return;
    if (evt.inputType === 'deleteContentBackward' && evt.cancelable && !evt.isComposing && !this.composing &&
        selection?.isCollapsed) {
      const id = element.getAttribute('data-editor-node-id');
      const node = id && this.document.root.getComplexNode(id);
      if (node && this.textValue(node) === '' && element.textContent === '' &&
          this.removeEmptyContainer(node, element, this.snapshot())) {
        evt.preventDefault();
        return;
      }
      if (this.hookFailure) { evt.preventDefault(); return; }
    }
    this.inputTarget = element;
    if (evt.inputType === 'insertText' && evt.data !== null && !evt.isComposing && !this.composing &&
        selection?.rangeCount) {
      const id = element.getAttribute('data-editor-node-id');
      const node = id && this.document.root.getComplexNode(id);
      const range = selection.getRangeAt(0);
      if (node && element.contains(range.startContainer) && element.contains(range.endContainer) &&
          this.matchesRenderedModel(node, element)) {
        const prefix = range.cloneRange();
        prefix.selectNodeContents(element);
        prefix.setEnd(range.startContainer, range.startOffset);
        const start = prefix.toString().length;
        const end = start + range.toString().length;
        const text = this.textValue(node);
        this.expectedTextInput = { element, text: text.slice(0, start) + evt.data + text.slice(end) };
      }
    }
    if (!this.composing || !this.pendingInput) this.pendingInput = this.snapshot();
  }

  private insertCodeBlockText(node: ComplexNode, element: HTMLElement, range: Range, inserted: string): void {
    const refuse = () => this.emit('editError', `This ${inserted === '\n' ? 'line break' : 'text'} cannot be inserted without changing the document structure.`);
    if (this.runningHooks || node.schema.valueType !== SchemaType.String || !node.supportsDOMTextEditing ||
        node.childNodes.length > 1 || node.childNodes.some(child => !isText(child)) ||
        !element.contains(range.startContainer) || !element.contains(range.endContainer) ||
        element.textContent !== this.textValue(node) ||
        Array.from(element.childNodes).some(child => child.nodeType !== Node.TEXT_NODE &&
          !(child instanceof HTMLBRElement && !child.hasAttributes() && element.childNodes.length === 1))) {
      refuse();
      return;
    }
    const prefix = range.cloneRange();
    prefix.selectNodeContents(element);
    prefix.setEnd(range.startContainer, range.startOffset);
    const start = prefix.toString().length;
    prefix.setEnd(range.endContainer, range.endOffset);
    const end = prefix.toString().length;
    const value = this.textValue(node);
    const splitsSurrogate = (offset: number) => offset > 0 && offset < value.length &&
      /[\uD800-\uDBFF]/.test(value[offset - 1]) && /[\uDC00-\uDFFF]/.test(value[offset]);
    if (splitsSurrogate(start) || splitsSurrogate(end)) { refuse(); return; }
    const next = `${value.slice(0, start)}${inserted}${value.slice(end)}`;
    const error = this.nodeValueError(node, next);
    if (error) { this.emit('editError', `Element '${node.name}' ${error}.`); return; }
    const stage = (root: ComplexNode) => {
      const current = root.getComplexNode(node.uuid)!;
      const text = current.childNodes.find(isText) ?? new ComplexText('', current, 0);
      text.value = next;
      current.setChildNodes([text]);
    };
    const derived = this.prepareChangeHooks(stage);
    if ('error' in derived) { this.emit('editError', derived.error); return; }
    this.recordHistory(this.snapshot());
    this.pendingInput = null;
    stage(this.document.root);
    this.applyChangeHooks(derived.changes);
    this.emit('editError', null);
    this.emit('changedFocus', node);
    this.emit('changedDocument', { id: node.uuid, offset: start + inserted.length });
  }

  public handleCompositionStart() {
    this.composing = true;
    this.compositionElement = null;
    this.pendingInput = this.snapshot();
    const selection = this.pendingInput.selection;
    const node = selection && this.document.root.getComplexNode(selection.id);
    const value = node && this.textValue(node);
    this.codeBlockComposition = node && value && value.endsWith('\n') &&
      selection.offset === value.length && (selection.selectionEnd ?? selection.offset) === selection.offset &&
      this.matchesRole(node, 'codeBlock') && node.supportsDOMTextEditing &&
      node.childNodes.length <= 1 && node.childNodes.every(isText)
      ? { id: node.uuid, value } : null;
  }

  public handleCompositionEnd(event?: CompositionEvent) {
    this.composing = false;
    if (this.rejectedCrossBlockInput) {
      this.restoreRejectedCrossBlockInput();
      return;
    }
    if (this.codeBlockComposition) this.codeBlockComposition.data = event?.data;
    const element = this.compositionElement;
    this.compositionElement = null;
    this.inputTarget = null;
    if (element) {
      this.commitInput(element, 'insertCompositionText');
      const id = element.getAttribute('data-editor-node-id');
      const node = id && this.document.root.getComplexNode(id);
      if (node) this.emit('changedFocus', node);
    } else if (!this.codeBlockComposition?.data) {
      this.codeBlockComposition = null;
      this.pendingInput = null;
    }
  }

  private editingTarget(element: HTMLElement, range: Range): HTMLElement | null {
    let target: HTMLElement | null = element;
    while (target) {
      const id = target.getAttribute('data-editor-node-id');
      if (!id || !this.document.root.getComplexNode(id)) return null;
      if (target.contains(range.startContainer) && target.contains(range.endContainer)) return target;
      target = target.parentElement?.closest<HTMLElement>('[data-editor-node-id][contenteditable="true"]') ?? null;
    }
    return null;
  }

  private restoreRejectedCrossBlockInput(): void {
    const snapshot = this.rejectedCrossBlockInput;
    this.rejectedCrossBlockInput = null;
    this.pendingInput = null;
    this.inputTarget = null;
    this.compositionElement = null;
    this.codeBlockComposition = null;
    if (snapshot) this.emit('changedDocument', snapshot.selection ?? { id: this.document.root.uuid, offset: 0 });
  }

  private adjacentBlockSelection(range: Range, preserveMetadata = false): AdjacentBlockSelection | null {
    if (range.collapsed) return null;
    const isBlock = (node: ComplexNode, element: Element): boolean => {
      if (this.matchesRole(node, 'paragraph') || this.matchesRole(node, 'listItem')) return true;
      const ancestor = element.parentElement?.closest('[contenteditable]');
      return ancestor?.getAttribute('contenteditable') !== 'true' &&
        ['block', 'flow-root', 'list-item', 'flex', 'grid'].includes(getComputedStyle(element).display);
    };
    const endpoint = (point: Node): { node: ComplexNode; element: HTMLElement } | null => {
      let element = (point instanceof Element ? point : point.parentElement)
        ?.closest<HTMLElement>('[data-editor-node-id][contenteditable="true"]') ?? null;
      while (element) {
        const node = this.document.root.getComplexNode(element.dataset.editorNodeId ?? '');
        if (node && isBlock(node, element)) return { node, element };
        element = element.parentElement?.closest<HTMLElement>('[data-editor-node-id][contenteditable="true"]') ?? null;
      }
      return null;
    };
    const first = endpoint(range.startContainer);
    const last = endpoint(range.endContainer);
    if (!first || !last || first.node === last.node || !first.node.parentNode ||
        first.node.parentNode !== last.node.parentNode || first.node.index >= last.node.index) return null;
    const parent = first.node.parentNode;
    if (parent.mixed && !this.matchesRole(first.node, 'paragraph') && !this.matchesRole(first.node, 'listItem')) return null;
    const siblings = parent.childNodes.slice(first.node.index, last.node.index + 1);
    if (siblings.some(node => isElement(node)
      ? node.schema !== first.node.schema || node.namespaceURI !== first.node.namespaceURI
      : parent.mixed || (isText(node)
        ? (node.cdata && !preserveMetadata) || !/^[\t\n\r ]*$/.test(node.value)
        : !preserveMetadata))) return null;
    const blocks = siblings.filter(isElement);
    const root = first.element.closest('jigsaw-xml') ?? range.commonAncestorContainer;
    const elements = root instanceof Element ? [root, ...Array.from(root.querySelectorAll<HTMLElement>('[data-editor-node-id]'))] : [];
    for (const block of blocks) {
      const matches = elements.filter(element => element.getAttribute('data-editor-node-id') === block.uuid);
      if (matches.length !== 1 || matches[0].getAttribute('contenteditable') !== 'true' ||
          !isBlock(block, matches[0]) || !this.matchesRenderedModel(block, matches[0], preserveMetadata)) return null;
    }
    const prefix = range.cloneRange();
    prefix.selectNodeContents(first.element);
    prefix.setEnd(range.startContainer, range.startOffset);
    const start = prefix.toString().length;
    prefix.selectNodeContents(last.element);
    prefix.setEnd(range.endContainer, range.endOffset);
    return { parent, blocks, start, end: prefix.toString().length };
  }

  public canSelectAcrossBlocks(range: Range): boolean {
    return this.adjacentBlockSelection(range, true) !== null;
  }

  private replaceAdjacentBlockSelection(selection: AdjacentBlockSelection, text: string): boolean {
    this.hookFailure = false;
    const { parent, blocks, start, end } = selection;
    const first = blocks[0];
    const last = blocks[blocks.length - 1];
    if (this.runningHooks || this.composing ||
        /[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(text)) return false;
    if (blocks.slice(1).some(block => block.hasAttributes || block.hasXMLMetadata)) return false;
    const before = this.splitChildren(first, start);
    const after = this.splitChildren(last, end);
    if (!before || !after) return false;
    const hasAttributes = (node: ComplexNodes): boolean => isElement(node) &&
      (node.attributes.length > 0 || node.childNodes.some(hasAttributes));
    if (before[1].some(hasAttributes) || after[0].some(hasAttributes) ||
        blocks.slice(1, -1).some(block => block.childNodes.some(hasAttributes))) return false;
    const children = [...before[0], ...(text ? [new ComplexText(text, first, 0)] : []), ...after[1]];
    const removed = new Set(blocks.slice(1));
    const siblings = parent.childNodes.filter(child => !isElement(child) || !removed.has(child));
    if (!first.acceptsChildren(children) || !parent.acceptsChildren(siblings)) return false;
    const stage = (root: ComplexNode) => {
      this.stageChildren(root.getComplexNode(first.uuid)!, children);
      this.stageChildren(root.getComplexNode(parent.uuid)!, siblings.map(child =>
        isElement(child) && child.uuid === first.uuid ? root.getComplexNode(first.uuid)! : child));
    };
    const staged = this.cloneNode(this.document.root, null);
    stage(staged);
    if (!this.validStagedRoot(staged)) return false;
    const derived = this.structuralChangeHooks(stage);
    if (!derived) return false;
    this.recordHistory(this.snapshot());
    this.pendingInput = null;
    first.setChildNodes(children);
    parent.setChildNodes(siblings);
    this.applyChangeHooks(derived);
    this.emit('editError', null);
    this.emit('changedFocus', first);
    this.emit('changedDocument', { id: first.uuid, offset: start + text.length });
    return true;
  }

  public handlePaste(evt: ClipboardEvent) {
    evt.preventDefault();
    evt.stopPropagation();
    let element = evt.currentTarget as HTMLElement;
    const selection = document.getSelection();
    const text = evt.clipboardData?.getData('text/plain');
    if (this.composing || text === undefined || !selection || !selection.rangeCount) {
      this.emit('editError', new Error('Unable to paste plain text.'));
      return;
    }

    const range = selection.getRangeAt(0);
    const target = this.editingTarget(element, range);
    if (!target) {
      const paragraphs = this.adjacentBlockSelection(range);
      const html = Array.from(evt.clipboardData?.types ?? []).includes('text/html')
        ? evt.clipboardData!.getData('text/html') : '';
      if (paragraphs && html) {
        try {
          this.pasteRichContent(element, range, parseRichPaste(html), paragraphs);
        } catch (error) {
          if (!(error instanceof RichPasteError)) throw error;
          this.emit('editError', error);
        }
        return;
      }
      if (paragraphs && !html &&
          (this.replaceAdjacentBlockSelection(paragraphs, text) || this.hookFailure)) return;
      if (paragraphs) {
        this.emit('editError', 'These blocks cannot be edited together without losing content or violating the schema.');
        return;
      }
      this.emit('editError', 'The selection must be inside one mapped editable block.');
      return;
    }
    element = target;
    const html = Array.from(evt.clipboardData?.types ?? []).includes('text/html')
      ? evt.clipboardData!.getData('text/html') : '';
    if (html) {
      try {
        this.pasteRichContent(element, range, parseRichPaste(html));
      } catch (error) {
        if (!(error instanceof RichPasteError)) throw error;
        this.emit('editError', error);
      }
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
    this.inputTarget = null;
    this.commitInput(element, 'insertFromPaste');
  }

  private pasteRichContent(element: HTMLElement, range: Range, paste: RichPaste,
    paragraphs?: AdjacentBlockSelection): void {
    const fail = (message: string): never => { throw new RichPasteError(`Rich paste: ${message}`); };
    if (this.runningHooks || this.composing) return fail('another edit is in progress.');
    const id = element.getAttribute('data-editor-node-id');
    const current = paragraphs?.blocks[0] ?? (id && this.document.root.getComplexNode(id));
    if (!current || (!paragraphs && !this.matchesRenderedModel(current, element))) {
      return fail('the selection cannot be safely mapped to XML.');
    }
    let start: number;
    let end: number;
    if (paragraphs) {
      start = paragraphs.start;
      end = paragraphs.end;
      if (paragraphs.blocks.slice(1).some(block => block.hasAttributes || block.hasXMLMetadata)) {
        return fail('the selected blocks contain protected XML metadata or attributes.');
      }
    } else {
      const before = range.cloneRange();
      before.selectNodeContents(element);
      before.setEnd(range.startContainer, range.startOffset);
      start = before.toString().length;
      end = start + range.toString().length;
    }
    const lastSelected = paragraphs?.blocks[paragraphs.blocks.length - 1] ?? current;
    const tail = this.splitChildren(lastSelected, end);
    if (!tail) return fail('the selection cannot preserve the existing XML.');
    const prefix = paragraphs ? current : new ComplexNode(current.name, null, current.schema, 0, current.namespaceURI);
    if (!paragraphs) prefix.setChildNodes(tail[0]);
    const head = this.splitChildren(prefix, start);
    const containsAttributes = (node: ComplexNodes): boolean => isElement(node) &&
      (node.attributes.length > 0 || node.childNodes.some(containsAttributes));
    if (!head || head[1].some(containsAttributes) || (paragraphs &&
        (tail[0].some(containsAttributes) ||
          paragraphs.blocks.slice(1, -1).some(block => block.childNodes.some(containsAttributes))))) {
      return fail('the selection contains protected XML attributes.');
    }

    const mapped = (role: InlineRole | BlockRole | 'bulletList' | 'orderedList' | 'listItem' |
      'section' | 'sectionHeading' | TableRole, parent: ComplexNode): ComplexNode => {
      const mapping = this.mappingFor(role, parent);
      if (!mapping) return fail(`the '${role}' role is not configured.`);
      return this.createInsertionNode(parent, mapping.name, mapping.namespaceURI, [], true) ??
        fail(`'${role}' cannot be constructed in this location.`);
    };
    const fill = (node: ComplexNode, content: ComplexNodes[], defaults = true): ComplexNode => {
      const result = this.constructChildren(node, content, defaults);
      if ('error' in result) return fail(result.error);
      node.setChildNodes(result.children);
      return node;
    };
    const makeInline = (parent: ComplexNode, parts: RichInline[]): ComplexNodes[] => parts.flatMap(part => {
      if (typeof part === 'string') {
        if (/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(part)) {
          return fail('text contains invalid XML characters.');
        }
        return [new ComplexText(part, parent, 0)];
      }
      let child: ComplexNode;
      if (part.role === 'link') {
        const mapping = this.mappingFor('link', parent);
        const attribute = this.nodeConfig.getLinkAttribute(mapping);
        if (!mapping || !attribute) return makeInline(parent, part.children);
        const definitions = this.document.schema.childElements(parent.schema).filter(schema =>
          schema.name === mapping.name && schema.namespaceURI === mapping.namespaceURI);
        if (definitions.length !== 1) return makeInline(parent, part.children);
        const prefix = mapping.namespaceURI && parent.namespaceURI === mapping.namespaceURI && parent.name.includes(':')
          ? `${parent.name.split(':')[0]}:` : '';
        const template = this.templateElement(definitions[0]);
        child = template ? this.document.parseComplexNode(template, parent, 0)
          : new ComplexNode(`${prefix}${mapping.name}`, parent, definitions[0], 0, mapping.namespaceURI);
        const fields = attributeFields(child, this.nodeConfig);
        const url = fields.find(field => field.name === attribute.name && field.namespaceURI === attribute.namespaceURI);
        if (!url?.editable || fields.some(field => field.required && field !== url && !field.present)) {
          return makeInline(parent, part.children);
        }
        const result = buildAttributes(child, fields.filter(field => field.editable).map(field => ({
          name: field.name, namespaceURI: field.namespaceURI, present: field === url || field.present,
          value: field === url ? part.href ?? '' : field.value,
        })), this.nodeConfig);
        if ('error' in result) return fail(result.error);
        child.setAttributes(result.attributes);
      } else {
        const mapping = this.mappingFor(part.role, parent);
        const candidate = mapping && this.createInsertionNode(parent, mapping.name, mapping.namespaceURI, [], true);
        if (!candidate) return makeInline(parent, part.children);
        child = candidate;
      }
      const children = makeInline(child, part.children);
      if (!child.mixed && child.schema.valueType !== SchemaType.String) {
        return fail(`'${part.role}' cannot contain the pasted content.`);
      }
      fill(child, children);
      return [child];
    });

    const acceptsParagraphFragment = !!paragraphs || this.matchesRole(current, 'paragraph') || this.matchesRole(current, 'listItem');
    const inline = paste.inline ?? (acceptsParagraphFragment && paste.blocks?.length === 1 &&
      paste.blocks[0].kind === 'text' && paste.blocks[0].role === 'paragraph' ? paste.blocks[0].children : undefined);
    let parent: ComplexNode;
    let children: ComplexNodes[];
    let focus: ComplexNode;
    let offset: number;
    let removedSiblings: { parent: ComplexNode; children: ComplexNodes[] } | null = null;
    if (inline) {
      if (!inline.length && range.collapsed) return;
      const inserted = makeInline(current, inline);
      const completed = this.constructChildren(current, [...head[0], ...inserted, ...tail[1]]);
      if ((!current.mixed && inserted.some(isElement)) || 'error' in completed) {
        return fail('inline content is not allowed in this element.');
      }
      children = completed.children;
      parent = current;
      focus = current;
      if (paragraphs) {
        const removed = new Set(paragraphs.blocks.slice(1));
        const siblings = paragraphs.parent.childNodes.filter(child => !isElement(child) || !removed.has(child));
        if (!paragraphs.parent.acceptsChildren(siblings)) return fail('the selected blocks cannot be merged by the schema.');
        removedSiblings = { parent: paragraphs.parent, children: siblings };
      }
      offset = start + inserted.reduce((sum, child) =>
        sum + (isText(child) ? child.value.length : isElement(child) ? this.textValue(child).length : 0), 0);
    } else {
      const blockParent = current.parentNode;
      if (!blockParent || (blockParent.mixed && !this.isBlockContainer(blockParent)) ||
          current.hasAttributes || this.isTableStructure(current)) {
        return fail('blocks cannot replace this element without losing XML.');
      }
      const blocks = paste.blocks ?? [];
      const makeText = (role: BlockRole | 'sectionHeading', owner: ComplexNode, parts: RichInline[]) => {
        const block = mapped(role, owner);
        const content = makeInline(block, parts);
        if (!block.mixed && content.some(isElement)) {
          return fail(`'${role}' cannot contain the pasted content.`);
        }
        fill(block, content);
        return block;
      };
      const makeBlock = (block: RichBlock, owner: ComplexNode, simplifyNested: boolean): ComplexNode => {
        if (block.kind === 'text') return makeText(block.role, owner, block.children);
        if (block.kind === 'table') {
          if (!block.valid) return fail('the table has unsupported spans or sections.');
          const table = mapped('table', owner);
          if (this.tableMapping(table)?.grid) return fail('pasting wrapped or CALS tables is not supported.');
          const sections: ComplexNode[] = [];
          for (const group of block.groups) {
            const section = mapped(group.header ? 'tableHeader' : 'tableBody', table);
            const rows = group.rows.map(cells => {
              const row = mapped('tableRow', section);
              const contents = cells.map(cell => {
                const target = mapped(group.header ? 'tableHeaderCell' : 'tableCell', row);
                const fields = attributeFields(target, this.nodeConfig);
                for (const [name, value] of [['colspan', cell.colspan], ['rowspan', cell.rowspan]] as const) {
                  if (value > 1 && !fields.some(field => field.namespaceURI === null && field.name === name && field.editable)) {
                    return fail(`table ${name} is not supported.`);
                  }
                }
                const attributes = buildAttributes(target, fields.filter(field => field.editable).map(field => {
                  const value = field.namespaceURI === null && field.name === 'colspan' ? cell.colspan
                    : field.namespaceURI === null && field.name === 'rowspan' ? cell.rowspan : 1;
                  return { name: field.name, namespaceURI: field.namespaceURI,
                    present: value > 1 || field.present, value: value > 1 ? String(value) : field.value };
                }), this.nodeConfig);
                if ('error' in attributes) return fail(attributes.error);
                target.setAttributes(attributes.attributes);
                let recipient = target;
                if (!target.mixed && target.schema.valueType !== SchemaType.String) {
                  fill(target, []);
                  const candidates = target.elementChildNodes.filter(child => this.matchesRole(child, 'paragraph'));
                  const preferred = this.nodeConfig.getDefaultChild(
                    { name: target.schema.name, namespaceURI: target.namespaceURI });
                  const selected = candidates.filter(child => child.schema.name === preferred?.name &&
                    child.namespaceURI === preferred.namespaceURI);
                  if (candidates.length !== 1 && selected.length !== 1) return fail('the table cell text target is ambiguous.');
                  recipient = selected[0] ?? candidates[0];
                }
                fill(recipient, makeInline(recipient, cell.children));
                return target;
              });
              fill(row, contents);
              return row;
            });
            fill(section, rows);
            sections.push(section);
          }
          if (!validTableGeometry(sections)) return fail('the table has invalid cell geometry.');
          const header = block.groups[0].header ? sections.shift() : undefined;
          const body = sections.shift();
          if (!body) return fail('the table requires a body.');
          const rows = [ ...body.childNodes, ...sections.flatMap(section => section.childNodes) ];
          fill(body, rows, false);
          const children = header ? [header, body] : [body];
          fill(table, children);
          return table;
        }
        const list = mapped(block.role, owner);
        const items: ComplexNode[] = [];
        const addItem = (segments: RichList['items'][number]): void => {
          let item = mapped('listItem', list);
          let content: ComplexNodes[] = [];
          let added = false;
          let previousFlattenedList = false;
          const finishItem = () => {
            fill(item, content, !added);
            if (!added) items.push(item);
            added = true;
          };
          const appendInline = (children: RichInline[]) => {
            if (item.mixed || item.schema.valueType === SchemaType.String) {
              content.push(...makeInline(item, children));
            } else if (children.length) content.push(makeText('paragraph', item, children));
          };
          for (const segment of segments) {
            if (segment.kind === 'inline') {
              appendInline(previousFlattenedList && segment.children.length ? ['\n', ...segment.children] : segment.children);
              if (segment.children.length) previousFlattenedList = false;
            } else {
              try {
                if (simplifyNested) return fail('nested lists are being simplified.');
                content.push(makeBlock(segment, item, simplifyNested));
                previousFlattenedList = false;
              } catch (error) {
                if (!(error instanceof RichPasteError)) throw error;
                finishItem();
                segment.items.forEach(addItem);
                item = items[items.length - 1];
                content = [...item.childNodes];
                added = true;
                previousFlattenedList = true;
              }
            }
          }
          finishItem();
        };
        block.items.forEach(addItem);
        fill(list, items);
        return list;
      };
      const buildBlocks = (owner: ComplexNode, index: number, level: number,
        flattened: ReadonlySet<number>, simplifiedLists: ReadonlySet<number>): [ComplexNode[], number] => {
        const output: ComplexNode[] = [];
        while (index < blocks.length) {
          const block = blocks[index];
          const heading = block.kind === 'text' && /^heading[1-6]$/.test(block.role);
          const headingLevel = heading && block.kind === 'text' ? Number(block.role.slice(-1)) : 0;
          if (heading && headingLevel <= level) break;
          const headingMapping = heading && block.kind === 'text' ? this.mappingFor(block.role, owner) : undefined;
          if (block.kind === 'list' && flattened.has(index)) {
            block.items.forEach(item => output.push(makeText('paragraph', owner, flattenRichListItem(item))));
            index++;
          } else if (block.kind === 'table' && flattened.has(index)) {
            for (const group of block.groups) for (const row of group.rows) {
              const parts: RichInline[] = [];
              row.forEach((cell, cellIndex) => {
                if (cellIndex) parts.push('\t');
                parts.push(...cell.children);
              });
              output.push(makeText('paragraph', owner, parts));
            }
            index++;
          } else if (heading && block.kind === 'text' && flattened.has(index)) {
            output.push(makeText('paragraph', owner, block.children));
            index++;
          } else if (heading && block.kind === 'text' &&
              (!headingMapping || !this.createInsertionNode(owner, headingMapping.name, headingMapping.namespaceURI, [], true))) {
            const section = mapped('section', owner);
            const title = makeText('sectionHeading', section, block.children);
            const [body, next] = buildBlocks(section, index + 1, headingLevel, flattened, simplifiedLists);
            const parts = [title, ...body];
            fill(section, parts);
            output.push(section);
            index = next;
          } else {
            output.push(makeBlock(block, owner, simplifiedLists.has(index)));
            index++;
          }
        }
        return [output, index];
      };
      const makeFragment = (parts: ComplexNodes[], source: ComplexNode, retainId: boolean) => {
        const fragment = retainId ? new ComplexNode(source.name, blockParent, source.schema, 0, source.namespaceURI)
          : this.createSplitNode(source, blockParent);
        if (!fragment) return fail('the surrounding XML cannot be reconstructed.');
        if (retainId) {
          fragment.uuid = source.uuid;
          fragment.setAttributes(source.attributes.map(attribute =>
            new ComplexAttribute(attribute.name, attribute.value, attribute.schema, attribute.namespaceURI)));
        }
        fill(fragment, parts, !retainId);
        return fragment;
      };
      const plan = (flattened: ReadonlySet<number>, simplifiedLists: ReadonlySet<number>) => {
        const [inserted, consumed] = buildBlocks(blockParent, 0, 0, flattened, simplifiedLists);
        if (!inserted.length || consumed !== blocks.length) return fail('the pasted blocks cannot be placed here.');
        const fragments: ComplexNode[] = [];
        if (head[0].length) fragments.push(makeFragment(head[0], current, true));
        fragments.push(...inserted);
        if (tail[1].length) fragments.push(makeFragment(tail[1], lastSelected, !!paragraphs || !head[0].length));
        const children = [...blockParent.childNodes];
        if (paragraphs) {
          const removed = new Set(paragraphs.blocks.slice(1));
          for (let index = children.length - 1; index > current.index; index--) {
            const child = children[index];
            if (isElement(child) && removed.has(child)) children.splice(index, 1);
          }
        }
        children.splice(current.index, 1, ...fragments);
        if (!blockParent.acceptsChildren(children) && !head[0].length && !tail[1].length && !current.childNodes.length) {
          children.splice(current.index, 0, current);
        }
        if (!blockParent.acceptsChildren(children)) return fail('the pasted blocks do not fit the schema at this position.');
        const staged = this.cloneNode(this.document.root, null);
        this.stageChildren(staged.getComplexNode(blockParent.uuid)!, children);
        if (!this.validStagedRoot(staged)) return fail('the result violates the schema or configured values.');
        return { children, inserted };
      };
      const tryPlan = (flattened: ReadonlySet<number>, simplifiedLists: ReadonlySet<number>) => {
        try { return { result: plan(flattened, simplifiedLists) }; }
        catch (error) {
          if (!(error instanceof RichPasteError)) throw error;
          return { error };
        }
      };
      const headings = blocks.flatMap((block, index) =>
        block.kind === 'list' || block.kind === 'table' ||
        (block.kind === 'text' && /^heading[1-6]$/.test(block.role)) ? [index] : []);
      const simplifiedLists = new Set(blocks.flatMap((block, index) => block.kind === 'list' ? [index] : []));
      const original = tryPlan(new Set(), new Set());
      let chosen = original.result;
      if (!chosen && simplifiedLists.size) chosen = tryPlan(new Set(), simplifiedLists).result;
      if (chosen && !original.result) {
        for (const index of [...simplifiedLists].slice(0, Math.min(64, Math.max(1, Math.floor(50000 / blocks.length))))) {
          simplifiedLists.delete(index);
          const candidate = tryPlan(new Set(), simplifiedLists).result;
          if (candidate) chosen = candidate;
          else simplifiedLists.add(index);
        }
      }
      if (!chosen && headings.length) {
        let flattened = new Set(headings);
        chosen = tryPlan(flattened, simplifiedLists).result;
        // Each candidate validates the staged document; bound work on large clipboard fragments.
        const limit = Math.min(64, Math.max(1, Math.floor(50000 / blocks.length)));
        let attempts = 0;
        if (!chosen) {
          const candidates: Array<{ kept: number[]; next: number }> = [{ kept: [], next: 0 }];
          while (candidates.length && attempts < limit && !chosen) {
            const candidate = candidates.shift()!;
            for (let i = candidate.next; i < headings.length && attempts < limit; i++) {
              const kept = [...candidate.kept, headings[i]];
              const trial = new Set(headings);
              kept.forEach(index => trial.delete(index));
              attempts++;
              const result = tryPlan(trial, simplifiedLists).result;
              if (result) { chosen = result; flattened = trial; break; }
              candidates.push({ kept, next: i + 1 });
            }
          }
        }
        if (chosen) {
          for (const index of headings) {
            if (!flattened.has(index)) continue;
            if (attempts >= limit) break;
            flattened.delete(index);
            attempts++;
            const candidate = tryPlan(flattened, simplifiedLists).result;
            if (candidate) chosen = candidate;
            else flattened.add(index);
          }
          for (const index of [...simplifiedLists]) {
            if (attempts >= limit) break;
            simplifiedLists.delete(index);
            attempts++;
            const candidate = tryPlan(flattened, simplifiedLists).result;
            if (candidate) chosen = candidate;
            else simplifiedLists.add(index);
          }
        }
      }
      if (!chosen) {
        if (blocks.some(block => block.kind === 'table' || block.kind === 'list') &&
            blocks.every(block => block.kind === 'table' || block.kind === 'list' ||
              (block.kind === 'text' && block.role === 'paragraph'))) {
          const parts: RichInline[] = [];
          let hasLine = false;
          for (const block of blocks) {
            if (block.kind === 'text') {
              if (hasLine) parts.push('\n');
              parts.push(...block.children);
              hasLine = true;
            } else if (block.kind === 'list') {
              for (const item of block.items) {
                if (hasLine) parts.push('\n');
                parts.push(...flattenRichListItem(item));
                hasLine = true;
              }
            } else {
              for (const group of block.groups) for (const row of group.rows) {
                if (hasLine) parts.push('\n');
                row.forEach((cell, index) => {
                  if (index) parts.push('\t');
                  parts.push(...cell.children);
                });
                hasLine = true;
              }
            }
          }
          this.pasteRichContent(element, range, { inline: parts }, paragraphs);
          return;
        }
        if (!headings.length) throw original.error;
        return fail('no safe schema-valid placement was found for the pasted content.');
      }
      children = chosen.children;
      parent = blockParent;
      const last = chosen.inserted[chosen.inserted.length - 1];
      const lastEditable = (node: ComplexNode): ComplexNode =>
        node.elementChildNodes.length ? lastEditable(node.elementChildNodes[node.elementChildNodes.length - 1]) : node;
      focus = lastEditable(last);
      offset = this.textValue(focus).length;
    }
    const stage = (root: ComplexNode) => {
      this.stageChildren(root.getComplexNode(parent.uuid)!, children);
      if (removedSiblings) {
        this.stageChildren(root.getComplexNode(removedSiblings.parent.uuid)!, removedSiblings.children.map(child =>
          isElement(child) && child.uuid === parent.uuid ? root.getComplexNode(parent.uuid)! : child));
      }
    };
    const staged = this.cloneNode(this.document.root, null);
    stage(staged);
    if (!this.validStagedRoot(staged)) return fail('the result violates the schema or configured values.');
    const derived = this.structuralChangeHooks(stage);
    if (!derived) return;
    this.recordHistory(this.snapshot());
    this.pendingInput = null;
    parent.setChildNodes(children);
    if (removedSiblings) removedSiblings.parent.setChildNodes(removedSiblings.children);
    this.applyChangeHooks(derived);
    this.emit('editError', null);
    this.emit('changedFocus', focus);
    this.emit('changedDocument', { id: focus.uuid, offset });
  }

  private inlinePlan(role: InlineRole): InlinePlan | 'noop' | null {
    const plan = this.buildInlinePlan(role);
    if (plan === 'noop') return plan;
    return plan && !this.valueTreeError(plan.parent, plan.children) ? plan : null;
  }

  // Whole-block replacement moves metadata unchanged; text edits cannot map its boundaries.
  private matchesRenderedModel(model: ComplexNode, dom: Element, preserveMetadata = false): boolean {
    if (!preserveMetadata && model.hasXMLMetadata) return false;
    const modelParts: Array<string | ComplexNode> = [];
    const append = <T>(parts: Array<string | T>, value: string | T) => {
      if (typeof value === 'string' && typeof parts[parts.length - 1] === 'string') {
        parts[parts.length - 1] = (parts[parts.length - 1] as string) + value;
      } else if (value !== '') parts.push(value);
    };
    model.childNodes.forEach((child) => {
      if (isText(child)) append(modelParts, child.value);
      else if (isElement(child)) append(modelParts, child);
    });
    const domParts = presentationParts(dom, child => child.getAttribute('data-editor-node-id'),
      isApprovedPresentationWrapper);
    return !!domParts && modelParts.length === domParts.length && modelParts.every((part, index) => {
      const rendered = domParts[index];
      if (typeof part === 'string') return typeof rendered === 'string' && part === rendered;
      return rendered instanceof Element && rendered.getAttribute('data-editor-node-id') === part.uuid &&
        this.matchesRenderedModel(part, rendered, preserveMetadata);
    });
  }

  private buildInlinePlan(role: InlineRole): InlinePlan | 'noop' | null {
    const selection = document.getSelection();
    if (!this.nodeConfig.getMappings(role).length || !selection?.rangeCount || this.composing) return null;
    const range = selection.getRangeAt(0);
    const mapped = (node: Node) => (node instanceof Element ? node : node.parentElement)
      ?.closest('[data-editor-node-id]') ?? null;
    const activeElement = (point: Node): Element | null => {
      let current = mapped(point);
      while (current) {
        const id = current.getAttribute('data-editor-node-id');
        const candidate = id && this.document.root.getComplexNode(id);
        if (candidate && this.matchesRole(candidate, role)) return current;
        current = current.parentElement?.closest('[data-editor-node-id]') ?? null;
      }
      return null;
    };
    const active = activeElement(range.startContainer);
    const sharedActive = active && active === activeElement(range.endContainer) ? active : null;
    const initialElement = sharedActive ?? mapped(range.commonAncestorContainer);
    if (!initialElement ||
        initialElement.getAttribute('contenteditable') !== 'true') return null;
    let element: Element = initialElement;
    if (selection.isCollapsed && !sharedActive) {
      let candidate = this.document.root.getComplexNode(element.getAttribute('data-editor-node-id')!);
      while (candidate && !this.nodeConfig.isBlockElement(candidate.schema.name, candidate.namespaceURI) &&
          candidate.parentNode?.mixed && !this.isBlockContainer(candidate.parentNode)) {
        const parent: Element | null | undefined = element.parentElement?.closest('[data-editor-node-id]');
        if (!parent || parent.getAttribute('data-editor-node-id') !== candidate.parentNode.uuid ||
            parent.getAttribute('contenteditable') !== 'true') return null;
        candidate = candidate.parentNode;
        element = parent;
      }
    }
    const id = element.getAttribute('data-editor-node-id');
    const node = id && this.document.root.getComplexNode(id);
    if (!node || !this.matchesRenderedModel(node, element)) return null;
    const prefix = range.cloneRange();
    prefix.selectNodeContents(element);
    prefix.setEnd(range.startContainer, range.startOffset);
    const start = prefix.toString().length;
    const end = start + range.toString().length;
    const semantic = this.nodeConfig.getMappings(role)[0];
    const mapping = this.matchesRole(node, role) ? { name: node.schema.name, namespaceURI: node.namespaceURI }
      : this.mappingFor(role, node) ??
        (semantic && this.formattedRange(node, start, end, semantic, role) ? semantic : undefined);
    if (!mapping) return null;
    if (node.schema.name === mapping.name && node.namespaceURI === mapping.namespaceURI) {
      if (!node.parentNode || node.attributes.length) return null;
      const parent = node.parentNode;
      const before = parent.childNodes.slice(0, node.index).reduce((sum, child) =>
        sum + (isText(child) ? child.value.length : isElement(child) ? this.textValue(child).length : 0), 0);
      if (selection.isCollapsed) {
        const parentElement = element.parentElement?.closest('[data-editor-node-id]');
        if (!parentElement || parentElement.getAttribute('data-editor-node-id') !== parent.uuid ||
            parentElement.getAttribute('contenteditable') !== 'true' || !this.matchesRenderedModel(parent, parentElement)) return null;
        const unwrapped = this.inlineUnwrapPlan(node);
        return unwrapped ? { kind: 'unwrap', ...unwrapped, start: before + start, end: before + start } : null;
      }
      if (!selection.isCollapsed && start === 0 && end === this.textValue(node).length) {
        const children = [...parent.childNodes];
        children.splice(node.index, 1, ...node.childNodes);
        if ((!parent.mixed && node.childNodes.some(isText) && parent.schema.valueType !== SchemaType.String) ||
            !parent.acceptsChildren(children)) return null;
        return { kind: 'unwrap', parent, children, start: before, end: before + end };
      }
      const parentElement = element.parentElement?.closest('[data-editor-node-id]');
      if (!parentElement || parentElement.getAttribute('data-editor-node-id') !== parent.uuid ||
          parentElement.getAttribute('contenteditable') !== 'true' || !this.matchesRenderedModel(parent, parentElement)) return null;
      const tail = this.splitChildren(node, end);
      if (!tail) return null;
      const prefix = new ComplexNode(node.name, null, node.schema, 0, node.namespaceURI);
      prefix.setChildNodes(tail[0]);
      const head = this.splitChildren(prefix, start);
      if (!head) return null;
      const fragments: ComplexNodes[] = [];
      let first: ComplexNode | undefined;
      let last: ComplexNode | undefined;
      const wrap = (parts: ComplexNodes[]): ComplexNode | null => {
        if (!parts.length) return null;
        if (!node.acceptsChildren(parts)) return null;
        const wrapper = new ComplexNode(node.name, parent, node.schema, 0, node.namespaceURI);
        if (!first) wrapper.uuid = node.uuid;
        wrapper.setChildNodes(parts);
        return wrapper;
      };
      if (head[0].length) {
        first = wrap(head[0]) ?? undefined;
        if (!first) return null;
        fragments.push(first);
      }
      fragments.push(...head[1]);
      if (tail[1].length) {
        last = wrap(tail[1]) ?? undefined;
        if (!last) return null;
        fragments.push(last);
      }
      if (selection.isCollapsed && !first && !last) return null;
      const children = [...parent.childNodes];
      children.splice(node.index, 1, ...fragments);
      if ((!parent.mixed && fragments.some(isText) && parent.schema.valueType !== SchemaType.String) ||
          !parent.acceptsChildren(children)) return null;
      const caretBoundary = selection.isCollapsed
        ? first ? { id: first.uuid, side: 'after' as const }
          : last ? { id: last.uuid, side: 'before' as const } : undefined
        : undefined;
      return { kind: 'unwrap', parent, children, start: before + start, end: before + end, caretBoundary };
    }

    if (selection.isCollapsed) {
      const word = wordRangeAtCaret(element, range, child => {
        const id = child.getAttribute('data-editor-node-id');
        const model = id && this.document.root.getComplexNode(id);
        return !!model && this.nodeConfig.isBlockElement(model.schema.name, model.namespaceURI);
      });
      if (!word) return 'noop';
      const plan = this.buildInlineTextPlan(node, mapping, word.start, word.end, undefined, role);
      return plan ? { ...plan, start, end: start } : null;
    }
    return this.buildInlineTextPlan(node, mapping, start, end, undefined, role);
  }

  private buildInlineTextPlan(node: ComplexNode, mapping: ElementMapping, start: number, end: number,
    remove?: boolean, role?: InlineRole): InlinePlan | null {
    if (start >= end || !node.mixed) return null;
    remove ??= this.formattedRange(node, start, end, mapping, role);
    const tail = this.splitChildren(node, end);
    if (!tail) return null;
    const prefixNode = new ComplexNode(node.name, null, node.schema, 0, node.namespaceURI);
    prefixNode.setChildNodes(tail[0]);
    const head = this.splitChildren(prefixNode, start);
    if (!head) return null;
    const strip = (parts: ComplexNodes[]): ComplexNodes[] | null => {
      const result: ComplexNodes[] = [];
      for (const part of parts) {
        if (!isElement(part)) { result.push(part); continue; }
        const inner = strip(part.childNodes);
        if (!inner) return null;
        if (role ? this.matchesRole(part, role) : part.schema.name === mapping.name && part.namespaceURI === mapping.namespaceURI) {
          if (part.attributes.length) return null;
          result.push(...inner);
        } else {
          if (!part.acceptsChildren(inner)) return null;
          part.setChildNodes(inner);
          result.push(part);
        }
      }
      return result;
    };
    const middle = strip(head[1]);
    let selected: ComplexNodes[];
    if (remove) {
      if (!middle) return null;
      selected = middle;
    } else {
      const wrapper = createInsertableNode(this.document.schema, mapping.name, node, [], mapping.namespaceURI);
      if (!wrapper || wrapper.childNodes.length || (!wrapper.mixed && wrapper.schema.valueType !== SchemaType.String) ||
          !wrapper.acceptsChildren(middle ?? head[1])) return null;
      wrapper.setChildNodes(middle ?? head[1]);
      selected = [wrapper];
    }
    const children = [...head[0], ...selected, ...tail[1]];
    if (!node.acceptsChildren(children)) return null;
    return { kind: remove ? 'unwrap' : 'wrap', parent: node, children, start, end };
  }

  private formattedRange(node: ComplexNode, start: number, end: number, mapping: ElementMapping, role?: InlineRole): boolean {
    let position = 0;
    let seen = false;
    let formatted = true;
    const visit = (current: ComplexNode, active: boolean) => {
      active ||= role ? this.matchesRole(current, role) : current.schema.name === mapping.name && current.namespaceURI === mapping.namespaceURI;
      for (const child of current.childNodes) {
        if (isElement(child)) visit(child, active);
        else if (isText(child)) {
          if (position < end && position + child.value.length > start) {
            seen = true;
            formatted &&= active;
          }
          position += child.value.length;
        }
      }
    };
    visit(node, false);
    return seen && formatted;
  }

  private crossInlinePlan(role: InlineRole): { selection: AdjacentBlockSelection; plans: InlinePlan[] } | null {
    const semantic = this.nodeConfig.getMappings(role)[0];
    const selection = document.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    const paragraphs = range && this.adjacentBlockSelection(range);
    if (!semantic || !paragraphs || this.composing) return null;
    const ranges = paragraphs.blocks.map((node, index) => ({
      node, start: index === 0 ? paragraphs.start : 0,
      end: index === paragraphs.blocks.length - 1 ? paragraphs.end : this.textValue(node).length,
    })).filter(part => part.start < part.end);
    if (!ranges.length) return null;
    const remove = ranges.every(part => this.formattedRange(part.node, part.start, part.end, semantic, role));
    const plans: InlinePlan[] = [];
    for (const part of ranges) {
      const mapping = remove ? semantic : this.mappingFor(role, part.node);
      const plan = mapping && this.buildInlineTextPlan(part.node, mapping, part.start, part.end, remove, role);
      if (!plan || this.valueTreeError(plan.parent, plan.children)) return null;
      plans.push(plan);
    }
    const staged = this.cloneNode(this.document.root, null);
    plans.forEach(plan => this.stageChildren(staged.getComplexNode(plan.parent.uuid)!, plan.children));
    return this.validStagedRoot(staged) ? { selection: paragraphs, plans } : null;
  }

  public canApplyInline(role: InlineRole): boolean {
    const plan = this.inlinePlan(role);
    return (plan !== null && plan !== 'noop') || this.crossInlinePlan(role) !== null;
  }

  public isInlineActive(role: InlineRole): boolean {
    const selection = document.getSelection();
    if (!this.nodeConfig.getMappings(role).length || !selection?.rangeCount) return false;
    const range = selection.getRangeAt(0);
    const find = (point: Node): ComplexNode | null => {
      const element = (point instanceof Element ? point : point.parentElement)?.closest('[data-editor-node-id]');
      const id = element?.getAttribute('data-editor-node-id');
      let node = id ? this.document.root.getComplexNode(id) : null;
      while (node) {
        if (this.matchesRole(node, role)) return node;
        node = node.parentNode;
      }
      return null;
    };
    const first = find(range.startContainer);
    if (first !== null && first === find(range.endContainer)) return true;
    const plan = this.inlinePlan(role);
    return (plan !== null && plan !== 'noop' && plan.kind === 'unwrap') ||
      this.crossInlinePlan(role)?.plans.every(plan => plan.kind === 'unwrap') === true;
  }

  public applyInline(role: InlineRole): boolean {
    this.hookFailure = false;
    const cross = this.crossInlinePlan(role);
    if (cross) {
      const derived = this.structuralChangeHooks(root => {
        cross.plans.forEach(plan => this.stageChildren(root.getComplexNode(plan.parent.uuid)!, plan.children));
      });
      if (!derived) return false;
      this.recordHistory(this.snapshot());
      cross.plans.forEach(plan => plan.parent.setChildNodes(plan.children));
      this.applyChangeHooks(derived);
      this.inlineBoundary = null;
      this.emit('editError', null);
      this.emit('changedFocus', cross.selection.blocks[0]);
      this.emit('changedDocument', { id: cross.selection.blocks[0].uuid, offset: cross.selection.start,
        endId: cross.selection.blocks[cross.selection.blocks.length - 1].uuid, selectionEnd: cross.selection.end });
      return true;
    }
    const plan = this.inlinePlan(role);
    if (plan === 'noop') return false;
    if (!plan) {
      this.emit('editError', 'This formatting is not allowed for the current selection.');
      return false;
    }
    const derived = this.structuralChangeHooks(root => {
      this.stageChildren(root.getComplexNode(plan.parent.uuid)!, plan.children);
    });
    if (!derived) return false;
    this.recordHistory(this.snapshot());
    plan.parent.setChildNodes(plan.children);
    this.applyChangeHooks(derived);
    this.inlineBoundary = plan.kind === 'unwrap' && plan.caretBoundary
      ? { parentId: plan.parent.uuid, ...plan.caretBoundary } : null;
    this.emit('editError', null);
    this.emit('changedFocus', plan.parent);
    this.emit('changedDocument', { id: plan.parent.uuid, offset: plan.start,
      ...(plan.kind === 'unwrap' && plan.caretBoundary
        ? { caretBoundary: plan.caretBoundary } : { selectionEnd: plan.end }) });
    return true;
  }

  private blockContext(context: ComplexNode): ComplexNode | null {
    let node = this.liveNode(context);
    if (!node) return null;
    while (node.parentNode?.mixed && !this.isBlockContainer(node.parentNode)) node = node.parentNode;
    return node.parentNode && (!node.parentNode.mixed || this.isBlockContainer(node.parentNode)) ? node : null;
  }

  public isBlockContainer(node: ComplexNode): boolean {
    return !!this.nodeConfig && isBlockContainer(node, this.nodeConfig);
  }

  private mappedNode(mapping: ElementMapping, parent: ComplexNode, source: ComplexNode): ComplexNode | null {
    const matches = this.document.schema.childElements(parent.schema).filter((element) =>
      element.name === mapping.name && element.namespaceURI === mapping.namespaceURI);
    const schema = matches.length === 1 ? matches[0] : undefined;
    if (!schema || schema.attributes.some((attribute) => attribute.use === SchemaAttributeUse.Required)) return null;
    const prefix = source.namespaceURI === mapping.namespaceURI && source.name.includes(':')
      ? `${source.name.split(':')[0]}:` : parent.namespaceURI === mapping.namespaceURI && parent.name.includes(':')
        ? `${parent.name.split(':')[0]}:` : '';
    return new ComplexNode(`${prefix}${mapping.name}`, parent, schema, source.index, mapping.namespaceURI);
  }

  private tryListShortcut(evt: InputEvent, target: HTMLElement, range: Range): boolean {
    if (!this.nodeConfig.getMappings('paragraph').length || !this.nodeConfig.getMappings('listItem').length) return false;
    let element: HTMLElement | null = target;
    let paragraph: ComplexNode | null = null;
    while (element) {
      const id = element.getAttribute('data-editor-node-id');
      const node = id && this.document.root.getComplexNode(id);
      if (node && this.matchesRole(node, 'paragraph')) {
        paragraph = node;
        break;
      }
      element = element.parentElement?.closest<HTMLElement>('[data-editor-node-id][contenteditable="true"]') ?? null;
    }
    if (!element || !paragraph?.parentNode || !element.contains(range.startContainer)) return false;
    const prefixRange = range.cloneRange();
    prefixRange.selectNodeContents(element);
    prefixRange.setEnd(range.startContainer, range.startOffset);
    const prefix = prefixRange.toString();
    const marker = prefix + evt.data;
    const role = marker === '- ' ? 'bulletList' : marker === '1. ' ? 'orderedList' : null;
    const mapping = role && this.mappingFor(role, paragraph.parentNode);
    if (!role || !mapping) return false;
    const parent = paragraph.parentNode;
    const list = this.mappedNode(mapping, parent, paragraph);
    const itemMapping = list && this.mappingFor('listItem', list);
    const item = list && itemMapping && this.mappedNode(itemMapping, list, paragraph);
    if (!list || !item || !list.acceptsChildren([item])) return false;
    const siblings = [...parent.childNodes];
    siblings[paragraph.index] = list;
    if (!parent.acceptsChildren(siblings)) return false;
    const refuse = () => {
      evt.preventDefault();
      this.pendingInput = null;
      this.emit('editError', 'This list shortcut cannot preserve the paragraph content or satisfy the schema.');
      return true;
    };
    if (!this.matchesRenderedModel(paragraph, element) || paragraph.attributes.length) return refuse();
    const children = [...paragraph.childNodes];
    if (prefix.length) {
      const first = children[0];
      if (!isText(first) || first.cdata || !first.value.startsWith(prefix)) return refuse();
      children.shift();
      if (first.value.length > prefix.length) {
        children.unshift(new ComplexText(first.value.slice(prefix.length), paragraph, 0));
      }
    }
    const plan = this.blockPlan(role, paragraph, children);
    if (!plan) return refuse();
    const stage = (root: ComplexNode) => {
      const stagedParent = root.getComplexNode(plan.parent.uuid)!;
      const replacement = this.cloneNode(plan.replacement, stagedParent);
      replacement.firstElementChild.uuid = plan.current.uuid;
      const stagedSiblings = [...stagedParent.childNodes];
      stagedSiblings[plan.current.index] = replacement;
      stagedParent.setChildNodes(stagedSiblings);
    };
    const staged = this.cloneNode(this.document.root, null);
    stage(staged);
    if (!this.validStagedRoot(staged)) return refuse();
    evt.preventDefault();
    const derived = this.structuralChangeHooks(stage);
    if (!derived) return true;
    this.recordHistory(this.snapshot());
    this.pendingInput = null;
    plan.content.uuid = plan.current.uuid;
    plan.content.setChildNodes(children);
    plan.replacement.setChildNodes([plan.content]);
    siblings[paragraph.index] = plan.replacement;
    parent.setChildNodes(siblings);
    this.applyChangeHooks(derived);
    this.emit('editError', null);
    this.emit('changedFocus', plan.content);
    this.emit('changedDocument', { id: plan.content.uuid, offset: 0 });
    return true;
  }

  private blockPlan(role: BlockRole | 'bulletList' | 'orderedList', context: ComplexNode,
    children?: ComplexNodes[]): BlockReplacementPlan | null {
    const current = this.blockContext(context);
    const mapping = current?.parentNode && this.mappingFor(role, current.parentNode);
    if (!mapping || !current || (current.schema.name === mapping.name && current.namespaceURI === mapping.namespaceURI)) return null;
    return this.blockReplacementPlan(mapping, current, role === 'bulletList' || role === 'orderedList', children);
  }

  private blockReplacementPlan(mapping: ElementMapping, current: ComplexNode, list: boolean,
    children?: ComplexNodes[]): BlockReplacementPlan | null {
    if (!current.parentNode || current.attributes.length || this.composing || this.runningHooks) return null;
    const parent = current.parentNode;
    const replacement = this.mappedNode(mapping, parent, current);
    if (!replacement) return null;
    let content = replacement;
    if (list) {
      const itemMapping = this.mappingFor('listItem', replacement);
      if (!itemMapping) return null;
      const item = this.mappedNode(itemMapping, replacement, current);
      if (!item) return null;
      replacement.childNodes = [item];
      if (!replacement.acceptsChildren(replacement.childNodes)) return null;
      content = item;
    }
    if (!content.mixed && content.schema.valueType !== SchemaType.String) return null;
    content.childNodes = [...(children ?? current.childNodes)];
    if (!content.acceptsChildren(content.childNodes)) return null;
    const siblings = [...parent.childNodes];
    siblings[current.index] = replacement;
    if (!parent.acceptsChildren(siblings) || this.valueTreeError(replacement)) return null;
    return { parent, current, replacement, content };
  }

  private enclosingList(context: ComplexNode): ComplexNode | null {
    const current = this.liveNode(context);
    if (!current) return null;
    return [...current.getPath()].reverse().find(node =>
      this.matchesRole(node, 'bulletList') || this.matchesRole(node, 'orderedList')) ?? null;
  }

  public isListActive(role: 'bulletList' | 'orderedList', context: ComplexNode): boolean {
    const list = this.enclosingList(context);
    return !!list && this.matchesRole(list, role);
  }

  private unlistPlan(role: 'bulletList' | 'orderedList', context: ComplexNode): UnlistPlan | null {
    if (this.composing || this.runningHooks || !this.isListActive(role, context)) return null;
    const list = this.enclosingList(context);
    if (!list?.parentNode || list.attributes.length || this.isTableStructure(list)) return null;
    const parent = list.parentNode;
    const paragraphMapping = this.mappingFor('paragraph', parent);
    if (!paragraphMapping) return null;
    const replacements: UnlistPlan['replacements'] = [];
    const children: ComplexNodes[] = [];
    for (const child of list.childNodes) {
      if (!isElement(child)) { children.push(child); continue; }
      if (!this.matchesRole(child, 'listItem') || child.attributes.length) return null;
      const paragraph = this.mappedNode(paragraphMapping, parent, child);
      if (!paragraph || (!paragraph.mixed && paragraph.schema.valueType !== SchemaType.String)) return null;
      if (validateConfiguredValue(this.nodeConfig.getNodeValues(paragraph.schema.name, paragraph.namespaceURI),
        this.textValue(child), paragraph.schema.valueType)) return null;
      paragraph.uuid = child.uuid;
      paragraph.childNodes = [...child.childNodes];
      if (!paragraph.acceptsChildren(paragraph.childNodes)) return null;
      replacements.push({ item: child, paragraph });
      children.push(paragraph);
    }
    if (!replacements.length) return null;
    const siblings = [...parent.childNodes];
    siblings.splice(siblings.indexOf(list), 1, ...children);
    if (!parent.acceptsChildren(siblings)) return null;
    const root = this.cloneNode(this.document.root, null);
    this.stageChildren(root.getComplexNode(parent.uuid)!, siblings);
    if (!this.validStagedRoot(root)) return null;
    const selected = context.getPath().find(node => node.parentNode === list);
    const focus = replacements.find(entry => entry.item === selected)?.paragraph ?? replacements[0].paragraph;
    return { parent, list, children: siblings, replacements, focus };
  }

  public canConvertBlock(role: BlockRole | 'bulletList' | 'orderedList', context: ComplexNode): boolean {
    if ((role === 'bulletList' || role === 'orderedList') && this.isListActive(role, context)) {
      return this.unlistPlan(role, context) !== null;
    }
    return this.blockPlan(role, context) !== null;
  }

  public convertBlock(role: BlockRole | 'bulletList' | 'orderedList', context: ComplexNode): boolean {
    this.hookFailure = false;
    if ((role === 'bulletList' || role === 'orderedList') && this.isListActive(role, context)) {
      const plan = this.unlistPlan(role, context);
      if (!plan) {
        this.emit('editError', 'This list cannot be converted to paragraphs without losing content or violating the schema.');
        return false;
      }
      const selection = this.captureSelection();
      const retained = selection && plan.list.getComplexNode(selection.id) ? selection : { id: plan.focus.uuid, offset: 0 };
      const derived = this.structuralChangeHooks(root => this.stageChildren(root.getComplexNode(plan.parent.uuid)!, plan.children));
      if (!derived) return false;
      this.recordHistory(this.snapshot());
      for (const { item, paragraph } of plan.replacements) paragraph.setChildNodes(item.childNodes);
      plan.parent.setChildNodes(plan.children);
      this.applyChangeHooks(derived);
      this.emit('editError', null);
      this.emit('changedFocus', this.document.root.getComplexNode(retained.id) ?? plan.focus);
      this.emit('changedDocument', retained);
      return true;
    }
    const plan = this.blockPlan(role, context);
    if (!plan) {
      this.emit('editError', 'This block format is not allowed in the current context.');
      return false;
    }
    const derived = this.structuralChangeHooks(root => {
      const parent = root.getComplexNode(plan.parent.uuid)!;
      const replacement = this.cloneNode(plan.replacement, parent);
      const content = plan.content === plan.replacement ? replacement : replacement.firstElementChild;
      content.uuid = plan.current.uuid;
      const siblings = [...parent.childNodes];
      siblings[plan.current.index] = replacement;
      parent.setChildNodes(siblings);
    });
    if (!derived) return false;
    this.recordHistory(this.snapshot());
    plan.content.uuid = plan.current.uuid;
    plan.content.setChildNodes(plan.current.childNodes);
    if (plan.content !== plan.replacement) plan.replacement.setChildNodes([plan.content]);
    const siblings = [...plan.parent.childNodes];
    siblings[plan.current.index] = plan.replacement;
    plan.parent.setChildNodes(siblings);
    this.applyChangeHooks(derived);
    this.emit('editError', null);
    this.emit('changedFocus', plan.content);
    this.emit('changedDocument', { id: plan.content.uuid, offset: 0 });
    return true;
  }

  public getInsertableNames(parent: ComplexNode): string[] {
    const current = this.liveNode(parent);
    if (!current) return [];
    parent = current;
    const selected = this.selectedBlock(parent);
    const available = this.document.schema.childElements(parent.schema);
    return available
      .filter((schema) => {
        if (available.filter((item) => item.name === schema.name).length !== 1) return false;
        if (this.tableStructureChild(parent, { name: schema.name, namespaceURI: schema.namespaceURI })) return false;
        if (this.nodeConfig?.hasRole(schema.name, schema.namespaceURI, 'image')) {
          return !!this.prepareImageInsertion(parent, { name: schema.name, namespaceURI: schema.namespaceURI });
        }
        const child = this.createInsertionNode(parent, schema.name, schema.namespaceURI);
        if (child !== null && !this.valueTreeError(child) &&
            insertionIndex(parent, child, undefined, this.isBlockContainer(parent)) !== null) return true;
        const plan = selected?.mapped && this.insertionReplacement(parent, schema, selected.node);
        return !!plan && this.validReplacement(plan);
      })
      .map((schema) => schema.name);
  }

  private tableStructureChild(parent: ComplexNode, child: ElementMapping): boolean {
    if ((['tableGrid', 'tableHeader', 'tableBody', 'tableRow', 'tableHeaderCell', 'tableCell'] as const)
      .some(role => this.nodeConfig?.hasRole(child.name, child.namespaceURI, role))) return true;
    const table = this.tableMapping(parent);
    if (!table) return false;
    const same = (left: ElementMapping | null, right: ElementMapping) =>
      !!left && left.name === right.name && left.namespaceURI === right.namespaceURI;
    const identity = (node: ComplexNode | null): ElementMapping | null => node
      ? { name: node.schema.name, namespaceURI: node.namespaceURI } : null;
    const isSection = (node: ComplexNode | null) => !!node &&
      (same(identity(node), table.header) || same(identity(node), table.body)) &&
      same(identity(node.parentNode), table.grid ?? table.table);
    if (table.grid && same(child, table.grid)) return true;
    if (same(identity(parent), table.grid ?? table.table)) {
      return same(child, table.header) || same(child, table.body) ||
        (table.model === 'cals' && child.namespaceURI === (table.grid ?? table.table).namespaceURI &&
          ['colspec', 'spanspec'].includes(child.name));
    }
    if (isSection(parent)) return same(child, table.row);
    return same(identity(parent), table.row) && isSection(parent.parentNode) &&
      (same(child, table.headerCell) || same(child, table.cell));
  }

  private isTableStructure(node: ComplexNode): boolean {
    return !!node.parentNode && this.tableStructureChild(node.parentNode,
      { name: node.schema.name, namespaceURI: node.namespaceURI });
  }

  public tableMapping(context: ComplexNode) {
    const table = [...context.getPath()].reverse().find(node => this.matchesRole(node, 'table'));
    return this.nodeConfig?.getTableMapping(table && { name: table.schema.name, namespaceURI: table.namespaceURI });
  }

  private templateElement(definition: SchemaElement): Element | null {
    const { name, namespaceURI } = definition;
    const input = this.nodeConfig?.getInsertTemplate(name, namespaceURI);
    if (input === undefined) return null;
    const key = definition;
    const cache = this.templateCache ??= new Map();
    if (!cache.has(key)) {
      const result = prepareInsertionTemplate(this.document, this.nodeConfig, name, namespaceURI, input, definition);
      if ('error' in result) {
        console.warn(`Invalid insertion template for '${name}': ${result.error} Normal insertion will be used.`);
        cache.set(key, null);
      } else cache.set(key, result.element);
    }
    return cache.get(key) ?? null;
  }

  private createInsertionNode(parent: ComplexNode, name: string, namespaceURI: string | null,
    ancestors: string[] = [], deferChildren = false): ComplexNode | null {
    if (ancestors.includes(`${namespaceURI ?? ''}|${name}`) || ancestors.length >= 32) return null;
    const definitions = this.document.schema.childElements(parent.schema)
      .filter(element => element.name === name && element.namespaceURI === namespaceURI);
    if (definitions.length !== 1) return null;
    const template = this.templateElement(definitions[0]);
    return template ? this.document.parseComplexNode(template, parent, 0)
      : createInsertableNode(this.document.schema, name, parent, ancestors, namespaceURI,
        (childName, owner, parents, childNamespace) => this.createInsertionNode(owner, childName, childNamespace, parents),
        node => this.nodeConfig?.getDefaultChild(
          { name: node.schema.name, namespaceURI: node.namespaceURI },
          this.document.schema.childElements(node.schema).map(child => ({ name: child.name, namespaceURI: child.namespaceURI }))),
        deferChildren);
  }

  private constructChildren(node: ComplexNode, children: ComplexNodes[], defaults: boolean | 'template' | 'insert' = false) {
    const preferred = this.nodeConfig?.getDefaultChild(
      { name: node.schema.name, namespaceURI: node.namespaceURI },
      this.document.schema.childElements(node.schema).map(child => ({ name: child.name, namespaceURI: child.namespaceURI })));
    const create = (name: string, namespaceURI: string | null) => this.createInsertionNode(node, name, namespaceURI);
    if (defaults === true && !this.templateElement(node.schema)) {
      const completed = completeChildren(node, children, create, preferred);
      if ('children' in completed) return completed;
    }
    return defaults ? supplyChildren(node, children, create, preferred, defaults === 'insert')
      : completeChildren(node, children, create, preferred);
  }

  private createSplitNode(source: ComplexNode, parent: ComplexNode): ComplexNode | null {
    if (source.hasAttributes) return null;
    const node = this.createInsertionNode(parent, source.schema.name, source.namespaceURI) ??
      this.createInsertionNode(parent, source.schema.name, source.namespaceURI, [], true);
    if (node && !this.templateElement(source.schema)) {
      node.name = source.name;
      node.setAttributes(source.attributes.map(attribute =>
        new ComplexAttribute(attribute.name, attribute.value, attribute.schema, attribute.namespaceURI)));
    }
    return node;
  }

  private preferredInsertionIndex(parent: ComplexNode, selection: EditorSelection | null): number | undefined {
    if (!selection || selection.attribute || selection.selectionEnd !== undefined) return undefined;
    const selected = this.document.root.getComplexNode(selection.id);
    if (!selected || selected === parent || !selected.getPath().includes(parent)) return undefined;
    let node: ComplexNode = selected;
    let offset = selection.offset;
    if (offset < 0 || offset > this.textValue(node).length) return undefined;
    while (node.parentNode && node.parentNode !== parent) {
      const owner: ComplexNode = node.parentNode;
      const index = owner.childNodes.indexOf(node);
      if (index < 0) return undefined;
      offset += owner.childNodes.slice(0, index).reduce((sum, child) =>
        sum + (isText(child) ? child.value.length : isElement(child) ? this.textValue(child).length : 0), 0);
      node = owner;
    }
    if (node.parentNode !== parent) return undefined;
    const index = parent.childNodes.indexOf(node);
    if (index < 0) return undefined;
    return offset < this.textValue(node).length - offset ? index : index + 1;
  }

  private selectedBlock(parent: ComplexNode): SelectedBlock | null {
    const selection = document.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    let element = (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)
      ?.closest<HTMLElement>('[data-editor-node-id]');
    while (element) {
      const id = element.getAttribute('data-editor-node-id');
      const node = id ? this.document.root.getComplexNode(id) : null;
      if (node?.parentNode === parent) {
        if (element.getAttribute('contenteditable') !== 'true' || !element.contains(range.endContainer)) return null;
        const prefix = range.cloneRange();
        prefix.selectNodeContents(element);
        prefix.setEnd(range.startContainer, range.startOffset);
        const text = element.textContent ?? '';
        return text.length > 0 && prefix.toString().length === 0 && range.toString() === text
          ? { node, mapped: this.matchesRenderedModel(node, element, true) } : null;
      }
      element = element.parentElement?.closest<HTMLElement>('[data-editor-node-id]') ?? null;
    }
    return null;
  }

  private insertionReplacement(parent: ComplexNode, schema: SchemaElement, selected: ComplexNode): BlockReplacementPlan | null {
    const mapping = { name: schema.name, namespaceURI: schema.namespaceURI };
    const list = (['bulletList', 'orderedList'] as const)
      .some(role => this.nodeConfig.hasRole(mapping.name, mapping.namespaceURI, role));
    if ((!list && schema.valueType !== SchemaType.String && !schema.complexType?.mixed) ||
        this.nodeConfig.getInsertTemplate(mapping.name, mapping.namespaceURI) !== undefined ||
        selected.parentNode !== parent) return null;
    return this.blockReplacementPlan(mapping, selected, list);
  }

  private stageReplacement(root: ComplexNode, plan: BlockReplacementPlan): void {
    const parent = root.getComplexNode(plan.parent.uuid)!;
    const replacement = this.cloneNode(plan.replacement, parent);
    const content = plan.content === plan.replacement ? replacement : replacement.firstElementChild;
    content.uuid = plan.current.uuid;
    const siblings = [...parent.childNodes];
    siblings[plan.current.index] = replacement;
    parent.setChildNodes(siblings);
  }

  private validReplacement(plan: BlockReplacementPlan): boolean {
    const root = this.cloneNode(this.document.root, null);
    this.stageReplacement(root, plan);
    return this.validStagedRoot(root);
  }

  public insertChild(parent: ComplexNode, name: string): boolean {
    this.hookFailure = false;
    const refuse = () => {
      this.emit('editError', 'Insertion is no longer allowed in this context.');
      return false;
    };
    const current = this.liveNode(parent);
    if (!current) return refuse();
    parent = current;
    if (!this.getInsertableNames(parent).includes(name)) return refuse();
    const schema = this.document.schema.childElements(parent.schema).find((element) => element.name === name)!;
    const selected = this.selectedBlock(parent);
    const list = !!selected && (['bulletList', 'orderedList'] as const)
      .some(role => this.nodeConfig?.hasRole(schema.name, schema.namespaceURI, role));
    if (selected && (list || schema.valueType === SchemaType.String || schema.complexType?.mixed)) {
      const plan = selected.mapped && this.insertionReplacement(parent, schema, selected.node);
      if (!plan || !this.validReplacement(plan)) {
        this.emit('editError', 'The selected block cannot be replaced without losing content or violating the schema.');
        return false;
      }
      const derived = this.structuralChangeHooks(root => this.stageReplacement(root, plan));
      if (!derived) return false;
      this.recordHistory(this.snapshot());
      plan.content.uuid = plan.current.uuid;
      plan.content.setChildNodes(plan.current.childNodes);
      if (plan.content !== plan.replacement) plan.replacement.setChildNodes([plan.content]);
      const siblings = [...parent.childNodes];
      siblings[plan.current.index] = plan.replacement;
      parent.setChildNodes(siblings);
      this.applyChangeHooks(derived);
      this.emit('editError', null);
      this.emit('changedDocument', { id: plan.content.uuid, offset: 0, selectionEnd: this.textValue(plan.content).length });
      this.emit('changedFocus', plan.content);
      return true;
    }
    const child = this.createInsertionNode(parent, name, schema.namespaceURI);
    const position = this.nodeConfig?.getInsertPosition(
      { name: parent.schema.name, namespaceURI: parent.namespaceURI },
      { name: schema.name, namespaceURI: schema.namespaceURI });
    const preferred = position === 'first' ? 0 : position === 'last' ? parent.childNodes.length
      : this.preferredInsertionIndex(parent, this.captureSelection());
    const index = child && insertionIndex(parent, child, preferred,
      this.isBlockContainer(parent));
    if (!child || index === null) return refuse();
    const children = [...parent.childNodes];
    children.splice(index, 0, child);
    const derived = this.structuralChangeHooks(root => this.stageChildren(root.getComplexNode(parent.uuid)!, children));
    if (!derived) return false;
    this.recordHistory(this.snapshot());
    parent.setChildNodes(children);
    this.applyChangeHooks(derived);
    this.emit('editError', null);
    const templateFocus = (node: ComplexNode): ComplexNode | undefined =>
      this.templateElement(node.schema) ? firstEditableTemplateNode(node)
        : node.elementChildNodes.map(templateFocus).find(target => target !== undefined);
    const focus = templateFocus(child) ?? firstEditableTemplateNode(child) ?? child;
    this.emit('changedDocument', { id: focus.uuid, offset: 0 });
    this.emit('changedFocus', focus);
    return true;
  }

  private validStagedRoot(root: ComplexNode): boolean {
    if (this.valueTreeError(root)) return false;
    const document = new Document();
    document.append(root.buildXML(document, false));
    try { validateDocument(document, this.document.schema); }
    catch (error) {
      if (!(error instanceof Error) || error.name !== 'Error') throw error;
      return false;
    }
    return true;
  }

  private matchesRole(node: ComplexNode, role: EditorRole): boolean {
    return !!this.nodeConfig?.hasRole(node.schema.name, node.namespaceURI, role);
  }

  private mappingFor(role: EditorRole, parent: ComplexNode): ElementMapping | undefined {
    return this.nodeConfig.getMapping(role, { name: parent.schema.name, namespaceURI: parent.namespaceURI },
      this.document.schema.childElements(parent.schema).map(child => ({ name: child.name, namespaceURI: child.namespaceURI })));
  }

  public sectionContext(context: ComplexNode): ComplexNode | null {
    const current = this.liveNode(context);
    return current ? [...current.getPath()].reverse().find(node => this.matchesRole(node, 'section')) ?? null : null;
  }

  private sectionBoundarySafe(nodes: ComplexNodes[], ancestor: ComplexNode): boolean {
    const preservesSpace = [...ancestor.getPath()].reverse().some(node =>
      node.attributes.some(attribute => attribute.namespaceURI === 'http://www.w3.org/XML/1998/namespace' &&
        attribute.name.split(':').pop() === 'space' && attribute.value === 'preserve'));
    return nodes.every(child => isText(child) && !child.cdata &&
      (preservesSpace ? child.value === '' : child.value.trim() === ''));
  }

  private sectionInheritanceSafe(source: ComplexNode, target: ComplexNode, changedAncestor: ComplexNode): boolean {
    return source.namespaceURI === target.namespaceURI && !changedAncestor.attributes.some(attribute =>
      attribute.namespaceURI === 'http://www.w3.org/XML/1998/namespace' ||
      attribute.namespaceURI === 'http://www.w3.org/2000/xmlns/');
  }

  private stageSectionMove(root: ComplexNode, plan: SectionMovePlan): void {
    const stage = (node: ComplexNode, children: ComplexNodes[]) => this.stageChildren(root.getComplexNode(node.uuid)!, children);
    if (plan.action === 'indentSection') {
      stage(plan.source, plan.sourceChildren);
      stage(plan.target, plan.targetChildren);
    } else {
      stage(plan.target, plan.targetChildren);
      stage(plan.source, plan.sourceChildren);
    }
  }

  private sectionMoveCandidate(action: SectionAction, section: ComplexNode): SectionMovePlan | SectionFailure {
    const source = section.parentNode;
    if (!source) return 'context';
    let target: ComplexNode;
    let targetChildren: ComplexNodes[];
    if (action === 'indentSection') {
      const siblings = source.elementChildNodes;
      const previous = siblings[siblings.indexOf(section) - 1];
      if (!previous || !this.matchesRole(previous, 'section') ||
          !this.sectionBoundarySafe(source.childNodes.slice(previous.index + 1, section.index), source) ||
          !this.sectionInheritanceSafe(source, previous, previous)) return 'boundary';
      target = previous;
      targetChildren = [...target.childNodes, section];
    } else {
      if (!this.matchesRole(source, 'section') || !source.parentNode ||
          source.elementChildNodes.at(-1) !== section ||
          !this.sectionBoundarySafe(source.childNodes.slice(section.index + 1), source) ||
          !this.sectionInheritanceSafe(source, source.parentNode, source)) return 'boundary';
      target = source.parentNode;
      targetChildren = [...target.childNodes];
      targetChildren.splice(source.index + 1, 0, section);
    }
    const sourceChildren = source.childNodes.filter(child => child !== section);
    if (!source.acceptsChildren(sourceChildren) || !target.acceptsChildren(targetChildren)) return 'schema';
    const plan: SectionMovePlan = { action, section, source, target, sourceChildren, targetChildren };
    const root = this.cloneNode(this.document.root, null);
    this.stageSectionMove(root, plan);
    return this.validStagedRoot(root) ? plan : 'schema';
  }

  private sectionMovePlan(action: SectionAction, context: ComplexNode): SectionMovePlan | SectionFailure {
    const current = this.liveNode(context);
    if (!current || this.composing || this.runningHooks) return 'context';
    let failure: SectionFailure = 'context';
    let found = false;
    for (const section of [...current.getPath()].reverse()) {
      if (!this.matchesRole(section, 'section')) continue;
      const plan = this.sectionMoveCandidate(action, section);
      if (typeof plan !== 'string') return plan;
      if (!found) { failure = plan; found = true; }
    }
    return failure;
  }

  public sectionMoveTarget(action: SectionAction, context: ComplexNode): ComplexNode | null {
    const plan = this.sectionMovePlan(action, context);
    return typeof plan === 'string' ? null : plan.section;
  }

  public sectionFailure(action: SectionAction, context: ComplexNode): SectionFailure | null {
    const plan = this.sectionMovePlan(action, context);
    return typeof plan === 'string' ? plan : null;
  }

  public editSection(action: SectionAction, context: ComplexNode): SectionFailure | null {
    this.hookFailure = false;
    const plan = this.sectionMovePlan(action, context);
    if (typeof plan === 'string') return plan;
    const selection = this.captureSelection();
    const focus = [...context.getPath()].reverse().find(node =>
      node === plan.section || node.parentNode === plan.section) ?? plan.section;
    const retained = selection && plan.section.getComplexNode(selection.id) ? selection : { id: focus.uuid, offset: 0 };
    const derived = this.structuralChangeHooks(root => this.stageSectionMove(root, plan));
    if (!derived) return null;
    this.recordHistory(this.snapshot());
    plan.source.setChildNodes(plan.sourceChildren);
    plan.target.setChildNodes(plan.targetChildren);
    this.applyChangeHooks(derived);
    this.emit('editError', null);
    this.emit('changedDocument', retained);
    this.emit('changedFocus', this.document.root.getComplexNode(retained.id) ?? plan.section);
    return null;
  }

  private blockMoveCandidate(direction: BlockMoveDirection, target: ComplexNode):
    { target: ComplexNode; parent: ComplexNode; children: ComplexNodes[] } | null {
    const parent = target.parentNode;
    if (!parent || (parent.mixed && !this.isBlockContainer(parent)) ||
        this.isInlineNode(target) || this.isLinkNode(target) || this.isTableStructure(target)) return null;
    const siblings = parent.elementChildNodes;
    const other = siblings[siblings.indexOf(target) + (direction === 'up' ? -1 : 1)];
    if (!other || this.isTableStructure(other)) return null;
    const start = Math.min(target.index, other.index), end = Math.max(target.index, other.index);
    if (!this.sectionBoundarySafe(parent.childNodes.slice(start + 1, end), parent)) return null;
    const children = [...parent.childNodes];
    children[target.index] = other;
    children[other.index] = target;
    if (!parent.acceptsChildren(children)) return null;
    const root = this.cloneNode(this.document.root, null);
    this.stageChildren(root.getComplexNode(parent.uuid)!, children);
    return this.validStagedRoot(root) ? { target, parent, children } : null;
  }

  private blockMovePlan(direction: BlockMoveDirection, context: ComplexNode):
    { target: ComplexNode; parent: ComplexNode; children: ComplexNodes[] } | null {
    const current = this.liveNode(context);
    if (!current || this.composing || this.runningHooks) return null;
    for (const target of [...current.getPath()].reverse()) {
      const plan = this.blockMoveCandidate(direction, target);
      if (plan) return plan;
    }
    return null;
  }

  public moveBlockTarget(context: ComplexNode, direction: BlockMoveDirection): ComplexNode | null {
    return this.blockMovePlan(direction, context)?.target ?? null;
  }

  public canMoveBlock(direction: BlockMoveDirection, context: ComplexNode): boolean {
    return !!this.blockMovePlan(direction, context);
  }

  public moveBlock(direction: BlockMoveDirection, context: ComplexNode): boolean {
    this.hookFailure = false;
    const plan = this.blockMovePlan(direction, context);
    if (!plan) {
      this.emit('editError', 'This block cannot be moved without changing protected content or violating the schema.');
      return false;
    }
    const selection = this.captureSelection();
    const retained = selection && plan.target.getComplexNode(selection.id)
      ? selection : { id: plan.target.uuid, offset: 0 };
    const derived = this.structuralChangeHooks(root => this.stageChildren(root.getComplexNode(plan.parent.uuid)!, plan.children));
    if (!derived) return false;
    this.recordHistory(this.snapshot());
    plan.parent.setChildNodes(plan.children);
    this.applyChangeHooks(derived);
    this.emit('editError', null);
    this.emit('changedDocument', retained);
    this.emit('changedFocus', this.document.root.getComplexNode(retained.id) ?? plan.target);
    return true;
  }

  private insertSectionAfterEmptyParagraph(paragraph: ComplexNode): boolean {
    const section = paragraph.parentNode;
    const parent = section?.parentNode;
    if (!section || !parent || this.composing || this.runningHooks ||
        section.elementChildNodes.at(-1) !== paragraph || paragraph.attributes.length ||
        paragraph.childNodes.some(child => !isText(child) || child.cdata || child.value !== '') ||
        !this.sectionBoundarySafe(section.childNodes.slice(paragraph.index + 1), section)) return false;
    const next = this.createInsertionNode(parent, section.schema.name, section.namespaceURI);
    if (!next) return false;
    let focus = next.elementChildNodes.find(child => this.matchesRole(child, 'sectionHeading'));
    if (!focus) {
      focus = next.elementChildNodes.find(child => this.matchesRole(child, 'paragraph'));
      if (!focus) {
        const mapping = this.mappingFor('paragraph', next);
        const child = mapping && this.createInsertionNode(next, mapping.name, mapping.namespaceURI);
        if (!child || this.valueTreeError(child)) return false;
        // The new section is detached; schema-check its mixed content before publishing it.
        const index = insertionIndex(next, child, undefined, true);
        if (index === null) return false;
        const children = [...next.childNodes];
        children.splice(index, 0, child);
        next.setChildNodes(children);
        focus = child;
      }
    }
    if ((!focus.mixed && focus.schema.valueType !== SchemaType.String) || this.textValue(focus) !== '') return false;
    const siblings = [...parent.childNodes];
    siblings.splice(section.index + 1, 0, next);
    if (!parent.acceptsChildren(siblings)) return false;
    const stage = (root: ComplexNode) => {
      this.stageChildren(root.getComplexNode(parent.uuid)!, siblings);
    };
    const root = this.cloneNode(this.document.root, null);
    stage(root);
    if (!this.validStagedRoot(root)) return false;
    const derived = this.structuralChangeHooks(stage);
    if (!derived) return false;
    this.recordHistory(this.snapshot());
    parent.setChildNodes(siblings);
    this.applyChangeHooks(derived);
    this.emit('editError', null);
    this.emit('changedDocument', { id: focus.uuid, offset: 0 });
    this.emit('changedFocus', focus);
    return true;
  }

  private advanceEmptyListParagraph(content: ComplexNode): boolean {
    const item = content.parentNode;
    const list = item?.parentNode;
    if (!item || !list || this.composing || this.runningHooks || content.hasAttributes ||
        content.hasXMLMetadata || this.isTableStructure(item) || this.isTableStructure(content) ||
        !content.childNodes.every(child => isText(child) && child.value === '')) return false;
    const remaining = item.childNodes.filter(child => child !== content);
    if (this.sectionBoundarySafe(remaining, item)) return this.exitEmptyListItem(item, content);
    if (!item.acceptsChildren(remaining) || this.valueTreeError(item, remaining)) return false;
    const next = this.createInsertionNode(list, item.schema.name, item.namespaceURI);
    const focus = next?.elementChildNodes.find(child => this.matchesRole(child, 'paragraph'));
    if (!next || !focus) return false;
    if ((!focus.mixed && focus.schema.valueType !== SchemaType.String) || !focus.supportsDOMTextEditing ||
        this.isBlockContainer(focus)) return false;
    const siblings = [...list.childNodes];
    siblings.splice(item.index + 1, 0, next);
    if (!list.acceptsChildren(siblings)) return false;
    const stage = (root: ComplexNode) => {
      this.stageChildren(root.getComplexNode(list.uuid)!, siblings);
      this.stageChildren(root.getComplexNode(item.uuid)!, remaining);
    };
    const root = this.cloneNode(this.document.root, null);
    stage(root);
    if (!this.validStagedRoot(root)) return false;
    const derived = this.structuralChangeHooks(stage);
    if (!derived) return false;
    this.recordHistory(this.snapshot());
    item.setChildNodes(remaining);
    list.setChildNodes(siblings);
    this.applyChangeHooks(derived);
    this.emit('editError', null);
    this.emit('changedDocument', { id: focus.uuid, offset: 0 });
    this.emit('changedFocus', focus);
    return true;
  }

  private exitEmptyListItem(item: ComplexNode, content?: ComplexNode): boolean {
    const list = item.parentNode;
    const parent = list?.parentNode;
    const mapping = parent && this.mappingFor('paragraph', parent);
    if (!list || !parent || !mapping || this.composing || this.runningHooks ||
        item.hasAttributes || item.hasXMLMetadata) return false;
    const interior = content ? item.childNodes.filter(child => child !== content) : [];
    if (!this.sectionBoundarySafe(interior, item)) return false;
    const paragraph = this.createInsertionNode(parent, mapping.name, mapping.namespaceURI);
    if (!paragraph || (!paragraph.mixed && paragraph.schema.valueType !== SchemaType.String) ||
        !paragraph.supportsDOMTextEditing || this.isBlockContainer(paragraph) ||
        !paragraph.acceptsChildren(paragraph.childNodes) || this.valueTreeError(paragraph)) return false;
    const before = list.childNodes.slice(0, item.index);
    const after = list.childNodes.slice(item.index + 1);
    const hasItem = (child: ComplexNodes) => isElement(child) && this.matchesRole(child, 'listItem');
    const leadingItems = before.some(hasItem);
    const trailingItems = after.some(hasItem);
    let remaining = [...before, ...interior, ...after];
    let following: ComplexNode | undefined;
    if (leadingItems && trailingItems) {
      following = new ComplexNode(list.name, parent, list.schema, 0, list.namespaceURI);
      following.setAttributes(list.attributes.map(attribute =>
        new ComplexAttribute(attribute.name, attribute.value, attribute.schema, attribute.namespaceURI)));
      // Keep live children untouched until the complete split has been validated.
      following.childNodes = after;
      remaining = [...before, ...interior];
      if (!following.acceptsChildren(after)) return false;
    }
    const keepList = remaining.some(isElement);
    if (keepList ? !list.acceptsChildren(remaining) :
      list.hasAttributes || !this.sectionBoundarySafe(remaining, list)) return false;
    const replacement = following ? [list, paragraph, following] :
      trailingItems && !leadingItems ? [paragraph, list] : keepList ? [list, paragraph] : [...remaining, paragraph];
    const siblings = [...parent.childNodes];
    siblings.splice(list.index, 1, ...replacement);
    if (!parent.acceptsChildren(siblings)) return false;
    const stage = (root: ComplexNode) => {
      this.stageChildren(root.getComplexNode(parent.uuid)!, siblings);
      if (keepList) this.stageChildren(root.getComplexNode(list.uuid)!, remaining);
    };
    const root = this.cloneNode(this.document.root, null);
    stage(root);
    if (!this.validStagedRoot(root)) return false;
    const derived = this.structuralChangeHooks(stage);
    if (!derived) return false;
    this.recordHistory(this.snapshot());
    if (keepList) list.setChildNodes(remaining);
    if (following) following.setChildNodes(after);
    parent.setChildNodes(siblings);
    this.applyChangeHooks(derived);
    this.emit('editError', null);
    this.emit('changedDocument', { id: paragraph.uuid, offset: 0 });
    this.emit('changedFocus', paragraph);
    return true;
  }

  private splitSectionHeading(heading: ComplexNode, offset: number): boolean {
    const section = heading.parentNode;
    const mapping = section && this.mappingFor('paragraph', section);
    if (!section || !mapping || this.composing || this.runningHooks) return false;
    const parts = this.splitChildren(heading, offset);
    const paragraph = this.createInsertionNode(section, mapping.name, mapping.namespaceURI);
    if (!parts || !paragraph || paragraph.childNodes.length || !heading.acceptsChildren(parts[0]) ||
        !paragraph.acceptsChildren(parts[1]) || this.valueTreeError(heading, parts[0])) return false;
    paragraph.childNodes = parts[1];
    if (this.valueTreeError(paragraph)) return false;
    const children = [...section.childNodes];
    children.splice(heading.index + 1, 0, paragraph);
    if (!section.acceptsChildren(children)) return false;
    const stage = (root: ComplexNode) => {
      this.stageChildren(root.getComplexNode(section.uuid)!, children);
      this.stageChildren(root.getComplexNode(heading.uuid)!, parts[0]);
    };
    const root = this.cloneNode(this.document.root, null);
    stage(root);
    if (!this.validStagedRoot(root)) return false;
    const derived = this.structuralChangeHooks(stage);
    if (!derived) return false;
    this.recordHistory(this.snapshot());
    heading.setChildNodes(parts[0]);
    paragraph.setChildNodes(parts[1]);
    section.setChildNodes(children);
    this.applyChangeHooks(derived);
    this.emit('editError', null);
    this.emit('changedDocument', { id: paragraph.uuid, offset: 0 });
    this.emit('changedFocus', paragraph);
    return true;
  }

  private tablePlan(action: TableAction, context: ComplexNode, rows?: number, columns?: number): TablePlan | TableFailure {
    const mapping = this.tableMapping(context);
    if (!mapping || !this.liveNode(context) || this.composing || this.runningHooks) return 'context';
    const roles = [mapping.table, ...(mapping.grid ? [mapping.grid] : []),
      mapping.header, mapping.body, mapping.row, mapping.headerCell];
    if (mapping.cell.name !== mapping.headerCell.name || mapping.cell.namespaceURI !== mapping.headerCell.namespaceURI) {
      roles.push(mapping.cell);
    }
    if (new Set(roles.map(role => JSON.stringify([role.name, role.namespaceURI]))).size !== roles.length ||
        [mapping.header, mapping.body, mapping.row, ...(!mapping.grid ? [mapping.table] : [])]
          .some(role => this.nodeConfig.getInsertTemplate(role.name, role.namespaceURI) !== undefined)) return 'schema';
    const selection = action === 'insert' ? this.captureSelection() : null;
    const result = planTable(action, context, mapping,
      (parent, role) => {
        const structure = [mapping.header, mapping.body, mapping.row].some(item =>
          item.name === role.name && item.namespaceURI === role.namespaceURI);
        if (!structure) return this.createInsertionNode(parent, role.name, role.namespaceURI);
        const definitions = this.document.schema.childElements(parent.schema).filter(element =>
          element.name === role.name && element.namespaceURI === role.namespaceURI);
        if (definitions.length !== 1 || definitions[0].attributes.some(attribute =>
          attribute.use === SchemaAttributeUse.Required)) return null;
        const prefix = role.namespaceURI === parent.namespaceURI && parent.name.includes(':')
          ? `${parent.name.split(':')[0]}:` : '';
        return new ComplexNode(`${prefix}${role.name}`, parent, definitions[0], 0, role.namespaceURI);
      }, rows, columns, this.nodeConfig,
      parent => this.preferredInsertionIndex(parent, selection));
    if (typeof result === 'string') return result;
    const root = this.cloneNode(this.document.root, null);
    this.stageTablePlan(root, result);
    if (!this.validStagedRoot(root)) return 'schema';
    const focus = root.getComplexNode(result.focus.uuid);
    if (!focus || !validMappedTableGeometry(focus, mapping)) return 'geometry';
    return result;
  }

  private stageTablePlan(root: ComplexNode, plan: TablePlan): void {
    for (const change of plan.changes) this.stageChildren(root.getComplexNode(change.parent.uuid)!, change.children);
    for (const change of plan.attributes ?? []) root.getComplexNode(change.node.uuid)!.setAttributes(change.attributes);
  }

  public tableFailure(action: TableAction, context: ComplexNode, rows?: number, columns?: number): TableFailure | null {
    const plan = this.tablePlan(action, context, rows, columns);
    return typeof plan === 'string' ? plan : null;
  }

  public editTable(action: TableAction, context: ComplexNode, rows?: number, columns?: number): TableFailure | null {
    this.hookFailure = false;
    const plan = this.tablePlan(action, context, rows, columns);
    if (typeof plan === 'string') return plan;
    const derived = this.structuralChangeHooks(root => this.stageTablePlan(root, plan));
    if (!derived) return null;
    for (const change of derived) {
      const expected = plan.attributes?.find(item => item.node.uuid === change.id)?.attributes ??
        this.document.root.getComplexNode(change.id)?.attributes ?? [];
      const spans = (attributes: ComplexAttribute[]) => JSON.stringify(attributes.filter(attribute =>
        attribute.namespaceURI === null &&
        ['colspan', 'rowspan', 'cols', 'colname', 'colnum', 'namest', 'nameend', 'morerows', 'spanname'].includes(attribute.name))
        .map(attribute => [attribute.name, attribute.value]).sort());
      if (spans(change.attributes) !== spans(expected)) {
        this.hookFailure = true;
        this.emit('editError', new Error('Change hooks cannot alter cell spans during a table operation.'));
        return null;
      }
    }
    this.recordHistory(this.snapshot());
    for (const change of plan.changes) change.parent.setChildNodes(change.children);
    for (const change of plan.attributes ?? []) change.node.setAttributes(change.attributes);
    this.applyChangeHooks(derived);
    this.emit('editError', null);
    this.emit('changedDocument', { id: plan.focus.uuid, offset: 0 });
    this.emit('changedFocus', plan.focus);
    return null;
  }

  public canRemoveNode(node: ComplexNode): boolean {
    const current = this.liveNode(node);
    return !!current?.canBeRemoved() && !this.isInlineNode(current) && !this.isLinkNode(current) &&
      !current.hasXMLMetadata && !this.isTableStructure(current);
  }

  public isLinkNode(node: ComplexNode): boolean {
    return this.matchesRole(node, 'link');
  }

  public isImageNode(node: ComplexNode): boolean {
    return this.matchesRole(node, 'image');
  }

  public imageContext(context: ComplexNode): ComplexNode | null {
    const current = this.liveNode(context);
    return current ? [...current.getPath()].reverse().find(node => this.isImageNode(node)) ?? null : null;
  }

  public prepareImageInsertion(parent: ComplexNode, mapping = this.mappingFor('image', parent)): ImageInsertion | null {
    const attribute = this.nodeConfig.getImageAttribute(mapping);
    if (!mapping || !attribute || !this.liveNode(parent) || this.runningHooks || this.composing) return null;
    const definitions = this.document.schema.childElements(parent.schema).filter(schema =>
      schema.name === mapping.name && schema.namespaceURI === mapping.namespaceURI);
    if (definitions.length !== 1) return null;
    const prefix = mapping.namespaceURI && parent.namespaceURI === mapping.namespaceURI && parent.name.includes(':')
      ? `${parent.name.split(':')[0]}:` : '';
    const image = new ComplexNode(`${prefix}${mapping.name}`, parent, definitions[0], 0, mapping.namespaceURI);
    const fields = attributeFields(image, this.nodeConfig);
    const source = fields.find(field => field.name === attribute.name && field.namespaceURI === attribute.namespaceURI);
    if (!source?.editable || fields.some(field => field.required && !field.editable) ||
        !image.acceptsChildren([]) || this.valueTreeError(image) || insertionIndex(parent, image) === null) return null;
    return { parent, image, original: this.linkSignature(parent) };
  }

  public insertImage(plan: ImageInsertion, source: string, selection: EditorSelection | null,
    requiredValues: AttributeValue[] = []): string | null {
    if (this.runningHooks || this.composing || !this.liveNode(plan.parent) ||
        this.linkSignature(plan.parent) !== plan.original) return 'This location has changed. Reopen the image dialog.';
    const attribute = this.nodeConfig.getImageAttribute({ name: plan.image.schema.name, namespaceURI: plan.image.namespaceURI });
    if (!attribute || !this.isImageNode(plan.image)) return 'The image configuration has changed.';
    const fields = attributeFields(plan.image, this.nodeConfig).filter(field => field.editable);
    const values = fields.map(field => {
      const required = requiredValues.find(value => value.name === field.name && value.namespaceURI === field.namespaceURI);
      const isSource = field.name === attribute.name && field.namespaceURI === attribute.namespaceURI;
      return {
        name: field.name, namespaceURI: field.namespaceURI,
        present: isSource ? true : required?.present ?? field.present,
        value: isSource ? source : required?.value ?? field.value,
      };
    });
    const result = buildAttributes(plan.image, values, this.nodeConfig);
    if ('error' in result) return result.error;
    plan.image.setAttributes(result.attributes);
    const index = insertionIndex(plan.parent, plan.image, this.preferredInsertionIndex(plan.parent, selection));
    if (index === null) return 'This image is not allowed at this location.';
    const children = [...plan.parent.childNodes];
    children.splice(index, 0, plan.image);
    const stage = (root: ComplexNode) => this.stageChildren(root.getComplexNode(plan.parent.uuid)!, children);
    const staged = this.cloneNode(this.document.root, null);
    stage(staged);
    if (!this.validStagedRoot(staged)) return 'This image is not allowed by the schema or configured values.';
    const derived = this.prepareChangeHooks(stage);
    if ('error' in derived) return derived.error.message;
    const snapshot = this.snapshot(); snapshot.selection = selection;
    this.recordHistory(snapshot);
    plan.parent.setChildNodes(children);
    this.applyChangeHooks(derived.changes);
    this.emit('editError', null);
    this.emit('changedFocus', plan.image);
    this.emit('changedDocument', { id: plan.image.uuid, offset: 0 });
    return null;
  }

  public linkContext(context: ComplexNode): ComplexNode | null {
    const current = this.liveNode(context);
    return current ? [...current.getPath()].reverse().find(node => this.isLinkNode(node)) ?? null : null;
  }

  public linkSignature(node: ComplexNode): string {
    return new XMLSerializer().serializeToString(node.buildXML(new Document(), false));
  }

  public linkTextEditable(node: ComplexNode): boolean {
    return node.childNodes.length <= 1 && node.childNodes.every(isText) &&
      (node.schema.valueType === SchemaType.String || node.mixed);
  }

  public prepareLinkInsertion(): LinkInsertion | null {
    const selection = document.getSelection();
    if (this.composing || this.runningHooks || !selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    if (!(range.startContainer instanceof Text) || range.startContainer !== range.endContainer) return null;
    const element = range.startContainer.parentElement?.closest<HTMLElement>('[data-editor-node-id][contenteditable="true"]');
    const id = element?.getAttribute('data-editor-node-id');
    const parent = id && this.document.root.getComplexNode(id);
    if (!parent || !element || !parent.mixed || this.linkContext(parent) || !this.matchesRenderedModel(parent, element)) return null;
    const mapping = this.mappingFor('link', parent);
    const attribute = this.nodeConfig.getLinkAttribute(mapping);
    if (!mapping || !attribute) return null;
    const prefix = range.cloneRange();
    prefix.selectNodeContents(element);
    prefix.setEnd(range.startContainer, range.startOffset);
    const start = prefix.toString().length;
    const end = start + range.toString().length;
    let position = 0;
    let source: ComplexText | undefined;
    let offset = 0;
    for (const child of parent.childNodes) {
      const length = isText(child) ? child.value.length : isElement(child) ? this.textValue(child).length : 0;
      if (isText(child) && start >= position && end <= position + length) {
        source = child; offset = position; break;
      }
      position += length;
    }
    if (!source || source.cdata || start === end ||
        (start > offset && /[\uD800-\uDBFF]/.test(source.value[start - offset - 1]) &&
          /[\uDC00-\uDFFF]/.test(source.value[start - offset])) ||
        (end < offset + source.value.length && /[\uD800-\uDBFF]/.test(source.value[end - offset - 1]) &&
          /[\uDC00-\uDFFF]/.test(source.value[end - offset]))) return null;
    const definitions = this.document.schema.childElements(parent.schema).filter(schema =>
      schema.name === mapping.name && schema.namespaceURI === mapping.namespaceURI);
    if (definitions.length !== 1) return null;
    const prefixName = mapping.namespaceURI && parent.namespaceURI === mapping.namespaceURI && parent.name.includes(':')
      ? `${parent.name.split(':')[0]}:` : '';
    const link = new ComplexNode(`${prefixName}${mapping.name}`, parent, definitions[0], source.index, mapping.namespaceURI);
    const fields = attributeFields(link, this.nodeConfig);
    const url = fields.find(field => field.name === attribute.name && field.namespaceURI === attribute.namespaceURI);
    if (!url?.editable || fields.some(field => field.required && field !== url) ||
        (!link.mixed && link.schema.valueType !== SchemaType.String)) return null;
    const children = [...parent.childNodes];
    children.splice(source.index, 1, link);
    if (!parent.acceptsChildren(children)) return null;
    return { parent, source, start: start - offset, end: end - offset, link, original: this.linkSignature(parent) };
  }

  public canInsertLink(): boolean { return !!this.prepareLinkInsertion(); }

  public insertLink(plan: LinkInsertion, url: string, text: string, selection: EditorSelection | null): string | null {
    if (this.runningHooks || this.composing || !this.liveNode(plan.parent) ||
        !plan.parent.childNodes.includes(plan.source) || this.linkSignature(plan.parent) !== plan.original) {
      return 'This selection has changed. Reopen the link dialog.';
    }
    const attribute = this.nodeConfig.getLinkAttribute({ name: plan.link.schema.name, namespaceURI: plan.link.namespaceURI })!;
    const fields = attributeFields(plan.link, this.nodeConfig).filter(field => field.editable);
    const values = fields.map(field => ({
      name: field.name, namespaceURI: field.namespaceURI,
      present: field.name === attribute.name && field.namespaceURI === attribute.namespaceURI ? true : field.present,
      value: field.name === attribute.name && field.namespaceURI === attribute.namespaceURI ? url : field.value,
    }));
    const result = buildAttributes(plan.link, values, this.nodeConfig);
    if ('error' in result) return result.error;
    if (/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(text)) return 'This value contains invalid XML characters.';
    const valueError = this.nodeValueError(plan.link, text);
    if (valueError) return `Element '${plan.link.name}' ${valueError}.`;
    plan.link.setAttributes(result.attributes);
    plan.link.setChildNodes(text ? [new ComplexText(text, plan.link, 0)] : []);
    const children = [...plan.parent.childNodes];
    const replacement: ComplexNodes[] = [];
    if (plan.start) replacement.push(new ComplexText(plan.source.value.slice(0, plan.start), plan.parent, 0));
    replacement.push(plan.link);
    if (plan.end < plan.source.value.length) replacement.push(new ComplexText(plan.source.value.slice(plan.end), plan.parent, 0));
    children.splice(plan.source.index, 1, ...replacement);
    const stage = (root: ComplexNode) => this.stageChildren(root.getComplexNode(plan.parent.uuid)!, children);
    const staged = this.cloneNode(this.document.root, null);
    stage(staged);
    if (!this.validStagedRoot(staged)) return 'This link is not allowed by the schema or configured values.';
    const derived = this.prepareChangeHooks(stage);
    if ('error' in derived) return derived.error.message;
    const snapshot = this.snapshot(); snapshot.selection = selection;
    this.recordHistory(snapshot);
    plan.parent.setChildNodes(children);
    this.applyChangeHooks(derived.changes);
    this.emit('editError', null);
    this.emit('changedFocus', plan.link);
    this.emit('changedDocument', { id: plan.link.uuid, offset: text.length });
    return null;
  }

  public editLink(node: ComplexNode, url: string, text: string, original: string,
    selection: EditorSelection | null): string | null {
    if (this.runningHooks || this.composing) return 'This link cannot be edited while another edit is active.';
    if (!this.liveNode(node) || !this.isLinkNode(node) || this.linkSignature(node) !== original) {
      return 'This link has changed. Reopen the dialog.';
    }
    const attribute = this.nodeConfig.getLinkAttribute({ name: node.schema.name, namespaceURI: node.namespaceURI })!;
    const fields = attributeFields(node, this.nodeConfig).filter(field => field.editable);
    if (!fields.some(field => field.name === attribute.name && field.namespaceURI === attribute.namespaceURI)) {
      return 'The link destination is not editable.';
    }
    const values = fields.map(field => ({
      name: field.name, namespaceURI: field.namespaceURI,
      present: field.name === attribute.name && field.namespaceURI === attribute.namespaceURI ? true : field.present,
      value: field.name === attribute.name && field.namespaceURI === attribute.namespaceURI ? url : field.value,
    }));
    const result = buildAttributes(node, values, this.nodeConfig);
    if ('error' in result) return result.error;
    const textChanged = text !== this.textValue(node);
    if (textChanged && !this.linkTextEditable(node)) return 'This link text cannot be changed without losing XML content.';
    if (/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(text)) return 'This value contains invalid XML characters.';
    const error = this.nodeValueError(node, text);
    if (error) return `Element '${node.name}' ${error}.`;
    if (!result.changed && !textChanged) return null;
    const stage = (root: ComplexNode) => {
      const current = root.getComplexNode(node.uuid)!;
      current.setAttributes(result.attributes);
      if (textChanged) {
        const old = current.childNodes.find(isText);
        current.setChildNodes([new ComplexText(text, current, 0, old?.cdata)]);
      }
    };
    const staged = this.cloneNode(this.document.root, null);
    stage(staged);
    if (!this.validStagedRoot(staged)) return 'This link is not allowed by the schema or configured values.';
    const derived = this.prepareChangeHooks(stage);
    if ('error' in derived) return derived.error.message;
    const snapshot = this.snapshot(); snapshot.selection = selection;
    this.recordHistory(snapshot);
    node.setAttributes(result.attributes);
    if (textChanged) {
      const old = node.childNodes.find(isText);
      node.setChildNodes([new ComplexText(text, node, 0, old?.cdata)]);
    }
    this.applyChangeHooks(derived.changes);
    this.emit('editError', null);
    const focus = selection && selection.id !== node.uuid && node.getComplexNode(selection.id)
      ? selection : { id: node.uuid, offset: Math.min(selection?.id === node.uuid ? selection.offset : 0, text.length) };
    this.emit('changedFocus', this.document.root.getComplexNode(focus.id) ?? node);
    this.emit('changedDocument', focus);
    return null;
  }

  public removeLink(node: ComplexNode, original: string, selection: EditorSelection | null): string | null {
    if (this.runningHooks || this.composing || !this.liveNode(node) || !this.isLinkNode(node) ||
        this.linkSignature(node) !== original || !node.parentNode) return 'This link is no longer available.';
    const attribute = this.nodeConfig.getLinkAttribute({ name: node.schema.name, namespaceURI: node.namespaceURI })!;
    const field = attributeFields(node, this.nodeConfig).find(candidate =>
      candidate.name === attribute.name && candidate.namespaceURI === attribute.namespaceURI);
    if (!field?.editable) return 'The link destination is not editable.';
    if (node.attributes.some(attr => attr.name.split(':').pop() !== attribute.name || attr.namespaceURI !== attribute.namespaceURI)) {
      return 'This link has other attributes that cannot be preserved when removing it.';
    }
    const parent = node.parentNode;
    const before = parent.childNodes.slice(0, node.index).reduce((sum, child) =>
      sum + (isText(child) ? child.value.length : isElement(child) ? this.textValue(child).length : 0), 0);
    const children = [...parent.childNodes];
    children.splice(node.index, 1, ...node.childNodes);
    const stage = (root: ComplexNode) => this.stageChildren(root.getComplexNode(parent.uuid)!, children);
    const staged = this.cloneNode(this.document.root, null);
    stage(staged);
    if (!parent.acceptsChildren(children) || !this.validStagedRoot(staged)) {
      return 'This link cannot be removed without violating the schema.';
    }
    const derived = this.prepareChangeHooks(stage);
    if ('error' in derived) return derived.error.message;
    const snapshot = this.snapshot(); snapshot.selection = selection;
    this.recordHistory(snapshot);
    parent.setChildNodes(children);
    this.applyChangeHooks(derived.changes);
    this.emit('editError', null);
    const focus = selection && selection.id !== node.uuid && this.document.root.getComplexNode(selection.id)
      ? selection : { id: parent.uuid, offset: before + Math.min(selection?.id === node.uuid ? selection.offset : 0, this.textValue(parent).length - before) };
    this.emit('changedFocus', this.document.root.getComplexNode(focus.id) ?? parent);
    this.emit('changedDocument', focus);
    return null;
  }

  public isInlineNode(node: ComplexNode): boolean {
    return inlineRoles.some(role => this.matchesRole(node, role));
  }

  private inlineUnwrapPlan(node: ComplexNode): { parent: ComplexNode; children: ComplexNodes[] } | null {
    const current = this.liveNode(node);
    const parent = current?.parentNode;
    if (!current || !parent || !this.isInlineNode(current) || this.composing || this.runningHooks ||
        current.attributes.length || current.hasXMLMetadata) return null;
    const children = [...parent.childNodes];
    children.splice(current.index, 1, ...current.childNodes);
    if ((!parent.mixed && current.childNodes.some(isText) && parent.schema.valueType !== SchemaType.String) ||
        !parent.acceptsChildren(children) || this.valueTreeError(parent, children)) return null;
    const root = this.cloneNode(this.document.root, null);
    this.stageChildren(root.getComplexNode(parent.uuid)!, children);
    return this.validStagedRoot(root) ? { parent, children } : null;
  }

  public unwrapInline(node: ComplexNode): boolean {
    this.hookFailure = false;
    const plan = this.inlineUnwrapPlan(node);
    if (!plan) return false;
    const selection = this.captureSelection();
    const before = plan.parent.childNodes.slice(0, node.index).reduce((sum, child) =>
      sum + (isText(child) ? child.value.length : isElement(child) ? this.textValue(child).length : 0), 0);
    const focus = selection?.id === node.uuid ? {
      id: plan.parent.uuid, offset: before + selection.offset,
      ...(selection.selectionEnd === undefined ? {} : { selectionEnd: before + selection.selectionEnd }),
    } : selection ?? { id: plan.parent.uuid, offset: before };
    const derived = this.structuralChangeHooks(root => this.stageChildren(root.getComplexNode(plan.parent.uuid)!, plan.children));
    if (!derived) return false;
    this.recordHistory(this.snapshot());
    plan.parent.setChildNodes(plan.children);
    this.applyChangeHooks(derived);
    this.inlineBoundary = null;
    this.emit('editError', null);
    this.emit('changedDocument', focus);
    this.emit('changedFocus', this.document.root.getComplexNode(focus.id) ?? plan.parent);
    return true;
  }

  public removeNode(node: ComplexNode): boolean {
    this.hookFailure = false;
    const current = this.liveNode(node);
    if (!current) return false;
    node = current;
    const parent = node.parentNode;
    if (!parent || !this.canRemoveNode(node)) return false;
    const children = parent.childNodes.filter((child) => child !== node);
    const derived = this.structuralChangeHooks(root => this.stageChildren(root.getComplexNode(parent.uuid)!, children));
    if (!derived) return false;
    this.recordHistory(this.snapshot());
    parent.setChildNodes(children);
    this.applyChangeHooks(derived);
    this.emit('changedDocument', { id: parent.uuid, offset: 0 });
    this.emit('changedFocus', parent);
    return true;
  }

  public editAttributes(node: ComplexNode, values: AttributeValue[], original: string, selection: EditorSelection | null,
    afterSelection: EditorSelection | null = selection): string | null {
    if (this.runningHooks) return 'Reentrant edits are not supported while a change hook is running.';
    const current = this.liveNode(node);
    if (!current || attributeSignature(current) !== original) {
      return 'This element or its attributes have changed. Reopen the panel.';
    }
    node = current;
    const result = buildAttributes(node, values, this.nodeConfig);
    if ('error' in result) return result.error;
    if (!result.changed) return null;
    const snapshot = this.snapshot();
    snapshot.selection = selection;
    this.recordHistory(snapshot);
    node.setAttributes(result.attributes);
    this.emit('editError', null);
    const target = afterSelection && this.document.root.getComplexNode(afterSelection.id) ? afterSelection : { id: node.uuid, offset: 0 };
    this.emit('changedDocument', target);
    return null;
  }

  public setAttributeValue(node: ComplexNode, field: AttributeField, value: string,
    before: EditorSelection, after: EditorSelection): string | null {
    if (!this.liveNode(node)) return 'This element has changed. Reopen the editor.';
    const fields = attributeFields(node, this.nodeConfig).filter(item => item.editable);
    const current = fields.find(item => item.name === field.name && item.namespaceURI === field.namespaceURI);
    if (!current?.present || current.value !== field.value) return 'This attribute has changed. Reopen the editor.';
    const values = fields.map(item => ({
      name: item.name, namespaceURI: item.namespaceURI, present: item.present,
      value: item === current ? value : item.value,
    }));
    return this.editAttributes(node, values, attributeSignature(node), before, after);
  }

  public setNodeValue(node: ComplexNode, value: string, selection: EditorSelection | null): string | null {
    if (!this.liveNode(node)) return 'This element has changed. Reopen the panel.';
    if ((node.schema.valueType !== SchemaType.String && node.schema.valueType !== SchemaType.Number) ||
        node.childNodes.length > 1 || node.childNodes.some(child => !isText(child))) {
      return 'This element value cannot be replaced without losing XML content.';
    }
    if (/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(value)) {
      return 'This value contains invalid XML characters.';
    }
    const error = this.nodeValueError(node, value);
    if (error) return `Element '${node.name}' ${error}.`;
    if (this.textValue(node) === value) return null;
    const derived = this.prepareChangeHooks(root => {
      const current = root.getComplexNode(node.uuid)!;
      const text = current.childNodes.find(isText) ?? new ComplexText('', current, 0);
      text.value = value;
      current.setChildNodes([text]);
    });
    if ('error' in derived) return derived.error.message;
    const snapshot = this.snapshot();
    snapshot.selection = selection;
    this.recordHistory(snapshot);
    const text = node.childNodes.find(isText) ?? new ComplexText('', node, 0);
    text.value = value;
    node.setChildNodes([text]);
    this.applyChangeHooks(derived.changes);
    this.emit('editError', null);
    this.emit('changedDocument', { id: node.uuid, offset: value.length });
    return null;
  }

  private nodeValueError(node: ComplexNode, value: string): string | null {
    const type = node.schema.valueType;
    const simpleType = node.schema.simpleType ??
      (type === SchemaType.String || type === SchemaType.Number ? { type, restrictions: [] } : undefined);
    const schemaError = simpleType && validateElementValue(value, simpleType, node.schema.fixedValue);
    if (schemaError) return schemaError;
    const options = this.nodeConfig?.getNodeValues(node.name, node.namespaceURI);
    if (!options?.restrictValues) return null;
    const original = this.document.root.getComplexNode(node.uuid);
    return validateConfiguredValue(options, value, node.schema.valueType, original ? this.textValue(original) : undefined);
  }

  private prepareChangeHooks(applyPrimary: (root: ComplexNode) => void):
    { changes: Array<{ id: string; attributes: ComplexAttribute[] }> } | { error: Error } {
    if (this.runningHooks) return { error: new Error('Change hook failed: reentrant edits are not supported.') };
    if (!this.hooks?.length) return { changes: [] };
    const root = this.cloneNode(this.document.root, null);
    applyPrimary(root);
    const operations: Array<{ parent: ComplexNode; operation: ChangeOperation }> = [];
    const matches = (node: ComplexNode, name: ExpandedName) =>
      node.name.split(':').pop() === name.name && node.namespaceURI === (name.namespaceURI ?? null);
    const snapshot = (element: ComplexNode, child: ComplexNode): ChangeSnapshot => Object.freeze({
      element: Object.freeze({
        name: element.name.split(':').pop()!, namespaceURI: element.namespaceURI,
        attributes: Object.freeze(element.attributes.map(attribute => Object.freeze({
          name: attribute.name.split(':').pop()!, namespaceURI: attribute.namespaceURI, value: attribute.value,
        }))),
      }),
      child: Object.freeze({ name: child.name.split(':').pop()!, namespaceURI: child.namespaceURI,
        text: this.textValue(child) }),
    });
    this.runningHooks = true;
    try {
      const visit = (before: ComplexNode) => {
        const after = root.getComplexNode(before.uuid);
        if (!after) return;
        for (const child of before.elementChildNodes) {
          const next = after.elementChildNodes.find(candidate => candidate.uuid === child.uuid);
          if (next && this.textValue(child) !== this.textValue(next)) {
            for (const hook of this.hooks) {
              if (!matches(before, hook.element) || !matches(after, hook.element) ||
                  !matches(child, hook.child) || !matches(next, hook.child)) continue;
              const result: unknown = hook.apply(Object.freeze({ before: snapshot(before, child), after: snapshot(after, next) }));
              if (!Array.isArray(result)) throw new TypeError('A change hook must return an array of operations.');
              for (const value of result) {
                if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid change operation.');
                const operation = value as Record<string, unknown>;
                if ((operation.type !== 'setAttribute' && operation.type !== 'removeAttribute') ||
                    typeof operation.name !== 'string' || !operation.name || operation.name.includes(':') ||
                    (operation.namespaceURI !== undefined && operation.namespaceURI !== null &&
                      (typeof operation.namespaceURI !== 'string' || !operation.namespaceURI)) ||
                    (operation.type === 'setAttribute' && typeof operation.value !== 'string') ||
                    Object.keys(operation).some(key => !['type', 'name', 'namespaceURI', 'value'].includes(key)) ||
                    (operation.type === 'removeAttribute' && 'value' in operation)) {
                  throw new TypeError('Invalid change operation.');
                }
                if (operation.type === 'setAttribute') {
                  if (typeof operation.value !== 'string') throw new TypeError('Invalid change operation.');
                  operations.push({ parent: after, operation: { type: 'setAttribute', name: operation.name,
                    namespaceURI: operation.namespaceURI, value: operation.value } });
                } else {
                  operations.push({ parent: after, operation: { type: 'removeAttribute', name: operation.name,
                    namespaceURI: operation.namespaceURI } });
                }
              }
            }
          }
          visit(child);
        }
      };
      visit(this.document.root);
      const seen = new Set<string>();
      const changed = new Set<ComplexNode>();
      for (const { parent, operation } of operations) {
        const namespaceURI = operation.namespaceURI ?? null;
        const key = JSON.stringify([parent.uuid, namespaceURI, operation.name]);
        if (seen.has(key)) throw new Error('Change hooks cannot update the same attribute more than once.');
        seen.add(key);
        const fields = attributeFields(parent, this.nodeConfig, true).filter(field => field.editable);
        const field = fields.find(candidate => candidate.name === operation.name && candidate.namespaceURI === namespaceURI);
        if (!field) throw new Error(`Attribute '${operation.name}' is unavailable for host updates.`);
        const values = fields.map(candidate => ({
          name: candidate.name, namespaceURI: candidate.namespaceURI,
          present: candidate === field ? operation.type === 'setAttribute' : candidate.present,
          value: candidate === field && operation.type === 'setAttribute' ? operation.value : candidate.value,
        }));
        const result = buildAttributes(parent, values, this.nodeConfig, true);
        if ('error' in result) throw new Error(result.error);
        if (result.changed) { parent.setAttributes(result.attributes); changed.add(parent); }
      }
      if (changed.size) {
        const document = new Document();
        document.append(root.buildXML(document, false));
        validateDocument(document, this.document.schema);
      }
      return { changes: Array.from(changed, node => ({ id: node.uuid, attributes: node.attributes })) };
    } catch (error) {
      return { error: new Error(`Change hook failed: ${error instanceof Error ? error.message : String(error)}`) };
    } finally {
      this.runningHooks = false;
    }
  }

  private applyChangeHooks(changes: Array<{ id: string; attributes: ComplexAttribute[] }>): void {
    changes.forEach(change => this.document.getComplexNode(change.id).setAttributes(change.attributes));
  }

  private stageChildren(parent: ComplexNode, children: ComplexNodes[]): void {
    parent.setChildNodes(children.map((child, index) => isElement(child) ? this.cloneNode(child, parent)
      : isText(child) ? new ComplexText(child.value, parent, index, child.cdata)
        : isProcessingInstruction(child)
          ? new ComplexProcessingInstruction(child.target, child.value, parent, index)
          : new ComplexComment(child.value, parent, index)));
  }

  private structuralChangeHooks(applyPrimary: (root: ComplexNode) => void):
    Array<{ id: string; attributes: ComplexAttribute[] }> | null {
    const derived = this.prepareChangeHooks(applyPrimary);
    if ('error' in derived) {
      this.hookFailure = true;
      this.emit('editError', derived.error);
      return null;
    }
    return derived.changes;
  }

  private valueTreeError(node: ComplexNode, children: ComplexNodes[] = node.childNodes): string | null {
    const value = children.map(child => isText(child) ? child.value : isElement(child) ? this.textValue(child) : '').join('');
    return this.nodeValueError(node, value) ??
      children.filter(isElement).map(child => this.valueTreeError(child)).find(error => error !== null) ?? null;
  }

  private liveNode(node: ComplexNode): ComplexNode | null {
    const current = this.document.root.getComplexNode(node.uuid);
    return current?.isSameInstance(node) ? current : null;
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
          if (isElement(node)) visit(node);
          return;
        }
        if (!parent.mixed && parent.schema.valueType !== SchemaType.String) return;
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
          (!context.parent.mixed && context.parent.schema.valueType !== SchemaType.String) ||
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
    for (const node of updates.keys()) {
      const parent = node.parentNode!;
      const value = parent.childNodes.map((child) => isText(child)
        ? updates.get(child)?.value ?? child.value : isElement(child) ? this.textValue(child) : '').join('');
      const error = this.nodeValueError(parent, value);
      if (error) { this.emit('editError', `Element '${parent.name}' ${error}.`); return 0; }
    }
    const derived = this.prepareChangeHooks(root => {
      updates.forEach((update, text) => {
        const parent = root.getComplexNode(text.parentNode!.uuid)!;
        const child = parent.childNodes[text.index];
        if (!isText(child)) throw new Error('Text update no longer matches the document.');
        child.value = update.value;
      });
    });
    if ('error' in derived) { this.emit('editError', derived.error); return 0; }
    this.recordHistory(this.snapshot());
    this.pendingInput = null;
    const command = new EditTextCommand();
    updates.forEach((update, node) => command.execute(node, this.document, update.value));
    this.applyChangeHooks(derived.changes);
    const first = matches.find((match) => match.text !== replacement)!;
    const parent = this.textMatches.get(first)!.parent;
    const offset = parent.childNodes.slice(0, first.textIndex).reduce((length, child) =>
      length + (isText(child) ? child.value.length : isElement(child) ? this.textValue(child).length : 0), 0);
    this.emit('changedFocus', parent);
    this.emit('changedDocument', { id: parent.uuid, offset: offset + first.start + replacement.length });
    return count;
  }

  public save() {
    this.emit('save', new XMLSerializer().serializeToString(this.document.getXML()));
  }

  public textValue(node: ComplexNode): string {
    return node.childNodes.map((child) =>
      isText(child) ? child.value : isElement(child) ? this.textValue(child) : '',
    ).join('');
  }

  private cloneNode(node: ComplexNode, parent: ComplexNode | null): ComplexNode {
    const copy = new ComplexNode(node.name, parent, node.schema, node.index, node.namespaceURI, node.uuid);
    copy.setAttributes(node.attributes.map((attr) => new ComplexAttribute(attr.name, attr.value, attr.schema, attr.namespaceURI)));
    copy.setChildNodes(node.childNodes.map((child) => isText(child)
      ? new ComplexText(child.value, copy, child.index, child.cdata)
      : isElement(child) ? this.cloneNode(child, copy)
        : isProcessingInstruction(child)
          ? new ComplexProcessingInstruction(child.target, child.value, copy, child.index)
          : new ComplexComment(child.value, copy, child.index)));
    return copy;
  }

  public get canUndo(): boolean {
    return (this.undoStack?.length ?? 0) > 0;
  }

  public get canRedo(): boolean {
    return (this.redoStack?.length ?? 0) > 0;
  }

  public captureSelection(): EditorSelection | null {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    if (active instanceof HTMLElement &&
        active.dataset.jigsawAttributeOwner && active.dataset.jigsawAttributeName) {
      if (!this.document.root.getComplexNode(active.dataset.jigsawAttributeOwner)) return null;
      return {
        id: active.dataset.jigsawAttributeOwner,
        attribute: { name: active.dataset.jigsawAttributeName, namespaceURI: active.dataset.jigsawAttributeNamespace || null,
          ...(active.dataset.jigsawAttributeSource ? { source: active.dataset.jigsawAttributeSource,
            occurrence: Number(active.dataset.jigsawAttributeOccurrence ?? 0) } : {}) },
        ...(active instanceof HTMLInputElement
          ? { offset: active.selectionStart ?? 0, ...(active.selectionStart !== active.selectionEnd
            ? { selectionEnd: active.selectionEnd ?? 0 } : {}) }
          : active instanceof HTMLSelectElement ? { offset: 0 } : readTextSelection(active) ?? { offset: 0 }),
      };
    }
    const selection = document.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    const paragraphs = range && this.adjacentBlockSelection(range);
    if (paragraphs) return { id: paragraphs.blocks[0].uuid, offset: paragraphs.start,
      endId: paragraphs.blocks[paragraphs.blocks.length - 1].uuid, selectionEnd: paragraphs.end };
    const element = range?.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
      ? range.commonAncestorContainer as Element : range?.commonAncestorContainer.parentElement;
    const mapped = element?.closest('[data-editor-node-id]');
    const id = mapped?.getAttribute('data-editor-node-id');
    if (range && mapped && id) {
      const prefix = range.cloneRange();
      prefix.selectNodeContents(mapped);
      prefix.setEnd(range.startContainer, range.startOffset);
      const offset = prefix.toString().length;
      prefix.setEnd(range.endContainer, range.endOffset);
      return { id, offset, ...(range.collapsed ? {} : { selectionEnd: prefix.toString().length }) };
    }
    return null;
  }

  private snapshot(): EditorSnapshot {
    return { root: this.cloneNode(this.document.root, null), selection: this.captureSelection() };
  }

  private recordHistory(snapshot: EditorSnapshot) {
    (this.undoStack ??= []).push(snapshot);
    this.redoStack = [];
    this.emit('changedHistory');
  }

  private restore(snapshot: EditorSnapshot) {
    this.document.root = snapshot.root;
    this.pendingInput = null;
    this.inlineBoundary = null;
    this.inputTarget = null;
    this.compositionElement = null;
    this.emit('editError', null);
    const target = snapshot.selection ?? { id: snapshot.root.uuid, offset: 0 };
    const node = this.document.root.getComplexNode(target.id) ?? this.document.root;
    this.emit('changedFocus', node);
    const length = target.attribute
      ? node.attributes.find(attribute => attribute.name.split(':').pop() === target.attribute!.name &&
        attribute.namespaceURI === target.attribute!.namespaceURI)?.value.length ?? 0 : this.textValue(node).length;
    const end = target.endId ? this.document.root.getComplexNode(target.endId) : node;
    const endLength = target.endId && end ? this.textValue(end).length : length;
    this.emit('changedDocument', { id: node.uuid, ...(target.attribute ? { attribute: target.attribute } : {}), offset: Math.min(target.offset, length),
      ...(target.endId && end ? { endId: target.endId } : {}),
      ...(target.selectionEnd === undefined ? {} : { selectionEnd: Math.min(target.selectionEnd, endLength) }) });
    this.emit('changedHistory');
  }

  public undo() {
    if (this.runningHooks) { this.emit('editError', new Error('Undo is unavailable while a change hook is running.')); return; }
    const previous = this.undoStack?.pop();
    if (!previous) return;
    (this.redoStack ??= []).push(this.snapshot());
    this.restore(previous);
  }

  public redo() {
    if (this.runningHooks) { this.emit('editError', new Error('Redo is unavailable while a change hook is running.')); return; }
    const next = this.redoStack?.pop();
    if (!next) return;
    (this.undoStack ??= []).push(this.snapshot());
    this.restore(next);
  }

  private splitChildren(node: ComplexNode, offset: number, within?: ComplexNode): [ComplexNodes[], ComplexNodes[]] | null {
    if (node.hasXMLMetadata || (within && within.parentNode !== node)) return null;
    const left: ComplexNodes[] = [];
    const right: ComplexNodes[] = [];
    let remaining = offset;
    for (const child of node.childNodes) {
      if (!isText(child) && !isElement(child)) return null;
      // Anchor structural boundaries in XML, not reordered rendered text or adjacent empty fields.
      if (within) remaining = child === within ? offset : child.index < within.index ? Infinity : -Infinity;
      const length = isText(child) ? child.value.length : this.textValue(child).length;
      if (isText(child)) {
        const split = Math.max(0, Math.min(remaining, length));
        if (split > 0 && split < length && /[\uD800-\uDBFF]/.test(child.value[split - 1]) &&
            /[\uDC00-\uDFFF]/.test(child.value[split])) return null;
        if (split) left.push(new ComplexText(child.value.slice(0, split), node, 0));
        if (split < length) right.push(new ComplexText(child.value.slice(split), node, 0));
      } else if (remaining <= 0 && !(child === within && remaining === length)) {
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

  private cleanupEmptySplit(root: ComplexNode, original: ComplexNode, next: ComplexNode): Set<string> {
    const removed = new Set<string>();
    const container = original.parentNode;
    const policy = container && this.nodeConfig?.getSplitCleanup(
      { name: container.schema.name, namespaceURI: container.namespaceURI },
      { name: original.schema.name, namespaceURI: original.namespaceURI });
    if (!policy) return removed;
    const plans = [original, next].filter(node =>
      policy.sides === 'both' || (policy.sides === 'original' ? node === original : node === next))
      .map(node => ({
        node, before: node.childNodes,
        empty: node.elementChildNodes.filter(child => !child.hasAttributes && !child.hasXMLMetadata &&
          child.childNodes.every(part => isText(part) && part.value === '') &&
          policy.children.some(mapping => mapping.name === child.schema.name && mapping.namespaceURI === child.namespaceURI)),
      })).filter(plan => plan.empty.length);
    if (!plans.length) return removed;
    for (const plan of plans) plan.node.setChildNodes(plan.before.filter(child =>
      !isElement(child) || !plan.empty.includes(child)));
    if (this.validStagedRoot(root)) {
      plans.forEach(plan => plan.empty.forEach(child => removed.add(child.uuid)));
      return removed;
    }
    plans.forEach(plan => plan.node.setChildNodes(plan.before));
    for (const plan of plans) for (const child of plan.empty) {
      const before = plan.node.childNodes;
      plan.node.setChildNodes(before.filter(part => part !== child));
      if (this.validStagedRoot(root)) removed.add(child.uuid);
      else plan.node.setChildNodes(before);
    }
    return removed;
  }

  private splitTextNode(node: ComplexNode, start: number, end: number, content?: ComplexNode): boolean {
    const parent = node.parentNode;
    if (!parent || (parent.mixed && !this.isBlockContainer(parent)) ||
        this.nodeConfig?.isBlockContainer(node.schema.name, node.namespaceURI) ||
        node.hasAttributes || this.isTableStructure(node)) return false;
    const isListItem = this.matchesRole(node, 'listItem');
    const isListParagraph = this.matchesRole(node, 'paragraph') && this.matchesRole(parent, 'listItem');
    const containerMapping = { name: parent.schema.name, namespaceURI: parent.namespaceURI };
    const itemMapping = { name: node.schema.name, namespaceURI: node.namespaceURI };
    const parentSplit = !!content && content.parentNode === node &&
      (isListItem || this.nodeConfig?.canSplitItem(containerMapping, itemMapping)) &&
      !this.nodeConfig?.canSplitItem(containerMapping, itemMapping,
        { name: content.schema.name, namespaceURI: content.namespaceURI });
    if ((content && !parentSplit) || (!node.mixed && !isListItem && !isListParagraph && !parentSplit)) return false;
    const tail = this.splitChildren(node, end, content);
    if (!tail) return false;
    const prefix = new ComplexNode(node.name, null, node.schema, 0, node.namespaceURI);
    prefix.setChildNodes(tail[0]);
    const prefixContent = content && prefix.elementChildNodes.find(child => child.uuid === content.uuid);
    const head = content && !prefixContent ? [prefix.childNodes, []] : this.splitChildren(prefix, start, prefixContent);
    if (!head) return false;
    const first = this.constructChildren(node, head[0]);
    const next = this.createSplitNode(node, parent);
    if ('error' in first || !next) return false;
    const second = this.constructChildren(next, tail[1], true);
    if ('error' in second) return false;
    const children = [...parent.childNodes];
    children.splice(node.index + 1, 0, next);
    if (!parent.acceptsChildren(children) || this.valueTreeError(node, first.children) || this.valueTreeError(next, second.children)) return false;
    const cleaned = new Set<string>();
    const keep = (child: ComplexNodes) => !isElement(child) || !cleaned.has(child.uuid);
    const stage = (root: ComplexNode) => {
      const current = root.getComplexNode(node.uuid)!;
      this.stageChildren(current, first.children);
      const stagedParent = root.getComplexNode(parent.uuid)!;
      const stagedNext = this.cloneNode(next, stagedParent);
      this.stageChildren(stagedNext, second.children);
      const siblings = [...stagedParent.childNodes];
      siblings.splice(node.index + 1, 0, stagedNext);
      stagedParent.setChildNodes(siblings);
      if (cleaned.size) {
        current.setChildNodes(current.childNodes.filter(keep));
        stagedNext.setChildNodes(stagedNext.childNodes.filter(keep));
      }
    };
    const root = this.cloneNode(this.document.root, null);
    stage(root);
    if (!this.validStagedRoot(root)) return false;
    this.cleanupEmptySplit(root, root.getComplexNode(node.uuid)!, root.getComplexNode(next.uuid)!)
      .forEach(id => cleaned.add(id));
    const derived = this.structuralChangeHooks(stage);
    if (!derived) return false;
    this.recordHistory(this.snapshot());
    node.setChildNodes(first.children.filter(keep));
    next.setChildNodes(second.children.filter(keep));
    parent.setChildNodes(children);
    this.applyChangeHooks(derived);
    const focusTarget = (current: ComplexNode): ComplexNode | undefined =>
      current.mixed || current.schema.valueType === SchemaType.String
        ? current : current.elementChildNodes.map(focusTarget).find((child) => child !== undefined);
    const continuation = content && end < this.textValue(content).length && tail[1][0];
    const focus = continuation && isElement(continuation) ? next.getComplexNode(continuation.uuid) : next;
    this.emit('changedDocument', { id: (focusTarget(focus ?? next) ?? next).uuid, offset: 0 });
    return true;
  }

  private splitConfiguredItem(content: ComplexNode, start: number, end: number): boolean {
    const item = content.parentNode;
    const container = item?.parentNode;
    const listParagraph = !!item && this.matchesRole(item, 'listItem') && this.matchesRole(content, 'paragraph');
    if (!item || !container || item.hasAttributes || content.hasAttributes || this.isTableStructure(item) ||
        (!listParagraph && !this.nodeConfig?.canSplitItem(
          { name: container.schema.name, namespaceURI: container.namespaceURI },
          { name: item.schema.name, namespaceURI: item.namespaceURI },
          { name: content.schema.name, namespaceURI: content.namespaceURI }))) return false;
    const tail = this.splitChildren(content, end);
    if (!tail) return false;
    const prefix = new ComplexNode(content.name, null, content.schema, 0, content.namespaceURI);
    prefix.setChildNodes(tail[0]);
    const head = this.splitChildren(prefix, start);
    if (!head) return false;
    const first = this.constructChildren(content, head[0]);
    const next = this.createSplitNode(item, container);
    if ('error' in first || !next) return false;
    const matches = next.elementChildNodes.filter(child => child.schema.name === content.schema.name &&
      child.namespaceURI === content.namespaceURI);
    if (matches.length > 1) return false;
    const nextContent = matches[0] ?? this.createSplitNode(content, next);
    if (!nextContent) return false;
    if (!this.templateElement(item.schema) && !this.templateElement(content.schema)) {
      nextContent.name = content.name;
      nextContent.setAttributes(content.attributes.map(attribute =>
        new ComplexAttribute(attribute.name, attribute.value, attribute.schema, attribute.namespaceURI)));
    }
    const second = this.constructChildren(nextContent, tail[1], this.templateElement(item.schema) ? 'template' : true);
    if ('error' in second) return false;
    nextContent.setChildNodes(second.children);
    if (!matches.length) {
      const completed = this.constructChildren(next, [nextContent], 'insert');
      if ('error' in completed) return false;
      next.setChildNodes(completed.children);
    }
    if (this.valueTreeError(content, first.children) || this.valueTreeError(next)) return false;
    if (!nextContent.acceptsChildren(nextContent.childNodes) || !next.acceptsChildren(next.childNodes)) return false;
    const children = [...container.childNodes];
    children.splice(item.index + 1, 0, next);
    if (!container.acceptsChildren(children)) return false;
    const cleaned = new Set<string>();
    const keep = (child: ComplexNodes) => !isElement(child) || !cleaned.has(child.uuid);
    const stage = (root: ComplexNode) => {
      this.stageChildren(root.getComplexNode(content.uuid)!, first.children);
      const stagedContainer = root.getComplexNode(container.uuid)!;
      const stagedNext = this.cloneNode(next, stagedContainer);
      const siblings = [...stagedContainer.childNodes];
      siblings.splice(item.index + 1, 0, stagedNext);
      stagedContainer.setChildNodes(siblings);
      if (cleaned.size) {
        const stagedItem = root.getComplexNode(item.uuid)!;
        stagedItem.setChildNodes(stagedItem.childNodes.filter(keep));
        stagedNext.setChildNodes(stagedNext.childNodes.filter(keep));
      }
    };
    const root = this.cloneNode(this.document.root, null);
    stage(root);
    if (!this.validStagedRoot(root)) return false;
    this.cleanupEmptySplit(root, root.getComplexNode(item.uuid)!, root.getComplexNode(next.uuid)!)
      .forEach(id => cleaned.add(id));
    const derived = this.structuralChangeHooks(stage);
    if (!derived) return false;
    this.recordHistory(this.snapshot());
    content.setChildNodes(first.children);
    if (cleaned.size) {
      item.setChildNodes(item.childNodes.filter(keep));
      next.setChildNodes(next.childNodes.filter(keep));
    }
    container.setChildNodes(children);
    this.applyChangeHooks(derived);
    const focus = next.getComplexNode(nextContent.uuid) ?? next;
    this.emit('changedDocument', { id: (firstEditableTemplateNode(focus) ?? focus).uuid, offset: 0 });
    return true;
  }

  private mergeTextNode(node: ComplexNode, previous: boolean): boolean {
    const parent = node.parentNode;
    if (!parent || (parent.mixed && !this.isBlockContainer(parent)) || !node.mixed || this.isTableStructure(node)) return false;
    const siblings = parent.elementChildNodes;
    const other = siblings[siblings.indexOf(node) + (previous ? -1 : 1)];
    if (!other || other.schema !== node.schema || !other.mixed) return false;
    const between = parent.childNodes.slice(Math.min(node.index, other.index) + 1, Math.max(node.index, other.index));
    if (parent.mixed && between.length) return false;
    if (between.some((child) => !isText(child) || child.value.trim() !== '')) return false;
    if (JSON.stringify(node.attributes.map((a) => [a.namespaceURI, a.name, a.value])) !==
        JSON.stringify(other.attributes.map((a) => [a.namespaceURI, a.name, a.value]))) return false;
    const first = previous ? other : node;
    const second = previous ? node : other;
    const offset = this.textValue(first);
    const combined = this.constructChildren(first, [...first.childNodes, ...second.childNodes]);
    if ('error' in combined) return false;
    const children = combined.children;
    const siblingsAfter = parent.childNodes.filter((child) => child !== second);
    if (!first.acceptsChildren(children) || !parent.acceptsChildren(siblingsAfter)) return false;
    const stage = (root: ComplexNode) => {
      this.stageChildren(root.getComplexNode(first.uuid)!, children);
      const stagedParent = root.getComplexNode(parent.uuid)!;
      stagedParent.setChildNodes(stagedParent.childNodes.filter(child => !isElement(child) || child.uuid !== second.uuid));
    };
    const root = this.cloneNode(this.document.root, null);
    stage(root);
    if (!this.validStagedRoot(root)) return false;
    const derived = this.structuralChangeHooks(stage);
    if (!derived) return false;
    this.recordHistory(this.snapshot());
    first.setChildNodes(children);
    parent.setChildNodes(siblingsAfter);
    this.applyChangeHooks(derived);
    this.emit('changedDocument', { id: first.uuid, offset: offset.length });
    return true;
  }

  private removeEmptyContainer(node: ComplexNode, element: HTMLElement, before: EditorSnapshot): boolean {
    const parent = node.parentNode;
    const container = parent?.parentNode;
    if (!parent || !container || parent.mixed || parent.hasAttributes || node.hasAttributes || this.isTableStructure(parent) ||
        parent.hasXMLMetadata || parent.elementChildNodes.length !== 1 ||
        parent.elementChildNodes[0] !== node ||
        node.childNodes.some(child => !isText(child) || child.cdata) ||
        parent.childNodes.some(child => child !== node && (!isText(child) || child.cdata || child.value.trim() !== '')) ||
        !container.canRemoveChild(parent)) return false;
    if (parent.childNodes.some(child => isText(child) && child.value !== '')) {
      for (let ancestor: ComplexNode | null = parent; ancestor; ancestor = ancestor.parentNode) {
        const space = ancestor.attributes.find(attribute =>
          attribute.namespaceURI === 'http://www.w3.org/XML/1998/namespace' && attribute.name.split(':').pop() === 'space');
        if (space) {
          if (space.value !== 'default') return false;
          break;
        }
      }
    }
    const siblings = container.elementChildNodes;
    const previous = siblings[siblings.indexOf(parent) - 1];
    if (!previous || previous.schema !== parent.schema || previous.namespaceURI !== parent.namespaceURI ||
        container.childNodes.slice(previous.index + 1, parent.index).some(child =>
          !isText(child) || child.cdata || child.value.trim() !== '')) return false;

    const content = element.closest('.jigsaw-content');
    if (!content) return false;
    const mapped = Array.from(content.querySelectorAll<HTMLElement>('[data-editor-node-id]'));
    const previousDisplays = mapped.filter(display => display.dataset.editorNodeId === previous.uuid);
    if (previousDisplays.length !== 1) return false;
    const display = previousDisplays[0];
    const targets = [display, ...Array.from(display.querySelectorAll<HTMLElement>('[data-editor-node-id]'))];
    const target = targets[targets.length - 1];
    const targetId = target.dataset.editorNodeId;
    const targetNode = targetId && previous.getComplexNode(targetId);
    if (!targetNode || target.getAttribute('contenteditable') !== 'true' ||
        mapped.filter(item => item.dataset.editorNodeId === targetId).length !== 1 ||
        target.textContent !== this.textValue(targetNode)) return false;

    const remaining = container.childNodes.filter(child => child !== parent);
    const derived = this.structuralChangeHooks(root => this.stageChildren(root.getComplexNode(container.uuid)!, remaining));
    if (!derived) return false;
    this.pendingInput = null;
    this.recordHistory(before);
    container.setChildNodes(remaining);
    this.applyChangeHooks(derived);
    this.emit('editError', null);
    this.emit('changedDocument', { id: targetNode.uuid, offset: this.textValue(targetNode).length });
    this.emit('changedFocus', targetNode);
    return true;
  }

  private async loadURLs(
    file: string,
    stylesheet: string,
    schema: string,
    configfile: string,
  ) {
    const xml = await this.http.getDocument(file);
    const xsl = await this.http.getDocument(stylesheet);
    const xsd = await this.http.getDocument(schema);
    const config = await this.http.getJSON(configfile);
    await this.initialize(xml, xsl, xsd, config);
  }

  private async loadDocuments(documents: JigsawDocuments) {
    const xml = parseXMLDocument(documents.xml);
    const xsl = parseXMLDocument(documents.stylesheet);
    const xsd = documents.resolvedSchemas?.documents[0] ??
      resolveSchemaIncludes(parseXMLDocument(documents.schema), documents.schemaIncludes);
    await this.initialize(xml, xsl, xsd, documents.config, documents.resolvedSchemas);
  }

  private async initialize(xml: Document, xsl: Document, xsd: Document, config: unknown, schemas?: ResolvedSchemas) {
    // create a complex document representation of the xml
    this.document = new ComplexDocument(xml, xsd, schemas);
    validateDocument(xml, this.document.schema);
    await ensureXsltProcessor();
    this.nodeConfig = new NodeConfiguration(config);
    this.nodeConfig.validateSchema(this.document.schema);
    for (const entry of this.nodeConfig.getInsertTemplateEntries()) {
      const matching = this.document.schema.elements.filter(element =>
        element.name === entry.node.split(':').pop() &&
        (entry.namespaceURI === undefined || (entry.namespaceURI || null) === element.namespaceURI));
      if (!matching.length) console.warn(`Invalid insertion template: element '${entry.node}' is not declared.`);
      matching.forEach(element => this.templateElement(element));
    }
    for (const role of this.nodeConfig.getMappedRoles()) {
      for (const mapping of this.nodeConfig.getMappings(role)) if (!this.document.schema.elements.some((element) =>
        element.name === mapping.name && element.namespaceURI === mapping.namespaceURI)) {
        throw new Error(`Editor mapping '${role}' refers to an element not found in the schema.`);
      }
    }
    for (const mapping of this.nodeConfig.getBlockContainers()) {
      if (!this.document.schema.elements.some(element =>
        element.name === mapping.name && element.namespaceURI === mapping.namespaceURI)) {
        throw new Error("Editor mapping 'blockContainer' refers to an element not found in the schema.");
      }
    }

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
    const prepared = xsl.cloneNode(true) as Document;
    markBuiltinAttributeDispatch(prepared);
    markTextWrappers(prepared, this.presentationToken);
    for (const element of Array.from(prepared.getElementsByTagName('*'))) {
      if (element.hasAttributeNS(EDITOR_NAMESPACE, 'attribute-copy-output')) {
        throw new Error('The stylesheet uses reserved Jigsaw enrichment metadata.');
      }
    }
    markAttributeCopyOutputs(prepared);
    for (const instruction of Array.from(prepared.getElementsByTagNameNS('http://www.w3.org/1999/XSL/Transform', 'value-of'))) {
      if (instruction.hasAttributeNS(EDITOR_NAMESPACE, 'source-namespace')) {
        throw new Error('The stylesheet uses reserved Jigsaw enrichment metadata.');
      }
      const match = /^@([a-zA-Z_][\w.-]*):[a-zA-Z_][\w.-]*$/.exec(instruction.getAttribute('select')?.trim() ?? '');
      if (!match) continue;
      const namespace = instruction.lookupNamespaceURI(match[1]);
      if (!namespace) throw new Error('Failed to enrich the XSL stylesheet: an attribute prefix is unbound.');
      instruction.setAttributeNS(EDITOR_NAMESPACE, 'editor:source-namespace', namespace);
    }
    const exsl = parseXMLDocument(editorStylesheet);
    const result = transformDocument(exsl, prepared, 'enrich the XSL stylesheet');
    if (result.documentElement.namespaceURI !== 'http://www.w3.org/1999/XSL/Transform' ||
        !['stylesheet', 'transform'].includes(result.documentElement.localName)) {
      throw new Error('Failed to enrich the XSL stylesheet: the result is not an XSL stylesheet.');
    }
    // Firefox drops declarations used only in XPath expressions during enrichment.
    for (const attribute of Array.from(xsl.documentElement.attributes)) {
      if (attribute.namespaceURI === 'http://www.w3.org/2000/xmlns/') {
        result.documentElement.setAttributeNS(attribute.namespaceURI, attribute.name, attribute.value);
      }
    }
    // Namespace bindings used only in generated XPath can also be local to value-of.
    for (const instruction of Array.from(result.getElementsByTagNameNS('http://www.w3.org/1999/XSL/Transform', 'for-each'))) {
      if (!instruction.hasAttributeNS(EDITOR_NAMESPACE, 'select-prefix')) continue;
      const prefix = instruction.getAttributeNS(EDITOR_NAMESPACE, 'select-prefix')!;
      const namespace = instruction.getAttributeNS(EDITOR_NAMESPACE, 'select-namespace')!;
      if (!prefix || !namespace) throw new Error('Failed to enrich the XSL stylesheet: an attribute prefix is unbound.');
      instruction.setAttributeNS('http://www.w3.org/2000/xmlns/', `xmlns:${prefix}`, namespace);
      instruction.removeAttributeNS(EDITOR_NAMESPACE, 'select-prefix');
      instruction.removeAttributeNS(EDITOR_NAMESPACE, 'select-namespace');
    }
    for (const instruction of Array.from(result.getElementsByTagNameNS('http://www.w3.org/1999/XSL/Transform', 'value-of'))) {
      const namespace = instruction.getAttributeNS(EDITOR_NAMESPACE, 'source-namespace');
      const prefix = /^@([a-zA-Z_][\w.-]*):/.exec(instruction.getAttribute('select')?.trim() ?? '')?.[1];
      if (namespace && prefix) instruction.setAttributeNS('http://www.w3.org/2000/xmlns/', `xmlns:${prefix}`, namespace);
      instruction.removeAttributeNS(EDITOR_NAMESPACE, 'source-namespace');
    }
    for (const instruction of Array.from(result.getElementsByTagNameNS('http://www.w3.org/1999/XSL/Transform', 'apply-templates'))) {
      instruction.removeAttributeNS(EDITOR_NAMESPACE, 'dispatch-test');
    }
    result.documentElement.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns:editor', EDITOR_NAMESPACE);
    return result;
  }
}
