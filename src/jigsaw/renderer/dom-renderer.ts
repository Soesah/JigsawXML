import { ComplexDocument } from '../document/complex-document';
import { ComplexNode } from '../document/elements/complex-node';
import { isElement, isText } from '../document/elements/complex-node-base';
import { AttributeField, attributeFields } from '../document/attribute-edit';
import { SchemaType } from '../schema/definition/schema-definition';
import { NodeConfiguration } from '../node-config/node-configuration';
import { directAttribute, DirectAttributeHandlers } from '../ui/direct-attribute';
import { approvePresentationWrapper, isPresentationSurface, isPresentationWrapper, presentationParts } from '../util/presentation-wrapper';
import { EDITOR_NAMESPACE } from '../core/info';
import { isBlockContainer } from '../util/block-container';

export interface DOMRendererHandlers {
  keydown: (event: KeyboardEvent) => void;
  input: (event: Event) => void;
  paste: (event: ClipboardEvent) => void;
  beforeInput: (event: InputEvent) => void;
  compositionStart: () => void;
  compositionEnd: () => void;
  editAttribute: (node: ComplexNode, field: AttributeField) => void;
  attributeLabel: (node: ComplexNode, field: AttributeField) => string;
  directAttribute?: DirectAttributeHandlers;
  locale?: 'en' | 'nl' | (() => 'en' | 'nl');
  registerAttributeLocalization?: (element: HTMLElement, owner: ComplexNode, field: AttributeField, refresh?: () => void) => void;
  registerPlaceholder?: (element: HTMLElement, node: ComplexNode) => void;
}

export class DOMRenderer {
  constructor(private readonly model: ComplexDocument, private readonly presentationToken?: string) {}

  render(root: Element, handlers: DOMRendererHandlers, config?: NodeConfiguration): Element {
    const models = new Map<string, ComplexNode>();
    const indexModel = (node: ComplexNode) => {
      if (!models.has(node.uuid)) models.set(node.uuid, node);
      node.childNodes.forEach(child => { if (child instanceof ComplexNode) indexModel(child); });
    };
    indexModel(this.model.root);
    const findModel = (id: string) => models.get(id) ?? null;
    const counts = new Map<string, number>();
    const attributeCounts = new Map<string, number>();
    const occurrences = new Map<string, number>();
    const wrappers = new Set<Element>();
    const relocated = new Map<Element, string>();
    const suppressed = new Set<Element>();
    const nodeId = (element: Element) => relocated.get(element) ??
      (suppressed.has(element) ? null : this.nodeId(element));
    const owner = (node: Element): ComplexNode | null => {
      if (node.hasAttribute('data-jigsaw-auto-owner')) {
        return findModel(node.getAttribute('data-jigsaw-auto-owner') ?? '');
      }
      let ancestor = node.parentElement;
      while (ancestor) {
        const id = nodeId(ancestor);
        if (id) return findModel(id);
        ancestor = ancestor.parentElement;
      }
      return null;
    };
    const attributeKey = (node: Element) => JSON.stringify([owner(node)?.uuid,
      node.getAttribute('data-jigsaw-edit-attribute'), node.getAttribute('data-jigsaw-edit-attribute-namespace') || null]);
    const count = (element: Element) => {
      const id = this.nodeId(element);
      if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
      if (element.hasAttribute('data-jigsaw-edit-attribute')) {
        const key = attributeKey(element);
        attributeCounts.set(key, (attributeCounts.get(key) ?? 0) + 1);
      }
      Array.from(element.children).forEach(count);
    };
    count(root);

    const relocate = (node: Element): void => {
      Array.from(node.children).forEach(relocate);
      const id = this.nodeId(node);
      const model = id && findModel(id);
      if (!id || counts.get(id) !== 1 || !model || !this.presentationToken || !isPresentationSurface(node)) return;
      let current = node;
      while (true) {
        const children = Array.from(current.childNodes).filter(child =>
          !(current === node && child.nodeType === Node.PROCESSING_INSTRUCTION_NODE &&
            (child as ProcessingInstruction).target === 'editor-id'));
        if (children.length !== 1 || !(children[0] instanceof Element)) return;
        const next = children[0];
        if (nodeId(next) || !isPresentationSurface(next)) return;
        current = next;
        if (current.getAttributeNS(EDITOR_NAMESPACE, 'text-wrapper') === this.presentationToken &&
            this.isContentEditable(model, current, counts, new Set(), nodeId, suppressed)) {
          suppressed.add(node);
          relocated.set(current, id);
          return;
        }
      }
    };
    relocate(root);

    const renderNode = (node: Element): Element => {
      const html = !node.namespaceURI || node.namespaceURI === 'http://www.w3.org/1999/xhtml';
      const element = html ? document.createElement(node.localName)
        : document.createElementNS(node.namespaceURI, node.nodeName);
      for (const attr of Array.from(node.attributes)) {
        if (attr.namespaceURI === EDITOR_NAMESPACE && attr.localName === 'text-wrapper') continue;
        if (attr.namespaceURI) element.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
        else element.setAttribute(attr.name, attr.value);
      }
      const id = nodeId(node);
      if (wrappers.has(node)) approvePresentationWrapper(element);
      let placeholderNode: ComplexNode | undefined;
      if (id) {
        element.setAttribute('data-editor-node-id', id);
        const model = findModel(id);
        const editable = counts.get(id) === 1 && !(model && config && isBlockContainer(model, config)) &&
          this.isContentEditable(model, node, counts, wrappers, nodeId, suppressed);
        element.setAttribute('contenteditable', String(editable));
        if (editable) {
          if (model && config?.hasNodePlaceholder(model.schema.name, model.namespaceURI)) placeholderNode = model;
          element.setAttribute('tabindex', '0');
          element.addEventListener('keydown', handlers.keydown as EventListener);
          element.addEventListener('input', handlers.input);
          element.addEventListener('paste', handlers.paste as EventListener);
          element.addEventListener('beforeinput', handlers.beforeInput as EventListener);
          element.addEventListener('compositionstart', handlers.compositionStart);
          element.addEventListener('compositionend', handlers.compositionEnd);
        }
      }
      const automatic = node.hasAttribute('data-jigsaw-auto-source');
      const attributeName = node.getAttribute(automatic ? 'data-jigsaw-auto-name' : 'data-jigsaw-edit-attribute');
      if (attributeName) {
        const model = owner(node);
        const field = model && attributeFields(model, config).find((candidate) =>
          candidate.name === attributeName &&
          candidate.namespaceURI === (node.getAttribute(automatic ? 'data-jigsaw-auto-namespace' : 'data-jigsaw-edit-attribute-namespace') || null) &&
          candidate.editable && candidate.present && !/[\r\n]/.test(candidate.value));
        if (model && field) {
          const target = model;
          if (handlers.directAttribute && !id &&
              (field.type !== SchemaType.Boolean || field.valueOptions?.restrictValues) &&
              (automatic || attributeCounts.get(attributeKey(node)) === 1) && node.textContent === field.value &&
              Array.from(node.childNodes).every(child =>
                child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE) &&
              element instanceof HTMLElement && !['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'A'].includes(element.tagName)) {
            let identity: { source: string; occurrence: number } | undefined;
            if (automatic) {
              const source = node.getAttribute('data-jigsaw-auto-source')!;
              const key = JSON.stringify([target.uuid, field.name, field.namespaceURI, source]);
              const occurrence = occurrences.get(key) ?? 0;
              occurrences.set(key, occurrence + 1);
              identity = { source, occurrence };
            }
            const { control, extra, relocalize } = directAttribute(target, field, handlers.attributeLabel(target, field),
              handlers.directAttribute, handlers.locale ?? 'en', identity);
            handlers.registerAttributeLocalization?.(control, target, field, relocalize);
            element.setAttribute('contenteditable', 'false');
            element.classList.add('jigsaw-attribute-value');
            element.append(control);
            if (extra) element.append(extra);
            return element;
          }
          const edit = () => handlers.editAttribute(target, field);
          element.setAttribute('role', 'button');
          element.setAttribute('data-jigsaw-attribute-action', '');
          element.setAttribute('tabindex', '0');
          element.setAttribute('contenteditable', 'false');
          element.setAttribute('aria-label', handlers.attributeLabel(target, field));
          if (element instanceof HTMLElement) handlers.registerAttributeLocalization?.(element, target, field);
          element.addEventListener('mousedown', (event) => event.preventDefault());
          element.addEventListener('click', edit);
          element.addEventListener('keydown', ((event: KeyboardEvent) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              event.stopPropagation();
              edit();
            }
          }) as EventListener);
        }
      }
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE) {
          element.appendChild(document.createTextNode(child.textContent ?? ''));
        }
        else if (child.nodeType === Node.ELEMENT_NODE) element.appendChild(renderNode(child as Element));
      }
      if (placeholderNode && element instanceof HTMLElement && element.getAttribute('contenteditable') === 'true') {
        handlers.registerPlaceholder?.(element, placeholderNode);
      }
      return element;
    };
    return renderNode(root);
  }

  private nodeId(element: Element): string | null {
    const instructions = Array.from(element.childNodes).filter((child) =>
      child.nodeType === Node.PROCESSING_INSTRUCTION_NODE && (child as ProcessingInstruction).target === 'editor-id');
    return instructions.length === 1 ? instructions[0].textContent || null : null;
  }

  private isContentEditable(model: ComplexNode | null, element: Element, counts: Map<string, number>, wrappers: Set<Element>,
    nodeId: (element: Element) => string | null, suppressed: Set<Element>): boolean {
    if (!model || (!model.mixed && model.schema.valueType !== SchemaType.String)) return false;
    const candidates = new Set<Element>();
    const matches = (current: ComplexNode, rendered: Element): boolean => {
      if (!current.supportsDOMTextEditing) return false;
      const expected: Array<string | ComplexNode> = [];
      for (const child of current.childNodes) {
        if (isText(child)) {
          if (!child.value) continue;
          const last = expected.length - 1;
          if (typeof expected[last] === 'string') expected[last] += child.value;
          else expected.push(child.value);
        } else if (isElement(child)) expected.push(child);
      }
      const actual = presentationParts(rendered, nodeId, child => {
        if (!isPresentationWrapper(child) ||
            (!isPresentationSurface(rendered) && !['span', 'div', 'p'].includes(child.localName.toLowerCase()))) return false;
        candidates.add(child);
        return true;
      }, child => !!this.presentationToken &&
        child.getAttributeNS(EDITOR_NAMESPACE, 'text-wrapper') === this.presentationToken,
      child => suppressed.has(child));
      return !!actual && expected.length === actual.length &&
        (expected.length !== 0 || !this.presentationToken ||
          rendered.getAttributeNS(EDITOR_NAMESPACE, 'text-wrapper') === this.presentationToken) &&
        expected.every((part, index) => {
          const output = actual[index];
          return typeof part === 'string' ? part === output :
            output instanceof Element && nodeId(output) === part.uuid &&
            counts.get(part.uuid) === 1 && matches(part, output);
        });
    };
    if (!matches(model, element)) return false;
    candidates.forEach(wrapper => wrappers.add(wrapper));
    return true;
  }
}
