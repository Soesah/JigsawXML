import { h, VNode } from 'vue';
import { SchemaDocument } from '../schema/schema-document';
import { NodeType } from '../core/info';
import { ComplexDocument } from '../document/complex-document';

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
  ): VNode {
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

          if (nodeId && this.isContentEditable(nodeId)) {
            options.contenteditable = 'true';
            options.tabindex = 0;
            options.onKeydown = handler;
            options.onInput = inputHandler;
          } else {
            options.contenteditable = 'false';
          }
          return undefined;
        }

        if (child.nodeType === NodeType.TEXT) return child.textContent;
        if (child.nodeType === NodeType.ELEMENT) {
          return this.nodeToVNode(child as Element, handler, inputHandler);
        }
        return undefined;
      })
      .filter((n) => n);

    return h(tagName, options, children);
  }

  private isContentEditable(nodeId: string): boolean {
    return this.schema.isMixed(this.document.getComplexNode(nodeId).name);
  }
}
