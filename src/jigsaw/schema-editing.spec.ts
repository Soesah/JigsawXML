import { ComplexDocument } from './document/complex-document';
import { attributeFields, attributeSignature } from './document/attribute-edit';
import { JigsawEditor } from './jigsaw-editor';
import { NodeConfiguration } from './node-config/node-configuration';
import { DOMRenderer, DOMRendererHandlers } from './renderer/dom-renderer';
import { parseXMLDocument } from './util/dom.util';

const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:simpleType name="Limited"><xs:restriction base="xs:string">
    <xs:minLength value="2"/><xs:maxLength value="4"/>
  </xs:restriction></xs:simpleType>
  <xs:element name="value"><xs:complexType><xs:simpleContent><xs:extension base="Limited">
    <xs:attribute name="code"><xs:simpleType><xs:restriction base="xs:string">
      <xs:maxLength value="2"/>
    </xs:restriction></xs:simpleType></xs:attribute>
  </xs:extension></xs:simpleContent></xs:complexType></xs:element>
</xs:schema>`;

it('rejects invalid supplied documents through ready before attempting XSLT', async () => {
  const editor = new JigsawEditor({ xml: '<value>too long</value>', schema,
    stylesheet: '<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0"/>', config: [] });
  await expect(editor.ready).rejects.toThrow('length at most 4');
});

it('enforces fixed simple-content values on input, replacement, and undo', () => {
  const fixedSchema = schema.replace('<xs:element name="value">', '<xs:element name="value" fixed="good">');
  const model = new ComplexDocument(parseXMLDocument('<value code="A">good</value>'), parseXMLDocument(fixedSchema));
  const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
  Object.assign(editor, { document: model, subscribers: [] });
  const element = document.createElement('span');
  element.dataset.editorNodeId = model.root.uuid;
  element.addEventListener('input', event => editor.handleInput(event));
  element.textContent = 'best';
  element.dispatchEvent(new InputEvent('input', { inputType: 'insertText' }));
  expect(model.getXML().documentElement.textContent).toBe('good');
  expect(editor.replaceAllText('good', 'best')).toBe(0);
  expect(editor.setNodeValue(model.root, 'best', null)).toMatch(/fixed/);
  expect(editor.canUndo).toBe(false);
  expect(editor.setNodeValue(model.root, '', null)).toBeNull();
  expect(model.getXML().documentElement.textContent).toBe('');
  editor.undo();
  expect(model.getXML().documentElement.textContent).toBe('good');
  editor.redo();
  expect(model.getXML().documentElement.textContent).toBe('');
});

it('edits simpleContent with facets consistently through DOM input, attributes, replacement and history', () => {
  const model = new ComplexDocument(parseXMLDocument('<value code="A">good</value>'), parseXMLDocument(schema));
  const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
  Object.assign(editor, { document: model, subscribers: [] });
  const handlers: DOMRendererHandlers = {
    keydown: jest.fn(), input: event => editor.handleInput(event),
    beforeInput: event => editor.handleBeforeInput(event), paste: jest.fn(),
    compositionStart: jest.fn(), compositionEnd: jest.fn(), editAttribute: jest.fn(), attributeLabel: () => '',
  };
  const element = new DOMRenderer(model).render(
    parseXMLDocument(`<span><?editor-id ${model.root.uuid}?>good</span>`).documentElement, handlers);
  expect(element.getAttribute('contenteditable')).toBe('true');
  element.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: 'long' }));
  element.textContent = 'too long';
  element.dispatchEvent(new InputEvent('input', { inputType: 'insertText' }));
  expect(model.getXML().documentElement.textContent).toBe('good');
  expect(editor.canUndo).toBe(false);
  expect(editor.replaceAllText('good', 'too long')).toBe(0);
  expect(editor.canUndo).toBe(false);
  const fields = attributeFields(model.root).filter(field => field.editable);
  expect(fields).toHaveLength(1);
  fields[0].value = 'bad';
  expect(editor.editAttributes(model.root, fields, attributeSignature(model.root), null)).toContain('length');
  fields[0].value = 'B2';
  expect(editor.editAttributes(model.root, fields, attributeSignature(model.root), null)).toBeNull();
  expect(editor.replaceAllText('good', 'best')).toBe(1);
  expect(model.getXML().documentElement.outerHTML).toBe('<value code="B2">best</value>');
  editor.undo(); editor.undo();
  expect(model.getXML().documentElement.outerHTML).toBe('<value code="A">good</value>');
  editor.redo(); editor.redo();
  expect(model.getXML().documentElement.outerHTML).toBe('<value code="B2">best</value>');
});

it('does not offer insertions that cannot initialize a valid constrained value', () => {
  const model = new ComplexDocument(parseXMLDocument('<doc/>'), parseXMLDocument(
    `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element name="word" minOccurs="0"><xs:simpleType><xs:restriction base="xs:string">
          <xs:minLength value="2"/>
        </xs:restriction></xs:simpleType></xs:element>
      </xs:sequence></xs:complexType></xs:element>
    </xs:schema>`));
  const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
  Object.assign(editor, { document: model, nodeConfig: new NodeConfiguration([]) });
  expect(editor.getInsertableNames(model.root)).toEqual([]);
});

it('allows insertion of an empty fixed integer without inserting a schema default', () => {
  const model = new ComplexDocument(parseXMLDocument('<doc/>'), parseXMLDocument(
    `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element name="number" type="xs:integer" fixed="42" minOccurs="0"/>
      </xs:sequence></xs:complexType></xs:element>
    </xs:schema>`));
  const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
  Object.assign(editor, { document: model, subscribers: [], nodeConfig: new NodeConfiguration([]) });
  expect(editor.getInsertableNames(model.root)).toContain('number');
  expect(editor.insertChild(model.root, 'number')).toBe(true);
  expect(new XMLSerializer().serializeToString(model.getXML())).toBe('<doc><number/></doc>');
});

it('allows transient invalid composition text but validates the complete value before committing', () => {
  const model = new ComplexDocument(parseXMLDocument('<value>good</value>'), parseXMLDocument(schema));
  const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
  Object.assign(editor, { document: model, subscribers: [] });
  const element = document.createElement('span');
  element.dataset.editorNodeId = model.root.uuid;
  element.textContent = 'good';
  element.addEventListener('input', event => editor.handleInput(event));
  const render = jest.fn();
  editor.on('changedDocument', render);
  editor.handleCompositionStart();
  element.textContent = 'x';
  element.dispatchEvent(new InputEvent('input', { inputType: 'insertCompositionText', data: 'x' }));
  expect(render).not.toHaveBeenCalled();
  expect(model.getXML().documentElement.textContent).toBe('good');
  element.textContent = 'best';
  element.dispatchEvent(new InputEvent('input', { inputType: 'insertCompositionText', data: 'best' }));
  editor.handleCompositionEnd();
  expect(model.getXML().documentElement.textContent).toBe('best');
  editor.handleCompositionStart();
  element.textContent = 'too long';
  element.dispatchEvent(new InputEvent('input', { inputType: 'insertCompositionText', data: 'too long' }));
  editor.handleCompositionEnd();
  expect(model.getXML().documentElement.textContent).toBe('best');
  editor.undo();
  expect(model.getXML().documentElement.textContent).toBe('good');
});

it('accepts a browser trailing placeholder after typing but rejects unmapped line breaks', () => {
  const model = new ComplexDocument(parseXMLDocument('<value>good</value>'), parseXMLDocument(schema));
  const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
  Object.assign(editor, { document: model, subscribers: [] });
  const element = document.createElement('span');
  element.dataset.editorNodeId = model.root.uuid;
  element.addEventListener('input', event => editor.handleInput(event));
  element.innerHTML = 'best<br>';
  element.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'best' }));
  expect(model.getXML().documentElement.textContent).toBe('best');
  editor.undo();
  element.innerHTML = 'no<br>pe';
  element.dispatchEvent(new InputEvent('input', { inputType: 'insertText' }));
  expect(model.getXML().documentElement.textContent).toBe('good');
  element.innerHTML = 'bad<br>';
  element.dispatchEvent(new InputEvent('input', { inputType: 'insertLineBreak' }));
  expect(model.getXML().documentElement.textContent).toBe('good');
  expect(editor.canUndo).toBe(false);
});

it('enforces simple-element choices in typing, replacements and whole-value editing while preserving CDATA and undo', () => {
  const model = new ComplexDocument(parseXMLDocument('<value><![CDATA[good]]></value>'), parseXMLDocument(schema));
  const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
  Object.assign(editor, { document: model, subscribers: [],
    nodeConfig: new NodeConfiguration([{ node: 'value', name: 'Value', values: [{ name: 'Best', value: 'best' }] }]) });
  const element = document.createElement('span');
  element.dataset.editorNodeId = model.root.uuid;
  element.addEventListener('input', event => editor.handleInput(event));
  element.textContent = 'nope';
  element.dispatchEvent(new InputEvent('input', { inputType: 'insertText' }));
  expect(model.getXML().documentElement.textContent).toBe('good');
  expect(editor.canUndo).toBe(false);
  expect(editor.replaceAllText('good', 'nope')).toBe(0);
  expect(editor.setNodeValue(model.root, 'nope', null)).toMatch(/configured values/);
  expect(editor.setNodeValue(model.root, 'best', null)).toBeNull();
  expect(new XMLSerializer().serializeToString(model.getXML())).toBe('<value><![CDATA[best]]></value>');
  editor.undo();
  expect(new XMLSerializer().serializeToString(model.getXML())).toBe('<value><![CDATA[good]]></value>');
});
