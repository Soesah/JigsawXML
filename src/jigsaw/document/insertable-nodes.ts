import { ComplexNode } from './elements/complex-node';
import { SchemaDocument } from '../schema/schema-document';
import { SchemaAttributeUse, SchemaType } from '../schema/definition/schema-definition';
import { validateElementValue } from '../schema/definition/schema-simple-type';
import { SchemaElement } from '../schema/definition/schema-element';
import { hasDuplicateIds } from './id-validation';
import { isElement } from './elements/complex-node-base';
import { ElementMapping } from '../node-config/node-configuration';
import {
  isSchemaElementOccurance,
  SchemaComplexTypeStructure,
  SchemaContentTypes,
} from '../schema/definition/schema-complex-type';

type ChildFactory = (name: string, parent: ComplexNode, ancestors: string[], namespaceURI: string | null) => ComplexNode | null;

export function createInsertableNode(
  schema: SchemaDocument,
  name: string,
  parent: ComplexNode,
  ancestors: string[] = [],
  namespaceURI: string | null = null,
  createChild?: ChildFactory,
  preferred?: ElementMapping | ((parent: ComplexNode) => ElementMapping | undefined),
  deferChildren = false,
): ComplexNode | null {
  const definitions = schema.childElements(parent.schema).filter((element) => element.name === name && element.namespaceURI === namespaceURI);
  const definition = definitions.length === 1 ? definitions[0] : undefined;
  const key = `${namespaceURI ?? ''}|${name}`;
  if (!definition || ancestors.includes(key) || ancestors.length >= 32 ||
      (!deferChildren && ((definition.valueType === SchemaType.Number && definition.fixedValue === undefined) ||
        (definition.simpleType && validateElementValue('', definition.simpleType, definition.fixedValue) !== null))) ||
      definition.attributes.some((attribute) => attribute.use === SchemaAttributeUse.Required)) return null;

  const prefix = namespaceURI && namespaceURI === parent.namespaceURI && parent.name.includes(':')
    ? `${parent.name.split(':')[0]}:` : '';
  const node = new ComplexNode(`${prefix}${name}`, parent, definition, 0, namespaceURI);
  // Supplied-content plans complete and validate their detached shells before committing.
  if (deferChildren) return node;
  if (definition.valueType === SchemaType.String ||
      (definition.valueType === SchemaType.Number && definition.fixedValue !== undefined)) return node;
  const type = definition.complexType;
  if (!type) return null;
  if (type.type === SchemaContentTypes.Empty) return node;

  const build = (item: SchemaComplexTypeStructure): ComplexNode[] | null => {
    if (!Number.isSafeInteger(item.min) || item.min < 0 || item.min > 100) return null;
    const result: ComplexNode[] = [];
    for (let i = 0; i < item.min; i++) {
      if (isSchemaElementOccurance(item)) {
        const child = createChild
          ? createChild(item.name, node, [...ancestors, key], item.namespaceURI ?? null)
          : createInsertableNode(schema, item.name, node, [...ancestors, key], item.namespaceURI ?? null, undefined, preferred);
        if (!child) return null;
        result.push(child);
      } else if (item.type === SchemaContentTypes.Sequence) {
        for (const child of item.structure) {
          const children = build(child);
          if (!children) return null;
          result.push(...children);
        }
      } else if (item.type === SchemaContentTypes.Choice) {
        const preference = typeof preferred === 'function' ? preferred(node) : preferred;
        const containsPreferred = (child: ComplexNode): boolean => !!preference &&
          ((child.schema.name === preference.name && child.namespaceURI === preference.namespaceURI) ||
            child.elementChildNodes.some(containsPreferred));
        const directPreferred = (candidate: SchemaComplexTypeStructure): number =>
          preference && isSchemaElementOccurance(candidate) && candidate.name === preference.name &&
          (candidate.namespaceURI ?? null) === preference.namespaceURI ? 1 : 0;
        const alternatives = [...item.structure].sort((a, b) => directPreferred(b) - directPreferred(a));
        const options: ComplexNode[][] = [];
        const matching: ComplexNode[][] = [];
        for (const candidate of alternatives) {
          const option = build(candidate);
          if (!option) continue;
          options.push(option);
          if (option.some(containsPreferred)) matching.push(option);
          if (matching.length > 1 || (!preference && options.length > 1)) return null;
        }
        const selected = options.length === 1 ? options[0] : matching.length === 1 ? matching[0] : null;
        if (!selected) return null;
        result.push(...selected);
      } else {
        return null;
      }
    }
    return result;
  };
  const children = build(type);
  if (!children || !node.acceptsChildren(children)) return null;
  node.setChildNodes(children);
  return node;
}

export function insertionIndex(parent: ComplexNode, child: ComplexNode, preferred?: number, blockContainer = false): number | null {
  if (!parent.schema.isComplexType || (parent.mixed && !blockContainer)) return null;
  if (parent.schema.simpleType) return null;
  const cached = preferred === undefined ? insertionCache.get(parent) : undefined;
  const valid = cached && cached.schema === parent.schema &&
    cached.children.length === parent.childNodes.length &&
    cached.children.every((entry, index) => entry.node === parent.childNodes[index] &&
      (!isElement(entry.node) || entry.schema === entry.node.schema));
  const entry = valid ? cached : {
    schema: parent.schema,
    children: parent.childNodes.map(node => ({ node, schema: isElement(node) ? node.schema : null })),
    indexes: new Map<SchemaElement, number | null>(),
  };
  if (preferred === undefined && !valid) insertionCache.set(parent, entry);
  let index: number | null;
  if (preferred === undefined && entry.indexes.has(child.schema)) {
    index = entry.indexes.get(child.schema)!;
  } else {
    index = findStructuralInsertionIndex(parent, child, preferred);
    if (preferred === undefined) entry.indexes.set(child.schema, index);
  }
  if (index === null) return null;
  // ID values may change anywhere in the document without changing this structure.
  const children = [...parent.childNodes];
  children.splice(index, 0, child);
  return hasDuplicateIds(parent, undefined, children) ? null : index;
}

const insertionCache = new WeakMap<ComplexNode, {
  schema: SchemaElement;
  children: { node: ComplexNode['childNodes'][number]; schema: SchemaElement | null }[];
  indexes: Map<SchemaElement, number | null>;
}>();

function findStructuralInsertionIndex(parent: ComplexNode, child: ComplexNode, preferred?: number): number | null {
  // This is an upper bound by expanded name, even when declarations share a name.
  const maximum = (item: SchemaComplexTypeStructure): number => {
    if (!item.max) return 0;
    if (isSchemaElementOccurance(item)) {
      return item.name === child.schema.name && (item.namespaceURI ?? null) === child.schema.namespaceURI
        ? item.max : 0;
    }
    if (item.type !== SchemaContentTypes.Sequence && item.type !== SchemaContentTypes.Choice) return 0;
    const counts = item.structure.map(maximum);
    const perGroup = item.type === SchemaContentTypes.Choice
      ? counts.reduce((max, count) => Math.max(max, count), 0)
      : counts.reduce((sum, count) => sum + count, 0);
    return perGroup ? perGroup * item.max : 0;
  };
  const type = parent.schema.complexType;
  if (!type || parent.elementChildNodes.filter(node =>
    node.schema.name === child.schema.name && node.schema.namespaceURI === child.schema.namespaceURI).length >= maximum(type)) {
    return null;
  }
  const indexes = Array.from({ length: parent.childNodes.length + 1 }, (_, index) => index);
  if (preferred === undefined) indexes.reverse();
  else indexes.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred) || b - a);
  for (const index of indexes) {
    const children = [...parent.childNodes];
    children.splice(index, 0, child);
    if (parent.acceptsChildStructure(children)) return index;
  }
  return null;
}
