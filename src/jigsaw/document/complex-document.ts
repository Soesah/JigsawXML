import { NodeType } from '../core/info';
import { ComplexText } from './elements/complex-text';
import { ComplexNode } from './elements/complex-node';
import { ComplexAttribute } from './elements/complex-attribute';
import { SchemaParser } from '../schema/parser/schema-parser';
import { SchemaDocument } from '../schema/schema-document';
import { SchemaAttribute } from '../schema/definition/schema-attribute';
import { SchemaAttributeUse, SchemaType } from '../schema/definition/schema-definition';
import { EDITOR_NAMESPACE } from '../core/info';

const XML_NAMESPACE = 'http://www.w3.org/XML/1998/namespace';
const XMLNS_NAMESPACE = 'http://www.w3.org/2000/xmlns/';
const XSI_NAMESPACE = 'http://www.w3.org/2001/XMLSchema-instance';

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
      if (node instanceof Element && node.hasAttributeNS(EDITOR_NAMESPACE, 'node-id')) {
        throw new Error('XML contains the reserved editor node-id attribute.');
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
    const prefixes = new Set<string>();
    const collect = (node: ComplexNode) => {
      if (node.name.includes(':')) prefixes.add(node.name.split(':')[0]);
      node.attributes.forEach((attribute) => {
        if (attribute.name.startsWith('xmlns:')) prefixes.add(attribute.name.slice(6));
        else if (attribute.name.includes(':')) prefixes.add(attribute.name.split(':')[0]);
      });
      node.elementChildNodes.forEach(collect);
    };
    collect(this.root);
    let prefix = 'editor';
    let index = 0;
    while (prefixes.has(prefix)) prefix = `editor${++index}`;

    document.appendChild(this.root.buildXML(document, includeUUIDs, prefix));

    return document;
  }

  private parseComplexNode(
    node: Element,
    parent: ComplexNode | null = null,
    childIndex: number,
  ): ComplexNode {
    const name = node.nodeName;
    const schema = this.schema.getElement(node.localName, node.namespaceURI);
    const complexNode = new ComplexNode(name, parent, schema, childIndex, node.namespaceURI);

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
        const metadata = attr.namespaceURI === XSI_NAMESPACE &&
          ['schemaLocation', 'noNamespaceSchemaLocation'].includes(attr.localName);
        const attributeSchema = attr.namespaceURI === XMLNS_NAMESPACE || attr.namespaceURI === XML_NAMESPACE || metadata
          ? new SchemaAttribute(attr.localName, SchemaType.String, SchemaAttributeUse.Optional, attr.namespaceURI)
          : schema.getAttribute(attr.localName, attr.namespaceURI);
        return new ComplexAttribute(attr.name, attr.value, attributeSchema, attr.namespaceURI);
      }),
    );

    return complexNode;
  }
}
