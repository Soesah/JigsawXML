import { ComplexNode, ComplexNodes } from './elements/complex-node';
import { isElement, isText } from './elements/complex-node-base';
import { ElementMapping } from '../node-config/node-configuration';
import { SchemaContentTypes, SchemaComplexTypeStructure, isSchemaElementOccurance } from '../schema/definition/schema-complex-type';

type ChildrenResult = { children: ComplexNodes[] } | { error: string };
type Factory = (name: string, namespaceURI: string | null) => ComplexNode | null;

function preservesWhitespace(node: ComplexNode): boolean {
  if (node.mixed) return true;
  for (const ancestor of [...node.getPath()].reverse()) {
    const space = ancestor.attributes.find(attribute =>
      attribute.namespaceURI === 'http://www.w3.org/XML/1998/namespace' && attribute.name.split(':').pop() === 'space');
    if (space) return space.value === 'preserve';
  }
  return false;
}

/** Plan additions only; never modify live nodes, remove metadata or resolve ambiguous XML order. */
export function completeChildren(node: ComplexNode, children: ComplexNodes[], create: Factory,
  preferred?: ElementMapping): ChildrenResult {
  const valid = (parts: ComplexNodes[]) => node.acceptsChildren(parts) &&
    (node.mixed || !!node.schema.simpleType || !parts.some(child => isText(child) && /[^\t\r\n ]/.test(child.value)));
  if (valid(children)) return { children };
  const type = node.schema.complexType;
  if (!type) return { error: `Invalid contents for '${node.name}'.` };
  const candidates = new Map<string, ElementMapping>();
  const collect = (item: SchemaComplexTypeStructure, multiplier: number): number => {
    const minimum = multiplier * item.min;
    if (!minimum) return 0;
    if (!Number.isSafeInteger(minimum) || minimum > 100) return 101;
    if (isSchemaElementOccurance(item)) {
      const identity = { name: item.name, namespaceURI: item.namespaceURI ?? null };
      candidates.set(JSON.stringify(identity), identity);
      return minimum;
    }
    if (item.type === SchemaContentTypes.Empty) return 0;
    return item.structure.reduce((sum, child) => sum + collect(child, minimum), 0);
  };
  const limit = collect(type, 1);
  if (limit > 100) return { error: 'The element requires too many default children.' };
  const original = children.map((child, index) => ({ child, key: `o${index}` }));
  const preserve = preservesWhitespace(node);
  const significant = (child: ComplexNodes) => preserve || !isText(child) || child.cdata || /[^\t\r\n ]/.test(child.value);
  const signature = (parts: typeof original) => parts.filter(part => significant(part.child)).map(part => part.key).join('|');
  let states = [original];
  const seen = new Set([signature(original)]);
  const containsPreferred = (child: ComplexNode): boolean => !!preferred &&
    ((child.schema.name === preferred.name && child.namespaceURI === preferred.namespaceURI) ||
      child.elementChildNodes.some(containsPreferred));
  for (let count = 0; count <= limit && states.length; count++) {
    const matches = states.filter(state => valid(state.map(part => part.child)));
    const preferredMatches = matches.filter(state => state.some(part =>
      part.key.startsWith('g') && isElement(part.child) && containsPreferred(part.child)));
    const match = matches.length === 1 ? matches[0] : preferredMatches.length === 1 ? preferredMatches[0] : null;
    if (match) return { children: match.map(part => part.child) };
    if (matches.length > 1) return { error: `Required children of '${node.name}' are ambiguous.` };
    const next: typeof states = [];
    for (const state of states) for (const candidate of candidates.values()) {
      const child = create(candidate.name, candidate.namespaceURI);
      if (!child) continue;
      for (let index = 0; index <= state.length; index++) {
        const parts = [...state];
        parts.splice(index, 0, { child, key: `g${JSON.stringify(candidate)}` });
        const key = signature(parts);
        if (seen.has(key)) continue;
        seen.add(key);
        next.push(parts);
        if (seen.size > 10000) return { error: 'The element requires an unsupported amount of schema completion.' };
      }
    }
    states = next;
  }
  return { error: `Required children of '${node.name}' cannot be completed.` };
}

/** Fill fresh structural placeholders, retaining configured nonempty defaults and their identity. */
export function supplyChildren(node: ComplexNode, supplied: ComplexNodes[], create: Factory,
  preferred?: ElementMapping, requireUniqueOrder = false): ChildrenResult {
  if (!supplied.length) return completeChildren(node, node.childNodes, create, preferred);
  const empty = (child: ComplexNode): boolean => !child.hasAttributes && !child.hasXMLMetadata &&
    child.childNodes.every(part => isText(part) ? part.value === '' : isElement(part) && empty(part));
  const remaining: ComplexNodes[] = [];
  let insertion: number | undefined;
  for (const child of node.childNodes) {
    const matches = supplied.includes(child) || (isElement(child) && supplied.some(part => isElement(part) &&
      part.schema.name === child.schema.name && part.namespaceURI === child.namespaceURI));
    if (!matches) { remaining.push(child); continue; }
    if (!supplied.includes(child) && (!isElement(child) || !empty(child))) {
      return { error: `Content cannot replace protected template defaults in '${node.name}'.` };
    }
    insertion ??= remaining.length;
  }
  const initial = [...remaining];
  initial.splice(insertion ?? remaining.length, 0, ...supplied);
  const result = completeChildren(node, initial, create, preferred);
  if ((!requireUniqueOrder && ('children' in result || node.mixed)) || node.schema.simpleType) return result;
  if (remaining.length + supplied.length > 1000) return { error: 'The construction has too many children.' };
  const identities = new Map([...remaining, ...supplied].map((child, index) => [child, index]));
  const matches = new Map<string, ComplexNodes[]>();
  const preserve = preservesWhitespace(node);
  let visited = 0;
  const interleave = (left: number, right: number, parts: ComplexNodes[]): void => {
    if (++visited > 10000 || matches.size > 1) return;
    if (left === remaining.length && right === supplied.length) {
      const completed = completeChildren(node, parts, create, preferred);
      if ('error' in completed) return;
      const key = completed.children.filter(child => preserve || !isText(child) || child.cdata || /[^\t\r\n ]/.test(child.value))
        .map(child => identities.has(child) ? `o${identities.get(child)}` :
          isElement(child) ? new XMLSerializer().serializeToString(child.buildXML(new Document(), false)) : '').join('|');
      matches.set(key, completed.children);
      return;
    }
    if (left < remaining.length) interleave(left + 1, right, [...parts, remaining[left]]);
    if (right < supplied.length) interleave(left, right + 1, [...parts, supplied[right]]);
  };
  interleave(0, 0, []);
  if (visited > 10000) return { error: 'The construction requires an unsupported amount of child ordering.' };
  return matches.size === 1 ? { children: [...matches.values()][0] }
    : matches.size > 1 ? { error: `Child order of '${node.name}' is ambiguous.` } : result;
}
