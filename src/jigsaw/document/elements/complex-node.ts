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
import {
  isSchemaElementOccurance,
  SchemaContentTypes,
  SchemaComplexType,
  SchemaComplexTypeStructure,
} from '../../schema/definition/schema-complex-type';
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
  ) {
    super();
    this.type = NodeType.ELEMENT;
    this.index = index;
    this.parentNode = parent;
    this.uuid = UUIDUtil.uuid4();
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
    const type = this.schema.complexType;
    if (!type || type.type === SchemaContentTypes.Empty) return names.length === 0;
    const cache = new Map<SchemaComplexTypeStructure, Map<number, Set<number>>>();
    const match = (item: SchemaComplexTypeStructure, start: number): Set<number> => {
      const cached = cache.get(item)?.get(start);
      if (cached) return cached;
      const min = item.min;
      const max = Math.min(item.max, names.length + min + 1);
      let positions = new Set([start]);
      const accepted = new Set<number>();
      for (let count = 0; count <= max && positions.size; count++) {
        if (count >= min) positions.forEach((position) => accepted.add(position));
        if (count === max) break;
        const next = new Set<number>();
        positions.forEach((position) => {
          if (isSchemaElementOccurance(item)) {
            if (names[position]?.name === item.name &&
                names[position]?.namespaceURI === (item.namespaceURI ?? null) &&
                (!item.definition || names[position] === item.definition)) next.add(position + 1);
          } else {
            matchOnce(item, position).forEach((end) => next.add(end));
          }
        });
        if (count >= min && [...next].every((position) => positions.has(position))) break;
        positions = next;
      }
      if (!cache.has(item)) cache.set(item, new Map());
      cache.get(item)!.set(start, accepted);
      return accepted;
    };
    const matchOnce = (group: SchemaComplexType, start: number): Set<number> => {
      if (group.type === SchemaContentTypes.Unsupported) return new Set();
      if (group.type === SchemaContentTypes.Choice) {
        const ends = new Set<number>();
        group.structure.forEach((item) => match(item, start).forEach((end) => ends.add(end)));
        return ends;
      }
      let positions = new Set([start]);
      group.structure.forEach((item) => {
        const next = new Set<number>();
        positions.forEach((position) => match(item, position).forEach((end) => next.add(end)));
        positions = next;
      });
      return positions;
    };
    return match(type, 0).has(names.length);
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
