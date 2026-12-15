import { ComplexDocument } from './document/complex-document';
import { attributeFields, attributeSignature } from './document/attribute-edit';
import { JigsawEditor } from './jigsaw-editor';
import { NodeConfiguration } from './node-config/node-configuration';
import { parseXMLDocument } from './util/dom.util';

const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="urn:test" targetNamespace="urn:test">
  <xs:element name="doc"><xs:complexType><xs:sequence>
    <xs:element ref="t:title"/><xs:element ref="t:body"/>
  </xs:sequence><xs:attribute name="slug" type="xs:string" use="required"/>
    <xs:attribute name="count" type="xs:integer" use="required"/></xs:complexType></xs:element>
  <xs:element name="title" type="xs:string"/><xs:element name="body" type="xs:string"/>
</xs:schema>`;
const xml = '<t:doc xmlns:t="urn:test" slug="hello" count="1"><t:title>Hello</t:title><t:body>Other</t:body></t:doc>';
const serialized = (editor: JigsawEditor) => new XMLSerializer().serializeToString(editor.document.getXML());

function setup() {
  const documentModel = new ComplexDocument(parseXMLDocument(xml), parseXMLDocument(schema));
  const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
  Object.assign(editor, { document: documentModel, subscribers: [], nodeConfig: new NodeConfiguration([
    { node: 'doc', namespaceURI: 'urn:test', name: 'Document', attributes: [
      { attribute: 'slug', name: 'Slug', readOnly: true },
    ] },
  ]) });
  return editor;
}

it('applies a namespaced child change and a readonly attribute operation as one undoable edit', () => {
  const editor = setup();
  const apply = jest.fn(({ before, after }) => {
    expect(Object.isFrozen(before)).toBe(true);
    expect(Object.isFrozen(before.element.attributes)).toBe(true);
    expect(Object.isFrozen(before.element.attributes[0])).toBe(true);
    expect([before.child.text, after.child.text]).toEqual(['Hello', 'World']);
    return [{ type: 'setAttribute' as const, name: 'slug', value: after.child.text.toLowerCase() }];
  });
  editor.changeHooks = [{ element: { name: 'doc', namespaceURI: 'urn:test' },
    child: { name: 'title', namespaceURI: 'urn:test' }, apply }];
  const root = editor.document.root;
  const fields = attributeFields(root, editor.nodeConfig);
  expect(fields.find(field => field.name === 'slug')?.editable).toBe(false);
  expect(editor.editAttributes(root, [
    { name: 'slug', namespaceURI: null, present: true, value: 'manual' },
    { name: 'count', namespaceURI: null, present: true, value: '1' },
  ], attributeSignature(root), null)).toMatch(/available attributes/);
  expect(editor.setNodeValue(root.firstElementChild, 'World', null)).toBeNull();
  expect(serialized(editor)).toContain('slug="world"');
  expect(serialized(editor)).toContain('<t:title>World</t:title>');
  editor.undo();
  expect(serialized(editor)).toBe(xml);
  expect(editor.canUndo).toBe(false);
  editor.redo();
  expect(serialized(editor)).toContain('slug="world"');
  expect(apply).toHaveBeenCalledTimes(1);
});

it('only runs matching hooks and runs once for find-and-replace', () => {
  const editor = setup();
  const apply = jest.fn(() => [{ type: 'setAttribute' as const, name: 'slug', value: 'world' }]);
  const mismatch = jest.fn(() => []);
  editor.changeHooks = [
    { element: { name: 'doc', namespaceURI: 'urn:test' }, child: { name: 'title', namespaceURI: 'urn:test' }, apply },
    { element: { name: 'doc' }, child: { name: 'title', namespaceURI: 'urn:test' }, apply: mismatch },
  ];
  expect(editor.setNodeValue(editor.document.root.elementChildNodes[1], 'Another', null)).toBeNull();
  expect(apply).not.toHaveBeenCalled();
  expect(editor.replaceAllText('Hello', 'World')).toBe(1);
  expect(serialized(editor)).toContain('slug="world"');
  expect(apply).toHaveBeenCalledTimes(1);
  expect(mismatch).not.toHaveBeenCalled();
  editor.undo();
  expect(serialized(editor)).toContain('slug="hello"');
  expect(serialized(editor)).toContain('<t:title>Hello</t:title>');
});

it('creates and removes declared namespaced attributes without losing their namespace', () => {
  const editor = setup();
  const withAttribute = schema.replace('</xs:complexType></xs:element>',
    '<xs:attribute ref="t:code" use="optional"/></xs:complexType></xs:element>')
    .replace('</xs:schema>', '<xs:attribute name="code" type="xs:string"/></xs:schema>');
  editor.document = new ComplexDocument(parseXMLDocument(xml), parseXMLDocument(withAttribute));
  editor.changeHooks = [{ element: { name: 'doc', namespaceURI: 'urn:test' },
    child: { name: 'title', namespaceURI: 'urn:test' },
    apply: ({ after }) => after.child.text === 'World'
      ? [{ type: 'setAttribute', name: 'code', namespaceURI: 'urn:test', value: 'yes' }]
      : [{ type: 'removeAttribute', name: 'code', namespaceURI: 'urn:test' }] }];
  expect(editor.setNodeValue(editor.document.root.firstElementChild, 'World', null)).toBeNull();
  expect(editor.document.getXML().documentElement.getAttributeNS('urn:test', 'code')).toBe('yes');
  expect(editor.setNodeValue(editor.document.root.firstElementChild, 'Again', null)).toBeNull();
  expect(editor.document.getXML().documentElement.hasAttributeNS('urn:test', 'code')).toBe(false);
  editor.undo();
  expect(editor.document.getXML().documentElement.getAttributeNS('urn:test', 'code')).toBe('yes');
});

it('enforces configured values for host changes even on readonly attributes', () => {
  const editor = setup();
  editor.nodeConfig = new NodeConfiguration([{ node: 'doc', namespaceURI: 'urn:test', name: 'Document', attributes: [
    { attribute: 'slug', name: 'Slug', readOnly: true, values: [{ name: 'Allowed', value: 'allowed' }] },
  ] }]);
  editor.changeHooks = [{ element: { name: 'doc', namespaceURI: 'urn:test' },
    child: { name: 'title', namespaceURI: 'urn:test' },
    apply: () => [{ type: 'setAttribute', name: 'slug', value: 'not-allowed' }] }];
  expect(editor.setNodeValue(editor.document.root.firstElementChild, 'World', null)).toMatch(/configured values/);
  expect(serialized(editor)).toBe(xml);
  expect(editor.canUndo).toBe(false);
});

it('runs and validates hooks when structural removal changes a child text value', () => {
  const editor = setup();
  const mixed = schema.replace('<xs:element name="title" type="xs:string"/>',
    '<xs:element name="title"><xs:complexType mixed="true"><xs:sequence>' +
    '<xs:element ref="t:strong" minOccurs="0"/></xs:sequence></xs:complexType></xs:element>' +
    '<xs:element name="strong" type="xs:string"/>');
  const source = xml.replace('<t:title>Hello</t:title>', '<t:title>Hi<t:strong>there</t:strong></t:title>');
  editor.document = new ComplexDocument(parseXMLDocument(source), parseXMLDocument(mixed));
  const apply = jest.fn(({ after }) => [{ type: 'setAttribute' as const, name: 'slug', value: after.child.text }]);
  editor.changeHooks = [{ element: { name: 'doc', namespaceURI: 'urn:test' },
    child: { name: 'title', namespaceURI: 'urn:test' }, apply }];
  expect(editor.removeNode(editor.document.root.firstElementChild.firstElementChild)).toBe(true);
  expect(serialized(editor)).toContain('slug="Hi"');
  expect(serialized(editor)).toContain('<t:title>Hi</t:title>');
  editor.undo();
  expect(serialized(editor)).toBe(source);
  editor.changeHooks = [{ element: { name: 'doc', namespaceURI: 'urn:test' },
    child: { name: 'title', namespaceURI: 'urn:test' },
    apply: () => [{ type: 'setAttribute', name: 'count', value: 'bad' }] }];
  const error = jest.fn();
  editor.on('editError', error);
  expect(editor.removeNode(editor.document.root.firstElementChild.firstElementChild)).toBe(false);
  expect(serialized(editor)).toBe(source);
  expect(error).toHaveBeenCalledWith(expect.objectContaining({ data: expect.any(Error) }));
});

it('does not recursively invoke hooks or permit nested edits from a hook', () => {
  const editor = setup();
  const apply = jest.fn(() => {
    expect(editor.setNodeValue(editor.document.root.elementChildNodes[1], 'Nested', null))
      .toMatch(/reentrant edits/i);
    return [];
  });
  editor.changeHooks = [{ element: { name: 'doc', namespaceURI: 'urn:test' },
    child: { name: 'title', namespaceURI: 'urn:test' }, apply }];
  expect(editor.setNodeValue(editor.document.root.firstElementChild, 'World', null)).toBeNull();
  expect(serialized(editor)).toContain('<t:body>Other</t:body>');
  expect(apply).toHaveBeenCalledTimes(1);
});

it('stages split operations and refuses them atomically when a hook fails', () => {
  const definition = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="section"/></xs:sequence>
      <xs:attribute name="slug" type="xs:string" use="required"/></xs:complexType></xs:element>
    <xs:element name="section"><xs:complexType><xs:sequence><xs:element ref="p" maxOccurs="2"/>
      </xs:sequence></xs:complexType></xs:element>
    <xs:element name="p"><xs:complexType mixed="true"/></xs:element>
  </xs:schema>`;
  const editor = setup();
  editor.document = new ComplexDocument(parseXMLDocument('<doc slug="abc"><section><p>abc</p></section></doc>'),
    parseXMLDocument(definition));
  const paragraph = editor.document.root.firstElementChild.firstElementChild;
  const element = document.createElement('p');
  element.dataset.editorNodeId = paragraph.uuid;
  element.textContent = 'abc';
  document.body.append(element);
  const select = () => {
    const range = document.createRange();
    range.setStart(element.firstChild!, 1);
    range.setEnd(element.firstChild!, 2);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  };
  const apply = jest.fn(({ after }) => [{ type: 'setAttribute' as const, name: 'slug', value: after.child.text }]);
  editor.changeHooks = [{ element: { name: 'doc' }, child: { name: 'section' }, apply }];
  element.addEventListener('keydown', event => editor.handleDomEvent(event));
  select();
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(serialized(editor)).toBe('<doc slug="ac"><section><p>a</p><p>c</p></section></doc>');
  editor.undo();
  editor.changeHooks = [{ element: { name: 'doc' }, child: { name: 'section' }, apply: () => { throw new Error('fail'); } }];
  select();
  const refused = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  element.dispatchEvent(refused);
  expect(refused.defaultPrevented).toBe(true);
  expect(serialized(editor)).toBe('<doc slug="abc"><section><p>abc</p></section></doc>');
  expect(editor.canUndo).toBe(false);
  element.remove();
});

it.each([
  ['invalid schema value', () => [
    { type: 'setAttribute', name: 'slug', value: 'world' },
    { type: 'setAttribute', name: 'count', value: 'not-an-integer' },
  ]],
  ['undeclared attribute', () => [{ type: 'setAttribute', name: 'unknown', value: 'x' }]],
  ['required removal', () => [{ type: 'removeAttribute', name: 'slug' }]],
  ['invalid output', () => null],
  ['thrown error', () => { throw new Error('host failed'); }],
])('rejects %s without changing XML or history', (_case, apply) => {
  const editor = setup();
  editor.changeHooks = [{ element: { name: 'doc', namespaceURI: 'urn:test' },
    child: { name: 'title', namespaceURI: 'urn:test' },
    apply: apply as () => never }];
  expect(editor.setNodeValue(editor.document.root.firstElementChild, 'World', null)).toMatch(/Change hook failed/);
  expect(serialized(editor)).toBe(xml);
  expect(editor.canUndo).toBe(false);
});
