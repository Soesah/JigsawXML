import { ComplexDocument } from '../document/complex-document';
import { parseXMLDocument } from '../util/dom.util';
import { DOMRenderer, DOMRendererHandlers } from './dom-renderer';
import { ComplexNode } from '../document/elements/complex-node';
import { NodeConfiguration } from '../node-config/node-configuration';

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
  const renderer = new DOMRenderer(model);
  const render = (source: string) => renderer.render(parseXMLDocument(source).documentElement, handlers);
  return { model, root, paragraph, bold, handlers, render };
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

it('rebuilds its model lookup for each render after replacing a node', () => {
  const { root, paragraph, bold, render } = setup();
  const old = `<p><?editor-id ${paragraph.uuid}?>Hello <strong><?editor-id ${bold.uuid}?>world</strong></p>`;
  expect(render(old).getAttribute('contenteditable')).toBe('true');
  const replacement = new ComplexNode('p', root, paragraph.schema, 0);
  replacement.uuid = paragraph.uuid;
  root.setChildNodes([replacement]);
  expect(render(old).getAttribute('contenteditable')).toBe('false');
  expect(render(`<p><?editor-id ${replacement.uuid}?></p>`).getAttribute('contenteditable')).toBe('true');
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

it('allows structural wrappers only when text and mapped children match in order', () => {
  const { paragraph, bold, render } = setup();
  const safe = render(`<p><?editor-id ${paragraph.uuid}?>Hello <span><span>` +
    `<strong><?editor-id ${bold.uuid}?>world</strong></span></span></p>`);
  expect(safe.getAttribute('contenteditable')).toBe('true');
  expect(safe.querySelector('strong')?.getAttribute('contenteditable')).toBe('true');
  expect(render(`<p><?editor-id ${paragraph.uuid}?>Hello <em><strong><?editor-id ${bold.uuid}?>world</strong></em></p>`)
    .getAttribute('contenteditable')).toBe('true');

  for (const body of [
    `Hello world<span><strong><?editor-id ${bold.uuid}?></strong></span>`,
    `Hello <span><strong><?editor-id ${bold.uuid}?>WORLD</strong></span>`,
    `Hello <span contenteditable="false"><strong><?editor-id ${bold.uuid}?>world</strong></span>`,
    `Hello <span><strong><?editor-id ${bold.uuid}?>world</strong></span><strong><?editor-id ${bold.uuid}?>world</strong>`,
    `<span>Hello <strong><?editor-id ${bold.uuid}?>world</strong></span>`,
  ]) {
    expect(render(`<p><?editor-id ${paragraph.uuid}?>${body}</p>`).getAttribute('contenteditable')).toBe('false');
  }
});

it.each(['h2', 'h3', 'h4', 'figcaption'])('moves a unique mapping to a proven %s content surface', tag => {
  const { model, root, paragraph, bold, handlers } = setup();
  const transformed = parseXMLDocument(`<main xmlns:editor="https://www.front-crafter.nl/jigsaw">
    <?editor-id ${root.uuid}?><div class="outer"><?editor-id ${paragraph.uuid}?>
    <section><${tag} editor:text-wrapper="token">Hello <strong><?editor-id ${bold.uuid}?>world</strong></${tag}></section>
    </div></main>`.replace(/\n\s*/g, ''));
  const result = new DOMRenderer(model, 'token').render(transformed.documentElement, handlers);
  const surface = result.querySelector(tag)!;
  expect(result.querySelector('.outer')?.hasAttribute('data-editor-node-id')).toBe(false);
  expect(surface.getAttribute('data-editor-node-id')).toBe(paragraph.uuid);
  expect(surface.getAttribute('contenteditable')).toBe('true');
  expect(surface.querySelector('strong')?.getAttribute('data-editor-node-id')).toBe(bold.uuid);
  expect(surface.hasAttributeNS('https://www.front-crafter.nl/jigsaw', 'text-wrapper')).toBe(false);
});

it('preserves a mapped parent when a child identity moves through presentation elements', () => {
  const { model, paragraph, bold, handlers } = setup();
  const transformed = parseXMLDocument(`<p xmlns:editor="https://www.front-crafter.nl/jigsaw"><?editor-id ${paragraph.uuid}?>Hello ` +
    `<section><?editor-id ${bold.uuid}?><h3 editor:text-wrapper="token">world</h3></section></p>`);
  const result = new DOMRenderer(model, 'token').render(transformed.documentElement, handlers);
  expect(result.getAttribute('contenteditable')).toBe('true');
  expect(result.querySelector('h3')?.getAttribute('data-editor-node-id')).toBe(bold.uuid);
  expect(result.querySelector('h3')?.getAttribute('contenteditable')).toBe('true');
});

it('does not move mappings into interactive, generated, ambiguous or mismatched content', () => {
  const model = new ComplexDocument(parseXMLDocument('<doc id="one"><p>Hello <b>world</b></p></doc>'), parseXMLDocument(schema));
  const { handlers } = setup();
  const p = model.root.firstElementChild;
  const b = p.firstElementChild;
  const render = (inner: string) => new DOMRenderer(model, 'token').render(parseXMLDocument(
    `<div xmlns:editor="https://www.front-crafter.nl/jigsaw"><?editor-id ${p.uuid}?>${inner}</div>`).documentElement, handlers);
  const text = `Hello <strong><?editor-id ${b.uuid}?>world</strong>`;
  for (const body of [
    `<button editor:text-wrapper="token">${text}</button>`,
    `<h3 role="button" editor:text-wrapper="token">${text}</h3>`,
    `<h3 onclick="go()" editor:text-wrapper="token">${text}</h3>`,
    `<h3 editor:text-wrapper="token">changed</h3>`,
    `<h3>${text}</h3>`,
    `<h3 editor:text-wrapper="token">${text}</h3><span/>`,
    `<h3 editor:text-wrapper="token">${text}</h3>generated`,
  ]) {
    const result = render(body);
    expect(result.getAttribute('contenteditable')).toBe('false');
    expect(result.querySelector('[data-editor-node-id]')?.getAttribute('data-editor-node-id')).not.toBe(p.uuid);
  }
});

it('keeps duplicate mapped surfaces noneditable', () => {
  const { model, paragraph, bold, handlers } = setup();
  const copy = `<div><?editor-id ${paragraph.uuid}?><h3 editor:text-wrapper="token">Hello ` +
    `<strong><?editor-id ${bold.uuid}?>world</strong></h3></div>`;
  const source = parseXMLDocument(`<main xmlns:editor="https://www.front-crafter.nl/jigsaw">${copy}${copy}</main>`);
  const result = new DOMRenderer(model, 'token').render(source.documentElement, handlers);
  expect(Array.from(result.querySelectorAll('div')).map(element => element.getAttribute('contenteditable')))
    .toEqual(['false', 'false']);
  expect(result.querySelectorAll('h3[contenteditable="true"]')).toHaveLength(0);
});

it('refuses an empty mapping without a proven identity output surface', () => {
  const { handlers } = setup();
  const model = new ComplexDocument(parseXMLDocument('<doc id="one"><p/></doc>'), parseXMLDocument(schema));
  const id = model.root.firstElementChild.uuid;
  const render = (attribute: string) => new DOMRenderer(model, 'token').render(parseXMLDocument(
    `<p xmlns:editor="https://www.front-crafter.nl/jigsaw" ${attribute}><?editor-id ${id}?></p>`).documentElement, handlers);
  expect(render('').getAttribute('contenteditable')).toBe('false');
  expect(render('editor:text-wrapper="token"').getAttribute('contenteditable')).toBe('true');
});

it('rejects reordered mapped children even if their text is identical', () => {
  const { handlers } = setup();
  const model = new ComplexDocument(parseXMLDocument('<doc id="one"><p><b>x</b><b>x</b></p></doc>'),
    parseXMLDocument(schema.replace('<xs:element ref="b" minOccurs="0"/>',
      '<xs:element ref="b" minOccurs="0" maxOccurs="unbounded"/>')));
  const paragraph = model.root.firstElementChild;
  const [first, second] = paragraph.elementChildNodes;
  const output = new DOMRenderer(model).render(parseXMLDocument(`<p><?editor-id ${paragraph.uuid}?>
    <span><strong><?editor-id ${second.uuid}?>x</strong><strong><?editor-id ${first.uuid}?>x</strong></span></p>`
    .replace('\n    ', '')).documentElement, handlers);
  expect(output.getAttribute('contenteditable')).toBe('false');
});

it('registers placeholders only for safe, unique text mappings', () => {
  const { handlers } = setup();
  handlers.registerPlaceholder = jest.fn();
  const config = new NodeConfiguration([{ node: 'b', name: 'Bold', placeholder: 'Hint' }]);
  const model = new ComplexDocument(parseXMLDocument('<doc id="one"><p>Hello <b>world</b></p></doc>'),
    parseXMLDocument(schema));
  const renderer = new DOMRenderer(model);
  const p = model.root.firstElementChild;
  const b = p.firstElementChild;
  renderer.render(parseXMLDocument(`<main><?editor-id ${model.root.uuid}?>
    <p><?editor-id ${p.uuid}?>Hello <strong><?editor-id ${b.uuid}?>world</strong></p></main>`).documentElement, handlers, config);
  expect(handlers.registerPlaceholder).toHaveBeenCalledTimes(1);
  expect(handlers.registerPlaceholder).toHaveBeenCalledWith(expect.any(HTMLElement), b);
  jest.mocked(handlers.registerPlaceholder).mockClear();
  renderer.render(parseXMLDocument(`<main><?editor-id ${model.root.uuid}?>
    <p><?editor-id ${p.uuid}?>Hello <strong><?editor-id ${b.uuid}?>changed</strong></p>
    <strong><?editor-id ${b.uuid}?>world</strong></main>`).documentElement, handlers, config);
  expect(handlers.registerPlaceholder).not.toHaveBeenCalled();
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

it('allows an empty string element but rejects duplicated mappings', () => {
  const { handlers } = setup();
  const model = new ComplexDocument(parseXMLDocument('<doc id="one"><p>Hello <b>world</b></p></doc>'),
    parseXMLDocument(schema.replace('</xs:schema>', '<xs:element name="plain" type="xs:string"/></xs:schema>')));
  const plain = new ComplexNode('plain', model.root, model.schema.getElement('plain'), 1);
  model.root.setChildNodes([...model.root.childNodes, plain]);
  const p = model.root.firstElementChild;
  const b = p.firstElementChild;
  const transformed = parseXMLDocument(`<main>
    <p><?editor-id ${p.uuid}?>Hello <strong><?editor-id ${b.uuid}?>world</strong></p>
    <p><?editor-id ${p.uuid}?>Hello <strong><?editor-id ${b.uuid}?>world</strong></p>
    <span><?editor-id ${plain.uuid}?></span></main>`);
  const output = new DOMRenderer(model).render(transformed.documentElement, handlers);
  expect(Array.from(output.querySelectorAll('p')).map((element) => element.getAttribute('contenteditable')))
    .toEqual(['false', 'false']);
  expect(output.querySelector('span')?.getAttribute('contenteditable')).toBe('true');
});

it('exposes fixed attributes for schema-checked editing but not unknown attributes', () => {
  const { handlers } = setup();
  const attrSchema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType>
      <xs:attribute name="servings" type="xs:string" use="required"/>
      <xs:attribute name="fixed" type="xs:string" fixed="yes"/>
    </xs:complexType></xs:element>
  </xs:schema>`;
  const model = new ComplexDocument(parseXMLDocument('<doc servings="4" fixed="yes"/>'), parseXMLDocument(attrSchema));
  const transformed = parseXMLDocument(`<main><?editor-id ${model.root.uuid}?>
    <span data-jigsaw-edit-attribute="servings">4</span>
    <span data-jigsaw-edit-attribute="fixed">yes</span>
    <span data-jigsaw-edit-attribute="missing">no</span></main>`);
  const output = new DOMRenderer(model).render(transformed.documentElement, handlers);
  const [valid, fixed, missing] = Array.from(output.querySelectorAll('span'));
  expect(valid.getAttribute('role')).toBe('button');
  expect(fixed.getAttribute('role')).toBe('button');
  expect(missing.hasAttribute('role')).toBe(false);
  valid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(handlers.editAttribute).toHaveBeenCalledWith(model.root, expect.objectContaining({ name: 'servings', value: '4' }));
});

it('directly edits only a unique, plain, exact attribute display', () => {
  const { root, handlers, render } = setup();
  handlers.directAttribute = { change: jest.fn(() => null), command: jest.fn(), focus: jest.fn(), error: jest.fn(), choices: jest.fn() };
  const output = render(`<main><?editor-id ${root.uuid}?><span data-jigsaw-edit-attribute="id">one</span></main>`);
  const input = output.querySelector<HTMLElement>('[role="textbox"]')!;
  expect(input.textContent).toBe('one');
  expect(input.getAttribute('contenteditable')).toBe('plaintext-only');
  expect(input.getAttribute('aria-label')).toBe('Edit id');
  expect(output.querySelector('[role="button"]')).toBeNull();
  input.textContent = 'two';
  input.dispatchEvent(new Event('input'));
  expect(handlers.directAttribute.change).toHaveBeenCalledWith(root,
    expect.objectContaining({ name: 'id' }), 'two',
    expect.objectContaining({ attribute: { name: 'id', namespaceURI: null } }),
    expect.objectContaining({ attribute: { name: 'id', namespaceURI: null } }));
  expect(handlers.editAttribute).not.toHaveBeenCalled();

  for (const display of [
    '<span data-jigsaw-edit-attribute="id">ONE</span>',
    '<span data-jigsaw-edit-attribute="id"><b>one</b></span>',
    '<span data-jigsaw-edit-attribute="id">one</span><span data-jigsaw-edit-attribute="id">one</span>',
    `<span data-jigsaw-edit-attribute="id"><?editor-id ${root.uuid}?>one</span>`,
  ]) {
    const unsafe = render(`<main><?editor-id ${root.uuid}?>${display}</main>`);
    expect(unsafe.querySelector('input,select,[role="textbox"]')).toBeNull();
    expect(unsafe.querySelector('[role="button"]')).not.toBeNull();
  }
});

it('opens configured direct choices without changing an unlisted original value', () => {
  const { handlers } = setup();
  const model = new ComplexDocument(parseXMLDocument('<doc id="one"><p>Hello <b>world</b></p></doc>'),
    parseXMLDocument(schema));
  handlers.directAttribute = { change: jest.fn(() => null), command: jest.fn(), focus: jest.fn(), error: jest.fn(), choices: jest.fn() };
  const config = new NodeConfiguration([{ node: 'doc', name: 'Document', attributes: [
    { attribute: 'id', name: 'Identifier', values: [{ name: 'Second', value: 'two' }] },
  ] }]);
  const output = new DOMRenderer(model).render(parseXMLDocument(`<main><?editor-id ${model.root.uuid}?>
    <span data-jigsaw-edit-attribute="id">one</span></main>`).documentElement, handlers, config);
  const control = output.querySelector('button')!;
  expect(control.textContent).toBe('Current value: one');
  expect(control.getAttribute('aria-haspopup')).toBe('menu');
  expect(output.textContent).toContain('preserved until you choose another');
  control.click();
  const choose = jest.mocked(handlers.directAttribute.choices).mock.calls[0][3];
  choose('two');
  expect(handlers.directAttribute.change).toHaveBeenCalledWith(model.root,
    expect.objectContaining({ name: 'id' }), 'two', expect.any(Object), expect.any(Object));
  expect(model.root.attributes[0].value).toBe('one');
});

it('maps repeated automatic outputs to their model owner and rejects nonexistent owners', () => {
  const { root, handlers, render } = setup();
  handlers.directAttribute = { change: jest.fn(() => null), command: jest.fn(), focus: jest.fn(), error: jest.fn(), choices: jest.fn() };
  const mapped = (owner: string) => `<span data-jigsaw-auto-source="source" data-jigsaw-auto-owner="${owner}"
    data-jigsaw-auto-name="id" data-jigsaw-auto-namespace="">one</span>`;
  const output = render(`<main><?editor-id ${root.uuid}?>${mapped(root.uuid)}${mapped(root.uuid)}${mapped('missing')}</main>`);
  const controls = output.querySelectorAll<HTMLElement>('[role="textbox"]');
  expect(controls).toHaveLength(2);
  expect(Array.from(controls, control => control.dataset.jigsawAttributeOccurrence)).toEqual(['0', '1']);
  controls[1].textContent = 'two';
  controls[1].dispatchEvent(new Event('input'));
  expect(handlers.directAttribute.change).toHaveBeenCalledWith(root, expect.objectContaining({ name: 'id' }), 'two',
    expect.objectContaining({ attribute: { name: 'id', namespaceURI: null, source: 'source', occurrence: 1 } }),
    expect.objectContaining({ attribute: { name: 'id', namespaceURI: null, source: 'source', occurrence: 1 } }));
});
