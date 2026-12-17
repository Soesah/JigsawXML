import { SchemaParser } from './parser/schema-parser';
import { validateDocument } from './schema-validation';
import { readFileSync } from 'node:fs';
import { NodeConfiguration } from '../node-config/node-configuration';

const xml = (source: string): Document => new DOMParser().parseFromString(source, 'application/xml');
const schema = (body: string, extra = '') => xml(
  `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" ${extra}>${body}</xs:schema>`,
);
const check = (xsd: Document, source: string) => validateDocument(xml(source), new SchemaParser().parse(xsd));

describe('document schema validation', () => {
  it('indexes global declarations without rescanning the schema root for every reference', () => {
    const names = Array.from({ length: 80 }, (_, i) => `item${i}`);
    const xsd = schema(`<xs:element name="doc"><xs:complexType><xs:choice maxOccurs="unbounded">
      ${names.map(name => `<xs:element ref="${name}"/>`).join('')}
      </xs:choice></xs:complexType></xs:element>
      ${names.map(name => `<xs:element name="${name}" type="xs:string"/>`).join('')}`);
    const reads = jest.spyOn(xsd.documentElement, 'childNodes', 'get');
    try {
      const parser = new SchemaParser();
      const parsed = parser.parse(xsd);
      expect(() => validateDocument(xml('<doc><item0/><item79>text</item79></doc>'), parsed)).not.toThrow();
      expect(reads.mock.calls.length).toBeLessThan(20);
      const replacement = parser.parse(schema('<xs:element name="other" type="xs:string"/>'));
      expect(() => validateDocument(xml('<other/>'), replacement)).not.toThrow();
      expect(() => validateDocument(xml('<doc/>'), replacement)).toThrow();
    } finally { reads.mockRestore(); }
  });

  it('denies abstract heads without substitutions in required, optional and choice content', () => {
    const head = '<xs:element name="disabled" abstract="true" type="xs:string"/>';
    const wrap = (particle: string) => schema(`${head}<xs:element name="doc"><xs:complexType>
      <xs:sequence>${particle}</xs:sequence></xs:complexType></xs:element>`);
    const required = wrap('<xs:element ref="disabled"/>');
    expect(() => check(required, '<doc><disabled>text</disabled></doc>')).toThrow();
    expect(() => check(required, '<doc/>')).toThrow();
    const optional = wrap('<xs:element ref="disabled" minOccurs="0"/>');
    expect(() => check(optional, '<doc/>')).not.toThrow();
    expect(() => check(optional, '<doc><disabled/></doc>')).toThrow();
    const choice = wrap('<xs:choice><xs:element ref="disabled"/><xs:element name="p" type="xs:string"/></xs:choice>');
    expect(() => check(choice, '<doc><p>text</p></doc>')).not.toThrow();
    expect(() => check(choice, '<doc><disabled/></doc>')).toThrow();
  });

  it('accepts notation metadata without enabling NOTATION-typed values', () => {
    const declaration = '<xs:notation name="png" public="-//Example//PNG//EN" system="image.png"/>';
    expect(() => check(schema(`${declaration}<xs:element name="doc" type="xs:string"/>`), '<doc/>')).not.toThrow();
    expect(() => check(schema(`${declaration}<xs:element name="doc"><xs:complexType>
      <xs:attribute name="format" type="xs:NOTATION"/></xs:complexType></xs:element>`), '<doc format="png"/>')).toThrow();
    for (const invalid of ['<xs:notation name="png"/>', declaration + declaration,
      '<xs:notation name="not:a:name" public="x"/>', '<xs:notation name="png" public="x"><xs:element name="x"/></xs:notation>']) {
      expect(() => new SchemaParser().parse(schema(invalid))).toThrow(/notation/);
    }
  });

  it('accepts the shipped recipe demo against its schema', () => {
    const xsd = xml(readFileSync('demo/recipe/recipe.xsd', 'utf8'));
    const document = readFileSync('demo/recipe/recipe.xml', 'utf8');
    expect(() => check(xsd, document)).not.toThrow();
  });

  it('accepts the article demo with nested mixed content and scoped row declarations', () => {
    const xsd = xml(readFileSync('demo/article/article.xsd', 'utf8'));
    const document = readFileSync('demo/article/article.xml', 'utf8');
    expect(() => check(xsd, document)).not.toThrow();
    expect(() => check(xsd, document.replace('<cell>Waarde B2</cell>', '<thcell>Waarde B2</thcell>'))).toThrow();
    expect(() => check(xsd, document.replace('colspan="2"', 'colspan="0"'))).toThrow(/at least 1/);
  });

  it('accepts recursive sections only after all parent body blocks', () => {
    const xsd = xml(readFileSync('demo/article/article.xsd', 'utf8'));
    const wrap = (content: string) => `<article><title>T</title><section><heading>A</heading>${content}</section></article>`;
    const nested = '<section><heading>B</heading><paragraph>B</paragraph><section><heading>C</heading><paragraph>C</paragraph></section></section>';
    expect(() => check(xsd, wrap(`<paragraph>A</paragraph>${nested}`))).not.toThrow();
    expect(() => check(xsd, wrap(`<paragraph>A</paragraph>${nested}<paragraph>Too late</paragraph>`))).toThrow();
    expect(() => check(xsd, wrap(nested))).toThrow();
  });

  it('configures article table metadata for the declared elements and span attributes', () => {
    const schema = new SchemaParser().parse(xml(readFileSync('demo/article/article.xsd', 'utf8')));
    const config = new NodeConfiguration(JSON.parse(readFileSync('demo/article/config.json', 'utf8')));
    expect(() => config.validateSchema(schema)).not.toThrow();
    for (const name of ['table', 'thead', 'tbody', 'row', 'thcell', 'cell']) {
      expect(schema.elements.some(element => element.name === name)).toBe(true);
      expect(config.getContextNodeHelp(name, null)).toBeTruthy();
    }
    for (const name of ['thcell', 'cell']) {
      const definitions = schema.elements.filter(element => element.name === name);
      expect(definitions.length).toBeGreaterThan(0);
      for (const attribute of ['colspan', 'rowspan']) {
        expect(definitions.every(element => element.attributes.some(item => item.name === attribute))).toBe(true);
        expect(config.getAttributeHelp(name, null, attribute, null)).toBeTruthy();
      }
    }
  });

  it('handles recursive named types without weakening validation', () => {
    const xsd = schema(`<xs:complexType name="Inline" mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded">
      <xs:element name="bold" type="Inline"/><xs:element name="italic" type="Inline"/>
    </xs:choice></xs:complexType><xs:element name="p" type="Inline"/>`);
    expect(() => check(xsd, '<p>text<bold>bold<italic>nested</italic></bold></p>')).not.toThrow();
    expect(() => check(xsd, '<p><bold><unknown/></bold></p>')).toThrow(/child/i);
  });

  it('validates named model group references, including nested groups and occurrences', () => {
    const xsd = schema(`
      <xs:group name="pair"><xs:sequence><xs:element name="a" type="xs:string"/>
        <xs:element name="b" type="xs:string"/></xs:sequence></xs:group>
      <xs:group name="items"><xs:choice><xs:group ref="t:pair"/><xs:element name="c" type="xs:string"/></xs:choice></xs:group>
      <xs:element name="doc"><xs:complexType><xs:group ref="t:items" minOccurs="1" maxOccurs="2"/></xs:complexType></xs:element>`,
    'targetNamespace="urn:test" xmlns:t="urn:test" elementFormDefault="qualified"');
    const doc = (body: string) => `<t:doc xmlns:t="urn:test">${body}</t:doc>`;
    expect(() => check(xsd, doc('<t:a/><t:b/><t:c/>'))).not.toThrow();
    expect(() => check(xsd, doc('<t:c/><t:a/><t:b/>'))).not.toThrow();
    expect(() => check(xsd, doc(''))).toThrow();
    expect(() => check(xsd, doc('<t:b/><t:a/>'))).toThrow();
    expect(() => check(xsd, doc('<t:c/><t:c/><t:c/>'))).toThrow();
  });

  it('enforces IDs across nested branches while validating repeated content models', () => {
    const xsd = schema(`
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element name="group" maxOccurs="unbounded"><xs:complexType><xs:sequence>
          <xs:element name="item" maxOccurs="unbounded"><xs:complexType>
            <xs:attribute name="id" type="xs:ID" use="required"/>
          </xs:complexType></xs:element>
        </xs:sequence></xs:complexType></xs:element>
      </xs:sequence></xs:complexType></xs:element>`);
    const valid = '<doc><group><item id="a"/><item id="b"/></group><group><item id="c"/></group></doc>';
    expect(() => check(xsd, valid)).not.toThrow();
    expect(() => check(xsd, valid.replace('id="c"', 'id="a"'))).toThrow(/duplicate.*ID/i);
    expect(() => check(xsd, valid.replace('<group><item id="c"/></group>', '<group/>'))).toThrow(/child order/i);
  });

  it.each([
    '<xs:group name="A"><xs:sequence><xs:group ref="A"/></xs:sequence></xs:group>',
    '<xs:group name="A"><xs:choice><xs:group ref="B"/></xs:choice></xs:group><xs:group name="B"><xs:sequence><xs:group ref="A"/></xs:sequence></xs:group>',
    '<xs:group name="A"><xs:sequence><xs:group ref="missing"/></xs:sequence></xs:group>',
    '<xs:group name="A"/><xs:group name="A"/>',
    '<xs:group name="A"><xs:sequence/><xs:choice/></xs:group>',
    '<xs:group name="A"><xs:sequence minOccurs="0"/></xs:group>',
    '<xs:group name="A"><xs:sequence><xs:group ref="A" name="invalid"/></xs:sequence></xs:group>',
  ])('rejects invalid model group declarations: %s', body => {
    expect(() => check(schema(`${body}<xs:element name="doc" type="xs:string"/>`), '<doc/>')).toThrow();
  });

  it('accepts an unused optional wildcard but rejects actual wildcard content', () => {
    const xsd = schema(`<xs:element name="doc"><xs:complexType><xs:sequence>
      <xs:element ref="foreign" minOccurs="0"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="foreign"><xs:complexType mixed="true"><xs:sequence>
        <xs:any processContents="skip" minOccurs="0" maxOccurs="unbounded"/>
      </xs:sequence></xs:complexType></xs:element>`);
    expect(() => check(xsd, '<doc/>')).not.toThrow();
    expect(() => check(xsd, '<doc><foreign/></doc>')).not.toThrow();
    expect(() => check(xsd, '<doc><foreign>Text</foreign></doc>')).not.toThrow();
    expect(() => check(xsd, '<doc><foreign><arbitrary/></foreign></doc>')).toThrow(/unsupported.*wildcard/i);
    const required = schema(`<xs:element name="doc"><xs:complexType><xs:sequence>
      <xs:any processContents="skip"/></xs:sequence></xs:complexType></xs:element>`);
    expect(() => check(required, '<doc/>')).toThrow(/wildcard/i);
    expect(() => check(required, '<doc><anything/></doc>')).toThrow(/wildcard/i);
  });

  it('checks declared child order when an optional wildcard is unused', () => {
    const xsd = schema(`<xs:element name="doc"><xs:complexType><xs:sequence>
      <xs:element name="a" type="xs:string"/>
      <xs:any processContents="skip" minOccurs="0"/>
      <xs:element name="b" type="xs:string"/>
    </xs:sequence></xs:complexType></xs:element>`);
    expect(() => check(xsd, '<doc><a/><b/></doc>')).not.toThrow();
    expect(() => check(xsd, '<doc><b/><a/></doc>')).toThrow();
    expect(() => check(xsd, '<doc><a/><unknown/><b/></doc>')).toThrow(/wildcard/i);
  });

  it('resolves nested attribute groups in complex and simple content with their original namespaces', () => {
    const xsd = schema(`
      <xs:attributeGroup name="common"><xs:attribute name="id" type="xs:positiveInteger" use="required"/></xs:attributeGroup>
      <xs:attributeGroup name="extra"><xs:attributeGroup ref="t:common"/><xs:attribute name="label" type="xs:string"/></xs:attributeGroup>
      <xs:complexType name="Base"><xs:attributeGroup ref="t:common"/></xs:complexType>
      <xs:complexType name="Extended"><xs:complexContent><xs:extension base="t:Base">
        <xs:attribute name="label" type="xs:string"/></xs:extension></xs:complexContent></xs:complexType>
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element name="item"><xs:complexType><xs:attributeGroup ref="t:extra"/></xs:complexType></xs:element>
        <xs:element name="value"><xs:complexType><xs:simpleContent><xs:extension base="xs:string">
          <xs:attributeGroup ref="t:common"/></xs:extension></xs:simpleContent></xs:complexType></xs:element>
        <xs:element name="extended" type="t:Extended"/>
      </xs:sequence></xs:complexType></xs:element>`,
    'targetNamespace="urn:test" xmlns:t="urn:test" elementFormDefault="qualified"');
    const valid = '<t:doc xmlns:t="urn:test"><t:item id="1" label="ok"/><t:value id="2">Text</t:value><t:extended id="3"/></t:doc>';
    expect(() => check(xsd, valid)).not.toThrow();
    expect(() => check(xsd, valid.replace(' id="1"', ''))).toThrow(/id/i);
    expect(() => check(xsd, valid.replace('id="2"', 'id="0"'))).toThrow(/at least 1/i);
    expect(() => check(xsd, valid.replace('label="ok"', 'unknown="x"'))).toThrow(/attribute/i);
  });

  it.each([
    '<xs:attributeGroup name="A"><xs:attributeGroup ref="A"/></xs:attributeGroup>',
    '<xs:attributeGroup name="A"><xs:attributeGroup ref="B"/></xs:attributeGroup><xs:attributeGroup name="B"><xs:attributeGroup ref="A"/></xs:attributeGroup>',
    '<xs:attributeGroup name="A"><xs:attributeGroup ref="missing"/></xs:attributeGroup>',
    '<xs:attributeGroup name="A"><xs:attribute name="a"/><xs:attribute name="a"/></xs:attributeGroup>',
    '<xs:attributeGroup name="A"><xs:anyAttribute/></xs:attributeGroup>',
    '<xs:attributeGroup name="A"/><xs:attributeGroup name="A"/>',
    '<xs:attributeGroup name="A"><xs:attributeGroup ref="A" minOccurs="0"/></xs:attributeGroup>',
    '<xs:attributeGroup name="A"><xs:attributeGroup ref="x:B" xmlns:x="urn:external"/></xs:attributeGroup>',
  ])('rejects invalid or unsupported attribute group declarations: %s', body => {
    expect(() => check(schema(`${body}<xs:element name="doc" type="xs:string"/>`), '<doc/>')).toThrow();
  });

  const documentSchema = schema(`
    <xs:element name="doc">
      <xs:complexType>
        <xs:sequence>
          <xs:element name="title" type="xs:string"/>
          <xs:choice minOccurs="1" maxOccurs="2">
            <xs:element name="count" type="xs:integer"/>
            <xs:element name="note" type="xs:string"/>
          </xs:choice>
        </xs:sequence>
        <xs:attribute name="id" type="xs:integer" use="required"/>
      </xs:complexType>
    </xs:element>`);

  it('accepts valid order, occurrences and metadata', () => {
    expect(() => check(documentSchema, '<doc id="3" xml:lang="en"><title>A</title><count>+2</count><note>B</note></doc>')).not.toThrow();
  });

  it.each([
    '<title/>',
    '<doc><title>A</title><count>1</count></doc>',
    '<doc id="x"><title>A</title><count>1</count></doc>',
    '<doc id="1" extra="x"><title>A</title><count>1</count></doc>',
    '<doc id="1"><count>1</count><title>A</title></doc>',
    '<doc id="1"><title>A</title></doc>',
    '<doc id="1"><title>A</title><count>1</count><count>2</count><count>3</count></doc>',
    '<doc id="1"><title>A</title><other/></doc>',
    '<doc id="1"><title>A</title><count>1.2</count></doc>',
    '<doc id="1">unexpected<title>A</title><count>1</count></doc>',
    '<doc id="1"><title><count>1</count></title><count>1</count></doc>',
  ])('rejects invalid input %s', (source) => {
    expect(() => check(documentSchema, source)).toThrow();
  });

  it('checks namespaces on roots, children and attributes', () => {
    const namespaced = schema(`
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element name="child" type="xs:string"/>
      </xs:sequence><xs:attribute name="a" type="xs:string" use="required"/></xs:complexType></xs:element>`,
    'targetNamespace="urn:test" elementFormDefault="qualified" attributeFormDefault="qualified"');
    expect(() => check(namespaced, '<t:doc xmlns:t="urn:test" t:a="x"><t:child/></t:doc>')).not.toThrow();
    expect(() => check(namespaced, '<doc a="x"><child/></doc>')).toThrow();
    expect(() => check(namespaced, '<t:doc xmlns:t="urn:test" a="x"><t:child/></t:doc>')).toThrow();
    expect(() => check(namespaced, '<t:doc xmlns:t="urn:test" t:a="x"><child/></t:doc>')).toThrow();
  });

  it('handles empty and mixed complex content', () => {
    const xsd = schema(`
      <xs:element name="doc"><xs:complexType mixed="true"><xs:sequence>
        <xs:element name="empty"><xs:complexType/></xs:element>
      </xs:sequence></xs:complexType></xs:element>`);
    expect(() => check(xsd, '<doc>before<empty/>after</doc>')).not.toThrow();
    expect(() => check(xsd, '<doc><empty>text</empty></doc>')).toThrow();
  });

  it('validates same-named local declarations against their parent context', () => {
    const xsd = schema(`
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element name="a"><xs:complexType><xs:sequence><xs:element name="item" type="xs:string"/></xs:sequence></xs:complexType></xs:element>
        <xs:element name="b"><xs:complexType><xs:sequence><xs:element name="item" type="xs:integer"/></xs:sequence></xs:complexType></xs:element>
      </xs:sequence></xs:complexType></xs:element>`);
    expect(() => check(xsd, '<doc><a><item>text</item></a><b><item>1</item></b></doc>')).not.toThrow();
    expect(() => check(xsd, '<doc><a><item>text</item></a><b><item>text</item></b></doc>')).toThrow(/integer/i);
  });

  it('refuses same-named declarations ambiguous within one parent', () => {
    const xsd = schema(`<xs:element name="doc"><xs:complexType><xs:choice>
      <xs:element name="item" type="xs:string"/>
      <xs:element name="item" type="xs:integer"/>
    </xs:choice></xs:complexType></xs:element>`);
    expect(() => check(xsd, '<doc><item>1</item></doc>')).toThrow(/child/i);
  });
});

describe('simple types', () => {
  it('validates positive integers in elements and attributes using exact integer arithmetic', () => {
    const xsd = schema(`<xs:simpleType name="Positive"><xs:restriction base="xs:positiveInteger">
      <xs:maxInclusive value="999999999999999999999999"/></xs:restriction></xs:simpleType>
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element name="value" type="Positive"/>
      </xs:sequence><xs:attribute name="span" type="xs:positiveInteger" use="required"/></xs:complexType></xs:element>`);
    expect(() => check(xsd, '<doc span="+002"><value>999999999999999999999999</value></doc>')).not.toThrow();
    for (const value of ['0', '-1', '1.0', '9999999999999999999999999']) {
      expect(() => check(xsd, `<doc span="1"><value>${value}</value></doc>`)).toThrow();
    }
    expect(() => check(xsd, '<doc span="0"><value>1</value></doc>')).toThrow();
  });

  it('checks anyURI restrictions with collapsed whitespace without rewriting XML values', () => {
    const xsd = schema(`<xs:simpleType name="Link"><xs:restriction base="xs:anyURI">
      <xs:enumeration value="relative path"/></xs:restriction></xs:simpleType>
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element name="uri" type="Link"/>
      </xs:sequence><xs:attribute name="href" type="xs:anyURI"/></xs:complexType></xs:element>`);
    expect(() => check(xsd, '<doc href="../a path"><uri>  relative   path </uri></doc>')).not.toThrow();
    expect(() => check(xsd, '<doc><uri>other</uri></doc>')).toThrow(/enumeration/);
  });
  it('checks boolean attribute lexical values and rejects unsupported boolean constructs', () => {
    const xsd = schema(`<xs:simpleType name="Flag"><xs:restriction base="xs:boolean"/></xs:simpleType>
      <xs:element name="doc"><xs:complexType>
        <xs:attribute name="flag" type="Flag" use="required"/>
      </xs:complexType></xs:element>`);
    for (const value of ['true', 'false', '1', '0', ' true ']) {
      expect(() => check(xsd, `<doc flag="${value}"/>`)).not.toThrow();
    }
    for (const value of ['', 'TRUE', 'yes', '2', 'tr ue']) {
      expect(() => check(xsd, `<doc flag="${value}"/>`)).toThrow(/boolean/);
    }
    expect(() => check(xsd, '<doc/>')).toThrow(/required/);
    const defaulted = schema(`<xs:element name="doc"><xs:complexType>
      <xs:attribute name="flag" type="xs:boolean" default="true"/>
      </xs:complexType></xs:element>`);
    expect(() => check(defaulted, '<doc/>')).not.toThrow();
    expect(() => check(defaulted, '<doc flag="false"/>')).not.toThrow();
    expect(() => check(defaulted, '<doc flag="invalid"/>')).toThrow(/boolean/);
    const fixed = schema(`<xs:element name="doc"><xs:complexType>
      <xs:attribute name="flag" type="xs:boolean" fixed="false"/>
      </xs:complexType></xs:element>`);
    expect(() => check(fixed, '<doc/>')).not.toThrow();
    expect(() => check(fixed, '<doc flag="0"/>')).not.toThrow();
    expect(() => check(fixed, '<doc flag="true"/>')).toThrow(/fixed/i);
    const facets = schema(`<xs:element name="doc"><xs:complexType><xs:attribute name="flag">
      <xs:simpleType><xs:restriction base="xs:boolean"><xs:enumeration value="true"/></xs:restriction></xs:simpleType>
      </xs:attribute></xs:complexType></xs:element>`);
    expect(() => check(facets, '<doc flag="true"/>')).toThrow(/unsupported boolean facet/i);
  });

  it('validates fixed elements and attributes in their supported value spaces', () => {
    const xsd = schema(`<xs:element name="doc"><xs:complexType><xs:sequence>
      <xs:element name="number" type="xs:integer" fixed="+001"/>
      <xs:element name="text" type="xs:string" fixed="hello"/>
      <xs:element name="uri" type="xs:anyURI" fixed="a b"/>
      </xs:sequence><xs:attribute name="amount" type="xs:decimal" fixed="001.200"/>
      <xs:attribute name="flag" type="xs:boolean" fixed="true" use="required"/>
      </xs:complexType></xs:element>`);
    expect(() => check(xsd, '<doc flag="1" amount="+1.2"><number>1</number><text>hello</text><uri> a  b </uri></doc>')).not.toThrow();
    expect(() => check(xsd, '<doc flag="true"><number/><text/><uri/></doc>')).not.toThrow();
    expect(() => check(xsd, '<doc flag="0"><number/><text/><uri/></doc>')).toThrow(/fixed/);
    expect(() => check(xsd, '<doc flag="1" amount="1.2001"><number/><text/><uri/></doc>')).toThrow(/fixed/);
    expect(() => check(xsd, '<doc flag="1"><number>2</number><text/><uri/></doc>')).toThrow(/fixed/);
    expect(() => check(xsd, '<doc flag="1"><number/><text> hello </text><uri/></doc>')).toThrow(/fixed/);
    expect(() => check(xsd, '<doc><number/><text/><uri/></doc>')).toThrow(/required/);
  });

  it('resolves fixed values on global references and rejects invalid or unsupported constraints', () => {
    const xsd = schema(`<xs:attribute name="a" type="xs:integer" fixed="01"/>
      <xs:element name="item" type="xs:string" fixed="yes"/>
      <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="item"/></xs:sequence>
      <xs:attribute ref="a" fixed="+1"/></xs:complexType></xs:element>`);
    expect(() => check(xsd, '<doc a="1"><item>yes</item></doc>')).not.toThrow();
    expect(() => check(xsd, '<doc a="2"><item/></doc>')).toThrow(/fixed/);
    expect(() => check(xsd, '<doc><item>no</item></doc>')).toThrow(/fixed/);
    expect(() => check(schema('<xs:element name="doc" type="xs:integer" fixed="bad"/>'), '<doc/>')).toThrow(/fixed/);
    expect(() => check(schema('<xs:element name="doc"><xs:complexType><xs:attribute name="a" type="xs:date" fixed="2025-01-01"/></xs:complexType></xs:element>'), '<doc/>')).toThrow(/unsupported fixed/i);
    expect(() => check(schema('<xs:element name="doc"><xs:complexType><xs:attribute name="a" type="xs:string" fixed="a" default="b"/></xs:complexType></xs:element>'), '<doc/>')).toThrow(/conflicting/i);
    expect(() => check(schema('<xs:attribute name="a" type="xs:integer" fixed="1"/><xs:element name="doc"><xs:complexType><xs:attribute ref="a" fixed="2"/></xs:complexType></xs:element>'), '<doc/>')).toThrow(/conflicting fixed/i);
  });

  it('validates XML name types, language unions and document-wide IDs', () => {
    const xsd = schema(`<xs:simpleType name="Lang"><xs:union memberTypes="xs:language">
        <xs:simpleType><xs:restriction base="xs:string"><xs:enumeration value=""/></xs:restriction></xs:simpleType>
      </xs:union></xs:simpleType>
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element name="item" minOccurs="0" maxOccurs="unbounded"><xs:complexType>
          <xs:attribute name="id" type="xs:ID" use="required"/>
          <xs:attribute name="token" type="xs:NMTOKEN"/>
          <xs:attribute name="lang" type="Lang"/>
        </xs:complexType></xs:element>
      </xs:sequence></xs:complexType></xs:element>`);
    expect(() => check(xsd, '<doc><item id="café" token="a:b" lang="en-US"/><item id="other" lang=""/></doc>')).not.toThrow();
    expect(() => check(xsd, '<doc><item id="1bad"/></doc>')).toThrow(/NCName/i);
    expect(() => check(xsd, '<doc><item id="a" token="bad token"/></doc>')).toThrow(/NMTOKEN/i);
    expect(() => check(xsd, '<doc><item id="a" lang="en_US"/></doc>')).toThrow(/union/i);
    expect(() => check(xsd, '<doc><item id="same"/><item id="same"/></doc>')).toThrow(/duplicate.*ID/i);
  });

  it.each([
    ['decimal', ['0', '-.25', '+12345678901234567890.123456789', '1.', ' 12.50 '], ['', '.', '1e2', 'NaN']],
    ['float', ['0', '-0', '1.2E-3', 'INF', '-INF', 'NaN', '1e9999'], ['', '+INF', 'infinity', '1e', '1,5']],
    ['duration', ['P0D', '-P1Y13M', 'PT1.0000000001S', 'P2DT50H'], ['', 'P', 'PT', 'P1DT', 'P1.5D', 'PT.5S']],
    ['date', ['2000-02-29', '-0001-02-29', '123456789012-12-31Z', '2024-01-01+14:00'],
      ['', '0000-01-01', '02024-01-01', '1900-02-29', '2024-04-31', '2024-01-01+14:01']],
    ['dateTime', ['2000-02-29T24:00:00.000-14:00', '2024-12-31T23:59:59.123456789Z'],
      ['', '2024-02-30T00:00:00', '2024-01-01T24:00:00.1', '2024-01-01T00:00:00+15:00', '2024-01-01']],
    ['time', ['00:00:00', '24:00:00.000Z', '23:59:59.123456789+05:30'],
      ['', '24:00:01', '24:00:00.01', '12:60:00', '12:00:60', '12:00:00-14:01']],
  ])('validates xs:%s attribute lexical forms without normalizing them', (type, valid, invalid) => {
    const xsd = schema(`<xs:element name="doc"><xs:complexType>
      <xs:attribute name="value" type="xs:${type}" use="required"/>
    </xs:complexType></xs:element>`);
    for (const value of valid) expect(() => check(xsd, `<doc value="${value}"/>`)).not.toThrow();
    for (const value of invalid) expect(() => check(xsd, `<doc value="${value}"/>`)).toThrow();
    expect(() => check(xsd, '<doc/>')).toThrow(/required/);
  });

  it('collapses token values for validation without changing their serialized spelling', () => {
    const xsd = schema(`<xs:element name="doc"><xs:complexType><xs:attribute name="value"><xs:simpleType>
      <xs:restriction base="xs:token"><xs:enumeration value="first second"/></xs:restriction>
      </xs:simpleType></xs:attribute></xs:complexType></xs:element>`);
    const document = xml('<doc value="  first   second  "/>');
    validateDocument(document, new SchemaParser().parse(xsd));
    expect(document.documentElement.getAttribute('value')).toBe('  first   second  ');
    expect(() => check(xsd, '<doc value="first third"/>')).toThrow(/enumeration/);
  });

  it('checks single and list ID references against the complete document, including forward references', () => {
    const xsd = schema(`<xs:element name="doc"><xs:complexType><xs:sequence>
      <xs:element name="item" maxOccurs="unbounded"><xs:complexType>
      <xs:attribute name="id" type="xs:ID"/><xs:attribute name="ref" type="xs:IDREF"/>
      <xs:attribute name="refs" type="xs:IDREFS"/></xs:complexType></xs:element>
      </xs:sequence></xs:complexType></xs:element>`);
    expect(() => check(xsd, '<doc><item ref="later" refs="later  earlier" id="earlier"/><item id="later"/></doc>')).not.toThrow();
    for (const attrs of ['ref="missing"', 'refs="exists missing"', 'refs=""', 'ref="bad:name"', 'refs="exists 2bad"']) {
      expect(() => check(xsd, `<doc><item id="exists" ${attrs}/></doc>`)).toThrow(/reference|XML name|NCName/i);
    }
    for (const constraint of ['default', 'fixed']) {
      expect(() => check(schema(`<xs:element name="doc"><xs:complexType>
        <xs:attribute name="ref" type="xs:IDREF" ${constraint}="target"/>
        </xs:complexType></xs:element>`), '<doc/>')).toThrow(/ID reference values/);
    }
  });

  it('counts list items rather than characters in token-list facets', () => {
    const xsd = schema(`<xs:element name="doc"><xs:complexType><xs:attribute name="value"><xs:simpleType>
      <xs:restriction base="xs:NMTOKENS"><xs:length value="2"/></xs:restriction>
      </xs:simpleType></xs:attribute></xs:complexType></xs:element>`);
    expect(() => check(xsd, '<doc value=" first:token  second "/>')).not.toThrow();
    for (const value of ['', 'one', 'one two three', 'one !bad']) {
      expect(() => check(xsd, `<doc value="${value}"/>`)).toThrow();
    }
  });

  it('accepts named attribute aliases and explicitly rejects unsupported extended facets and element values', () => {
    const alias = schema(`<xs:simpleType name="Money"><xs:restriction base="xs:decimal"/></xs:simpleType>
      <xs:element name="doc"><xs:complexType><xs:attribute name="price" type="Money"/></xs:complexType></xs:element>`);
    expect(() => check(alias, '<doc price="123.4500"/>')).not.toThrow();
    for (const type of ['decimal', 'float', 'duration', 'dateTime', 'time', 'date']) {
      const facets = schema(`<xs:element name="doc"><xs:complexType><xs:attribute name="value">
        <xs:simpleType><xs:restriction base="xs:${type}"><xs:enumeration value="0"/></xs:restriction></xs:simpleType>
      </xs:attribute></xs:complexType></xs:element>`);
      expect(() => check(facets, '<doc/>')).toThrow(/unsupported facet/i);
      expect(() => check(schema(`<xs:element name="doc" type="xs:${type}"/>`), '<doc/>')).toThrow(/unsupported/i);
    }
  });
  const facets = schema(`
    <xs:simpleType name="Word"><xs:restriction base="xs:string">
      <xs:minLength value="2"/><xs:maxLength value="3"/>
      <xs:enumeration value="hi"/><xs:enumeration value="😀x"/>
    </xs:restriction></xs:simpleType>
    <xs:simpleType name="Bounded"><xs:restriction base="xs:integer">
      <xs:minExclusive value="9007199254740992"/><xs:maxInclusive value="9007199254740994"/>
    </xs:restriction></xs:simpleType>
    <xs:element name="doc"><xs:complexType><xs:sequence>
      <xs:element name="word" type="Word"/>
      <xs:element name="number" type="Bounded"/>
    </xs:sequence><xs:attribute name="code" use="required"><xs:simpleType><xs:restriction base="xs:string">
      <xs:length value="2"/>
    </xs:restriction></xs:simpleType></xs:attribute></xs:complexType></xs:element>`);

  it('validates named and inline element/attribute facets using exact integer arithmetic', () => {
    expect(() => check(facets, '<doc code="ok"><word>😀x</word><number>9007199254740993</number></doc>')).not.toThrow();
    for (const source of [
      '<doc code="x"><word>hi</word><number>9007199254740993</number></doc>',
      '<doc code="ok"><word>no</word><number>9007199254740993</number></doc>',
      '<doc code="ok"><word>hi</word><number>9007199254740992</number></doc>',
      '<doc code="ok"><word>hi</word><number>9007199254740995</number></doc>',
    ]) expect(() => check(facets, source)).toThrow();
  });

  it('applies all restrictions in a derived type and compares numeric enumerations by value', () => {
    const xsd = schema(`
      <xs:simpleType name="Base"><xs:restriction base="xs:integer"><xs:minInclusive value="2"/><xs:maxExclusive value="5"/></xs:restriction></xs:simpleType>
      <xs:simpleType name="Derived"><xs:restriction base="Base"><xs:enumeration value="+03"/></xs:restriction></xs:simpleType>
      <xs:element name="value" type="Derived"/>`);
    expect(() => check(xsd, '<value>3</value>')).not.toThrow();
    expect(() => check(xsd, '<value>4</value>')).toThrow();
    expect(() => check(xsd, '<value> 3</value>')).toThrow();
  });

  it('explicitly rejects unsupported facets and types', () => {
    for (const xsd of [
      schema('<xs:element name="x"><xs:simpleType><xs:restriction base="xs:string"><xs:pattern value="[a-z]+"/></xs:restriction></xs:simpleType></xs:element>'),
      schema('<xs:element name="x" type="xs:boolean"/>'),
      schema('<xs:element name="x" type="xs:string" nillable="true"/>'),
      schema('<xs:element name="x" type="xs:string"/><xs:simpleType name="Unused"><xs:restriction base="xs:string"><xs:pattern value="x"/></xs:restriction></xs:simpleType>'),
    ]) expect(() => check(xsd, '<x/>')).toThrow(/unsupported|not supported/i);
  });
});

describe('simpleContent', () => {
  it('validates text and required attributes in extensions', () => {
    const xsd = schema(`
      <xs:simpleType name="Quantity"><xs:restriction base="xs:integer"><xs:minInclusive value="1"/></xs:restriction></xs:simpleType>
      <xs:complexType name="WithUnit"><xs:simpleContent><xs:extension base="Quantity">
        <xs:attribute name="unit" type="xs:string" use="required"/>
      </xs:extension></xs:simpleContent></xs:complexType>
      <xs:element name="quantity" type="WithUnit"/>`);
    expect(() => check(xsd, '<quantity unit="kg">2</quantity>')).not.toThrow();
    expect(() => check(xsd, '<quantity unit="kg">0</quantity>')).toThrow();
    expect(() => check(xsd, '<quantity>2</quantity>')).toThrow();
    expect(() => check(xsd, '<quantity unit="kg"><nested/></quantity>')).toThrow();
  });

  it('validates restrictions of attribute-free simpleContent bases', () => {
    const xsd = schema(`
      <xs:complexType name="Base"><xs:simpleContent><xs:extension base="xs:string"/></xs:simpleContent></xs:complexType>
      <xs:complexType name="Limited"><xs:simpleContent><xs:restriction base="Base"><xs:maxLength value="3"/></xs:restriction></xs:simpleContent></xs:complexType>
      <xs:element name="value" type="Limited"/>`);
    expect(() => check(xsd, '<value>abc</value>')).not.toThrow();
    expect(() => check(xsd, '<value>abcd</value>')).toThrow();
  });
});
