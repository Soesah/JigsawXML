import { ComplexDocument } from '../document/complex-document';
import { JigsawEditor } from '../jigsaw-editor';
import { NodeConfiguration } from '../node-config/node-configuration';
import { parseXMLDocument } from '../util/dom.util';
import { attributeSectionLabel, attributePanelTargets, visibleAttributeFields } from './attribute-targets';

it('distinguishes namespace-scoped ancestors with identical configured names', () => {
  const document = new ComplexDocument(parseXMLDocument(
    '<t:root xmlns:t="urn:test" id="r"><t:section state="on"><t:leaf>Text</t:leaf></t:section></t:root>'),
  parseXMLDocument(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="urn:test"
    targetNamespace="urn:test" elementFormDefault="qualified">
    <xs:element name="root"><xs:complexType><xs:sequence><xs:element ref="t:section"/></xs:sequence>
      <xs:attribute name="id" type="xs:string"/></xs:complexType></xs:element>
    <xs:element name="section"><xs:complexType><xs:sequence><xs:element ref="t:leaf"/></xs:sequence>
      <xs:attribute name="state" type="xs:string"/></xs:complexType></xs:element>
    <xs:element name="leaf" type="xs:string"/></xs:schema>`));
  const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
  Object.assign(editor, { document, nodeConfig: new NodeConfiguration([
    { node: 'root', namespaceURI: 'urn:test', name: 'Item', attributes: [{ attribute: 'id', name: 'ID' }] },
    { node: 'section', namespaceURI: 'urn:test', name: 'Item', attributes: [{ attribute: 'state', name: 'State' }] },
  ]) });
  const section = document.root.firstElementChild;
  const leaf = section.firstElementChild;
  expect(attributePanelTargets(editor, leaf)).toEqual([section, document.root]);
  expect(attributeSectionLabel(editor, section)).toBe('Item / Item');
  expect(attributeSectionLabel(editor, document.root)).toBe('Item');
});

it('omits hidden-only targets but retains absent read-only fields', () => {
  const document = new ComplexDocument(parseXMLDocument('<root/>'),
    parseXMLDocument(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="root"><xs:complexType><xs:attribute name="id" type="xs:string"/>
      </xs:complexType></xs:element></xs:schema>`));
  const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
  Object.assign(editor, { document, nodeConfig: new NodeConfiguration([{ node: 'root', name: 'Root', attributes: [
    { attribute: 'id', name: 'ID', hidden: true },
  ] }]) });
  expect(attributePanelTargets(editor, document.root)).toEqual([]);
  editor.nodeConfig = new NodeConfiguration([{ node: 'root', name: 'Root', attributes: [
    { attribute: 'id', name: 'ID', readOnly: true },
  ] }]);
  expect(attributePanelTargets(editor, document.root)).toEqual([document.root]);
});

it('matches configured attributes by element and attribute namespace', () => {
  const document = new ComplexDocument(parseXMLDocument('<d:root xmlns:d="urn:doc" d:id="1" note="kept"/>'),
    parseXMLDocument(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:doc"
      attributeFormDefault="qualified"><xs:element name="root"><xs:complexType>
      <xs:attribute name="id" type="xs:string"/><xs:attribute name="note" type="xs:string" form="unqualified"/>
      </xs:complexType></xs:element></xs:schema>`));
  const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
  Object.assign(editor, { document, nodeConfig: new NodeConfiguration([
    { node: 'root', namespaceURI: 'urn:other', name: 'Other', attributes: [{ attribute: 'note', name: 'Note' }] },
    { node: 'root', name: 'Root', attributes: [{ attribute: 'id', namespaceURI: 'urn:doc', name: 'ID' }] },
  ]) });
  expect(editor.nodeConfig.getAttributeOrder('root', 'urn:doc', 'id', 'urn:doc')).toBe(0);
  expect(editor.nodeConfig.getAttributeOrder('root', 'urn:doc', 'note', null)).toBeUndefined();
  expect(visibleAttributeFields(editor, document.root).some(field => field.name === 'note' && field.present)).toBe(true);
  editor.nodeConfig = new NodeConfiguration([{ node: 'root', name: 'Root', attributes: [
    { attribute: 'id', name: 'Wrong namespace' },
  ] }]);
  expect(editor.nodeConfig.getAttributeOrder('root', 'urn:doc', 'id', 'urn:doc')).toBeUndefined();
  expect(attributePanelTargets(editor, document.root)).toEqual([document.root]);
});
