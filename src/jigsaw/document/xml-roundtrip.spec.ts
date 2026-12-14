import { ComplexDocument } from './complex-document';
import { ComplexText } from './elements/complex-text';
import { JigsawEditor } from '../jigsaw-editor';
import { DOMRenderer, DOMRendererHandlers } from '../renderer/dom-renderer';
import { countDocumentWords } from '../util/word-count';
import { parseXMLDocument } from '../util/dom.util';

const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="doc"><xs:complexType mixed="true"><xs:sequence>
    <xs:element ref="b" minOccurs="0" maxOccurs="unbounded"/>
  </xs:sequence></xs:complexType></xs:element>
  <xs:element name="b" type="xs:string"/>
</xs:schema>`;
const stringXsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="doc" type="xs:string"/>
</xs:schema>`;
const model = (xml: string, schema = xsd) =>
  new ComplexDocument(parseXMLDocument(xml), parseXMLDocument(schema));
const xml = (doc: ComplexDocument) => new XMLSerializer().serializeToString(doc.getXML());
const editorFor = (doc: ComplexDocument) => {
  const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
  Object.assign(editor, { document: doc, subscribers: [] });
  return editor;
};

it('preserves ordered document and element metadata, namespaces and CDATA', () => {
  const source = '<?before one?><!--before--><doc xmlns:q="urn:q">a<!--inside--><?note data?><b><![CDATA[x<y]]></b>z</doc><!--after--><?after two?>';
  const doc = model(source);
  expect(xml(doc)).toBe(source);
  const root = doc.root;
  expect(root.childNodes.map((child) => child.index)).toEqual([0, 1, 2, 3, 4]);
  expect(countDocumentWords(root).words).toBe(2);
  const ids = doc.getXML(true);
  expect(ids.documentElement.getAttributeNS('https://www.front-crafter.nl/jigsaw', 'node-id')).toBe(root.uuid);
  expect(ids.documentElement.getAttributeNS('http://www.w3.org/2000/xmlns/', 'q')).toBe('urn:q');
});

it('preserves edited CDATA and surrounding metadata across undo and redo', () => {
  const source = '<?before x?><doc><![CDATA[alpha]]></doc><!--after-->';
  const doc = model(source, stringXsd);
  const editor = editorFor(doc);
  expect(xml(doc)).toBe(source);
  expect(editor.replaceAllText('alpha', 'a]]>b')).toBe(1);
  const saved = xml(doc);
  expect(saved).toContain('<![CDATA[a]]]]><![CDATA[>b]]>');
  const reparsed = parseXMLDocument(saved);
  expect(reparsed.documentElement.textContent).toBe('a]]>b');
  expect(Array.from(reparsed.documentElement.childNodes).every((node) => node.nodeType === Node.CDATA_SECTION_NODE)).toBe(true);
  editor.undo();
  expect(xml(doc)).toBe(source);
  editor.redo();
  expect(xml(doc)).toBe(saved);
});

it('clones nested comments, instructions and CDATA in history snapshots', () => {
  const source = '<doc><!--one--><?note data?><b><![CDATA[inside]]></b><!--two--></doc>';
  const doc = model(source);
  const editor = editorFor(doc);
  expect(editor.replaceAllText('inside', 'changed')).toBe(1);
  const changed = '<doc><!--one--><?note data?><b><![CDATA[changed]]></b><!--two--></doc>';
  expect(xml(doc)).toBe(changed);
  editor.undo();
  expect(xml(doc)).toBe(source);
  editor.redo();
  expect(xml(doc)).toBe(changed);
});

it('supports DOM editing of a single CDATA section, including empty content', () => {
  const doc = model('<doc><![CDATA[old]]></doc>', stringXsd);
  const editor = editorFor(doc);
  const el = document.createElement('span');
  el.setAttribute('data-editor-node-id', doc.root.uuid);
  el.textContent = 'new]]>value';
  editor.handleInput({ currentTarget: el, stopPropagation() {} } as unknown as Event);
  expect(parseXMLDocument(xml(doc)).documentElement.textContent).toBe('new]]>value');
  expect(doc.root.firstChild).toMatchObject({ cdata: true, value: 'new]]>value' });
  el.textContent = '';
  editor.handleInput({ currentTarget: el, stopPropagation() {} } as unknown as Event);
  expect(xml(doc)).toBe('<doc><![CDATA[]]></doc>');
  editor.undo();
  expect(doc.root.firstChild).toMatchObject({ cdata: true, value: 'new]]>value' });
  editor.redo();
  expect(xml(doc)).toBe('<doc><![CDATA[]]></doc>');
});

it('refuses ambiguous DOM edits and removal that would discard metadata', () => {
  const doc = model('<doc>a<!--keep--><?note value?><b><![CDATA[inside]]></b>z</doc>');
  const editor = editorFor(doc);
  const root = doc.root;
  const el = document.createElement('div');
  el.setAttribute('data-editor-node-id', root.uuid);
  el.textContent = 'changed';
  editor.handleInput({ currentTarget: el, stopPropagation() {} } as unknown as Event);
  expect(xml(doc)).toBe('<doc>a<!--keep--><?note value?><b><![CDATA[inside]]></b>z</doc>');
  expect(editor.canRemoveNode(root.firstElementChild)).toBe(false);
  expect(editor.removeNode(root.firstElementChild)).toBe(false);

  const adjacent = model('<doc>a<![CDATA[b]]>c</doc>', stringXsd);
  const adjacentEditor = editorFor(adjacent);
  const input = document.createElement('div');
  input.setAttribute('data-editor-node-id', adjacent.root.uuid);
  input.textContent = 'changed';
  adjacentEditor.handleInput({ currentTarget: input, stopPropagation() {} } as unknown as Event);
  expect(xml(adjacent)).toBe('<doc>a<![CDATA[b]]>c</doc>');
  expect(adjacent.root.childNodes[1]).toBeInstanceOf(ComplexText);

  const nested = model('<doc><b><![CDATA[inside]]></b></doc>');
  const nestedEditor = editorFor(nested);
  const parent = document.createElement('div');
  parent.setAttribute('data-editor-node-id', nested.root.uuid);
  nestedEditor.handleInput({ currentTarget: parent, stopPropagation() {} } as unknown as Event);
  expect(xml(nested)).toBe('<doc><b><![CDATA[inside]]></b></doc>');
});

it('disables ambiguous render mappings and rejects duplicate editor-id instructions', () => {
  const doc = model('<doc>a<!--keep-->b</doc>', stringXsd);
  const handlers: DOMRendererHandlers = {
    keydown: jest.fn(), input: jest.fn(), paste: jest.fn(), beforeInput: jest.fn(),
    compositionStart: jest.fn(), compositionEnd: jest.fn(),
    editAttribute: jest.fn(), attributeLabel: () => '',
  };
  const render = (source: string) => new DOMRenderer(doc).render(parseXMLDocument(source).documentElement, handlers);
  expect(render(`<div><?editor-id ${doc.root.uuid}?>ab</div>`).getAttribute('contenteditable')).toBe('false');
  expect(render(`<div><?editor-id ${doc.root.uuid}?><?editor-id ${doc.root.uuid}?>ab</div>`)
    .hasAttribute('data-editor-node-id')).toBe(false);
});

it('explicitly rejects document types and reserved editor identifiers', () => {
  expect(() => model('<!DOCTYPE doc [<!ENTITY x "value">]><doc>&x;</doc>', stringXsd)).toThrow('document types');
  expect(() => model('<doc xmlns:e="https://www.front-crafter.nl/jigsaw" e:node-id="fake"/>', stringXsd))
    .toThrow('reserved editor node-id');
});

it('rejects DTDs before parsing while allowing declaration-like text in comments, instructions and CDATA', () => {
  const parse = jest.spyOn(DOMParser.prototype, 'parseFromString');
  try {
    expect(() => parseXMLDocument('<!DOCTYPE doc SYSTEM "https://example.invalid/external"><doc/>'))
      .toThrow('document types');
    expect(parse).not.toHaveBeenCalled();
    const source = '<!--<!DOCTYPE harmless>--><?note <!DOCTYPE harmless>?><doc><![CDATA[<!DOCTYPE harmless>]]></doc>';
    expect(xml(model(source, stringXsd))).toBe(source);
  } finally { parse.mockRestore(); }
});
