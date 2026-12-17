import { completeChildren, supplyChildren } from './child-construction';
import { ComplexDocument } from './complex-document';
import { ComplexText } from './elements/complex-text';
import { parseXMLDocument } from '../util/dom.util';

const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="section"><xs:complexType><xs:sequence>
    <xs:element ref="heading"/><xs:element ref="p"/><xs:element ref="section" minOccurs="0" maxOccurs="unbounded"/>
  </xs:sequence></xs:complexType></xs:element>
  <xs:element name="heading" type="xs:string"/>
  <xs:element name="p"><xs:complexType mixed="true"><xs:attribute name="id" type="xs:ID"/></xs:complexType></xs:element>
</xs:schema>`;
const model = (source = '<section><heading/><p/></section>') =>
  new ComplexDocument(parseXMLDocument(source), parseXMLDocument(xsd));

it('retains default-child identity while fitting supplied headings and sections into schema order', () => {
  const document = model();
  const root = document.root;
  const paragraph = root.elementChildNodes[1];
  const heading = document.parseComplexNode(parseXMLDocument('<heading>Parent</heading>').documentElement, root, 0);
  const section = document.parseComplexNode(
    parseXMLDocument('<section><heading>Child</heading><p/></section>').documentElement, root, 0);
  const result = supplyChildren(root, [heading, section], () => null);
  expect(result).toEqual({ children: [heading, paragraph, section] });
  expect(paragraph.parentNode).toBe(root);
  expect(new XMLSerializer().serializeToString(document.getXML())).toBe('<section><heading/><p/></section>');
});

it.each(['<p>Keep</p>', '<p id="keep"/>', '<p><!--keep--></p>', '<p><?keep value?></p>', '<p><![CDATA[]]></p>'])(
  'does not replace protected matching defaults: %s', content => {
    const source = `<section><heading/>${content}</section>`;
    const document = model(source);
    const root = document.root;
    const paragraph = root.elementChildNodes[1];
    const replacement = document.parseComplexNode(parseXMLDocument('<p>New</p>').documentElement, root, 0);
    expect(supplyChildren(root, [replacement], () => null))
      .toHaveProperty('error', expect.stringContaining('protected'));
    expect(root.elementChildNodes[1]).toBe(paragraph);
    expect(paragraph.parentNode).toBe(root);
    expect(new XMLSerializer().serializeToString(document.getXML())).toBe(source);
  });

it('does not treat non-XML whitespace as ignorable element-only content', () => {
  const document = model();
  expect(completeChildren(document.root, [new ComplexText('\u00a0', document.root, 0), ...document.root.childNodes], () => null))
    .toHaveProperty('error');
});

it.each(['default', 'preserve'])('respects xml:space="%s" when determining whether child placement is ambiguous', space => {
  const document = model(`<section xml:space="${space}"><heading/><p/> </section>`);
  const root = document.root;
  const result = completeChildren(root, [root.firstElementChild, root.childNodes.at(-1)!],
    name => name === 'p' ? document.parseComplexNode(parseXMLDocument('<p/>').documentElement, root, 0) : null);
  if (space === 'preserve') expect(result).toHaveProperty('error', expect.stringContaining('ambiguous'));
  else expect(result).toHaveProperty('children');
});
