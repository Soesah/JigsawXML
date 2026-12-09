import { h, VNode } from 'vue';
import { SchemaDocument } from '../schema/schema-document';
import { NodeType } from '../core/info';
import { ComplexDocument } from '../document/complex-document';
import { ComplexNode } from '../document/elements/complex-node';
import { isElement, isText } from '../document/elements/complex-node-base';
import { SchemaType } from '../schema/definition/schema-definition';

export class VNodeRenderer {
  private document: ComplexDocument;
  private schema: SchemaDocument;

  constructor(document: ComplexDocument) {
    this.document = document;
    this.schema = document.schema;
  }

  public nodeToVNode(
    node: Element,
    handler: (evt: KeyboardEvent) => void,
    inputHandler: (evt: Event) => void,
    pasteHandler?: (evt: ClipboardEvent) => void,
    inputOptions?: {
      beforeInput: (evt: InputEvent) => void;
      compositionStart: () => void;
      compositionEnd: () => void;
    },
    counts?: Map<string, number>,
  ): VNode {
    if (!counts) {
      counts = new Map<string, number>();
      const visit = (element: Element) => {
        const id = this.nodeId(element);
        if (id) counts!.set(id, (counts!.get(id) ?? 0) + 1);
        Array.from(element.children).forEach(visit);
      };
      visit(node);
    }
    const tagName = node.localName;
    const options: Record<string, unknown> = {};
    for (const attr of Array.from(node.attributes)) {
      options[attr.name] = attr.value;
    }

    const children = [...node.childNodes]
      .map((child: ChildNode) => {
        if (child.nodeType === NodeType.PROCESSING_INSTRUCTION) {
          if ((child as ProcessingInstruction).target !== 'editor-id') return undefined;
          const nodeId = child.textContent ? child.textContent : '';
          if (!nodeId) return undefined;
          options['data-editor-node-id'] = nodeId;

          if (nodeId && counts!.get(nodeId) === 1 && this.isContentEditable(nodeId, node)) {
            options.contenteditable = 'true';
            options.tabindex = 0;
            options.onKeydown = handler;
            options.onInput = inputHandler;
            if (pasteHandler) options.onPaste = pasteHandler;
            if (inputOptions) {
              options.onBeforeinput = inputOptions.beforeInput;
              options.onCompositionstart = inputOptions.compositionStart;
              options.onCompositionend = inputOptions.compositionEnd;
            }
          } else {
            options.contenteditable = 'false';
          }
          return undefined;
        }

        if (child.nodeType === NodeType.TEXT) return child.textContent;
        if (child.nodeType === NodeType.ELEMENT) {
          return this.nodeToVNode(child as Element, handler, inputHandler, pasteHandler, inputOptions, counts);
        }
        return undefined;
      })
      .filter((n) => n);

    return h(tagName, options, children);
  }

  private nodeId(element: Element): string | null {
    const instruction = Array.from(element.childNodes).find(
      (child) => child.nodeType === NodeType.PROCESSING_INSTRUCTION &&
        (child as ProcessingInstruction).target === 'editor-id',
    );
    return instruction?.textContent || null;
  }

  private isContentEditable(nodeId: string, element: Element): boolean {
    const model = this.document.getComplexNode(nodeId);
    if (!this.schema.isMixed(model.name) && model.schema.type !== SchemaType.String) return false;
    const matches = (current: ComplexNode, rendered: Element): boolean => {
      const modelElements = current.childNodes.filter(isElement);
      const renderedElements = Array.from(rendered.children);
      if (modelElements.length !== renderedElements.length) return false;
      if (renderedElements.some((child, index) =>
        this.nodeId(child) !== modelElements[index].uuid || !matches(modelElements[index], child))) return false;
      const text = (node: ComplexNode): string => node.childNodes.map((child) =>
        isText(child) ? child.value : text(child)).join('');
      return rendered.textContent === text(current);
    };
    return matches(model, element);
  }
}
