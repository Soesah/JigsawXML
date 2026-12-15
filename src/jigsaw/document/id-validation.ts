import type { ComplexNode, ComplexNodes } from './elements/complex-node';
import type { ComplexAttribute } from './elements/complex-attribute';
import { isElement } from './elements/complex-node-base';

export function hasDuplicateIds(node: ComplexNode, attributes?: ComplexAttribute[], children?: ComplexNodes[]): boolean {
  const root = node.getPath()[0];
  const ids = new Set<string>();
  const visited = new Set<ComplexNode>();
  const visit = (current: ComplexNode): boolean => {
    if (visited.has(current)) return false;
    visited.add(current);
    for (const attribute of current === node && attributes ? attributes : current.attributes) {
      const localName = attribute.name.split(':').pop()!;
      const definition = current.schema.attributes.find(item =>
        item.name === localName && item.namespaceURI === attribute.namespaceURI);
      if (definition?.simpleType?.lexical !== 'ID') continue;
      const value = attribute.value.replace(/[ \t\r\n]+/g, ' ').trim();
      if (ids.has(value)) return true;
      ids.add(value);
    }
    return (current === node && children ? children : current.childNodes)
      .some(child => isElement(child) && visit(child));
  };
  return visit(root);
}
