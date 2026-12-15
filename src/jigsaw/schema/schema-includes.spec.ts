import { parseXMLDocument } from '../util/dom.util';
import { SchemaParser } from './parser/schema-parser';
import { resolveSchemaIncludes } from './schema-includes';
import { validateDocument } from './schema-validation';

const schema = (body: string, attrs = '') =>
  `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" ${attrs}>${body}</xs:schema>`;
const parse = (main: string, resources: Record<string, string>) =>
  new SchemaParser().parse(resolveSchemaIncludes(parseXMLDocument(main), resources));

it('resolves nested explicitly supplied includes while preserving QName namespace bindings', () => {
  const main = schema('<xs:include schemaLocation="types.xsd"/><xs:element name="doc" type="t:Document"/>',
    'targetNamespace="urn:test" xmlns:t="urn:test" elementFormDefault="qualified"');
  const types = schema('<xs:include schemaLocation="values.xsd"/><xs:complexType name="Document"><xs:sequence>' +
    '<xs:element name="value" type="other:Value"/></xs:sequence></xs:complexType>',
  'targetNamespace="urn:test" xmlns:other="urn:test" elementFormDefault="qualified"');
  const values = schema('<xs:simpleType name="Value"><xs:restriction base="xs:string">' +
    '<xs:maxLength value="3"/></xs:restriction></xs:simpleType>',
  'targetNamespace="urn:test" elementFormDefault="qualified"');
  const model = parse(main, { 'types.xsd': types, 'values.xsd': values });
  expect(() => validateDocument(parseXMLDocument('<doc xmlns="urn:test"><value>yes</value></doc>'), model)).not.toThrow();
  expect(() => validateDocument(parseXMLDocument('<doc xmlns="urn:test"><value>long</value></doc>'), model)).toThrow(/length/i);
});

it('deduplicates repeated includes and rejects cycles, missing inputs and unsafe combinations', () => {
  const main = schema('<xs:include schemaLocation="a"/><xs:include schemaLocation="a"/><xs:element name="doc" type="T"/>');
  const included = schema('<xs:simpleType name="T"><xs:restriction base="xs:string"/></xs:simpleType>');
  expect(() => parse(main, { a: included })).not.toThrow();
  expect(() => parse(main, {})).toThrow(/not supplied/i);
  expect(() => parse(main, { a: schema('<xs:include schemaLocation="a"/>') })).toThrow(/circular/i);
  expect(() => parse(main, { a: schema('', 'targetNamespace="urn:other"') })).toThrow(/namespace/i);
  expect(() => parse(main, { a: schema('', 'elementFormDefault="qualified"') })).toThrow(/form/i);
  expect(() => parse(main, { a: '<!DOCTYPE x [<!ENTITY x "x">]><x/>' })).toThrow(/document types/i);
  expect(() => parse(main, { a: schema('<xs:element name="doc" type="xs:string"/>') })).toThrow(/duplicate/i);
  expect(() => parse(main, { a: schema('', 'blockDefault="extension"') })).toThrow(/unsupported/i);
});

it('does not silently accept imports or chameleon includes', () => {
  const imported = schema('<xs:import namespace="urn:other" schemaLocation="other"/><xs:element name="doc" type="xs:string"/>');
  const importedModel = parse(imported, { other: schema('', 'targetNamespace="urn:other"') });
  expect(() => validateDocument(parseXMLDocument('<doc/>'), importedModel)).toThrow(/import/i);
  const main = schema('<xs:include schemaLocation="common"/><xs:element name="doc" type="xs:string"/>',
    'targetNamespace="urn:test"');
  expect(() => parse(main, { common: schema('') })).toThrow(/namespace/i);
});
