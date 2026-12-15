import { ComplexNode } from './elements/complex-node';
import { SchemaDocument } from '../schema/schema-document';
import { SchemaAttributeUse, SchemaType } from '../schema/definition/schema-definition';
import { validateSimpleValue } from '../schema/definition/schema-simple-type';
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
): ComplexNode | null {
  const definitions = schema.childElements(parent.schema).filter((element) => element.name === name && element.namespaceURI === namespaceURI);
  const definition = definitions.length === 1 ? definitions[0] : undefined;
  const key = `${namespaceURI ?? ''}|${name}`;
  if (!definition || ancestors.includes(key) || ancestors.length >= 32 ||
      definition.valueType === SchemaType.Number ||
      (definition.simpleType && validateSimpleValue('', definition.simpleType) !== null) ||
      definition.attributes.some((attribute) => attribute.use === SchemaAttributeUse.Required)) return null;

  const prefix = namespaceURI && namespaceURI === parent.namespaceURI && parent.name.includes(':')
    ? `${parent.name.split(':')[0]}:` : '';
  const node = new ComplexNode(`${prefix}${name}`, parent, definition, 0, namespaceURI);
  if (definition.valueType === SchemaType.String) return node;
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
          : createInsertableNode(schema, item.name, node, [...ancestors, key], item.namespaceURI ?? null);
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
        if (options.length !== 1) return null;
        result.push(...options[0]);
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

export function insertionIndex(parent: ComplexNode, child: ComplexNode): number | null {
  if (!parent.schema.isComplexType || parent.mixed) return null;
  for (let index = parent.childNodes.length; index >= 0; index--) {
    const children = [...parent.childNodes];
    children.splice(index, 0, child);
    if (parent.acceptsChildren(children)) return index;
  }
  return null;
}
