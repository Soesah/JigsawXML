import { ComplexDocument } from './complex-document';
import { createInsertableNode } from './insertable-nodes';
import { ComplexNode } from './elements/complex-node';
import { parseXMLDocument } from '../util/dom.util';

const model = (choice: string, paragraphType = 'xs:string') => new ComplexDocument(
  parseXMLDocument('<root/>'),
  parseXMLDocument(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="root"><xs:complexType><xs:sequence>
      <xs:element ref="candidate" minOccurs="0"/>
    </xs:sequence></xs:complexType></xs:element>
    <xs:element name="candidate"><xs:complexType><xs:choice>${choice}</xs:choice></xs:complexType></xs:element>
    <xs:element name="wrapper"><xs:complexType><xs:sequence><xs:element ref="p"/></xs:sequence></xs:complexType></xs:element>
    <xs:element name="p" type="${paragraphType}"/><xs:element name="other" type="xs:string"/>
  </xs:schema>`),
);

it('stops recursive choice exploration once the preferred default is irreversibly ambiguous', () => {
  const document = model('<xs:element ref="wrapper"/><xs:element ref="other"/><xs:element ref="p"/>');
  const preferred = { name: 'p', namespaceURI: null };
  const calls: string[] = [];
  const create = (name: string, parent: ComplexNode, ancestors: string[], namespaceURI: string | null): ComplexNode | null => {
    calls.push(name);
    return createInsertableNode(document.schema, name, parent, ancestors, namespaceURI, create, preferred);
  };
  expect(createInsertableNode(document.schema, 'candidate', document.root, [], null, create, preferred)).toBeNull();
  expect(calls).toEqual(['p', 'wrapper', 'p']);
});

it('preserves the unique preferred choice regardless of declaration order', () => {
  const document = model('<xs:element ref="other"/><xs:element ref="p"/>');
  const node = createInsertableNode(document.schema, 'candidate', document.root, [], null, undefined,
    { name: 'p', namespaceURI: null });
  expect(node?.elementChildNodes.map(child => child.name)).toEqual(['p']);
  expect(createInsertableNode(document.schema, 'candidate', document.root)).toBeNull();
});

it('uses the sole viable alternative when the preferred element cannot be initialized', () => {
  const document = model('<xs:element ref="p"/><xs:element ref="other"/>', 'xs:integer');
  const node = createInsertableNode(document.schema, 'candidate', document.root, [], null, undefined,
    { name: 'p', namespaceURI: null });
  expect(node?.elementChildNodes.map(child => child.name)).toEqual(['other']);
});
