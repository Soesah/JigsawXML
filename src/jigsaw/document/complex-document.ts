import { NodeType } from '../core/info';
import { ComplexText } from './elements/complex-text';
import { ComplexNode } from './elements/complex-node';
import { ComplexAttribute } from './elements/complex-attribute';
import { SchemaParser } from '../schema/parser/schema-parser';
import { SchemaDocument } from '../schema/schema-document';

export class ComplexDocument {
  public root: ComplexNode;
  public schema: SchemaDocument;

  constructor(document: Document, xsd: Document) {
    const inspect = (node: Node) => {
      if (node.nodeType === Node.COMMENT_NODE || node.nodeType === Node.PROCESSING_INSTRUCTION_NODE) {
        throw new Error('XML comments and processing instructions are not supported by the editor.');
      }
      if (node.nodeType === Node.DOCUMENT_TYPE_NODE) {
        throw new Error('XML document types are not supported by the editor.');
      }
      if (node instanceof Element && (node.namespaceURI ||
          Array.from(node.attributes).some((attribute) => attribute.namespaceURI))) {
        throw new Error('Namespaced XML is not supported by the editor.');
      }
      node.childNodes.forEach(inspect);
    };
    inspect(document);
    const parser = new SchemaParser();

    this.schema = parser.parse(xsd);
    this.root = this.parseComplexNode(document.documentElement, null, 0);
  }

  public getComplexNode(uuid: string): ComplexNode {
    const node = this.root.getComplexNode(uuid);

    if (!node) {
      throw new Error(`Node with uuid ${uuid} not found`);
    }

    return node;
  }

  public getXML(includeUUIDs: boolean = false): Document {
    const document = new Document();

    document.appendChild(this.root.buildXML(document, includeUUIDs));

    return document;
  }

  private parseComplexNode(
    node: Element,
    parent: ComplexNode | null = null,
    childIndex: number,
  ): ComplexNode {
    const name = node.nodeName;
    const schema = this.schema.getElement(name);
    const complexNode = new ComplexNode(name, parent, schema, childIndex);

    complexNode.setChildNodes(
      [...node.childNodes]
        .filter((child: ChildNode) =>
          child.nodeType === NodeType.ELEMENT ||
          child.nodeType === NodeType.TEXT ||
          child.nodeType === NodeType.CDATA_SECTION,
        )
        .map((child: ChildNode, index: number) => {
          switch (child.nodeType) {
            case NodeType.TEXT:
            case NodeType.CDATA_SECTION:
              return new ComplexText(
                child.textContent || '',
                complexNode,
                index,
              );
            default:
              return this.parseComplexNode(
                child as Element,
                complexNode,
                index,
              );
          }
        }),
    );

    complexNode.setAttributes(
      [...node.attributes].map((attr: Attr) => {
        const attributeSchema = schema.getAttribute(attr.name);
        return new ComplexAttribute(attr.name, attr.value, attributeSchema);
      }),
    );

    return complexNode;
  }
}
