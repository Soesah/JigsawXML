import { ComplexNode } from '../document/elements/complex-node';
import { blockRoles, inlineRoles, listRoles, NodeConfiguration } from '../node-config/node-configuration';

export interface BlockNodeCount {
  name: string;
  namespaceURI: string | null;
  label: string;
  count: number;
}

export function countBlockNodes(root: ComplexNode, config: NodeConfiguration, content: HTMLElement | null): BlockNodeCount[] {
  const key = (name: string, namespaceURI: string | null) => JSON.stringify([namespaceURI, name.split(':').pop()]);
  const mapped = (roles: readonly (typeof blockRoles[number] | typeof inlineRoles[number] | typeof listRoles[number])[]) =>
    new Set(roles.flatMap(role => {
      const mapping = config.getMapping(role);
      return mapping ? [key(mapping.name, mapping.namespaceURI)] : [];
    }));
  const blocks = mapped([...blockRoles, ...listRoles]);
  const inlines = mapped(inlineRoles);
  const displays = new Map<string, string[]>();
  for (const element of content?.querySelectorAll<HTMLElement>('[data-editor-node-id]') ?? []) {
    const id = element.dataset.editorNodeId!;
    const values = displays.get(id) ?? [];
    values.push(getComputedStyle(element).display);
    displays.set(id, values);
  }
  const blockDisplays = new Set(['block', 'flow-root', 'list-item', 'flex', 'grid', 'table']);
  const result = new Map<string, BlockNodeCount>();
  const visit = (node: ComplexNode) => {
    const id = key(node.name, node.namespaceURI);
    const rendered = displays.get(node.uuid);
    const block = !inlines.has(id) && (blocks.has(id) || (!node.parentNode?.mixed &&
      !!rendered?.length && rendered.every(display => blockDisplays.has(display))));
    if (block) {
      const entry = result.get(id);
      if (entry) entry.count++;
      else result.set(id, { name: node.name.split(':').pop()!, namespaceURI: node.namespaceURI,
        label: config.getNodePrettyName(node.name, node.namespaceURI), count: 1 });
    }
    node.elementChildNodes.forEach(visit);
  };
  visit(root);
  return [...result.values()];
}
