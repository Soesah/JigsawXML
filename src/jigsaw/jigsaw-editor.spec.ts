/// <reference types="node" />
import { ComplexDocument } from './document/complex-document';
import { ComplexNode } from './document/elements/complex-node';
import { ComplexText } from './document/elements/complex-text';
import { JigsawEditor } from './jigsaw-editor';
import { HTTPService } from './services/http.service';
import { parseXMLDocument } from './util/dom.util';
import { schemaDocument1 } from './schema/parser/schema-parser.unit';
import { readFileSync } from 'fs';
import { join } from 'path';
import { createInsertableNode, insertionIndex } from './document/insertable-nodes';
import { SchemaAttributeUse, SchemaType } from './schema/definition/schema-definition';
import { NodeConfiguration } from './node-config/node-configuration';
import * as xslt from './util/xslt';

const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="doc"><xs:complexType><xs:sequence>
    <xs:element ref="p" minOccurs="1" maxOccurs="2"/>
  </xs:sequence></xs:complexType></xs:element>
  <xs:element name="p" type="text"/>
  <xs:element name="inline" abstract="true"/>
  <xs:element name="b" type="text" substitutionGroup="inline"/>
  <xs:complexType name="text" mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded">
    <xs:element ref="inline"/>
  </xs:choice></xs:complexType>
  <xs:element name="plain" type="xs:string"/>
</xs:schema>`;

const model = (xml: string) => new ComplexDocument(parseXMLDocument(xml), parseXMLDocument(xsd));

describe('Jigsaw editor regressions', () => {
  it('reuses insertion structure checks only until direct children change', () => {
    const doc = model('<doc><p>one</p></doc>');
    const root = doc.root;
    const first = root.firstElementChild;
    const candidate = new ComplexNode('p', root, first.schema, 1);
    const check = jest.spyOn(root, 'acceptsChildStructure');
    expect(insertionIndex(root, candidate)).toBe(1);
    const calls = check.mock.calls.length;
    (first.firstChild as ComplexText).value = 'changed';
    expect(insertionIndex(root, candidate)).toBe(1);
    expect(check).toHaveBeenCalledTimes(calls);
    root.setChildNodes([...root.childNodes, candidate]);
    expect(insertionIndex(root, candidate)).toBeNull();
    root.setChildNodes([first]);
    expect(insertionIndex(root, candidate)).toBe(1);
    expect(check.mock.calls.length).toBeGreaterThan(calls);
  });

  it('rechecks document and candidate IDs even when insertion structure is cached', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element name="item" minOccurs="0" maxOccurs="unbounded"><xs:complexType>
          <xs:attribute name="id" type="xs:ID"/>
        </xs:complexType></xs:element>
      </xs:sequence></xs:complexType></xs:element>
    </xs:schema>`;
    const doc = new ComplexDocument(parseXMLDocument('<doc><item id="first"/></doc>'), parseXMLDocument(schema));
    const item = doc.root.firstElementChild;
    const candidate = doc.parseComplexNode(parseXMLDocument('<item id="second"/>').documentElement, doc.root, 1);
    const check = jest.spyOn(doc.root, 'acceptsChildStructure');
    expect(insertionIndex(doc.root, candidate)).toBe(1);
    const calls = check.mock.calls.length;
    item.attributes[0].value = 'second';
    expect(insertionIndex(doc.root, candidate)).toBeNull();
    item.attributes[0].value = 'first';
    candidate.attributes[0].value = 'first';
    expect(insertionIndex(doc.root, candidate)).toBeNull();
    candidate.attributes[0].value = 'third';
    expect(insertionIndex(doc.root, candidate)).toBe(1);
    expect(check).toHaveBeenCalledTimes(calls);
  });

  it('invalidates cached insertion positions when the same children are reordered', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element name="a" type="xs:string" maxOccurs="2"/>
        <xs:element name="b" type="xs:string"/>
      </xs:sequence></xs:complexType></xs:element>
    </xs:schema>`;
    const doc = new ComplexDocument(parseXMLDocument('<doc><a/><b/></doc>'), parseXMLDocument(schema));
    const [a, b] = doc.root.elementChildNodes;
    const candidate = new ComplexNode('a', doc.root, a.schema, 0);
    expect(insertionIndex(doc.root, candidate)).toBe(1);
    doc.root.setChildNodes([b, a]);
    expect(insertionIndex(doc.root, candidate)).toBeNull();
    doc.root.setChildNodes([a, b]);
    expect(insertionIndex(doc.root, candidate)).toBe(1);
  });

  it('matches exhaustive insertion checks for repeated choices and preferred positions', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element name="start" type="xs:string"/>
        <xs:choice minOccurs="0" maxOccurs="2">
          <xs:element ref="a"/>
          <xs:sequence><xs:element ref="a"/><xs:element name="b" type="xs:string"/></xs:sequence>
        </xs:choice>
        <xs:element name="end" type="xs:string"/>
      </xs:sequence></xs:complexType></xs:element>
      <xs:element name="a" type="xs:string"/>
    </xs:schema>`;
    for (const xml of ['<doc><start/><end/></doc>', '<doc><start/><a/><end/></doc>',
      '<doc><start/><a/><b/><a/><b/><end/></doc>']) {
      const doc = new ComplexDocument(parseXMLDocument(xml), parseXMLDocument(schema));
      for (const definition of doc.schema.childElements(doc.root.schema)) {
        const candidate = new ComplexNode(definition.name, doc.root, definition, 0, definition.namespaceURI);
        for (const preferred of [undefined, 0, 2, doc.root.childNodes.length]) {
          const indexes = Array.from({ length: doc.root.childNodes.length + 1 }, (_, index) => index);
          if (preferred === undefined) indexes.reverse();
          else indexes.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred) || b - a);
          const expected = indexes.find(index => {
            const children = [...doc.root.childNodes];
            children.splice(index, 0, candidate);
            return doc.root.acceptsChildren(children);
          }) ?? null;
          expect(insertionIndex(doc.root, candidate, preferred)).toBe(expected);
        }
      }
    }
  });

  it.each([
    [0, '<doc><p/><p>ab<b>cd</b>ef</p></doc>'],
    [1, '<doc><p>ab<b>cd</b>ef</p><p/></doc>'],
    [2, '<doc><p>ab<b>cd</b>ef</p><p/></doc>'],
  ])('inserts near a nested caret at offset %i without splitting content', (offset, expected) => {
    const original = '<doc><p>ab<b>cd</b>ef</p></doc>';
    const doc = model(original);
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [], nodeConfig: new NodeConfiguration([]) });
    const bold = doc.root.firstElementChild.firstElementChild;
    jest.spyOn(editor, 'captureSelection').mockReturnValue({ id: bold.uuid, offset });
    expect(editor.insertChild(doc.root, 'p')).toBe(true);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe(expected);
    editor.undo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe(original);
    editor.redo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe(expected);
  });

  it('uses the closest schema-valid position and preserves non-element nodes', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element name="a" type="xs:string"/>
        <xs:element name="b" type="xs:string" minOccurs="0" maxOccurs="unbounded"/>
        <xs:element name="c" type="xs:string"/>
      </xs:sequence></xs:complexType></xs:element>
    </xs:schema>`;
    const original = '<doc><a>alpha</a><!--keep--><b>beta</b><c>gamma</c></doc>';
    const doc = new ComplexDocument(parseXMLDocument(original), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [], nodeConfig: new NodeConfiguration([]) });
    jest.spyOn(editor, 'captureSelection').mockReturnValue({ id: doc.root.firstElementChild.uuid, offset: 0 });
    expect(editor.insertChild(doc.root, 'b')).toBe(true);
    expect(new XMLSerializer().serializeToString(doc.getXML()))
      .toBe('<doc><a>alpha</a><b/><!--keep--><b>beta</b><c>gamma</c></doc>');
    editor.undo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe(original);
  });

  it.each([
    ['first', '<doc><a>alpha</a><b/><!--keep--><b>beta</b><c>gamma</c></doc>'],
    ['last', '<doc><a>alpha</a><!--keep--><b>beta</b><b/><c>gamma</c></doc>'],
  ] as const)('uses the nearest valid %s configured position without losing metadata', (position, expected) => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element name="a" type="xs:string"/>
        <xs:element name="b" type="xs:string" minOccurs="0" maxOccurs="unbounded"/>
        <xs:element name="c" type="xs:string"/>
      </xs:sequence></xs:complexType></xs:element></xs:schema>`;
    const original = '<doc><a>alpha</a><!--keep--><b>beta</b><c>gamma</c></doc>';
    const doc = new ComplexDocument(parseXMLDocument(original), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    const nodeConfig = new NodeConfiguration({ nodes: [], insertPositions: [
      { parent: { name: 'doc' }, child: { name: 'b' }, position },
    ] });
    nodeConfig.validateSchema(doc.schema);
    Object.assign(editor, { document: doc, subscribers: [], nodeConfig });
    jest.spyOn(editor, 'captureSelection').mockReturnValue({ id: doc.root.firstElementChild.uuid, offset: 0 });
    expect(editor.insertChild(doc.root, 'b')).toBe(true);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe(expected);
    editor.undo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe(original);
    editor.redo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe(expected);
  });

  it('uses the parent declaration for same-named insertion templates and history', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element name="a"><xs:complexType><xs:sequence>
          <xs:element name="item" type="xs:string" minOccurs="0" maxOccurs="2"/>
        </xs:sequence></xs:complexType></xs:element>
        <xs:element name="b"><xs:complexType><xs:sequence>
          <xs:element name="item"><xs:complexType><xs:sequence>
            <xs:element name="child" type="xs:string"/>
          </xs:sequence></xs:complexType></xs:element>
        </xs:sequence></xs:complexType></xs:element>
      </xs:sequence></xs:complexType></xs:element></xs:schema>`;
    const original = '<doc><a><item>old</item></a><b><item><child>value</child></item></b></doc>';
    const doc = new ComplexDocument(parseXMLDocument(original), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [], nodeConfig: new NodeConfiguration([
      { node: 'item', name: 'Item', insertTemplate: '<item>new</item>' },
    ]) });
    const [a, b] = doc.root.elementChildNodes;
    expect(a.firstElementChild.schema).not.toBe(b.firstElementChild.schema);
    expect(a.acceptsChildren([b.firstElementChild])).toBe(false);
    expect(editor.insertChild(a, 'item')).toBe(true);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toContain('<a><item>old</item><item>new</item></a>');
    editor.undo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe(original);
    editor.redo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toContain('<a><item>old</item><item>new</item></a>');
  });

  it('inserts a configured template with required defaults as one undoable edit and focuses its first field', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="list"><xs:complexType><xs:sequence><xs:element ref="item" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="item"><xs:complexType><xs:sequence><xs:element ref="name"/><xs:element ref="amount" minOccurs="0"/></xs:sequence>
        <xs:attribute name="code" type="xs:integer" use="required"/></xs:complexType></xs:element>
      <xs:element name="name" type="xs:string"/><xs:element name="amount" type="xs:string"/>
    </xs:schema>`;
    const xml = '<list><item code="1"><name>old</name></item></list>';
    const doc = new ComplexDocument(parseXMLDocument(xml), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [], nodeConfig: new NodeConfiguration([
      { node: 'item', name: 'Item', insertTemplate: ['<item code="2">', '<amount>3</amount></item>'] },
    ]) });
    const changed = jest.fn();
    editor.on('changedDocument', changed);
    expect(editor.getInsertableNames(doc.root)).toContain('item');
    expect(editor.insertChild(doc.root, 'item')).toBe(true);
    const inserted = doc.root.elementChildNodes[1];
    expect(inserted.elementChildNodes.map(child => child.name)).toEqual(['name', 'amount']);
    expect(changed).toHaveBeenLastCalledWith({ name: 'changedDocument', data: { id: inserted.firstElementChild.uuid, offset: 0 } });
    const serialized = new XMLSerializer().serializeToString(doc.getXML());
    expect(serialized).toContain('<item code="2"><name/><amount>3</amount></item>');
    editor.undo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe(xml);
    editor.redo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe(serialized);
  });

  it('warns about an invalid template and falls back to normal insertion', () => {
    const doc = model('<doc><p>hello</p></doc>');
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [], nodeConfig: new NodeConfiguration([
      { node: 'p', name: 'Paragraph', insertTemplate: '<wrong/>' },
    ]) });
    const warning = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(editor.insertChild(doc.root, 'p')).toBe(true);
      expect(warning).toHaveBeenCalledTimes(1);
      expect(warning).toHaveBeenCalledWith(expect.stringContaining('Normal insertion will be used'));
      expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>hello</p><p/></doc>');
    } finally { warning.mockRestore(); }
  });

  it('uses templates for required descendants created during a schema-aware insertion', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="root"><xs:complexType><xs:sequence><xs:element ref="list" minOccurs="0"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="list"><xs:complexType><xs:sequence><xs:element ref="item"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="item"><xs:complexType><xs:sequence><xs:element ref="name"/></xs:sequence>
        <xs:attribute name="code" type="xs:integer" use="required"/></xs:complexType></xs:element>
      <xs:element name="name" type="xs:string"/>
    </xs:schema>`;
    const doc = new ComplexDocument(parseXMLDocument('<root/>'), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [], nodeConfig: new NodeConfiguration([
      { node: 'item', name: 'Item', insertTemplate: '<item code="7"><name/></item>' },
    ]) });
    const changed = jest.fn();
    editor.on('changedDocument', changed);
    expect(editor.insertChild(doc.root, 'list')).toBe(true);
    const name = doc.root.firstElementChild.firstElementChild.firstElementChild;
    expect(changed).toHaveBeenLastCalledWith({ name: 'changedDocument', data: { id: name.uuid, offset: 0 } });
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<root><list><item code="7"><name/></item></list></root>');
  });

  it('inserts a namespaced template using its expanded name', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="urn:test" targetNamespace="urn:test" elementFormDefault="qualified">
      <xs:element name="list"><xs:complexType><xs:sequence><xs:element ref="t:item" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="item"><xs:complexType><xs:sequence><xs:element ref="t:name"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="name" type="xs:string"/>
    </xs:schema>`;
    const doc = new ComplexDocument(parseXMLDocument('<t:list xmlns:t="urn:test"><t:item><t:name>old</t:name></t:item></t:list>'),
      parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [], nodeConfig: new NodeConfiguration([
      { node: 'item', namespaceURI: 'urn:test', name: 'Item', insertTemplate: '<x:item xmlns:x="urn:test"><x:name>new</x:name></x:item>' },
    ]) });
    expect(editor.insertChild(doc.root, 'item')).toBe(true);
    const inserted = doc.getXML().documentElement.lastElementChild!;
    expect([inserted.localName, inserted.namespaceURI, inserted.firstElementChild?.localName,
      inserted.firstElementChild?.namespaceURI, inserted.textContent]).toEqual(['item', 'urn:test', 'name', 'urn:test', 'new']);
  });

  it('leaves composition keys and shifted browser formatting shortcuts untouched', () => {
    const doc = model('<doc><p>hello</p></doc>');
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, {
      document: doc, subscribers: [],
      nodeConfig: new NodeConfiguration({ nodes: [{ node: 'b', name: 'B', roles: ['bold'] }] }),
    });
    const inline = jest.spyOn(editor, 'applyInline').mockReturnValue(true);
    const element = document.createElement('p');
    element.dataset.editorNodeId = doc.root.firstElementChild.uuid;
    element.addEventListener('keydown', (event) => editor.handleDomEvent(event));
    for (const init of [
      { key: 'Enter', isComposing: true }, { key: 'Enter', keyCode: 229 },
      { key: 'B', ctrlKey: true, shiftKey: true },
    ]) {
      const event = new KeyboardEvent('keydown', { ...init, cancelable: true });
      element.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(inline).not.toHaveBeenCalled();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>hello</p></doc>');
  });

  it('initializes recipe notes with author ids and inherited inline content', () => {
    const schema = readFileSync(join(process.cwd(), 'demo/recipe/recipe.xsd'), 'utf8');
    const xml = '<recipe id="21" slug="brownies" servings="4" preparation_time="40" category_id="9"><title>Brownies</title><notes><note><paragraph>Note</paragraph><author id="1">Carl <strong>Jr.</strong></author></note></notes></recipe>';
    const doc = new ComplexDocument(parseXMLDocument(xml), parseXMLDocument(schema));
    const author = doc.root.elementChildNodes[1].firstElementChild.elementChildNodes[1];
    expect(author.attributes[0].value).toBe('1');
    expect(author.mixed).toBe(true);
    expect(author.acceptsChildren(author.childNodes)).toBe(true);
    expect(author.acceptsChildren([doc.root.firstElementChild])).toBe(false);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe(xml);
    const invalid = xml.replace('id="1">Carl', 'unknown="1">Carl');
    expect(() => new ComplexDocument(parseXMLDocument(invalid), parseXMLDocument(schema)))
      .toThrow("Attribute 'unknown' not declared on element 'author'");
  });

  describe('Jigsaw model text search and replacement', () => {
    const editorFor = (doc: ComplexDocument) => {
      const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
      Object.assign(editor, { document: doc, subscribers: [] });
      return editor;
    };
    const xmlOf = (editor: JigsawEditor) => new XMLSerializer().serializeToString(editor.document.getXML());

    it('excludes numeric values even inside mixed content while editing mixed and string text', () => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:element name="doc"><xs:complexType mixed="true"><xs:sequence>
          <xs:element ref="number"/><xs:element ref="plain"/>
        </xs:sequence></xs:complexType></xs:element>
        <xs:element name="number" type="xs:integer"/>
        <xs:element name="plain" type="xs:string"/>
      </xs:schema>`;
      const input = '<doc>12<number>1213</number><plain>12</plain>12</doc>';
      const editor = editorFor(new ComplexDocument(parseXMLDocument(input), parseXMLDocument(schema)));
      const root = editor.document.root;
      const [number, plain] = root.elementChildNodes;
      expect(number.schema.type).toBe(SchemaType.Number);
      expect(editor.findText('13')).toEqual([]);
      expect(editor.replaceAllText('13', 'invalid')).toBe(0);
      expect(editor.canUndo).toBe(false);
      expect(editor.findText('12').map((match) => match.nodeId)).toEqual([root.uuid, plain.uuid, root.uuid]);
      expect(editor.replaceAllText('12', 'text')).toBe(3);
      expect(xmlOf(editor)).toBe('<doc>text<number>1213</number><plain>text</plain>text</doc>');
      editor.undo();
      expect(xmlOf(editor)).toBe(input);
      expect(editor.canUndo).toBe(false);
      const currentPlain = editor.document.root.elementChildNodes[1];
      const match = editor.findText('12').find((candidate) => candidate.nodeId === currentPlain.uuid)!;
      currentPlain.schema = number.schema;
      expect(editor.replaceText(match, 'invalid')).toBe(false);
      expect(xmlOf(editor)).toBe(input);
      expect(editor.canUndo).toBe(false);
      expect(editor.canRedo).toBe(true);
    });

    it('finds ordered non-overlapping literal matches without joining inline or adjacent text nodes', () => {
      const editor = editorFor(model('<doc xml:lang="needle"><p>needle <b>needle</b>needle</p><p>a<![CDATA[b]]>c aaaa .* $&amp;</p></doc>'));
      const p = editor.document.root.firstElementChild;
      const matches = editor.findText('needle');
      expect(matches).toEqual([
        { nodeId: p.uuid, textIndex: 0, start: 0, end: 6, text: 'needle' },
        { nodeId: p.firstElementChild.uuid, textIndex: 0, start: 0, end: 6, text: 'needle' },
        { nodeId: p.uuid, textIndex: 2, start: 0, end: 6, text: 'needle' },
      ]);
      expect(editor.findText('needle needle')).toEqual([]);
      expect(editor.findText('needleneedle')).toEqual([]);
      expect(editor.findText('abc')).toEqual([]);
      expect(editor.findText('aa')).toHaveLength(2);
      expect(editor.findText('.*')).toHaveLength(1);
      expect(editor.findText('$&')).toHaveLength(1);
      expect(editor.canUndo).toBe(false);
    });

    it('replaces one match literally without changing inline nodes, namespaces or attributes', () => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="urn:test" targetNamespace="urn:test">
        <xs:element name="doc"><xs:complexType mixed="true"><xs:sequence>
          <xs:element ref="t:b"/>
        </xs:sequence></xs:complexType></xs:element>
        <xs:element name="b" type="xs:string"/>
      </xs:schema>`;
      const input = '<a:doc xmlns:a="urn:test" xmlns:b="urn:test" xml:lang="needle">needle<b:b>needle</b:b>needle</a:doc>';
      const editor = editorFor(new ComplexDocument(parseXMLDocument(input), parseXMLDocument(schema)));
      const root = editor.document.root;
      const inline = root.firstElementChild;
      const children = [...root.childNodes];
      const changed = jest.fn();
      const history = jest.fn();
      editor.on('changedDocument', changed);
      editor.on('changedHistory', history);
      const match = editor.findText('needle')[1];
      expect(editor.replaceText(match, '$&<new>&')).toBe(true);
      expect(xmlOf(editor)).toBe(input.replace('>needle</b:b>', () => '>$&amp;&lt;new&gt;&amp;</b:b>'));
      expect(root.childNodes).toEqual(children);
      expect(root.firstElementChild).toBe(inline);
      expect(root.acceptsChildren(root.childNodes)).toBe(true);
      expect(changed).toHaveBeenCalledWith({
        name: 'changedDocument', data: { id: inline.uuid, offset: '$&<new>&'.length },
      });
      expect(history).toHaveBeenCalledTimes(1);
      editor.undo();
      expect(xmlOf(editor)).toBe(input);
      expect(editor.canUndo).toBe(false);
      editor.redo();
      expect(editor.document.getXML().documentElement.firstElementChild?.namespaceURI).toBe('urn:test');
      expect(editor.document.getXML().documentElement.firstElementChild?.textContent).toBe('$&<new>&');
    });

    it('replaces all occurrences backwards within each text node in one undo action', () => {
      const input = '<doc><p>one one<b>one</b> one</p><p>one</p></doc>';
      const editor = editorFor(model(input));
      const changed = jest.fn();
      const history = jest.fn();
      editor.on('changedDocument', changed);
      editor.on('changedHistory', history);
      expect(editor.replaceAllText('one', 'longer one')).toBe(5);
      const replaced = '<doc><p>longer one longer one<b>longer one</b> longer one</p><p>longer one</p></doc>';
      expect(xmlOf(editor)).toBe(replaced);
      expect(changed).toHaveBeenCalledTimes(1);
      expect(history).toHaveBeenCalledTimes(1);
      editor.undo();
      expect(xmlOf(editor)).toBe(input);
      expect(editor.canUndo).toBe(false);
      editor.redo();
      expect(xmlOf(editor)).toBe(replaced);
      expect(editor.replaceAllText('longer one', '')).toBe(5);
      expect(xmlOf(editor)).toBe('<doc><p> <b></b> </p><p></p></doc>');
      expect(editor.document.root.firstElementChild.childNodes).toHaveLength(3);
      expect(editor.canRedo).toBe(false);
      editor.undo();
      expect(xmlOf(editor)).toBe(replaced);
    });

    it('supports optional Unicode case-insensitive literals with original UTF-16 offsets', () => {
      const editor = editorFor(model('<doc><p>İx X 😀 x</p></doc>'));
      expect(editor.findText('x').map((match) => match.start)).toEqual([1, 8]);
      expect(editor.findText('x', { caseSensitive: false }).map((match) =>
        [match.start, match.end, match.text])).toEqual([[1, 2, 'x'], [3, 4, 'X'], [8, 9, 'x']]);
      expect(editor.findText('😀')[0]).toMatchObject({ start: 5, end: 7 });
      expect(editor.replaceAllText('x', 'X', { caseSensitive: false })).toBe(2);
      expect(xmlOf(editor)).toBe('<doc><p>İX X 😀 X</p></doc>');
    });

    it('leaves history, redo and events untouched for empty queries, misses and identical replacements', () => {
      const editor = editorFor(model('<doc><p>one</p></doc>'));
      editor.replaceAllText('one', 'two');
      editor.undo();
      const changed = jest.fn();
      const history = jest.fn();
      editor.on('changedDocument', changed);
      editor.on('changedHistory', history);
      expect(editor.findText('')).toEqual([]);
      expect(editor.replaceAllText('', 'bad')).toBe(0);
      expect(editor.replaceAllText('absent', 'bad')).toBe(0);
      expect(editor.replaceAllText('one', 'one')).toBe(0);
      expect(editor.replaceText(editor.findText('one')[0], 'one')).toBe(false);
      expect(xmlOf(editor)).toBe('<doc><p>one</p></doc>');
      expect(editor.canUndo).toBe(false);
      expect(editor.canRedo).toBe(true);
      expect(changed).not.toHaveBeenCalled();
      expect(history).not.toHaveBeenCalled();
    });

    it('rejects stale text offsets and matches from another editor or an undone root', () => {
      const editor = editorFor(model('<doc><p>one one</p></doc>'));
      const matches = editor.findText('one');
      expect(editor.replaceText({ ...matches[0] }, 'bad')).toBe(false);
      const other = editorFor(editor.document);
      expect(other.replaceText(matches[0], 'bad')).toBe(false);
      expect(editor.replaceText(matches[0], 'ONE')).toBe(true);
      expect(editor.replaceText(matches[1], 'bad')).toBe(false);
      expect(xmlOf(editor)).toBe('<doc><p>ONE one</p></doc>');
      const beforeUndo = editor.findText('one')[0];
      editor.undo();
      expect(editor.replaceText(matches[0], 'bad')).toBe(false);
      expect(editor.replaceText(beforeUndo, 'bad')).toBe(false);
      expect(editor.canUndo).toBe(false);
      expect(editor.canRedo).toBe(true);
      expect(editor.replaceText(editor.findText('one')[1], 'new')).toBe(true);
      expect(xmlOf(editor)).toBe('<doc><p>one new</p></doc>');
      expect(editor.canRedo).toBe(false);
    });

    it('revalidates text-node identity, index, membership and document identity', () => {
      const editor = editorFor(model('<doc><p>one<b>two</b>one</p></doc>'));
      const p = editor.document.root.firstElementChild;
      const original = p.childNodes[0];
      const match = editor.findText('one')[0];
      p.setChildNodes([new ComplexText('one', p, 0), ...p.childNodes.slice(1)]);
      expect(editor.replaceText(match, 'bad')).toBe(false);
      p.setChildNodes([original, ...p.childNodes.slice(1)]);
      const shifted = editor.findText('one')[1];
      p.setChildNodes([p.childNodes[1], p.childNodes[0], p.childNodes[2]]);
      expect(editor.replaceText(match, 'bad')).toBe(false);
      p.setChildNodes(p.childNodes.slice(0, 2));
      expect(editor.replaceText(shifted, 'bad')).toBe(false);
      const detached = editor.findText('two')[0];
      p.setChildNodes([]);
      expect(editor.replaceText(detached, 'bad')).toBe(false);
      const other = model('<doc><p>one</p></doc>');
      editor.document = other;
      expect(editor.replaceText(match, 'bad')).toBe(false);
      expect(editor.canUndo).toBe(false);
    });

    it.each(['\u0000', '\u000b', '\ud800', '\udfff', '\ufffe'])(
      'rejects replacement text that cannot be represented in XML: %p', (replacement) => {
        const editor = editorFor(model('<doc><p>one</p></doc>'));
        expect(editor.replaceText(editor.findText('one')[0], replacement)).toBe(false);
        expect(editor.replaceAllText('one', replacement)).toBe(0);
        expect(xmlOf(editor)).toBe('<doc><p>one</p></doc>');
        expect(editor.canUndo).toBe(false);
      },
    );

    it('does not interfere with an active composition', () => {
      const editor = editorFor(model('<doc><p>one</p></doc>'));
      editor.handleCompositionStart();
      expect(editor.replaceAllText('one', 'two')).toBe(0);
      expect(editor.canUndo).toBe(false);
      editor.handleCompositionEnd();
      expect(editor.replaceAllText('one', '😀\n\t')).toBe(1);
      expect(editor.document.getXML().documentElement.textContent).toBe('😀\n\t');
    });

    it.each([false, true])('accepts proxied current contexts but rejects stale proxies (proxied editor: %p)', (proxiedEditor) => {
      const rawEditor = editorFor(model('<doc><p>one</p></doc>'));
      const proxy = <T extends object>(value: T): T => new Proxy(value, {});
      const editor = proxiedEditor ? proxy(rawEditor) : rawEditor;
      const root = proxy(editor.document.root);
      expect(editor.getInsertableNames(root)).toContain('p');
      expect(editor.insertChild(root, 'p')).toBe(true);
      const child = proxy(editor.document.root.elementChildNodes[1]);
      expect(editor.removeNode(child)).toBe(true);
      expect(editor.getInsertableNames(child)).toEqual([]);
      expect(editor.insertChild(child, 'b')).toBe(false);
      expect(editor.removeNode(child)).toBe(false);
      editor.undo();
      const before = xmlOf(editor);
      const changed = jest.fn();
      const history = jest.fn();
      editor.on('changedDocument', changed);
      editor.on('changedHistory', history);
      expect(editor.getInsertableNames(root)).toEqual([]);
      expect(editor.insertChild(root, 'p')).toBe(false);
      expect(editor.removeNode(child)).toBe(false);
      expect(xmlOf(editor)).toBe(before);
      expect(editor.canRedo).toBe(true);
      expect(changed).not.toHaveBeenCalled();
      expect(history).not.toHaveBeenCalled();
      expect(editor.removeNode(proxy(editor.document.root.elementChildNodes[1]))).toBe(true);
      expect(editor.getInsertableNames(proxy(editor.document.root))).toContain('p');
      expect(editor.insertChild(proxy(editor.document.root), 'p')).toBe(true);
    });

    it('rejects stale structural contexts after undo and detached nodes without recording history', () => {
      const editor = editorFor(model('<doc><p>one</p><p>two</p></doc>'));
      const root = editor.document.root;
      const p = root.firstElementChild;
      const removed = root.elementChildNodes[1];
      expect(editor.removeNode(removed)).toBe(true);
      expect(editor.getInsertableNames(removed)).toEqual([]);
      expect(editor.insertChild(removed, 'b')).toBe(false);
      expect(editor.removeNode(removed)).toBe(false);
      editor.undo();
      expect(editor.document.root.uuid).toBe(root.uuid);
      expect(editor.document.root).not.toBe(root);
      const changed = jest.fn();
      const history = jest.fn();
      editor.on('changedDocument', changed);
      editor.on('changedHistory', history);
      expect(editor.getInsertableNames(root)).toEqual([]);
      expect(editor.getInsertableNames(p)).toEqual([]);
      expect(editor.insertChild(root, 'p')).toBe(false);
      expect(editor.insertChild(p, 'b')).toBe(false);
      expect(editor.removeNode(p)).toBe(false);
      expect(xmlOf(editor)).toBe('<doc><p>one</p><p>two</p></doc>');
      expect(editor.canUndo).toBe(false);
      expect(editor.canRedo).toBe(true);
      expect(changed).not.toHaveBeenCalled();
      expect(history).not.toHaveBeenCalled();
      expect(editor.removeNode(editor.document.root.elementChildNodes[1])).toBe(true);
      expect(editor.getInsertableNames(editor.document.root)).toContain('p');
      expect(editor.insertChild(editor.document.root, 'p')).toBe(true);
      expect(editor.canRedo).toBe(false);
    });
  });

  it('initializes a recipe note with an inherited author attribute', () => {
    const schema = readFileSync(join(process.cwd(), 'demo/recipe/recipe.xsd'), 'utf8');
    const recipes = parseXMLDocument(readFileSync(join(process.cwd(), 'demo/recipe/recipe.xml'), 'utf8'));
    const note = recipes.querySelector('note:has(author[id])');
    expect(note).not.toBeNull();
    const recipe = parseXMLDocument('<recipe id="21" slug="example" servings="4" preparation_time="40" category_id="9"><title>Example</title><notes/></recipe>');
    recipe.querySelector('notes')!.appendChild(recipe.importNode(note!, true));
    const doc = new ComplexDocument(recipe, parseXMLDocument(schema));
    const author = doc.root.elementChildNodes[1].firstElementChild.elementChildNodes
      .find((node) => node.name === 'author')!;
    expect(author.attributes.find((attribute) => attribute.name === 'id')?.value).toBe(note!.querySelector('author')!.getAttribute('id'));
    expect(author.mixed).toBe(true);
    expect(author.acceptsChildren(author.childNodes)).toBe(true);
    const sourceRecipe = note!.closest('recipe')!;
    sourceRecipe.setAttribute('creation_date', '2020-01-01');
    expect(() => new ComplexDocument(
      parseXMLDocument(new XMLSerializer().serializeToString(sourceRecipe)),
      parseXMLDocument(schema),
    )).toThrow("Attribute 'creation_date' not declared on element 'recipe'");
  });

  it('combines inherited and extended particles and attributes without weakening constraints', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="urn:test" targetNamespace="urn:test">
      <xs:attribute name="marker" type="xs:integer"/>
      <xs:element name="root" type="t:derived2"/>
      <xs:element name="one" type="xs:string"/>
      <xs:element name="two" type="xs:string"/>
      <xs:element name="three" type="xs:string"/>
      <xs:complexType name="base"><xs:sequence><xs:element ref="t:one" minOccurs="1" maxOccurs="2"/></xs:sequence>
        <xs:attribute name="required" type="xs:string" use="required"/>
        <xs:attribute ref="t:marker"/>
      </xs:complexType>
      <xs:complexType name="derived"><xs:complexContent><xs:extension base="t:base">
        <xs:choice><xs:element ref="t:two"/><xs:element ref="t:three"/></xs:choice>
        <xs:attribute name="extra" type="xs:string"/>
      </xs:extension></xs:complexContent></xs:complexType>
      <xs:complexType name="derived2"><xs:complexContent><xs:extension base="t:derived">
        <xs:sequence><xs:element ref="t:three"/></xs:sequence>
      </xs:extension></xs:complexContent></xs:complexType>
    </xs:schema>`;
    const xsd = parseXMLDocument(schema);
    const xml = '<t:root xmlns:t="urn:test" required="yes" t:marker="4" extra="ok"><t:one>A</t:one><t:two>B</t:two><t:three>C</t:three></t:root>';
    const doc = new ComplexDocument(parseXMLDocument(xml), xsd);
    const root = doc.root;
    expect(root.schema.attributes.map((attribute) => [attribute.name, attribute.namespaceURI, attribute.use, attribute.type]))
      .toEqual([
        ['required', null, SchemaAttributeUse.Required, SchemaType.String],
        ['marker', 'urn:test', SchemaAttributeUse.Optional, SchemaType.Number],
        ['extra', null, SchemaAttributeUse.Optional, SchemaType.String],
      ]);
    expect(root.acceptsChildren(root.childNodes)).toBe(true);
    expect(root.acceptsChildren(root.childNodes.slice(1))).toBe(false);
    expect(root.acceptsChildren([root.childNodes[1], root.childNodes[0], root.childNodes[2]])).toBe(false);
    expect(root.acceptsChildren([...root.childNodes, root.childNodes[2]])).toBe(false);
    expect(createInsertableNode(doc.schema, 'root', root, [], 'urn:test')).toBeNull();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe(xml);
    expect(() => new ComplexDocument(parseXMLDocument(xml.replace('extra="ok"', 'unknown="bad"')), xsd))
      .toThrow("Attribute 'unknown' not declared");
  });

  it('rejects unsupported and cyclic complex-content inheritance explicitly', () => {
    const make = (content: string) => `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="root" type="derived"/>
      <xs:complexType name="base"><xs:sequence/></xs:complexType>
      <xs:complexType name="derived"><xs:complexContent>${content}</xs:complexContent></xs:complexType>
    </xs:schema>`;
    const load = (schema: string) => new ComplexDocument(parseXMLDocument('<root/>'), parseXMLDocument(schema));
    expect(() => load(make('<xs:restriction base="base"/>'))).toThrow('restriction is not supported');
    expect(() => load(make('<xs:extension base="derived"/>'))).toThrow('Circular complex type extension');
    expect(() => load(make('<xs:extension base="base"><xs:attributeGroup ref="x"/></xs:extension>')))
      .toThrow("Attribute group 'x' not found");
    expect(() => load(make('<xs:extension base="base"><xs:sequence><xs:any/></xs:sequence></xs:extension>')))
      .toThrow('Unsupported schema wildcard');
    expect(() => load(make('<xs:extension base="base"><xs:attribute ref="missing"/></xs:extension>')))
      .toThrow("Schema attribute reference 'missing' not found");
    expect(() => load(make('<xs:extension base="base"><xs:attribute name="x" use="prohibited"/></xs:extension>')))
      .toThrow("Unsupported attribute use 'prohibited'");
  });
  it('round-trips mixed content and resolves substitution and named mixed types', () => {
    const doc = model('<doc><p>one<b>two</b>three</p></doc>');
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>one<b>two</b>three</p></doc>');
    const p = doc.root.firstElementChild;
    expect(p.childNodes.map((child) => child.index)).toEqual([0, 1, 2]);
    expect(doc.getComplexNode((p.childNodes[1] as ComplexNode).uuid).name).toBe('b');
    expect(doc.schema.isMixed('p')).toBe(true);
    expect(doc.schema.isMixed('b')).toBe(true);
    expect(doc.schema.isMixed('doc')).toBe(false);
    expect(doc.schema.isMixed('plain')).toBe(false);
  });

  it('refuses XML content that the model cannot preserve', () => {
    expect(() => model('<!DOCTYPE doc><doc><p>one</p></doc>')).toThrow('document types');
    expect(() => parseXMLDocument('<doc>')).toThrow('Invalid XML');
  });

  it('preserves xml:lang on editable XML', () => {
    const doc = model('<doc xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="schema.xsd" xml:lang="nl"><p>one</p></doc>');
    expect(doc.getXML().documentElement.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'lang')).toBe('nl');
    expect(doc.getXML().documentElement.getAttributeNS('http://www.w3.org/2001/XMLSchema-instance', 'noNamespaceSchemaLocation')).toBe('schema.xsd');
  });

  it('preserves expanded names and prefixes through text edits, undo and insertion', () => {
    const schema = `<x:schema xmlns:x="http://www.w3.org/2001/XMLSchema"
      xmlns:t="urn:article" xmlns:xml="http://www.w3.org/XML/1998/namespace"
      targetNamespace="urn:article" elementFormDefault="qualified" attributeFormDefault="qualified">
      <x:element name="doc"><x:complexType><x:sequence>
        <x:element ref="t:p" minOccurs="1" maxOccurs="2"/>
      </x:sequence><x:attribute name="version" type="x:string"/><x:attribute ref="xml:lang"/></x:complexType></x:element>
      <x:element name="p" type="t:text"/>
      <x:complexType name="text" mixed="true"><x:choice minOccurs="0" maxOccurs="unbounded">
        <x:element ref="t:b"/>
      </x:choice></x:complexType>
      <x:element name="b" type="t:text"/>
    </x:schema>`;
    const input = '<a:doc xmlns:a="urn:article" xmlns:alt="urn:article" xmlns:editor="urn:other" xmlns:editor1="urn:third" a:version="1" xml:lang="nl"><alt:p>one<a:b>two</a:b></alt:p></a:doc>';
    const doc = new ComplexDocument(parseXMLDocument(input), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    const p = doc.root.firstElementChild;
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', p.uuid);
    el.innerHTML = `ONE<b data-editor-node-id="${p.firstElementChild.uuid}">two</b>`;
    editor.handleInput({ currentTarget: el, stopPropagation() {} } as unknown as Event);
    const check = () => {
      const xml = doc.getXML();
      const root = xml.documentElement;
      expect(root.namespaceURI).toBe('urn:article');
      expect(root.nodeName).toBe('a:doc');
      expect(root.getAttributeNS('urn:article', 'version')).toBe('1');
      expect(root.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'lang')).toBe('nl');
      expect(root.getAttributeNS('http://www.w3.org/2000/xmlns/', 'editor')).toBe('urn:other');
      expect(root.firstElementChild?.nodeName).toBe('alt:p');
      expect(root.firstElementChild?.firstElementChild?.nodeName).toBe('a:b');
      expect(root.firstElementChild?.namespaceURI).toBe('urn:article');
      const serialized = new XMLSerializer().serializeToString(xml);
      expect(parseXMLDocument(serialized).documentElement.firstElementChild?.namespaceURI).toBe('urn:article');
    };
    check();
    expect(doc.root.firstElementChild.childNodes[0]).toHaveProperty('value', 'ONE');
    editor.undo();
    check();
    expect(doc.root.firstElementChild.childNodes[0]).toHaveProperty('value', 'one');
    editor.redo();
    check();
    expect(editor.insertChild(doc.root, 'p')).toBe(true);
    expect(doc.root.elementChildNodes[1].namespaceURI).toBe('urn:article');
    expect(doc.root.acceptsChildren(doc.root.childNodes)).toBe(true);
    const enriched = doc.getXML(true);
    expect(enriched.documentElement.getAttributeNodeNS('https://www.front-crafter.nl/jigsaw', 'node-id')?.prefix).toBe('editor2');
    const withIds = parseXMLDocument(new XMLSerializer().serializeToString(enriched));
    expect(withIds.documentElement.getAttributeNS('http://www.w3.org/2000/xmlns/', 'editor')).toBe('urn:other');
    expect(withIds.documentElement.getAttributeNS('http://www.w3.org/2000/xmlns/', 'editor1')).toBe('urn:third');
    expect(withIds.documentElement.getAttributeNS('https://www.front-crafter.nl/jigsaw', 'node-id')).toBe(doc.root.uuid);
  });

  it('enforces schema namespace identity for local elements and attributes', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"
      targetNamespace="urn:doc" elementFormDefault="unqualified">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element name="item" type="xs:string"/>
      </xs:sequence><xs:attribute name="id" type="xs:string"/></xs:complexType></xs:element>
    </xs:schema>`;
    const xsd = parseXMLDocument(schema);
    const doc = new ComplexDocument(parseXMLDocument('<doc xmlns="urn:doc" id="a"><item xmlns="">text</item></doc>'), xsd);
    expect(doc.root.firstElementChild.namespaceURI).toBeNull();
    expect(doc.root.acceptsChildren(doc.root.childNodes)).toBe(true);
    expect(() => new ComplexDocument(parseXMLDocument('<doc xmlns="urn:doc"><item>text</item></doc>'), xsd))
      .toThrow("Unknown child 'item'");
    expect(() => new ComplexDocument(parseXMLDocument('<doc xmlns="urn:doc" xmlns:p="urn:other" p:id="a"><item xmlns="">text</item></doc>'), xsd))
      .toThrow("Attribute 'id' not declared");
  });

  it('rejects references to namespaces that were not imported', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:ext="urn:external">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element ref="ext:item"/>
      </xs:sequence></xs:complexType></xs:element>
    </xs:schema>`;
    expect(() => new ComplexDocument(parseXMLDocument('<doc/>'), parseXMLDocument(schema)))
      .toThrow('namespace that was not imported');
  });

  it('retains locally declared prefixes and namespace URIs when splitting a block', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"
      xmlns:t="urn:test" targetNamespace="urn:test">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element ref="t:p" minOccurs="1" maxOccurs="2"/>
      </xs:sequence></xs:complexType></xs:element>
      <xs:element name="p"><xs:complexType mixed="true"/></xs:element>
    </xs:schema>`;
    const doc = new ComplexDocument(
      parseXMLDocument('<d:doc xmlns:d="urn:test"><p:p xmlns:p="urn:test">hello</p:p></d:doc>'),
      parseXMLDocument(schema),
    );
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    const block = doc.root.firstElementChild;
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', block.uuid);
    el.textContent = 'hello';
    document.body.appendChild(el);
    const range = document.createRange();
    range.setStart(el.firstChild!, 2);
    range.collapse(true);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    el.addEventListener('keydown', editor.handleDomEvent.bind(editor), { once: true });
    el.dispatchEvent(event);
    const xml = doc.getXML();
    expect(Array.from(xml.documentElement.children).map((child) =>
      [child.nodeName, child.namespaceURI, child.lookupNamespaceURI('p'), child.textContent]))
      .toEqual([['p:p', 'urn:test', 'urn:test', 'he'], ['p:p', 'urn:test', 'urn:test', 'llo']]);
    editor.undo();
    expect(doc.root.firstElementChild.name).toBe('p:p');
    expect(doc.root.firstElementChild.namespaceURI).toBe('urn:test');
    el.remove();
  });

  it('pastes plain text into a mapped editable element', () => {
    const doc = model('<doc><p>hello</p></doc>');
    const p = doc.root.firstElementChild;
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', p.uuid);
    el.textContent = 'hello';
    document.body.appendChild(el);
    const range = document.createRange();
    range.setStart(el.firstChild!, 1);
    range.setEnd(el.firstChild!, 4);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    const preventDefault = jest.fn();
    editor.handlePaste({
      currentTarget: el, preventDefault, stopPropagation() {},
      clipboardData: { getData: () => '<b>text</b>' },
    } as unknown as ClipboardEvent);
    expect(preventDefault).toHaveBeenCalled();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>h&lt;b&gt;text&lt;/b&gt;o</p></doc>');
    el.remove();
  });

  it('rejects edits spanning different editable elements before the browser changes the DOM', () => {
    const doc = model('<doc><p>one</p><p>two</p></doc>');
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    const first = document.createElement('p');
    const second = document.createElement('p');
    first.textContent = 'one';
    second.textContent = 'two';
    document.body.append(first, second);
    const range = document.createRange();
    range.setStart(first.firstChild!, 1);
    range.setEnd(second.firstChild!, 1);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const event = new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'deleteContentBackward' });
    first.addEventListener('beforeinput', editor.handleBeforeInput.bind(editor), { once: true });
    first.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(editor.canUndo).toBe(false);
    first.remove();
    second.remove();
  });

  it('syncs edited text without losing inline elements', () => {
    const doc = model('<doc><p>one<b>two</b>three</p></doc>');
    const p = doc.root.firstElementChild;
    const bold = p.elementChildNodes[0];
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', p.uuid);
    el.innerHTML = `ONE<b data-editor-node-id="${bold.uuid}">TWO</b>three!`;
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    editor.handleInput({ currentTarget: el, stopPropagation() {} } as unknown as Event);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>ONE<b>TWO</b>three!</p></doc>');
  });

  it('removes inline elements only when permitted by the schema', () => {
    const doc = model('<doc><p>one<b>two</b>three</p></doc>');
    const p = doc.root.firstElementChild;
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', p.uuid);
    el.textContent = 'one three';
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    editor.handleInput({ currentTarget: el, stopPropagation() {} } as unknown as Event);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>one three</p></doc>');

    const required = new ComplexDocument(
      parseXMLDocument('<doc><p>one<b>two</b>three</p></doc>'),
      parseXMLDocument(xsd.replace('minOccurs="0" maxOccurs="unbounded"', 'minOccurs="1" maxOccurs="unbounded"')),
    );
    const requiredP = required.root.firstElementChild;
    el.setAttribute('data-editor-node-id', requiredP.uuid);
    editor.document = required;
    const report = jest.fn();
    editor.on('editError', report);
    editor.handleInput({ currentTarget: el, stopPropagation() {} } as unknown as Event);
    expect(report).toHaveBeenCalled();
    expect(new XMLSerializer().serializeToString(required.getXML())).toBe('<doc><p>one<b>two</b>three</p></doc>');
  });

  it('splits inside inline content and merges at an ancestor boundary', () => {
    const doc = model('<doc><p>one<b>two</b>three</p></doc>');
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    const p = doc.root.firstElementChild;
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', p.uuid);
    el.innerHTML = `one<b data-editor-node-id="${p.firstElementChild.uuid}">two</b>three`;
    document.body.appendChild(el);
    const bold = el.querySelector('b')!;
    const range = document.createRange();
    range.setStart(bold.firstChild!, 1);
    range.collapse(true);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    bold.addEventListener('keydown', editor.handleDomEvent.bind(editor), { once: true });
    bold.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>one<b>t</b></p><p><b>wo</b>three</p></doc>');

    const second = doc.root.elementChildNodes[1];
    const next = document.createElement('p');
    next.setAttribute('data-editor-node-id', second.uuid);
    next.innerHTML = `<b data-editor-node-id="${second.firstElementChild.uuid}">wo</b>three`;
    document.body.appendChild(next);
    const nextBold = next.querySelector('b')!;
    range.setStart(nextBold.firstChild!, 0);
    selection.removeAllRanges();
    selection.addRange(range);
    const backspace = new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
    nextBold.addEventListener('keydown', editor.handleDomEvent.bind(editor), { once: true });
    nextBold.dispatchEvent(backspace);
    expect(backspace.defaultPrevented).toBe(true);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>one<b>t</b><b>wo</b>three</p></doc>');
    el.remove();
    next.remove();
  });

  it('falls back to splitting a mapped list item when its required nested paragraph cannot split', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="urn:list" targetNamespace="urn:list">
      <xs:element name="list"><xs:complexType><xs:sequence><xs:element ref="t:item" maxOccurs="2"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="item"><xs:complexType><xs:sequence><xs:element ref="t:p"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="p" type="t:text"/>
      <xs:element name="b" type="t:text"/>
      <xs:complexType name="text" mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded"><xs:element ref="t:b"/></xs:choice></xs:complexType>
    </xs:schema>`;
    const xml = '<t:list xmlns:t="urn:list" xml:lang="en"><t:item><t:p>one<t:b>two</t:b>three</t:p></t:item></t:list>';
    const doc = new ComplexDocument(parseXMLDocument(xml), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [], nodeConfig: new NodeConfiguration({
      nodes: [{ node: 'list', name: 'List', namespaceURI: 'urn:list', roles: ['bulletList'] },
        { node: 'item', name: 'Item', namespaceURI: 'urn:list', roles: ['listItem'] }],
    }) });
    const item = doc.root.firstElementChild;
    const p = item.firstElementChild;
    const container = document.createElement('ul');
    container.innerHTML = `<li data-editor-node-id="${item.uuid}"><p data-editor-node-id="${p.uuid}">one<b data-editor-node-id="${p.firstElementChild.uuid}">two</b>three</p></li>`;
    document.body.appendChild(container);
    const bold = container.querySelector('b')!;
    const range = document.createRange();
    range.setStart(bold.firstChild!, 1);
    range.collapse(true);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const changed = jest.fn();
    editor.on('changedDocument', changed);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    bold.addEventListener('keydown', editor.handleDomEvent.bind(editor), { once: true });
    bold.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe(
      '<t:list xmlns:t="urn:list" xml:lang="en"><t:item><t:p>one<t:b>t</t:b></t:p></t:item><t:item><t:p><t:b>wo</t:b>three</t:p></t:item></t:list>');
    expect(changed).toHaveBeenCalledWith({ name: 'changedDocument', data: { id: doc.root.elementChildNodes[1].firstElementChild.uuid, offset: 0 } });
    editor.undo();
    expect(new XMLSerializer().serializeToString(editor.document.getXML())).toBe(xml);
    editor.redo();
    expect(editor.document.root.elementChildNodes).toHaveLength(2);
    container.remove();
  });

  it.each([
    ['name', 'Tomatoes', 0, '', 'Tomatoes'],
    ['name', 'Tomatoes', 3, 'Tom', 'atoes'],
    ['name', 'Tomatoes', 8, 'Tomatoes', ''],
    ['amount', '1 kg', 0, '', '1 kg'],
    ['amount', '1 kg', 2, '1 ', 'kg'],
    ['amount', '1 kg', 4, '1 kg', ''],
    ['remark', 'ripe', 0, '', 'ripe'],
    ['remark', 'ripe', 2, 'ri', 'pe'],
    ['remark', 'ripe', 4, 'ripe', ''],
  ] as const)('splits a recipe ingredient %s (%s) at offset %i', (field, text, offset, before, after) => {
    const schema = readFileSync(join(process.cwd(), 'demo/recipe/recipe.xsd'), 'utf8');
    const config = JSON.parse(readFileSync(join(process.cwd(), 'demo/recipe/config.json'), 'utf8'));
    config.splitItems = ['name', 'amount', 'remark'].map(name => ({
      container: { name: 'ingredients' }, item: { name: 'ingredient' }, content: { name },
    }));
    const xml = '<recipe id="1" slug="soup" servings="4" preparation_time="30" category_id="1" xml:lang="en">' +
      '<title>Soup</title><ingredients><ingredient><name>Tomatoes</name><amount>1 kg</amount>' +
      '<remark>ripe</remark></ingredient><ingredient><name>Onion</name></ingredient></ingredients></recipe>';
    const doc = new ComplexDocument(parseXMLDocument(xml), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [], nodeConfig: new NodeConfiguration(config) });
    const ingredients = doc.root.elementChildNodes.find((child) => child.name === 'ingredients')!;
    const item = ingredients.firstElementChild;
    const current = item.elementChildNodes.find(child => child.name === field)!;
    const container = document.createElement('li');
    container.setAttribute('data-editor-node-id', item.uuid);
    container.innerHTML = `<span data-editor-node-id="${current.uuid}">${text}</span>`;
    document.body.appendChild(container);
    const element = container.querySelector('span')!;
    const range = document.createRange();
    range.setStart(element.firstChild!, offset);
    range.collapse(true);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const changed = jest.fn();
    editor.on('changedDocument', changed);
    element.addEventListener('keydown', editor.handleDomEvent.bind(editor), { once: true });
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(ingredients.elementChildNodes).toHaveLength(3);
    const [first, second, third] = ingredients.elementChildNodes;
    expect(editor.textValue(first.elementChildNodes.find(child => child.name === field)!)).toBe(before);
    expect(first.elementChildNodes.map((child) => child.name)).toEqual(['name', 'amount', 'remark']);
    if (field !== 'amount') expect(first.elementChildNodes[1].firstChild).toEqual(expect.objectContaining({ value: '1 kg' }));
    const nextField = second.elementChildNodes.find(child => child.name === field)!;
    expect(editor.textValue(nextField)).toBe(after);
    expect(second.elementChildNodes.map((child) => child.name)).toEqual(
      field === 'remark' ? ['name', 'amount', 'remark'] : ['name', 'amount']);
    for (const child of second.elementChildNodes.filter(child => child.name !== field)) {
      expect(editor.textValue(child)).toBe('');
    }
    expect(third.firstElementChild.firstChild).toEqual(expect.objectContaining({ value: 'Onion' }));
    expect(changed).toHaveBeenCalledWith({ name: 'changedDocument', data: { id: nextField.uuid, offset: 0 } });
    const result = new XMLSerializer().serializeToString(editor.document.getXML());
    editor.undo();
    expect(new XMLSerializer().serializeToString(editor.document.getXML())).toBe(xml);
    editor.redo();
    expect(new XMLSerializer().serializeToString(editor.document.getXML())).toBe(result);
    container.remove();
  });

  it('completes required siblings when splitting a configured item', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="list"><xs:complexType><xs:sequence><xs:element ref="item" maxOccurs="2"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="item"><xs:complexType><xs:sequence><xs:element ref="name"/><xs:element ref="amount"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="name" type="xs:string"/><xs:element name="amount" type="xs:string"/>
    </xs:schema>`;
    const xml = '<list><item><name xmlns:x="urn:kept">hello</name><amount>1</amount></item></list>';
    const doc = new ComplexDocument(parseXMLDocument(xml), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [], nodeConfig: new NodeConfiguration({
      nodes: [], splitItems: [{ container: { name: 'list' }, item: { name: 'item' }, content: { name: 'name' } }],
    }) });
    const item = doc.root.firstElementChild;
    const name = item.firstElementChild;
    const el = document.createElement('span');
    el.setAttribute('data-editor-node-id', name.uuid);
    el.textContent = 'hello';
    document.body.appendChild(el);
    const range = document.createRange();
    range.setStart(el.firstChild!, 2);
    range.collapse(true);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    el.addEventListener('keydown', editor.handleDomEvent.bind(editor), { once: true });
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const expected = '<list><item><name xmlns:x="urn:kept">he</name><amount>1</amount></item>' +
      '<item><name xmlns:x="urn:kept">llo</name><amount/></item></list>';
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe(expected);
    editor.undo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe(xml);
    editor.redo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe(expected);
    el.remove();
  });

  it.each([
    { max: '1', attributes: '' },
    { max: '2', attributes: ' xml:lang="en"' },
  ])('does not split a list item when schema limits or attributes prevent it', ({ max, attributes }) => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="list"><xs:complexType><xs:sequence><xs:element ref="item" maxOccurs="${max}"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="item"><xs:complexType><xs:sequence><xs:element ref="p"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="p"><xs:complexType mixed="true"/></xs:element>
    </xs:schema>`;
    const xml = `<list><item><p${attributes}>hello</p></item></list>`;
    const doc = new ComplexDocument(parseXMLDocument(xml), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [], nodeConfig: new NodeConfiguration({
      nodes: [{ node: 'list', name: 'List', roles: ['bulletList'] }, { node: 'item', name: 'Item', roles: ['listItem'] }],
    }) });
    const item = doc.root.firstElementChild;
    const p = item.firstElementChild;
    const container = document.createElement('li');
    container.setAttribute('data-editor-node-id', item.uuid);
    container.innerHTML = `<p data-editor-node-id="${p.uuid}">hello</p>`;
    document.body.appendChild(container);
    const element = container.querySelector('p')!;
    const range = document.createRange();
    range.setStart(element.firstChild!, 2);
    range.collapse(true);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    element.addEventListener('keydown', editor.handleDomEvent.bind(editor), { once: true });
    element.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe(xml);
    expect(editor.canUndo).toBe(false);
    container.remove();
  });

  it('splits the focused paragraph first when its list item permits another paragraph', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="list"><xs:complexType><xs:sequence><xs:element ref="item" maxOccurs="2"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="item"><xs:complexType><xs:sequence><xs:element ref="p" maxOccurs="2"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="p"><xs:complexType mixed="true"/></xs:element>
    </xs:schema>`;
    const doc = new ComplexDocument(parseXMLDocument('<list><item><p>hello</p></item></list>'), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [], nodeConfig: new NodeConfiguration({
      nodes: [{ node: 'list', name: 'List', roles: ['bulletList'] }, { node: 'item', name: 'Item', roles: ['listItem'] }],
    }) });
    const item = doc.root.firstElementChild;
    const p = item.firstElementChild;
    const container = document.createElement('li');
    container.setAttribute('data-editor-node-id', item.uuid);
    container.innerHTML = `<p data-editor-node-id="${p.uuid}">hello</p>`;
    document.body.appendChild(container);
    const element = container.querySelector('p')!;
    const range = document.createRange();
    range.setStart(element.firstChild!, 2);
    range.collapse(true);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    element.addEventListener('keydown', editor.handleDomEvent.bind(editor), { once: true });
    element.dispatchEvent(enter);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<list><item><p>he</p><p>llo</p></item></list>');
    container.remove();
  });

  it('replaces a selected range when splitting mixed content', () => {
    const doc = model('<doc><p>one<b>two</b>three</p></doc>');
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    const p = doc.root.firstElementChild;
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', p.uuid);
    el.innerHTML = `one<b data-editor-node-id="${p.firstElementChild.uuid}">two</b>three`;
    document.body.appendChild(el);
    const range = document.createRange();
    range.setStart(el.firstChild!, 1);
    range.setEnd(el.lastChild!, 2);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    el.addEventListener('keydown', editor.handleDomEvent.bind(editor), { once: true });
    el.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>o</p><p>ree</p></doc>');
    el.remove();
  });

  it('honors substitution-group occurrence limits for block siblings', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element ref="block" minOccurs="1" maxOccurs="2"/>
      </xs:sequence></xs:complexType></xs:element>
      <xs:element name="block" abstract="true"/>
      <xs:element name="p" substitutionGroup="block" type="text"/>
      <xs:element name="q" substitutionGroup="block" type="text"/>
      <xs:complexType name="text" mixed="true"/>
    </xs:schema>`;
    const doc = new ComplexDocument(parseXMLDocument('<doc><p>A</p><q>B</q></doc>'), parseXMLDocument(schema));
    expect(doc.root.acceptsChildren(doc.root.childNodes)).toBe(true);
    expect(doc.root.canRemoveChild(doc.root.firstElementChild)).toBe(true);
    expect(doc.root.acceptsChildren([])).toBe(false);
    expect(doc.root.acceptsChildren([...doc.root.childNodes, doc.root.firstElementChild])).toBe(false);
  });

  it('inserts and removes only schema-permitted blocks and sections', () => {
    const doc = model('<doc><p>one</p></doc>');
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    expect(editor.getInsertableNames(doc.root)).toContain('p');
    expect(editor.canRemoveNode(doc.root)).toBe(false);
    expect(editor.canRemoveNode(doc.root.firstElementChild)).toBe(false);
    expect(editor.insertChild(doc.root, 'p')).toBe(true);
    expect(editor.getInsertableNames(doc.root)).not.toContain('p');
    expect(editor.insertChild(doc.root, 'p')).toBe(false);
    const removed = doc.root.firstElementChild;
    expect(editor.canRemoveNode(removed)).toBe(true);
    expect(editor.removeNode(removed)).toBe(true);
    expect(editor.canRemoveNode(removed)).toBe(false);
    expect(editor.removeNode(doc.root.firstElementChild)).toBe(false);

    const recipe = new ComplexDocument(
      parseXMLDocument('<recipe><title>Food</title></recipe>'),
      parseXMLDocument(schemaDocument1),
    );
    editor.document = recipe;
    expect(editor.insertChild(recipe.root, 'ingredients')).toBe(true);
    expect(new XMLSerializer().serializeToString(recipe.getXML()))
      .toContain('<ingredients><ingredient><name/></ingredient></ingredients>');
  });

  it('does not construct ambiguous or attribute-dependent sections', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element ref="section" minOccurs="0"/>
        <xs:element ref="image" minOccurs="0"/>
      </xs:sequence></xs:complexType></xs:element>
      <xs:element name="section"><xs:complexType><xs:choice>
        <xs:element ref="a"/><xs:element ref="b"/>
      </xs:choice></xs:complexType></xs:element>
      <xs:element name="a" type="xs:string"/><xs:element name="b" type="xs:string"/>
      <xs:element name="image"><xs:complexType><xs:attribute name="src" type="xs:string" use="required"/></xs:complexType></xs:element>
    </xs:schema>`;
    const doc = new ComplexDocument(parseXMLDocument('<doc/>'), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    expect(editor.getInsertableNames(doc.root)).toEqual([]);
    expect(editor.insertChild(doc.root, 'section')).toBe(false);
    expect(editor.insertChild(doc.root, 'image')).toBe(false);
    expect(editor.canUndo).toBe(false);
  });

  it('prefers a unique namespaced paragraph choice but refuses multiple matching branches', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="urn:test" targetNamespace="urn:test">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element ref="t:section" minOccurs="0"/><xs:element ref="t:ambiguous" minOccurs="0"/>
      </xs:sequence></xs:complexType></xs:element>
      <xs:element name="section"><xs:complexType><xs:choice><xs:element ref="t:p"/><xs:element ref="t:q"/></xs:choice></xs:complexType></xs:element>
      <xs:element name="ambiguous"><xs:complexType><xs:choice>
        <xs:element ref="t:left"/><xs:element ref="t:right"/>
      </xs:choice></xs:complexType></xs:element>
      <xs:element name="left"><xs:complexType><xs:sequence><xs:element ref="t:p"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="right"><xs:complexType><xs:sequence><xs:element ref="t:p"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="p" type="xs:string"/><xs:element name="q" type="xs:string"/>
    </xs:schema>`;
    const doc = new ComplexDocument(parseXMLDocument('<t:doc xmlns:t="urn:test"/>'), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [],
      nodeConfig: new NodeConfiguration({ nodes: [{ node: 'p', name: 'P', roles: ['paragraph'] }] }) });
    expect(editor.getInsertableNames(doc.root)).toEqual([]);
    editor.nodeConfig = new NodeConfiguration({ nodes: [
      { node: 'p', name: 'P', namespaceURI: 'urn:test', roles: ['paragraph'] },
    ] });
    expect(editor.getInsertableNames(doc.root)).toContain('section');
    expect(editor.getInsertableNames(doc.root)).not.toContain('ambiguous');
    expect(editor.insertChild(doc.root, 'section')).toBe(true);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toContain('<t:section><t:p/></t:section>');
  });

  it('respects nested sequence constraints when inserting and removing', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:sequence><xs:element ref="a"/><xs:element ref="b"/></xs:sequence>
      </xs:sequence></xs:complexType></xs:element>
      <xs:element name="a" type="xs:string"/><xs:element name="b" type="xs:string"/>
    </xs:schema>`;
    const doc = new ComplexDocument(parseXMLDocument('<doc><a/><b/></doc>'), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    expect(doc.root.acceptsChildren(doc.root.childNodes)).toBe(true);
    expect(editor.removeNode(doc.root.firstElementChild)).toBe(false);
    expect(editor.getInsertableNames(doc.root)).toEqual([]);
  });

  it('emits serialized XML without editor metadata', () => {
    const doc = model('<doc><p>one</p></doc>');
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    const saved = jest.fn();
    editor.on('save', saved);
    editor.save();
    expect(saved).toHaveBeenCalledWith({ name: 'save', data: '<doc><p>one</p></doc>' });
  });

  it('undoes and redoes text and structural edits and clears redo after a new edit', () => {
    const doc = model('<doc><p>one</p></doc>');
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', doc.root.firstElementChild.uuid);
    el.textContent = 'two';
    editor.handleInput({ currentTarget: el, stopPropagation() {} } as unknown as Event);
    expect(editor.insertChild(doc.root, 'p')).toBe(true);
    editor.undo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>two</p></doc>');
    editor.undo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>one</p></doc>');
    editor.redo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>two</p></doc>');
    expect(editor.canRedo).toBe(true);
    expect(editor.insertChild(doc.root, 'p')).toBe(true);
    expect(editor.canRedo).toBe(false);
  });

  it('groups composition changes into one undo step', () => {
    const doc = model('<doc><p>a</p></doc>');
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', doc.root.firstElementChild.uuid);
    editor.handleCompositionStart();
    el.textContent = 'ab';
    editor.handleInput({ currentTarget: el, stopPropagation() {} } as unknown as Event);
    el.textContent = 'abc';
    editor.handleInput({ currentTarget: el, stopPropagation() {} } as unknown as Event);
    editor.handleCompositionEnd();
    editor.undo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>a</p></doc>');
    expect(editor.canUndo).toBe(false);
  });

  it('accepts mixed inline and repeated block substitutions in the recipe schema', () => {
    const doc = new ComplexDocument(
      parseXMLDocument('<recipe><title>Food</title><description><paragraph>A<strong>B</strong>C</paragraph><list><item>D</item></list></description></recipe>'),
      parseXMLDocument(schemaDocument1),
    );
    const description = doc.root.elementChildNodes[1];
    const paragraph = description.firstElementChild;
    expect(doc.schema.isMixed('paragraph')).toBe(true);
    expect(description.acceptsChildren(description.childNodes)).toBe(true);
    expect(paragraph.acceptsChildren(paragraph.childNodes)).toBe(true);
    expect(description.canRemoveChild(paragraph)).toBe(true);
  });

  it('splits and merges at boundaries within schema limits', () => {
    const doc = model('<doc><p>hello</p></doc>');
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    editor.document = doc;
    // Object.create avoids network initialization; initialize the emitter state.
    Object.assign(editor, { subscribers: [] });
    const report = jest.fn();
    editor.on('editError', report);
    const p = doc.root.firstElementChild;
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', p.uuid);
    el.textContent = 'hello';
    document.body.appendChild(el);
    const range = document.createRange();
    range.setStart(el.firstChild!, 2);
    range.collapse(true);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const key = (name: string) => {
      const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
      el.addEventListener('keydown', editor.handleDomEvent.bind(editor), { once: true });
      el.dispatchEvent(event);
      return event;
    };
    expect(key('Enter').defaultPrevented).toBe(true);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>he</p><p>llo</p></doc>');
    expect(key('Enter').defaultPrevented).toBe(true);
    expect(doc.root.elementChildNodes).toHaveLength(2);
    expect(report).toHaveBeenCalledWith(expect.objectContaining({
      data: 'A new item is not allowed at this position.',
    }));
    expect(key('Tab').defaultPrevented).toBe(false);
    range.setStart(el.firstChild!, 2);
    selection.removeAllRanges();
    selection.addRange(range);
    el.textContent = 'he';
    range.setStart(el.firstChild!, 2);
    selection.removeAllRanges();
    selection.addRange(range);
    expect(key('Delete').defaultPrevented).toBe(true);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>hello</p></doc>');
    el.textContent = 'hello';
    range.setStart(el.firstChild!, 0);
    selection.removeAllRanges();
    selection.addRange(range);
    expect(key('Backspace').defaultPrevented).toBe(true);
    expect(doc.root.elementChildNodes).toHaveLength(1);
    expect(report).toHaveBeenCalledWith(expect.objectContaining({
      data: 'These elements cannot be merged without changing the document structure.',
    }));
    el.remove();
  });

  it('exposes initialization failures through the ready promise', async () => {
    const failure = new Error('network unavailable');
    jest.spyOn(HTTPService.prototype, 'getDocument').mockRejectedValueOnce(failure);
    const editor = new JigsawEditor('xml', 'xsl', 'xsd', 'config');
    await expect(editor.ready).rejects.toBe(failure);
    jest.restoreAllMocks();
  });

  it('initializes from supplied document content without fetching document URLs', async () => {
    const stylesheet = '<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0"/>';
    const enrichment = parseXMLDocument(stylesheet);
    const getDocument = jest.spyOn(HTTPService.prototype, 'getDocument').mockResolvedValue(enrichment);
    const getJSON = jest.spyOn(HTTPService.prototype, 'getJSON');
    jest.spyOn(xslt, 'ensureXsltProcessor').mockResolvedValue();
    jest.spyOn(xslt, 'transformDocument').mockImplementation((_style, source, operation) =>
      operation === 'enrich the XSL stylesheet' ? source : parseXMLDocument('<html/>'));
    try {
      const editor = new JigsawEditor({
        xml: '<doc><p>hello</p></doc>',
        stylesheet,
        schema: xsd,
        config: [],
      });
      await editor.ready;
      expect(editor.document.getXML().documentElement.textContent).toBe('hello');
      expect(getDocument).not.toHaveBeenCalled();
      const helper = jest.mocked(xslt.transformDocument).mock.calls[0][0];
      expect(helper.documentElement.localName).toBe('stylesheet');
      expect(helper.getElementsByTagNameNS('http://www.w3.org/1999/XSL/Transform', 'template').length).toBeGreaterThan(0);
      expect(editor.enrichedXSL.documentElement.getAttributeNS('http://www.w3.org/2000/xmlns/', 'editor'))
        .toBe('https://www.front-crafter.nl/jigsaw');
      expect(getJSON).not.toHaveBeenCalled();
    } finally {
      jest.restoreAllMocks();
    }
  });

  it.each(['xml', 'stylesheet', 'schema'] as const)(
    'rejects invalid supplied %s before attempting initialization', async (invalid) => {
    const getDocument = jest.spyOn(HTTPService.prototype, 'getDocument');
    try {
      const documents = { xml: '<doc/>', stylesheet: '<x/>', schema: '<x/>', config: [] };
      documents[invalid] = '<broken>';
      const editor = new JigsawEditor(documents);
      await expect(editor.ready).rejects.toThrow('Invalid XML document.');
      expect(getDocument).not.toHaveBeenCalled();
    } finally {
      jest.restoreAllMocks();
    }
  });
});
