import { ComplexDocument } from '../document/complex-document';
import { NodeConfiguration } from '../node-config/node-configuration';
import { parseXMLDocument } from './dom.util';
import { countBlockNodes } from './block-node-count';

const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:d="urn:blocks" targetNamespace="urn:blocks">
  <xs:element name="doc"><xs:complexType><xs:sequence>
    <xs:element ref="d:p" minOccurs="0" maxOccurs="unbounded"/>
    <xs:element name="p" type="xs:string" minOccurs="0" maxOccurs="unbounded"/>
    <xs:element ref="d:em" minOccurs="0"/><xs:element name="unknown" type="xs:string" minOccurs="0"/>
  </xs:sequence></xs:complexType></xs:element>
  <xs:element name="p" type="xs:string"/>
  <xs:element name="em" type="xs:string"/>
</xs:schema>`;

function setup() {
  const doc = new ComplexDocument(parseXMLDocument('<d:doc xmlns:d="urn:blocks"><d:p>One</d:p><d:p>Two</d:p>' +
    '<p>Three</p><!--metadata--><d:em>Inline</d:em><unknown>Unknown</unknown></d:doc>'), parseXMLDocument(schema));
  const config = new NodeConfiguration({ nodes: [
    { node: 'p', namespaceURI: 'urn:blocks', name: 'Paragraph' },
    { node: 'p', namespaceURI: null, name: 'Other paragraph' },
  ], mappings: { paragraph: { name: 'p', namespaceURI: 'urn:blocks' }, bold: { name: 'em', namespaceURI: 'urn:blocks' } } });
  const content = document.createElement('div');
  document.body.append(content);
  return { doc, config, content };
}

afterEach(() => document.body.replaceChildren());

it('counts model nodes once by expanded name, using block roles and excluding inline/generated output', () => {
  const { doc, config, content } = setup();
  const [first, second, other, inline, unknown] = doc.root.elementChildNodes;
  content.innerHTML = `<h1>Generated heading</h1><p data-editor-node-id="${first.uuid}">One</p>
    <p data-editor-node-id="${first.uuid}">Repeated presentation</p>
    <section data-editor-node-id="${other.uuid}">Three</section>
    <div data-editor-node-id="${inline.uuid}">Inline role in a block wrapper</div>
    <span data-editor-node-id="${unknown.uuid}">Unknown</span>`;
  expect(countBlockNodes(doc.root, config, content)).toEqual([
    { name: 'p', namespaceURI: 'urn:blocks', label: 'Paragraph', count: 2 },
    { name: 'p', namespaceURI: null, label: 'Other paragraph', count: 1 },
  ]);
  doc.root.setChildNodes(doc.root.childNodes.filter(node => node !== second));
  expect(countBlockNodes(doc.root, config, content)[0].count).toBe(1);
});

it('omits unknown or conflicting displays while retaining configured block counts without rendered output', () => {
  const { doc, config, content } = setup();
  const unknown = doc.root.elementChildNodes.at(-1)!;
  content.innerHTML = `<div data-editor-node-id="${unknown.uuid}">Block</div><span data-editor-node-id="${unknown.uuid}">Inline</span>`;
  expect(countBlockNodes(doc.root, config, content)).toEqual([
    { name: 'p', namespaceURI: 'urn:blocks', label: 'Paragraph', count: 2 },
  ]);
  expect(countBlockNodes(doc.root, new NodeConfiguration([]), null)).toEqual([]);
});

it('does not infer an inline child of mixed XML content as a block from its presentation wrapper', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType mixed="true"><xs:sequence>
      <xs:element name="em" type="xs:string"/>
    </xs:sequence></xs:complexType></xs:element></xs:schema>`;
  const doc = new ComplexDocument(parseXMLDocument('<doc>Before <em>inline</em> after</doc>'), parseXMLDocument(xsd));
  const content = document.createElement('div');
  content.innerHTML = `<div data-editor-node-id="${doc.root.firstElementChild.uuid}">inline</div>`;
  expect(countBlockNodes(doc.root, new NodeConfiguration([]), content)).toEqual([]);
});
