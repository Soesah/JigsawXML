import { createApp, h, nextTick } from 'vue';
import { ComplexDocument } from './document/complex-document';
import { ComplexNode } from './document/elements/complex-node';
import { JigsawEditor } from './jigsaw';
import { VNodeRenderer } from './renderer/vnode-renderer';
import { HTTPService } from './services/http.service';
import { parseXMLDocument } from './util/dom.util';
import { schemaDocument1 } from './schema/parser/schema-parser.unit';

const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="doc"><xs:complexType><xs:sequence>
    <xs:element ref="p" minOccurs="1" maxOccurs="2"/>
  </xs:sequence></xs:complexType></xs:element>
  <xs:element name="p" type="text"/>
  <xs:element name="inline" abstract="true"/>
  <xs:element name="b" type="text" substitutionGroup="inline"/>
  <xs:complexType name="text" mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded">
    <xs:element ref="inline"/>
  </xs:choice></xs:complexType>
  <xs:element name="plain" type="xs:string"/>
</xs:schema>`;

const model = (xml: string) => new ComplexDocument(parseXMLDocument(xml), parseXMLDocument(xsd));

describe('Jigsaw editor regressions', () => {
  it('round-trips mixed content and resolves substitution and named mixed types', () => {
    const doc = model('<doc><p>one<b>two</b>three</p></doc>');
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>one<b>two</b>three</p></doc>');
    const p = doc.root.firstElementChild;
    expect(p.childNodes.map((child) => child.index)).toEqual([0, 1, 2]);
    expect(doc.getComplexNode((p.childNodes[1] as ComplexNode).uuid).name).toBe('b');
    expect(doc.schema.isMixed('p')).toBe(true);
    expect(doc.schema.isMixed('b')).toBe(true);
    expect(doc.schema.isMixed('doc')).toBe(false);
    expect(doc.schema.isMixed('plain')).toBe(false);
  });

  it('renders Vue 3 attributes and listeners only for mixed content', async () => {
    const doc = model('<doc><p>Hello</p></doc>');
    const id = doc.root.firstElementChild.uuid;
    const rootId = doc.root.uuid;
    const transformed = parseXMLDocument(`<main class="wrapper"><?editor-id ${rootId}?><p title="hello"><?editor-id ${id}?>Hello</p></main>`);
    const keydown = jest.fn();
    const input = jest.fn();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = createApp({ render: () => new VNodeRenderer(doc).nodeToVNode(transformed.documentElement, keydown, input) });
    app.mount(host);
    await nextTick();
    const p = host.querySelector('p')!;
    expect(host.querySelector('main')?.getAttribute('contenteditable')).toBe('false');
    expect(p.getAttribute('data-editor-node-id')).toBe(id);
    expect(p.getAttribute('contenteditable')).toBe('true');
    expect(p.getAttribute('title')).toBe('hello');
    p.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }));
    p.dispatchEvent(new Event('input', { bubbles: true }));
    expect(keydown).toHaveBeenCalledTimes(1);
    expect(input).toHaveBeenCalledTimes(1);
    app.unmount();
    host.remove();
  });

  it('syncs edited text without losing inline elements', () => {
    const doc = model('<doc><p>one<b>two</b>three</p></doc>');
    const p = doc.root.firstElementChild;
    const bold = p.elementChildNodes[0];
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', p.uuid);
    el.innerHTML = `ONE<b data-editor-node-id="${bold.uuid}">TWO</b>three!`;
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    editor.document = doc;
    editor.handleInput({ currentTarget: el, stopPropagation() {} } as unknown as Event);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>ONE<b>TWO</b>three!</p></doc>');
  });

  it('removes inline elements only when permitted by the schema', () => {
    const doc = model('<doc><p>one<b>two</b>three</p></doc>');
    const p = doc.root.firstElementChild;
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', p.uuid);
    el.textContent = 'one three';
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    editor.handleInput({ currentTarget: el, stopPropagation() {} } as unknown as Event);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>one three</p></doc>');

    const required = new ComplexDocument(
      parseXMLDocument('<doc><p>one<b>two</b>three</p></doc>'),
      parseXMLDocument(xsd.replace('minOccurs="0" maxOccurs="unbounded"', 'minOccurs="1" maxOccurs="unbounded"')),
    );
    const requiredP = required.root.firstElementChild;
    el.setAttribute('data-editor-node-id', requiredP.uuid);
    editor.document = required;
    expect(() => editor.handleInput({ currentTarget: el, stopPropagation() {} } as unknown as Event))
      .toThrow('Unsupported edit');
    expect(new XMLSerializer().serializeToString(required.getXML())).toBe('<doc><p>one<b>two</b>three</p></doc>');
  });

  it('splits inside inline content and merges at an ancestor boundary', () => {
    const doc = model('<doc><p>one<b>two</b>three</p></doc>');
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    const p = doc.root.firstElementChild;
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', p.uuid);
    el.innerHTML = `one<b data-editor-node-id="${p.firstElementChild.uuid}">two</b>three`;
    document.body.appendChild(el);
    const bold = el.querySelector('b')!;
    const range = document.createRange();
    range.setStart(bold.firstChild!, 1);
    range.collapse(true);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    bold.addEventListener('keydown', editor.handleDomEvent.bind(editor), { once: true });
    bold.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>one<b>t</b></p><p><b>wo</b>three</p></doc>');

    const second = doc.root.elementChildNodes[1];
    const next = document.createElement('p');
    next.setAttribute('data-editor-node-id', second.uuid);
    next.innerHTML = `<b data-editor-node-id="${second.firstElementChild.uuid}">wo</b>three`;
    document.body.appendChild(next);
    const nextBold = next.querySelector('b')!;
    range.setStart(nextBold.firstChild!, 0);
    selection.removeAllRanges();
    selection.addRange(range);
    const backspace = new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
    nextBold.addEventListener('keydown', editor.handleDomEvent.bind(editor), { once: true });
    nextBold.dispatchEvent(backspace);
    expect(backspace.defaultPrevented).toBe(true);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>one<b>t</b><b>wo</b>three</p></doc>');
    el.remove();
    next.remove();
  });

  it('replaces a selected range when splitting mixed content', () => {
    const doc = model('<doc><p>one<b>two</b>three</p></doc>');
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    const p = doc.root.firstElementChild;
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', p.uuid);
    el.innerHTML = `one<b data-editor-node-id="${p.firstElementChild.uuid}">two</b>three`;
    document.body.appendChild(el);
    const range = document.createRange();
    range.setStart(el.firstChild!, 1);
    range.setEnd(el.lastChild!, 2);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    el.addEventListener('keydown', editor.handleDomEvent.bind(editor), { once: true });
    el.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>o</p><p>ree</p></doc>');
    el.remove();
  });

  it('honors substitution-group occurrence limits for block siblings', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element ref="block" minOccurs="1" maxOccurs="2"/>
      </xs:sequence></xs:complexType></xs:element>
      <xs:element name="block" abstract="true"/>
      <xs:element name="p" substitutionGroup="block" type="text"/>
      <xs:element name="q" substitutionGroup="block" type="text"/>
      <xs:complexType name="text" mixed="true"/>
    </xs:schema>`;
    const doc = new ComplexDocument(parseXMLDocument('<doc><p>A</p><q>B</q></doc>'), parseXMLDocument(schema));
    expect(doc.root.acceptsChildren(doc.root.childNodes)).toBe(true);
    expect(doc.root.canRemoveChild(doc.root.firstElementChild)).toBe(true);
    expect(doc.root.acceptsChildren([])).toBe(false);
    expect(doc.root.acceptsChildren([...doc.root.childNodes, doc.root.firstElementChild])).toBe(false);
  });

  it('accepts mixed inline and repeated block substitutions in the recipe schema', () => {
    const doc = new ComplexDocument(
      parseXMLDocument('<recipe><title>Food</title><description><paragraph>A<strong>B</strong>C</paragraph><list><item>D</item></list></description></recipe>'),
      parseXMLDocument(schemaDocument1),
    );
    const description = doc.root.elementChildNodes[1];
    const paragraph = description.firstElementChild;
    expect(doc.schema.isMixed('paragraph')).toBe(true);
    expect(description.acceptsChildren(description.childNodes)).toBe(true);
    expect(paragraph.acceptsChildren(paragraph.childNodes)).toBe(true);
    expect(description.canRemoveChild(paragraph)).toBe(true);
  });

  it('splits and merges at boundaries within schema limits', () => {
    const doc = model('<doc><p>hello</p></doc>');
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    editor.document = doc;
    // Object.create avoids network initialization; initialize the emitter state.
    Object.assign(editor, { subscribers: [] });
    const p = doc.root.firstElementChild;
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', p.uuid);
    el.textContent = 'hello';
    document.body.appendChild(el);
    const range = document.createRange();
    range.setStart(el.firstChild!, 2);
    range.collapse(true);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const key = (name: string) => {
      const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
      el.addEventListener('keydown', editor.handleDomEvent.bind(editor), { once: true });
      el.dispatchEvent(event);
      return event;
    };
    expect(key('Enter').defaultPrevented).toBe(true);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>he</p><p>llo</p></doc>');
    expect(key('Enter').defaultPrevented).toBe(true);
    expect(doc.root.elementChildNodes).toHaveLength(2);
    expect(key('Tab').defaultPrevented).toBe(false);
    range.setStart(el.firstChild!, 2);
    selection.removeAllRanges();
    selection.addRange(range);
    el.textContent = 'he';
    range.setStart(el.firstChild!, 2);
    selection.removeAllRanges();
    selection.addRange(range);
    expect(key('Delete').defaultPrevented).toBe(true);
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>hello</p></doc>');
    el.textContent = 'hello';
    range.setStart(el.firstChild!, 0);
    selection.removeAllRanges();
    selection.addRange(range);
    expect(key('Backspace').defaultPrevented).toBe(true);
    expect(doc.root.elementChildNodes).toHaveLength(1);
    el.remove();
  });

  it('exposes initialization failures through the ready promise', async () => {
    const failure = new Error('network unavailable');
    jest.spyOn(HTTPService.prototype, 'getDocument').mockRejectedValueOnce(failure);
    const editor = new JigsawEditor('xml', 'xsl', 'xsd', 'config');
    await expect(editor.ready).rejects.toBe(failure);
    jest.restoreAllMocks();
  });
});
