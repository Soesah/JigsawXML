import { NodeType } from '../core/info';
import { ComplexText } from './elements/complex-text';
import { ComplexNode } from './elements/complex-node';
import { ComplexAttribute } from './elements/complex-attribute';
import { ComplexComment } from './elements/complex-comment';
import { ComplexProcessingInstruction } from './elements/complex-processing-instruction';
import { SchemaParser } from '../schema/parser/schema-parser';
import { SchemaDocument } from '../schema/schema-document';
import { SchemaAttribute } from '../schema/definition/schema-attribute';
import { SchemaElement } from '../schema/definition/schema-element';
import { SchemaAttributeUse, SchemaType } from '../schema/definition/schema-definition';
import { EDITOR_NAMESPACE } from '../core/info';
import type { ResolvedSchemas } from '../schema/schema-resources';

const XML_NAMESPACE = 'http://www.w3.org/XML/1998/namespace';
const XMLNS_NAMESPACE = 'http://www.w3.org/2000/xmlns/';
const XSI_NAMESPACE = 'http://www.w3.org/2001/XMLSchema-instance';

export class ComplexDocument {
  public root: ComplexNode;
  public schema: SchemaDocument;
  private readonly beforeRoot: Array<ComplexComment | ComplexProcessingInstruction>;
  private readonly afterRoot: Array<ComplexComment | ComplexProcessingInstruction>;

  constructor(document: Document, xsd: Document, schemas?: ResolvedSchemas) {
    const inspect = (node: Node) => {
      if (node.nodeType === Node.DOCUMENT_TYPE_NODE) {
        throw new Error('XML document types are not supported by the editor.');
      }
      if (node instanceof Element && node.hasAttributeNS(EDITOR_NAMESPACE, 'node-id')) {
        throw new Error('XML contains the reserved editor node-id attribute.');
      }
      node.childNodes.forEach(inspect);
    };
    inspect(document);
    const siblings = [...document.childNodes];
    const rootIndex = siblings.indexOf(document.documentElement);
    const metadata = (nodes: ChildNode[]) => nodes.map((node, index) => {
      if (node.nodeType === Node.COMMENT_NODE) return new ComplexComment(node.nodeValue ?? '', null, index);
      if (node.nodeType === Node.PROCESSING_INSTRUCTION_NODE) {
        return new ComplexProcessingInstruction((node as ProcessingInstruction).target, node.nodeValue ?? '', null, index);
      }
      throw new Error(`Unsupported XML document node type: ${node.nodeType}.`);
    });
    this.beforeRoot = metadata(siblings.slice(0, rootIndex));
    this.afterRoot = metadata(siblings.slice(rootIndex + 1));
    const parser = new SchemaParser();

    this.schema = parser.parse(xsd, schemas?.documents.slice(1), schemas?.imports);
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

    this.beforeRoot.forEach((node) => document.appendChild(node.buildXML(document)));
    document.appendChild(this.root.buildXML(document, includeUUIDs, prefix));
    this.afterRoot.forEach((node) => document.appendChild(node.buildXML(document)));

    return document;
  }

  public parseComplexNode(
    node: Element,
    parent: ComplexNode | null = null,
    childIndex: number,
    definition?: SchemaElement,
  ): ComplexNode {
    const name = node.nodeName;
    const schema = definition ?? (parent ? this.schema.getChildElement(parent.schema, node.localName, node.namespaceURI)
      : this.schema.getElement(node.localName, node.namespaceURI));
    const complexNode = new ComplexNode(name, parent, schema, childIndex, node.namespaceURI);

    complexNode.setChildNodes(
      [...node.childNodes]
        .map((child: ChildNode, index: number) => {
          switch (child.nodeType) {
            case NodeType.TEXT:
            case NodeType.CDATA_SECTION:
              return new ComplexText(
                child.textContent || '',
                complexNode,
                index,
                child.nodeType === NodeType.CDATA_SECTION,
              );
            case NodeType.COMMENT:
              return new ComplexComment(child.nodeValue ?? '', complexNode, index);
            case NodeType.PROCESSING_INSTRUCTION:
              return new ComplexProcessingInstruction((child as ProcessingInstruction).target, child.nodeValue ?? '', complexNode, index);
            case NodeType.ELEMENT:
              return this.parseComplexNode(
                child as Element,
                complexNode,
                index,
              );
            default:
              throw new Error(`Unsupported XML node type: ${child.nodeType}.`);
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
