import { ComplexDocument } from '../document/complex-document';
import { parseXMLDocument } from '../util/dom.util';
import { DOMRenderer, DOMRendererHandlers } from './dom-renderer';

const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="doc"><xs:complexType><xs:sequence>
    <xs:element ref="p"/>
  </xs:sequence><xs:attribute name="id" type="xs:string"/></xs:complexType></xs:element>
  <xs:element name="p"><xs:complexType mixed="true"><xs:sequence>
    <xs:element ref="b" minOccurs="0"/>
  </xs:sequence></xs:complexType></xs:element>
  <xs:element name="b" type="xs:string"/>
</xs:schema>`;

function setup() {
  const model = new ComplexDocument(parseXMLDocument('<doc id="one"><p>Hello <b>world</b></p></doc>'),
    parseXMLDocument(schema));
  const root = model.root;
  const paragraph = root.firstElementChild;
  const bold = paragraph.firstElementChild;
  const handlers: DOMRendererHandlers = {
    keydown: jest.fn(), input: jest.fn(), paste: jest.fn(), beforeInput: jest.fn(),
    compositionStart: jest.fn(), compositionEnd: jest.fn(),
    editAttribute: jest.fn(), attributeLabel: () => 'Edit id',
  };
  const render = (source: string) => new DOMRenderer(model).render(parseXMLDocument(source).documentElement, handlers);
  return { root, paragraph, bold, handlers, render };
}

it('preserves mapped XHTML text, safe editing and event handlers', () => {
  const { root, paragraph, bold, handlers, render } = setup();
  const output = render(`<main xmlns="http://www.w3.org/1999/xhtml"><?editor-id ${root.uuid}?>
    <p title="greeting"><?editor-id ${paragraph.uuid}?>Hello <strong><?editor-id ${bold.uuid}?>world</strong></p>
  </main>`);
  const p = output.querySelector('p')!;
  const strong = output.querySelector('strong')!;
  expect(p.namespaceURI).toBe('http://www.w3.org/1999/xhtml');
  expect(p.getAttribute('title')).toBe('greeting');
  expect(p.textContent).toBe('Hello world');
  expect(p.getAttribute('contenteditable')).toBe('true');
  expect(strong.getAttribute('contenteditable')).toBe('true');
  p.dispatchEvent(new Event('input'));
  p.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  expect(handlers.input).toHaveBeenCalledTimes(1);
  expect(handlers.keydown).toHaveBeenCalledTimes(1);
});

it('does not enable editing for duplicate mappings or transformed text', () => {
  const { root, paragraph, bold, render } = setup();
  const output = render(`<main><?editor-id ${root.uuid}?>
    <p><?editor-id ${paragraph.uuid}?>Changed <strong><?editor-id ${bold.uuid}?>world</strong></p>
    <p><?editor-id ${paragraph.uuid}?>Hello <strong><?editor-id ${bold.uuid}?>world</strong></p>
  </main>`);
  expect(Array.from(output.querySelectorAll('p,strong')).every((element) =>
    element.getAttribute('contenteditable') === 'false')).toBe(true);
});

it('opens a supported mapped attribute with mouse and keyboard', () => {
  const { root, handlers, render } = setup();
  const output = render(`<main><?editor-id ${root.uuid}?><span data-jigsaw-edit-attribute="id">one</span></main>`);
  const attribute = output.querySelector('span')!;
  expect(attribute.getAttribute('aria-label')).toBe('Edit id');
  expect(attribute.getAttribute('role')).toBe('button');
  attribute.dispatchEvent(new MouseEvent('click'));
  attribute.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  expect(handlers.editAttribute).toHaveBeenCalledTimes(2);
  expect(handlers.editAttribute).toHaveBeenCalledWith(root, expect.objectContaining({ name: 'id', value: 'one' }));
});
