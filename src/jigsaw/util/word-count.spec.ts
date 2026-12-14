import { ComplexDocument } from '../document/complex-document';
import { parseXMLDocument } from './dom.util';
import { countDocumentWords } from './word-count';

it('counts XML text across inline markup without counting attributes or joining block elements', () => {
  const schema = parseXMLDocument(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType><xs:sequence>
      <xs:element ref="p" minOccurs="0" maxOccurs="unbounded"/>
    </xs:sequence></xs:complexType></xs:element>
    <xs:element name="p"><xs:complexType mixed="true"><xs:sequence>
      <xs:element ref="b" minOccurs="0" maxOccurs="unbounded"/>
    </xs:sequence></xs:complexType></xs:element>
    <xs:element name="b" type="xs:string"/>
  </xs:schema>`);
  const xml = parseXMLDocument('<doc xml:lang="nl"><p>hel<b>lo</b> world</p><p>bye</p></doc>');
  const document = new ComplexDocument(xml, schema);
  expect(countDocumentWords(document.root).words).toBe(3);
});
