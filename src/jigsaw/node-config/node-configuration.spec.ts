import { NodeConfiguration } from './node-configuration';

describe('editor mappings', () => {
  it('accepts legacy node labels and optional expanded-name mappings', () => {
    const legacy = new NodeConfiguration([{ node: 'p', name: 'Paragraph' }]);
    expect(legacy.getNodePrettyName('p')).toBe('Paragraph');
    expect(legacy.getMapping('bold')).toBeUndefined();
    const config = new NodeConfiguration({
      nodes: [{ node: 'p', name: 'Paragraph' }],
      mappings: { bold: { name: 'strong', namespaceURI: 'urn:doc' }, paragraph: { name: 'p' } },
    });
    expect(config.getMapping('bold')).toEqual({ name: 'strong', namespaceURI: 'urn:doc' });
    expect(config.getMapping('paragraph')).toEqual({ name: 'p', namespaceURI: null });
  });

  it.each([
    { nodes: [], mappings: { unknown: { name: 'p' } } },
    { nodes: [], mappings: { bold: { name: 'p:strong' } } },
    { nodes: [], mappings: { bold: { name: 'strong', namespaceURI: 4 } } },
    { nodes: 'bad' },
    { nodes: [{ node: 'p', name: 'Paragraph', help: 1 }] },
    { nodes: [{ node: 'p', name: 'Paragraph', attributes: [{ attribute: 'x:a', name: 'A' }] }] },
    { nodes: [{ node: 'p', name: 'Paragraph', attributes: [{ attribute: 'a', name: 7 }] }] },
    { nodes: [], splitItems: {} },
    { nodes: [], splitItems: [{ container: { name: 'p:x' }, item: { name: 'i' }, content: { name: 'p' } }] },
    { nodes: [], splitItems: [{ container: { name: 'x' }, item: { name: 'i' } }] },
  ])('rejects invalid mapping configuration', (config) => {
    expect(() => new NodeConfiguration(config)).toThrow(/editor/i);
  });

  it('matches structured item split mappings by expanded name', () => {
    const config = new NodeConfiguration({ nodes: [], splitItems: [{
      container: { name: 'list', namespaceURI: 'urn:list' },
      item: { name: 'item', namespaceURI: 'urn:list' },
      content: { name: 'name' },
    }] });
    const container = { name: 'list', namespaceURI: 'urn:list' };
    const item = { name: 'item', namespaceURI: 'urn:list' };
    expect(config.canSplitItem(container, item, { name: 'name', namespaceURI: null })).toBe(true);
    expect(config.canSplitItem(container, item, { name: 'name', namespaceURI: 'urn:list' })).toBe(false);
  });

  it('exposes configured node instructions for both legacy and mapped configurations', () => {
    const nodes = [{ node: 'p', name: 'Paragraph', help: 'Write a paragraph.' },
      { node: 'b', name: 'Bold' }, { node: 'i', name: 'Italic', help: '  ' }];
    for (const config of [nodes, { nodes, mappings: {} }]) {
      expect(new NodeConfiguration(config).getNodeHelp()).toEqual([nodes[0]]);
    }
  });

  it('resolves attribute labels by node and expanded names with a safe fallback', () => {
    const config = new NodeConfiguration({ nodes: [
      { node: 'doc', name: 'Document', attributes: [{ attribute: 'id', name: 'Identifier' }] },
      { node: 'doc', namespaceURI: 'urn:doc', name: 'Namespaced', attributes: [
        { attribute: 'id', name: 'Scoped ID', namespaceURI: 'urn:doc' },
        { attribute: 'lang', name: 'Language', namespaceURI: 'http://www.w3.org/XML/1998/namespace' },
      ] },
    ] });
    expect(config.getAttributePrettyName('d:doc', 'urn:doc', 'id', 'urn:doc', 'd:id')).toBe('Scoped ID');
    expect(config.getAttributePrettyName('d:doc', 'urn:doc', 'id', null, 'id')).toBe('Identifier');
    expect(config.getAttributePrettyName('d:doc', 'urn:doc', 'lang', 'http://www.w3.org/XML/1998/namespace', 'xml:lang')).toBe('Language');
    expect(config.getAttributePrettyName('d:doc', 'urn:other', 'id', 'urn:doc', 'd:id')).toBe('d:id');
  });
});
