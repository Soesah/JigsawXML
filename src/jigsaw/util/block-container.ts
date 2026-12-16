import { ComplexNode } from '../document/elements/complex-node';
import { isElement, isText } from '../document/elements/complex-node-base';
import { NodeConfiguration } from '../node-config/node-configuration';

export function isBlockContainer(node: ComplexNode, config: NodeConfiguration): boolean {
  if (!config.isBlockContainer(node.schema.name, node.namespaceURI)) return false;
  const space = [...node.getPath()].reverse().flatMap(ancestor => ancestor.attributes)
    .find(attribute => attribute.namespaceURI === 'http://www.w3.org/XML/1998/namespace' &&
      attribute.name.split(':').pop() === 'space');
  if (space?.value === 'preserve' && node.childNodes.some(child => isText(child) && child.value)) return false;
  return node.childNodes.every(child => isText(child)
    ? !child.cdata && /^[\t\n\r ]*$/.test(child.value)
    : isElement(child) && config.isBlockElement(child.schema.name, child.namespaceURI));
}
