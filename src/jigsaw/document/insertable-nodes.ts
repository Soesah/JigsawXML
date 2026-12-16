import { ComplexNode } from './elements/complex-node';
import { SchemaDocument } from '../schema/schema-document';
import { SchemaAttributeUse, SchemaType } from '../schema/definition/schema-definition';
import { validateElementValue } from '../schema/definition/schema-simple-type';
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
  preferred?: ElementMapping,
): ComplexNode | null {
  const definitions = schema.childElements(parent.schema).filter((element) => element.name === name && element.namespaceURI === namespaceURI);
  const definition = definitions.length === 1 ? definitions[0] : undefined;
  const key = `${namespaceURI ?? ''}|${name}`;
  if (!definition || ancestors.includes(key) || ancestors.length >= 32 ||
      (definition.valueType === SchemaType.Number && definition.fixedValue === undefined) ||
      (definition.simpleType && validateElementValue('', definition.simpleType, definition.fixedValue) !== null) ||
      definition.attributes.some((attribute) => attribute.use === SchemaAttributeUse.Required)) return null;

  const prefix = namespaceURI && namespaceURI === parent.namespaceURI && parent.name.includes(':')
    ? `${parent.name.split(':')[0]}:` : '';
  const node = new ComplexNode(`${prefix}${name}`, parent, definition, 0, namespaceURI);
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
        const options = item.structure.map(build).filter((value): value is ComplexNode[] => value !== null);
        const containsPreferred = (child: ComplexNode): boolean => !!preferred &&
          ((child.schema.name === preferred.name && child.namespaceURI === preferred.namespaceURI) ||
            child.elementChildNodes.some(containsPreferred));
        const matching = options.filter(option => option.some(containsPreferred));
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

export function insertionIndex(parent: ComplexNode, child: ComplexNode, preferred?: number): number | null {
  if (!parent.schema.isComplexType || parent.mixed) return null;
  const indexes = Array.from({ length: parent.childNodes.length + 1 }, (_, index) => index);
  if (preferred === undefined) indexes.reverse();
  else indexes.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred) || b - a);
  for (const index of indexes) {
    const children = [...parent.childNodes];
    children.splice(index, 0, child);
    if (parent.acceptsChildren(children)) return index;
  }
  return null;
}
