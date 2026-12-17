import { ComplexDocument } from './complex-document';
import { prepareInsertionTemplate } from './insertion-template';
import { NodeConfiguration } from '../node-config/node-configuration';
import { parseXMLDocument } from '../util/dom.util';

const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="list"><xs:complexType><xs:sequence><xs:element ref="item" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>
  <xs:element name="item"><xs:complexType><xs:sequence><xs:element ref="name"/><xs:element ref="amount" minOccurs="0"/></xs:sequence>
    <xs:attribute name="code" type="xs:integer" use="required"/></xs:complexType></xs:element>
  <xs:element name="name" type="xs:string"/><xs:element name="amount" type="xs:string"/>
</xs:schema>`;
const doc = () => new ComplexDocument(parseXMLDocument('<list><item code="1"><name>old</name></item></list>'),
  parseXMLDocument(schema));
const config = new NodeConfiguration([]);

it('completes omitted required children around supplied defaults', () => {
  const result = prepareInsertionTemplate(doc(), config, 'item', null, ['<item code="5">', '<amount>100</amount></item>']);
  expect('element' in result && new XMLSerializer().serializeToString(result.element))
    .toBe('<item code="5"><name/><amount>100</amount></item>');
});

it('uses nested templates for omitted children that require attributes', () => {
  const mappings = new NodeConfiguration([{ node: 'item', name: 'Item', insertTemplate: '<item code="5"/>' }]);
  const result = prepareInsertionTemplate(doc(), mappings, 'list', null, '<list/>');
  expect('element' in result && new XMLSerializer().serializeToString(result.element))
    .toBe('<list><item code="5"><name/></item></list>');
});

it('refuses cyclic template completion without modifying the source', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="branch"><xs:complexType><xs:choice>
      <xs:element ref="p"/><xs:element ref="container"/>
    </xs:choice></xs:complexType></xs:element>
    <xs:element name="container"><xs:complexType><xs:sequence>
      <xs:element ref="branch"/>
    </xs:sequence></xs:complexType></xs:element>
    <xs:element name="p" type="xs:string"/>
  </xs:schema>`;
  const source = '<branch><p/></branch>';
  const model = new ComplexDocument(parseXMLDocument(source), parseXMLDocument(xsd));
  const input = '<branch><container/></branch>';
  const mappings = new NodeConfiguration([{ node: 'branch', name: 'Branch', insertTemplate: input }]);
  expect(prepareInsertionTemplate(model, mappings, 'branch', null, input))
    .toHaveProperty('error', expect.stringContaining('recursive'));
  expect(new XMLSerializer().serializeToString(model.getXML())).toBe(source);
});

it('uses the paragraph role to resolve a required choice in an incomplete template', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="section"><xs:complexType><xs:sequence>
      <xs:element ref="heading"/><xs:choice><xs:element ref="p"/><xs:element ref="pre"/></xs:choice>
    </xs:sequence></xs:complexType></xs:element>
    <xs:element name="heading" type="xs:string"/><xs:element name="p" type="xs:string"/><xs:element name="pre" type="xs:string"/>
  </xs:schema>`;
  const model = new ComplexDocument(parseXMLDocument('<section><heading>Old</heading><p>Text</p></section>'), parseXMLDocument(xsd));
  const withRole = new NodeConfiguration([{ node: 'p', name: 'Paragraph', roles: ['paragraph'] }]);
  const result = prepareInsertionTemplate(model, withRole, 'section', null, '<section><heading>New</heading></section>');
  expect('element' in result && new XMLSerializer().serializeToString(result.element))
    .toBe('<section><heading>New</heading><p/></section>');
  expect(prepareInsertionTemplate(model, config, 'section', null, '<section><heading>New</heading></section>'))
    .toHaveProperty('error', expect.stringContaining('ambiguous'));
});

it.each([
  '<other/>',
  '<item code="x"><name/></item>',
  '<item code="1"><name/><unknown/></item>',
  '<item code="1"><name>',
  '<!DOCTYPE item [<!ENTITY x "x">]><item code="1"><name>&x;</name></item>',
  '<item xmlns:e="https://www.front-crafter.nl/jigsaw" e:node-id="1" code="1"><name/></item>',
  42,
])('rejects invalid or unsupported templates: %s', input => {
  expect(prepareInsertionTemplate(doc(), config, 'item', null, input)).toHaveProperty('error');
});

it('matches expanded names rather than namespace prefixes', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="urn:test" targetNamespace="urn:test" elementFormDefault="qualified">
    <xs:element name="list"><xs:complexType><xs:sequence><xs:element ref="t:item" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>
    <xs:element name="item"><xs:complexType><xs:sequence><xs:element ref="t:name"/></xs:sequence></xs:complexType></xs:element>
    <xs:element name="name" type="xs:string"/>
  </xs:schema>`;
  const model = new ComplexDocument(parseXMLDocument('<t:list xmlns:t="urn:test"><t:item><t:name>one</t:name></t:item></t:list>'),
    parseXMLDocument(xsd));
  const result = prepareInsertionTemplate(model, config, 'item', 'urn:test',
    '<x:item xmlns:x="urn:test"><x:name>default</x:name></x:item>');
  expect(result).toHaveProperty('element');
  if ('element' in result) {
    expect(result.element.namespaceURI).toBe('urn:test');
    expect(result.element.firstElementChild?.namespaceURI).toBe('urn:test');
  }
  expect(prepareInsertionTemplate(model, config, 'item', 'urn:test', '<item><name/></item>')).toHaveProperty('error');
});

it('rejects defaults that violate configured value restrictions', () => {
  const restricted = new NodeConfiguration([{ node: 'item', name: 'Item', attributes: [
    { attribute: 'code', name: 'Code', values: [{ name: 'One', value: 1 }] },
  ] }]);
  expect(prepareInsertionTemplate(doc(), restricted, 'item', null, '<item code="5"><name/></item>'))
    .toHaveProperty('error', expect.stringContaining('configured values'));
});
