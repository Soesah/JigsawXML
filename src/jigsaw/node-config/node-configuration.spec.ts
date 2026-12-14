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
  ])('rejects invalid mapping configuration', (config) => {
    expect(() => new NodeConfiguration(config)).toThrow(/editor/i);
  });
});
