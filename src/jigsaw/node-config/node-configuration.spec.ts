import { readFileSync } from 'node:fs';
import { matchingChoice, NodeConfiguration } from './node-configuration';
import { SchemaType } from '../schema/definition/schema-definition';
import { ComplexDocument } from '../document/complex-document';
import { parseXMLDocument } from '../util/dom.util';

const valueSchema = () => new ComplexDocument(parseXMLDocument('<doc/>'), parseXMLDocument(
  `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType><xs:attribute name="category"><xs:simpleType>
      <xs:restriction base="xs:integer"><xs:minInclusive value="1"/><xs:maxInclusive value="10"/></xs:restriction>
    </xs:simpleType></xs:attribute></xs:complexType></xs:element>
    <xs:element name="value" type="xs:string"/>
  </xs:schema>`)).schema;

describe('editor configuration', () => {
  it.each([
    { nodes: [{ node: 'table', name: 'Table', tableModel: 'html' }] },
    { nodes: [{ node: 'table', name: 'Table', tableModel: 'cals', roles: {} }] },
    { nodes: [{ node: 'grid', name: 'Grid', roles: ['tableGrid'] }] },
  ])('rejects invalid table models and incomplete nested-grid roles', config => {
    expect(() => new NodeConfiguration(config)).toThrow(/Editor table/);
  });

  it.each([
    ['docbook', 'guide.xml'], ['jats', 'article.xml'], ['dita', 'topic.xml'],
  ])('labels every element and attribute used in the %s demo consistently', (demo, filename) => {
    const config = new NodeConfiguration(JSON.parse(readFileSync(`demo/${demo}/config.json`, 'utf8')));
    const source = parseXMLDocument(readFileSync(`demo/${demo}/${filename}`, 'utf8'));
    for (const element of Array.from(source.getElementsByTagName('*'))) {
      expect({ element: element.tagName, configured: config.hasNodeConfiguration(element.localName, element.namespaceURI) })
        .toEqual({ element: element.tagName, configured: true });
      for (const attribute of Array.from(element.attributes)) {
        if (attribute.namespaceURI === 'http://www.w3.org/2000/xmlns/') continue;
        expect(config.getAttributePrettyName(element.localName, element.namespaceURI,
          attribute.localName, attribute.namespaceURI, 'UNCONFIGURED')).not.toBe('UNCONFIGURED');
      }
      expect(config.getAttributePrettyName(element.localName, element.namespaceURI, 'lang',
        'http://www.w3.org/XML/1998/namespace', 'UNCONFIGURED')).toBe('Language');
      const idNamespace = demo === 'docbook' ? 'http://www.w3.org/XML/1998/namespace' : null;
      expect(config.getAttributePrettyName(element.localName, element.namespaceURI, 'id', idNamespace, 'UNCONFIGURED'))
        .toBe(demo === 'docbook' ? 'XML ID' : 'ID');
    }
  });

  it('inherits global attribute fields by exact expanded name beneath node-specific settings', () => {
    const xmlNamespace = 'http://www.w3.org/XML/1998/namespace';
    const config = new NodeConfiguration({
      attributes: [
        { attribute: 'id', name: 'ID', help: 'Stable identifier', hidden: true, readOnly: true },
        { attribute: 'id', namespaceURI: xmlNamespace, name: 'XML ID' },
        { attribute: 'lang', namespaceURI: xmlNamespace, name: 'Language' },
      ],
      nodes: [
        { node: 'doc', name: 'Document', attributes: [{ attribute: 'id', name: 'Document ID', hidden: false }] },
        { node: 'doc', namespaceURI: 'urn:doc', name: 'Scoped', attributes: [
          { attribute: 'id', readOnly: false }, { attribute: 'other', name: 'Other' },
        ] },
      ],
    });
    expect(config.getAttributePrettyName('p:doc', 'urn:doc', 'id', null, 'fallback')).toBe('Document ID');
    expect(config.getAttributeHelp('doc', 'urn:doc', 'id', null)).toBe('Stable identifier');
    expect(config.getAttributeAccess('doc', 'urn:doc', 'id', null)).toEqual({ hidden: false, readOnly: false });
    expect(config.getAttributeAccess('doc', null, 'id', null)).toEqual({ hidden: false, readOnly: true });
    expect(config.getAttributeAccess('unconfigured', null, 'id', null)).toEqual({ hidden: true, readOnly: true });
    expect(config.getAttributePrettyName('doc', 'urn:doc', 'id', xmlNamespace, 'fallback')).toBe('XML ID');
    expect(config.getAttributePrettyName('other', null, 'lang', xmlNamespace, 'fallback')).toBe('Language');
    expect(config.getAttributePrettyName('other', null, 'lang', null, 'fallback')).toBe('fallback');
    expect(config.getAttributeOrder('doc', 'urn:doc', 'id', null)).toBe(0);
    expect(config.getAttributeOrder('doc', 'urn:doc', 'id', xmlNamespace)).toBe(2);
    expect(config.hasNodeConfiguration('unconfigured', null)).toBe(false);
  });

  it('inherits choices and restriction flags independently without retaining caller-owned arrays', () => {
    const choices = [{ name: 'One', value: 1 }];
    const config = new NodeConfiguration({
      attributes: [{ attribute: 'category', name: 'Category', values: choices }],
      nodes: [{ node: 'doc', name: 'Document', attributes: [{ attribute: 'category', restrictValues: false }] }],
    });
    choices[0].value = 9;
    expect(config.getAttributeValues('doc', null, 'category', null))
      .toEqual({ values: [{ name: 'One', value: '1' }], restrictValues: false });
    expect(config.getAttributeValues('other', null, 'category', null)?.restrictValues).toBe(true);
    const inheritedSuggestion = new NodeConfiguration({
      attributes: [{ attribute: 'category', values: [{ name: 'One', value: 1 }], restrictValues: false }],
      nodes: [{ node: 'doc', name: 'Document', attributes: [
        { attribute: 'category', values: [{ name: 'Two', value: 2 }] },
      ] }],
    });
    expect(inheritedSuggestion.getAttributeValues('doc', null, 'category', null))
      .toEqual({ values: [{ name: 'Two', value: '2' }], restrictValues: false });
    expect(() => config.validateSchema(valueSchema())).not.toThrow();
    expect(() => new NodeConfiguration({
      attributes: [{ attribute: 'id', values: [{ name: 'One', value: 'one' }] }],
      nodes: [{ node: 'doc', name: 'Document', attributes: [{ attribute: 'id', restrictValues: false }] }],
    }).validateSchema(valueSchema())).toThrow(/undeclared/);
  });

  it('validates global choices wherever they apply, using effective local overrides', () => {
    const schema = new ComplexDocument(parseXMLDocument('<doc/>'), parseXMLDocument(
      `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:element name="doc"><xs:complexType><xs:attribute name="status" type="xs:string"/></xs:complexType></xs:element>
        <xs:element name="count"><xs:complexType><xs:attribute name="status" type="xs:integer"/></xs:complexType></xs:element>
      </xs:schema>`)).schema;
    const attributes = [{ attribute: 'status', values: [{ name: 'Ready', value: 'ready' }] }];
    expect(() => new NodeConfiguration({ nodes: [], attributes }).validateSchema(schema)).toThrow(/integer/);
    expect(() => new NodeConfiguration({ attributes, nodes: [{ node: 'count', name: 'Count', attributes: [
      { attribute: 'status', values: [{ name: 'One', value: 1 }] },
    ] }] }).validateSchema(schema)).not.toThrow();
    for (const [attribute, values] of [
      ['missing', [{ name: 'One', value: 1 }]],
      ['category', [{ name: 'Large', value: 11 }]],
      ['category', [{ name: 'One', value: 1 }, { name: 'Same integer', value: '+01' }]],
    ] as const) {
      expect(() => new NodeConfiguration({ nodes: [], attributes: [{ attribute, values }] }).validateSchema(valueSchema()))
        .toThrow();
    }
  });

  it.each([
    { nodes: [], attributes: {} },
    { nodes: [], attributes: [{ attribute: 'xml:lang', name: 'Language' }] },
    { nodes: [], attributes: [{ attribute: 'id', name: 7 }] },
    { nodes: [], attributes: [{ attribute: 'id', hidden: 'yes' }] },
    { nodes: [], attributes: [{ attribute: 'id' }, { attribute: 'id', namespaceURI: null }] },
    { nodes: [], attributes: [{ attribute: 'id', restrictValues: true }] },
    { nodes: [{ node: 'doc', name: 'Document', attributes: [{ attribute: 'id', restrictValues: false }] }] },
  ])('rejects malformed or incomplete global attribute policies', input => {
    expect(() => new NodeConfiguration(input)).toThrow(/editor/i);
  });

  it('resolves localized placeholders by expanded name and copies their values', () => {
    const translations = { en: 'General', nl: 'Algemeen', 'nl-BE': 'Specifiek' };
    const config = new NodeConfiguration([
      { node: 'name', name: 'Name', placeholder: 'Fallback' },
      { node: 'name', namespaceURI: 'urn:recipe', name: 'Scoped', placeholder: translations },
    ]);
    translations.en = 'Changed';
    expect(config.getNodePlaceholder('p:name', 'urn:recipe', 'nl-be')).toBe('Specifiek');
    expect(config.getNodePlaceholder('name', 'urn:recipe', 'nl-NL')).toBe('Algemeen');
    expect(config.getNodePlaceholder('name', 'urn:recipe', 'fr')).toBe('General');
    expect(config.getNodePlaceholder('name', null, 'nl')).toBe('Fallback');
    expect(config.hasNodePlaceholder('other', null)).toBe(false);
    expect(new NodeConfiguration([{ node: 'name', name: 'Name', placeholder: { nl: 'Naam' } }])
      .getNodePlaceholder('name', null, 'en')).toBeUndefined();
  });

  it('distinguishes namespace-specific and wildcard node configuration', () => {
    const config = new NodeConfiguration([
      { node: 'p', name: 'Paragraph', namespaceURI: 'urn:one' },
      { node: 'title', name: 'Title' },
    ]);
    expect(config.hasNodeConfiguration('p', 'urn:one')).toBe(true);
    expect(config.hasNodeConfiguration('p', 'urn:two')).toBe(false);
    expect(config.hasNodeConfiguration('title', 'urn:two')).toBe(true);
    expect(config.hasNodeConfiguration('other', null)).toBe(false);
  });

  it.each(['', {}, [], null, 2, { en: '' }, { 'not_a_locale': 'Text' }, { en: 'A', EN: 'B' }])(
    'rejects malformed placeholders', placeholder => {
      expect(() => new NodeConfiguration([{ node: 'name', name: 'Name', placeholder }])).toThrow(/placeholder/i);
    });

  it('compares boolean choices by value and rejects invalid or duplicate choices', () => {
    const schema = new ComplexDocument(parseXMLDocument('<doc flag="1"/>'), parseXMLDocument(
      `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="doc"><xs:complexType>
        <xs:attribute name="flag" type="xs:boolean"/>
      </xs:complexType></xs:element></xs:schema>`)).schema;
    const config = (values: Array<{ name: string; value: string | number }>) =>
      new NodeConfiguration([{ node: 'doc', name: 'Document', attributes: [{ attribute: 'flag', name: 'Flag', values }] }]);
    const choices = config([{ name: 'Yes', value: 'true' }, { name: 'No', value: 0 }]);
    expect(() => choices.validateSchema(schema)).not.toThrow();
    const options = choices.getAttributeValues('doc', null, 'flag', null)!;
    expect(matchingChoice(options, ' 1 ', SchemaType.Boolean)).toBe(0);
    expect(matchingChoice(options, 'false', SchemaType.Boolean)).toBe(1);
    expect(matchingChoice(options, 'no', SchemaType.Boolean)).toBe(-1);
    expect(() => config([{ name: 'Yes', value: 'true' }, { name: 'Also yes', value: 1 }]).validateSchema(schema))
      .toThrow(/duplicate/i);
    expect(() => config([{ name: 'Invalid', value: 'yes' }]).validateSchema(schema)).toThrow(/boolean/);
  });
  it('resolves node roles by expanded name, including multiple roles on one node', () => {
    const legacy = new NodeConfiguration([{ node: 'p', name: 'Paragraph' }]);
    expect(legacy.getNodePrettyName('p')).toBe('Paragraph');
    expect(legacy.getMapping('bold')).toBeUndefined();
    const config = new NodeConfiguration({
      nodes: [{ node: 'p', name: 'Paragraph', roles: ['paragraph'] },
        { node: 'strong', name: 'Strong', namespaceURI: 'urn:doc', roles: ['bold', 'italic'] }],
    });
    expect(config.getMapping('bold')).toEqual({ name: 'strong', namespaceURI: 'urn:doc' });
    expect(config.getMapping('italic')).toEqual({ name: 'strong', namespaceURI: 'urn:doc' });
    expect(config.getMapping('paragraph')).toEqual({ name: 'p', namespaceURI: null });
  });

  it('validates namespace-specific insertion position rules', () => {
    const rule = { parent: { name: 'doc' }, child: { name: 'value' }, position: 'first' };
    const config = new NodeConfiguration({ nodes: [], insertPositions: [rule] });
    expect(config.getInsertPosition({ name: 'doc', namespaceURI: null }, { name: 'value', namespaceURI: null })).toBe('first');
    expect(config.getInsertPosition({ name: 'doc', namespaceURI: 'urn:other' }, { name: 'value', namespaceURI: null }))
      .toBeUndefined();
    expect(() => new NodeConfiguration({ nodes: [], insertPositions: [rule, rule] })).toThrow(/Duplicate/);
    expect(() => new NodeConfiguration({ nodes: [], insertPositions: [{ ...rule, position: 'middle' }] })).toThrow(/position/);
    expect(() => config.validateSchema(valueSchema())).toThrow(/parent and child/);
  });

  it('allows semantic roles on multiple expanded names but rejects duplicate membership', () => {
    const config = new NodeConfiguration({ nodes: [
      { node: 'section', name: 'Section', roles: ['blockContainer'] },
      { node: 'group', name: 'Group', namespaceURI: 'urn:other', roles: ['blockContainer'] },
      { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
    ] });
    expect(config.getBlockContainers()).toEqual([
      { name: 'section', namespaceURI: null }, { name: 'group', namespaceURI: 'urn:other' },
    ]);
    expect(config.isBlockContainer('group', null)).toBe(false);
    expect(config.isBlockContainer('group', 'urn:other')).toBe(true);
    expect(() => new NodeConfiguration([
      { node: 'section', name: 'Section', roles: ['blockContainer'] },
      { node: 'section', name: 'Duplicate', roles: ['blockContainer'] },
    ])).toThrow(/assigned more than once/);
    const paragraphs = new NodeConfiguration([
      { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
      { node: 'para', name: 'Other', roles: ['paragraph'] },
    ]);
    expect(paragraphs.getMappings('paragraph')).toHaveLength(2);
    expect(paragraphs.getMapping('paragraph')).toBeUndefined();
    expect(paragraphs.hasRole('para', null, 'paragraph')).toBe(true);
  });

  it('keeps contextual command targets separate from semantic membership and completion defaults', () => {
    const nodes = [
      { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
      { node: 'para', name: 'Other paragraph', namespaceURI: 'urn:other', roles: ['paragraph'] },
    ];
    const context = { name: 'item', namespaceURI: null };
    const config = new NodeConfiguration({ nodes,
      roleTargets: [
        { role: 'paragraph', target: { name: 'p' } },
        { role: 'paragraph', parent: { name: 'item' }, target: { name: 'para', namespaceURI: 'urn:other' } },
      ],
      defaultChildren: [{ parent: { name: 'item' }, child: { name: 'p' } }],
    });
    expect(config.getMapping('paragraph')).toEqual({ name: 'p', namespaceURI: null });
    expect(config.getMapping('paragraph', context)).toEqual({ name: 'para', namespaceURI: 'urn:other' });
    expect(config.getDefaultChild(context)).toEqual({ name: 'p', namespaceURI: null });
    expect(config.getMapping('paragraph', { ...context, namespaceURI: 'urn:other' })).toEqual({ name: 'p', namespaceURI: null });
    expect(config.getMapping('paragraph', context, [{ name: 'p', namespaceURI: null }])).toBeUndefined();
    expect(config.hasRole('para', null, 'paragraph')).toBe(false);
    expect(config.hasRole('para', 'urn:other', 'paragraph')).toBe(true);
    const mappings = config.getMappings('paragraph');
    mappings[0].name = 'changed';
    expect(config.hasRole('p', null, 'paragraph')).toBe(true);
  });

  it('uses roles as schema-filtered completion hints without guessing between alternatives', () => {
    const config = new NodeConfiguration({ nodes: [
      { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
      { node: 'para', name: 'Other paragraph', roles: ['paragraph'] },
      { node: 'li', name: 'Item', roles: ['listItem'] },
      { node: 'list', name: 'List', roles: ['bulletList'] },
    ] });
    expect(config.getDefaultChild({ name: 'group', namespaceURI: null })).toBeUndefined();
    expect(config.getDefaultChild({ name: 'group', namespaceURI: null }, [{ name: 'para', namespaceURI: null }]))
      .toEqual({ name: 'para', namespaceURI: null });
    expect(config.getDefaultChild({ name: 'list', namespaceURI: null })).toEqual({ name: 'li', namespaceURI: null });
    expect(config.getMapping('paragraph', { name: 'group', namespaceURI: null }, [{ name: 'para', namespaceURI: null }]))
      .toEqual({ name: 'para', namespaceURI: null });
  });

  it.each([
    { roleTargets: {} },
    { roleTargets: [{ role: 'unknown', target: { name: 'p' } }] },
    { roleTargets: [{ role: 'paragraph', target: { name: 'missing' } }] },
    { roleTargets: [{ role: 'paragraph', target: { name: 'p' } }, { role: 'paragraph', target: { name: 'p' } }] },
    { defaultChildren: {} },
    { defaultChildren: [{ parent: { name: 'x:p' }, child: { name: 'p' } }] },
    { defaultChildren: [{ parent: { name: 'doc' }, child: { name: 'p' } }, { parent: { name: 'doc' }, child: { name: 'p' } }] },
  ])('rejects invalid or ambiguous construction policies', policy => {
    expect(() => new NodeConfiguration({ nodes: [{ node: 'p', name: 'P', roles: ['paragraph'] }], ...policy }))
      .toThrow(/editor/i);
  });

  it('resolves link roles and their URL attribute without top-level mappings', () => {
    const config = new NodeConfiguration({ nodes: [{
      node: 'a', name: 'Link', roles: ['link'], linkAttribute: { name: 'target', namespaceURI: 'urn:links' },
    }] });
    expect(config.getMapping('link')).toEqual({ name: 'a', namespaceURI: null });
    expect(config.getLinkAttribute()).toEqual({ name: 'target', namespaceURI: 'urn:links' });
    expect(new NodeConfiguration([{ node: 'a', name: 'Link', roles: ['link'] }]).getLinkAttribute())
      .toEqual({ name: 'href', namespaceURI: null });
    expect(() => new NodeConfiguration([{ node: 'a', name: 'Link', linkAttribute: { name: 'href' } }]))
      .toThrow(/linkAttribute/);
  });

  it('resolves image roles and their source attribute', () => {
    const config = new NodeConfiguration({ nodes: [{
      node: 'picture', name: 'Image', roles: ['image'], imageAttribute: { name: 'source', namespaceURI: 'urn:assets' },
    }] });
    expect(config.getMapping('image')).toEqual({ name: 'picture', namespaceURI: null });
    expect(config.getImageAttribute()).toEqual({ name: 'source', namespaceURI: 'urn:assets' });
    expect(new NodeConfiguration([{ node: 'image', name: 'Image', roles: ['image'] }]).getImageAttribute())
      .toEqual({ name: 'src', namespaceURI: null });
    expect(() => new NodeConfiguration([{ node: 'image', name: 'Image', imageAttribute: { name: 'src' } }]))
      .toThrow(/imageAttribute/);
  });

  it('derives a complete table configuration from node roles', () => {
    const roles = [
      ['grid', 'table'], ['head', 'tableHeader'], ['body', 'tableBody'],
      ['row', 'tableRow'], ['th', 'tableHeaderCell'], ['td', 'tableCell'],
    ];
    const config = new NodeConfiguration({ nodes: roles.map(([node, role]) =>
      ({ node, name: node, namespaceURI: 'urn:test', roles: [role] })) });
    expect(config.getTableMapping()).toEqual({
      table: { name: 'grid', namespaceURI: 'urn:test' },
      header: { name: 'head', namespaceURI: 'urn:test' },
      body: { name: 'body', namespaceURI: 'urn:test' },
      row: { name: 'row', namespaceURI: 'urn:test' },
      headerCell: { name: 'th', namespaceURI: 'urn:test' },
      cell: { name: 'td', namespaceURI: 'urn:test' },
    });
  });

  it('resolves independent expanded-name value policies and copies caller-owned choices', () => {
    const choices = [{ name: 'One', value: 1 }];
    const config = new NodeConfiguration([{ node: 'doc', name: 'Document', attributes: [
      { attribute: 'category', name: 'Category', values: choices },
      { attribute: 'category', namespaceURI: 'urn:other', name: 'Other', values: [{ name: 'Two', value: 2 }] },
    ] }]);
    choices[0].value = 9;
    expect(config.getAttributeValues('p:doc', 'urn:doc', 'category', null)).toEqual({
      restrictValues: true, values: [{ name: 'One', value: '1' }],
    });
    expect(config.getAttributeValues('q:doc', 'urn:doc', 'category', 'urn:other')?.values[0].value).toBe('2');
    expect(config.getAttributeValues('doc', null, 'category', 'urn:unknown')).toBeUndefined();
    expect(matchingChoice({ values: [{ name: 'One', value: ' +01 ' }], restrictValues: true }, '001', SchemaType.Number)).toBe(0);
  });

  it('resolves visibility by expanded name with specific node settings taking precedence', () => {
    const config = new NodeConfiguration([
      { node: 'doc', name: 'Document', attributes: [
        { attribute: 'id', name: 'ID', hidden: true, readOnly: true },
      ] },
      { node: 'doc', namespaceURI: 'urn:doc', name: 'Specific', attributes: [
        { attribute: 'id', name: 'ID', hidden: false },
      ] },
    ]);
    expect(config.getAttributeAccess('doc', 'urn:doc', 'id', null)).toEqual({ hidden: false, readOnly: true });
    expect(config.getAttributeAccess('doc', null, 'id', null)).toEqual({ hidden: true, readOnly: true });
    expect(config.getAttributeAccess('doc', null, 'id', 'urn:other')).toEqual({ hidden: false, readOnly: false });
  });

  it.each([
    { values: [] }, { values: [{ name: '', value: 1 }] }, { values: [{ name: 'Bad', value: 1.5 }] },
    { values: [{ name: 'Bad', value: Number.MAX_SAFE_INTEGER + 1 }] },
    { values: [{ name: 'Bad', value: '\u0000' }] }, { values: [{ name: 'Bad', value: 'a\nb' }] },
    { restrictValues: true }, { values: [{ name: 'One', value: 'one' }], restrictValues: 'yes' },
  ])('rejects malformed or lossy value configuration', options => {
    expect(() => new NodeConfiguration([{ node: 'value', name: 'Value', ...options }])).toThrow(/editor/i);
  });

  it('rejects schema conflicts, equivalent duplicate integers and ambiguous policies', () => {
    const attribute = (values: Array<{ name: string; value: string | number }>, attribute = 'category') =>
      new NodeConfiguration([{ node: 'doc', name: 'Document', attributes: [{ attribute, name: 'Category', values }] }]);
    expect(() => attribute([{ name: 'Large', value: 11 }]).validateSchema(valueSchema())).toThrow(/at most/);
    expect(() => attribute([{ name: 'One', value: 1 }, { name: 'Also one', value: '+01' }])
      .validateSchema(valueSchema())).toThrow(/duplicate/i);
    expect(() => attribute([{ name: 'Missing', value: 1 }], 'missing').validateSchema(valueSchema())).toThrow(/undeclared/);
    expect(() => new NodeConfiguration([{ node: 'doc', name: 'Document', values: [{ name: 'Bad', value: 'x' }] }])
      .validateSchema(valueSchema())).toThrow(/simple/);
    expect(() => new NodeConfiguration([
      { node: 'value', name: 'Value', values: [{ name: 'A', value: 'a' }] },
      { node: 'value', name: 'Again', values: [{ name: 'B', value: 'b' }] },
    ])).toThrow(/conflicting/i);
  });
  it.each([
    { nodes: [], mappings: { bold: { name: 'strong' } } },
    { nodes: [], table: {} },
    { nodes: [{ node: 'table', name: 'Table', roles: ['table'] }] },
    { nodes: [{ node: 'section', name: 'Section', roles: ['section'] }] },
    { nodes: [{ node: 'section', name: 'Section', roles: ['section', 'sectionHeading'] }] },
    { nodes: [{ node: 'section', name: 'Section', roles: ['section'] },
      { node: 'p', name: 'P', roles: ['sectionHeading', 'paragraph'] }] },
    { nodes: [{ node: 'p', name: 'P', roles: ['unknown'] }] },
    { nodes: [{ node: 'p:strong', name: 'Strong', roles: ['bold'] }] },
    { nodes: [{ node: 'p', name: 'P', roles: [] }] },
    { nodes: [{ node: 'p', name: 'P', roles: 'bold' }] },
    { nodes: 'bad' },
    { nodes: [{ node: 'p', name: 'Paragraph', help: 1 }] },
    { nodes: [{ node: 'p', name: 'Paragraph', attributes: [{ attribute: 'x:a', name: 'A' }] }] },
    { nodes: [{ node: 'p', name: 'Paragraph', attributes: [{ attribute: 'a', name: 7 }] }] },
    { nodes: [{ node: 'p', name: 'Paragraph', attributes: [{ attribute: 'a', name: 'A', help: 1 }] }] },
    { nodes: [{ node: 'p', name: 'Paragraph', attributes: [{ attribute: 'a', name: 'A', hidden: 'yes' }] }] },
    { nodes: [{ node: 'p', name: 'Paragraph', attributes: [{ attribute: 'a', name: 'A', readOnly: 1 }] }] },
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
    expect(config.canSplitItem(container, item)).toBe(true);
    expect(config.canSplitItem(container, { name: 'item', namespaceURI: null })).toBe(false);
    expect(config.canSplitItem(container, item, { name: 'name', namespaceURI: null })).toBe(true);
    expect(config.canSplitItem(container, item, { name: 'name', namespaceURI: 'urn:list' })).toBe(false);
  });

  it('shares namespace-exact cleanup across content mappings and accepts equivalent policies', () => {
    const container = { name: 'items', namespaceURI: 'urn:items' };
    const item = { name: 'item', namespaceURI: 'urn:items' };
    const children = [{ name: 'amount' }, { name: 'remark', namespaceURI: 'urn:items' }];
    const mapping = { container, item, content: { name: 'name' } };
    const config = new NodeConfiguration({ nodes: [], splitItems: [
      { ...mapping, cleanupEmpty: { children, sides: 'original' } },
      { ...mapping, content: { name: 'amount' } },
      { ...mapping, content: { name: 'other' },
        cleanupEmpty: { children: [...children].reverse().concat(children), sides: 'original' } },
    ] });
    expect(config.getSplitCleanup(container, item)).toEqual({
      children: [{ name: 'amount', namespaceURI: null }, { name: 'remark', namespaceURI: 'urn:items' }],
      sides: 'original',
    });
    expect(config.getSplitCleanup(container, { ...item, namespaceURI: null })).toBeUndefined();
  });

  it.each([
    null, [], {}, { children: [], sides: 'original' }, { children: [{ name: 'amount' }] },
    { children: [{ name: 'amount' }], sides: 'either' },
    { children: [{ name: 'p:amount' }], sides: 'original' },
    { children: [{ name: 'amount', namespaceURI: 7 }], sides: 'both' },
  ])('rejects invalid empty-child cleanup configuration: %j', cleanupEmpty => {
    expect(() => new NodeConfiguration({ nodes: [], splitItems: [{
      container: { name: 'items' }, item: { name: 'item' }, content: { name: 'name' }, cleanupEmpty,
    }] })).toThrow(/editor splitItems/i);
  });

  it.each(['sides', 'children'])('rejects conflicting item-wide cleanup %s', conflict => {
    const mapping = { container: { name: 'items' }, item: { name: 'item' } };
    expect(() => new NodeConfiguration({ nodes: [], splitItems: [
      { ...mapping, content: { name: 'name' },
        cleanupEmpty: { children: [{ name: 'amount' }], sides: 'original' } },
      { ...mapping, content: { name: 'other' }, cleanupEmpty: {
        children: [{ name: conflict === 'children' ? 'remark' : 'amount' }],
        sides: conflict === 'sides' ? 'both' : 'original',
      } },
    ] })).toThrow(/cleanupEmpty policies.*must agree/);
  });

  it('exposes configured node instructions for array and object configurations', () => {
    const nodes = [{ node: 'p', name: 'Paragraph', help: 'Write a paragraph.' },
      { node: 'b', name: 'Bold' }, { node: 'i', name: 'Italic', help: '  ' }];
    for (const config of [nodes, { nodes }]) {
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

  it('resolves declaration order with namespace-specific entries before fallback entries', () => {
    const config = new NodeConfiguration([
      { node: 'doc', name: 'General', attributes: [
        { attribute: 'id', name: 'ID' }, { attribute: 'extra', name: 'Extra' },
      ] },
      { node: 'doc', namespaceURI: 'urn:doc', name: 'Document', attributes: [
        { attribute: 'id', namespaceURI: 'urn:other', name: 'Other ID' }, { attribute: 'id', name: 'Scoped ID' },
      ] },
    ]);
    expect(config.getAttributeOrder('d:doc', 'urn:doc', 'id', 'urn:other')).toBe(0);
    expect(config.getAttributeOrder('d:doc', 'urn:doc', 'id', null)).toBe(1);
    expect(config.getAttributeOrder('d:doc', 'urn:doc', 'extra', null)).toBe(2);
    expect(config.getAttributeOrder('doc', null, 'id', 'urn:other')).toBeUndefined();
  });

  it('resolves node and attribute help with namespace-aware overrides and ignores empty help', () => {
    const config = new NodeConfiguration({ nodes: [
      { node: 'doc', name: 'Document', help: 'General', attributes: [
        { attribute: 'id', name: 'ID', help: 'Unqualified' },
        { attribute: 'id', name: 'Other', namespaceURI: 'urn:other', help: 'Qualified' },
      ] },
      { node: 'doc', name: 'Scoped', namespaceURI: 'urn:doc', help: 'Scoped help', attributes: [
        { attribute: 'id', name: 'Scoped ID', help: 'Scoped attribute' },
        { attribute: 'empty', name: 'Empty', help: '  ' },
      ] },
    ] });
    expect(config.getContextNodeHelp('d:doc', 'urn:doc')).toBe('Scoped help');
    expect(config.getContextNodeHelp('doc', null)).toBe('General');
    expect(config.getAttributeHelp('doc', 'urn:doc', 'id', null)).toBe('Scoped attribute');
    expect(config.getAttributeHelp('doc', 'urn:doc', 'id', 'urn:other')).toBe('Qualified');
    expect(config.getAttributeHelp('doc', 'urn:doc', 'empty', null)).toBeUndefined();
    expect(config.getAttributeHelp('doc', 'urn:doc', 'id', 'urn:missing')).toBeUndefined();
  });
});
