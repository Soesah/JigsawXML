import { NodeType, EDITOR_NAMESPACE } from '../../core/info';
import { ComplexChoice } from '../structure/complex-choice';
import { ComplexSequence } from '../structure/complex-sequence';
import { ComplexText } from './complex-text';
import { ComplexAttribute } from './complex-attribute';
import { ComplexComment } from './complex-comment';
import { ComplexProcessingInstruction } from './complex-processing-instruction';
import { UUIDUtil } from '../../util/uuid.util';
import { SchemaElement } from '../../schema/definition/schema-element';
import { SchemaType } from '../../schema/definition/schema-definition';
import { validateElementValue } from '../../schema/definition/schema-simple-type';
import { hasDuplicateIds } from '../id-validation';
import { acceptsSchemaChildren } from '../../schema/definition/schema-complex-type';
import {
  ComplexNodeBase,
  isText,
  isComment,
  isElement,
} from './complex-node-base';

export type ComplexNodes = ComplexNode | ComplexText | ComplexComment | ComplexProcessingInstruction;

export class ComplexNode extends ComplexNodeBase {
  // Distinguish stale snapshot copies, even when a framework wraps nodes in proxies.
  public readonly instanceId: symbol = Symbol('complex-node');
  public uuid: string;
  public name: string;
  public structure: ComplexChoice | ComplexSequence | null = null;
  public attributes: ComplexAttribute[] = [];
  public schema: SchemaElement;
  public namespaceURI: string | null;

  constructor(
    name: string,
    parent: ComplexNode | null,
    schema: SchemaElement,
    index: number,
    namespaceURI: string | null = schema.namespaceURI,
    uuid?: string,
  ) {
    super();
    this.type = NodeType.ELEMENT;
    this.index = index;
    this.parentNode = parent;
    this.uuid = uuid ?? UUIDUtil.uuid4();
    this.name = name;
    this.schema = schema;
    this.namespaceURI = namespaceURI;
  }

  get mixed(): boolean {
    return !!(
      this.schema.isComplexType &&
      this.schema.complexType &&
      this.schema.complexType.mixed
    );
  }

  public childNodes: ComplexNodes[] = [];

  public isSameInstance(other: ComplexNode): boolean {
    return this.instanceId === other.instanceId;
  }

  get firstChild(): ComplexNodes {
    return this.childNodes[0];
  }

  get lastChild(): ComplexNodes {
    return this.childNodes[this.childNodes.length - 1];
  }

  get elementChildNodes(): ComplexNode[] {
    return this.childNodes.filter((child) => isElement(child)) as ComplexNode[];
  }

  /** DOM text editing cannot identify invisible metadata or adjacent CDATA boundaries. */
  public get supportsDOMTextEditing(): boolean {
    if (this.childNodes.some((child) => !isText(child) && !isElement(child))) return false;
    const text = this.childNodes.filter(isText);
    return !text.some((child) => child.cdata) ||
      (text.length === 1 && this.elementChildNodes.length === 0);
  }

  public get hasXMLMetadata(): boolean {
    return this.childNodes.some((child) =>
      isText(child) ? child.cdata : isElement(child) ? child.hasXMLMetadata : true);
  }

  get firstElementChild(): ComplexNode {
    return this.elementChildNodes[0];
  }

  get lastElementChild(): ComplexNodes {
    return this.elementChildNodes[this.elementChildNodes.length - 1];
  }

  public canBeRemoved(): boolean {
    return !!(this.parentNode && this.parentNode.canRemoveChild(this));
  }

  public canRemoveChild(child: ComplexNodes): boolean {
    if (isText(child)) {
      // a text node can be removed from a string typed element
      return this.schema.valueType === SchemaType.String &&
        this.acceptsChildren(this.childNodes.filter((node) => node !== child));
    } else if (isComment(child)) {
      return false;
    } else if (isElement(child)) {
      // verify with the schema if a child can be removed from a complexType
      if (this.schema.isComplexType) {
        return this.acceptsChildren(this.childNodes.filter((node) => node !== child));
      }
    }

    return false;
  }

  public canInsertChild(): boolean {
    return true;
  }

  public acceptsChildren(children: ComplexNodes[]): boolean {
    if (hasDuplicateIds(this, undefined, children)) return false;
    return this.acceptsChildStructure(children);
  }

  public acceptsChildStructure(children: ComplexNodes[]): boolean {
    const names = children.filter(isElement).map((child) => child.schema);
    if (this.schema.simpleType) {
      return !names.length && validateElementValue(children.filter(isText).map((child) => child.value).join(''),
        this.schema.simpleType, this.schema.fixedValue) === null;
    }
    return acceptsSchemaChildren(this.schema.complexType, names);
  }

  get canMoveUp(): boolean {
    // use the schema to see if this node can be moved up
    return true;
  }

  get canMoveDown(): boolean {
    // use the schema to see if this node can be moved down
    return true;
  }

  get hasAttributes(): boolean {
    return this.attributes.some((attribute) => attribute.namespaceURI !== 'http://www.w3.org/2000/xmlns/');
  }

  get allowedChildren(): ComplexNode[] {
    // use the node to find existing children, types and count
    // use the schema to see if others are allowed
    return [];
  }

  public allowsChild(name: string): boolean {
    return this.allowedChildren.map((n: ComplexNode) => n.name).includes(name);
  }

  public getPath(path: ComplexNode[] = []): ComplexNode[] {
    return this.parentNode
      ? this.parentNode.getPath([this, ...path])
      : [this, ...path];
  }

  public setStructure(structure: ComplexSequence | ComplexChoice) {
    this.structure = structure;
  }

  public setChildNodes(childNodes: ComplexNodes[]) {
    this.childNodes = [...childNodes];
    this.childNodes.forEach((child, index) => {
      child.parentNode = this;
      child.index = index;
    });
  }

  public setAttributes(attributes: ComplexAttribute[]) {
    this.attributes = [...attributes];
  }

  public getComplexNode(uuid: string): ComplexNode | null {
    if (this.uuid === uuid) return this;
    for (const node of this.childNodes) {
      if (node instanceof ComplexNode) {
        const found = node.getComplexNode(uuid);
        if (found) return found;
      }
    }
    return null;
  }

  public buildXML(document: Document, includeUUIDs: boolean, editorPrefix: string = 'editor'): Element {
    const el = document.createElementNS(this.namespaceURI, this.name);

    this.attributes.forEach((ca: ComplexAttribute) => {
      el.setAttributeNS(ca.namespaceURI, ca.name, ca.value);
    });
    if (includeUUIDs) {
      el.setAttributeNS(EDITOR_NAMESPACE, `${editorPrefix}:node-id`, this.uuid);
    }

    this.childNodes.forEach((cn: ComplexNodes) => {
      el.appendChild(isElement(cn) ? cn.buildXML(document, includeUUIDs, editorPrefix) : cn.buildXML(document));
    });

    return el;
  }
}
