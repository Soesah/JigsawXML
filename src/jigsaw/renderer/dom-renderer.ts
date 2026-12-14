import { ComplexDocument } from '../document/complex-document';
import { ComplexNode } from '../document/elements/complex-node';
import { isElement, isText } from '../document/elements/complex-node-base';
import { AttributeField, attributeFields } from '../document/attribute-edit';
import { SchemaType } from '../schema/definition/schema-definition';

export interface DOMRendererHandlers {
  keydown: (event: KeyboardEvent) => void;
  input: (event: Event) => void;
  paste: (event: ClipboardEvent) => void;
  beforeInput: (event: InputEvent) => void;
  compositionStart: () => void;
  compositionEnd: () => void;
  editAttribute: (node: ComplexNode, field: AttributeField) => void;
  attributeLabel: (node: ComplexNode, field: AttributeField) => string;
}

export class DOMRenderer {
  constructor(private readonly model: ComplexDocument) {}

  render(root: Element, handlers: DOMRendererHandlers): Element {
    const counts = new Map<string, number>();
    const count = (element: Element) => {
      const id = this.nodeId(element);
      if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
      Array.from(element.children).forEach(count);
    };
    count(root);

    const renderNode = (node: Element): Element => {
      const html = !node.namespaceURI || node.namespaceURI === 'http://www.w3.org/1999/xhtml';
      const element = html ? document.createElement(node.localName)
        : document.createElementNS(node.namespaceURI, node.nodeName);
      for (const attr of Array.from(node.attributes)) {
        if (attr.namespaceURI) element.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
        else element.setAttribute(attr.name, attr.value);
      }
      const id = this.nodeId(node);
      if (id) {
        element.setAttribute('data-editor-node-id', id);
        const editable = counts.get(id) === 1 && this.isContentEditable(id, node);
        element.setAttribute('contenteditable', String(editable));
        if (editable) {
          element.setAttribute('tabindex', '0');
          element.addEventListener('keydown', handlers.keydown as EventListener);
          element.addEventListener('input', handlers.input);
          element.addEventListener('paste', handlers.paste as EventListener);
          element.addEventListener('beforeinput', handlers.beforeInput as EventListener);
          element.addEventListener('compositionstart', handlers.compositionStart);
          element.addEventListener('compositionend', handlers.compositionEnd);
        }
      }
      const attributeName = node.getAttribute('data-jigsaw-edit-attribute');
      if (attributeName) {
        let ancestor = node.parentElement;
        let model: ComplexNode | null = null;
        while (ancestor && !model) {
          const ancestorId = this.nodeId(ancestor);
          if (ancestorId) model = this.model.root.getComplexNode(ancestorId);
          ancestor = ancestor.parentElement;
        }
        const field = model && attributeFields(model).find((candidate) =>
          candidate.name === attributeName &&
          candidate.namespaceURI === (node.getAttribute('data-jigsaw-edit-attribute-namespace') || null) &&
          candidate.editable && candidate.present && !/[\r\n]/.test(candidate.value));
        if (model && field) {
          const target = model;
          const edit = () => handlers.editAttribute(target, field);
          element.setAttribute('role', 'button');
          element.setAttribute('tabindex', '0');
          element.setAttribute('contenteditable', 'false');
          element.setAttribute('aria-label', handlers.attributeLabel(target, field));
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
      return element;
    };
    return renderNode(root);
  }

  private nodeId(element: Element): string | null {
    const instructions = Array.from(element.childNodes).filter((child) =>
      child.nodeType === Node.PROCESSING_INSTRUCTION_NODE && (child as ProcessingInstruction).target === 'editor-id');
    return instructions.length === 1 ? instructions[0].textContent || null : null;
  }

  private isContentEditable(id: string, element: Element): boolean {
    const model = this.model.root.getComplexNode(id);
    if (!model || (!model.mixed && model.schema.valueType !== SchemaType.String)) return false;
    const matches = (current: ComplexNode, rendered: Element): boolean => {
      if (!current.supportsDOMTextEditing) return false;
      const modelElements = current.childNodes.filter(isElement);
      const renderedElements = Array.from(rendered.children);
      if (modelElements.length !== renderedElements.length) return false;
      if (renderedElements.some((child, index) =>
        this.nodeId(child) !== modelElements[index].uuid || !matches(modelElements[index], child))) return false;
      const text = (node: ComplexNode): string => node.childNodes.map((child) =>
        isText(child) ? child.value : isElement(child) ? text(child) : '').join('');
      return rendered.textContent === text(current);
    };
    return matches(model, element);
  }
}
