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

  it('refuses XML content that the model cannot preserve', () => {
    expect(() => model('<doc><!-- note --><p>one</p></doc>')).toThrow('comments and processing instructions');
    expect(() => model('<?note value?><doc><p>one</p></doc>')).toThrow('comments and processing instructions');
    expect(() => model('<doc xmlns="urn:example"><p>one</p></doc>')).toThrow('Namespaced XML');
    expect(() => model('<!DOCTYPE doc><doc><p>one</p></doc>')).toThrow('document types');
    expect(() => parseXMLDocument('<doc>')).toThrow('Invalid XML');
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

  it('only makes uniquely mapped simple text and mixed content editable', async () => {
    const doc = model('<doc><p>one</p></doc>');
    const plain = new ComplexNode('plain', doc.root, doc.schema.getElement('plain'), 1);
    doc.root.setChildNodes([...doc.root.childNodes, plain]);
    const p = doc.root.firstElementChild;
    const transformed = parseXMLDocument(`<main>
      <p><?editor-id ${p.uuid}?>one</p><p><?editor-id ${p.uuid}?>one</p>
      <span><?editor-id ${plain.uuid}?></span></main>`);
    const host = document.createElement('div');
    const app = createApp({ render: () => new VNodeRenderer(doc).nodeToVNode(transformed.documentElement, jest.fn(), jest.fn()) });
    app.mount(host);
    expect(Array.from(host.querySelectorAll('p')).map((element) => element.getAttribute('contenteditable')))
      .toEqual(['false', 'false']);
    expect(host.querySelector('span')?.getAttribute('contenteditable')).toBe('true');
    app.unmount();
  });

  it('pastes plain text into a mapped editable element', () => {
    const doc = model('<doc><p>hello</p></doc>');
    const p = doc.root.firstElementChild;
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', p.uuid);
    el.textContent = 'hello';
    document.body.appendChild(el);
    const range = document.createRange();
    range.setStart(el.firstChild!, 1);
    range.setEnd(el.firstChild!, 4);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    const preventDefault = jest.fn();
    editor.handlePaste({
      currentTarget: el, preventDefault, stopPropagation() {},
      clipboardData: { getData: () => '<b>text</b>' },
    } as unknown as ClipboardEvent);
    expect(preventDefault).toHaveBeenCalled();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>h&lt;b&gt;text&lt;/b&gt;o</p></doc>');
    el.remove();
  });

  it('rejects edits spanning different editable elements before the browser changes the DOM', () => {
    const doc = model('<doc><p>one</p><p>two</p></doc>');
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    const first = document.createElement('p');
    const second = document.createElement('p');
    first.textContent = 'one';
    second.textContent = 'two';
    document.body.append(first, second);
    const range = document.createRange();
    range.setStart(first.firstChild!, 1);
    range.setEnd(second.firstChild!, 1);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const event = new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'deleteContentBackward' });
    first.addEventListener('beforeinput', editor.handleBeforeInput.bind(editor), { once: true });
    first.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(editor.canUndo).toBe(false);
    first.remove();
    second.remove();
  });

  it('syncs edited text without losing inline elements', () => {
    const doc = model('<doc><p>one<b>two</b>three</p></doc>');
    const p = doc.root.firstElementChild;
    const bold = p.elementChildNodes[0];
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', p.uuid);
    el.innerHTML = `ONE<b data-editor-node-id="${bold.uuid}">TWO</b>three!`;
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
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
    const report = jest.fn();
    editor.on('editError', report);
    editor.handleInput({ currentTarget: el, stopPropagation() {} } as unknown as Event);
    expect(report).toHaveBeenCalled();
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

  it('inserts and removes only schema-permitted blocks and sections', () => {
    const doc = model('<doc><p>one</p></doc>');
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    expect(editor.getInsertableNames(doc.root)).toContain('p');
    expect(editor.insertChild(doc.root, 'p')).toBe(true);
    expect(editor.getInsertableNames(doc.root)).not.toContain('p');
    expect(editor.insertChild(doc.root, 'p')).toBe(false);
    expect(editor.removeNode(doc.root.firstElementChild)).toBe(true);
    expect(editor.removeNode(doc.root.firstElementChild)).toBe(false);

    const recipe = new ComplexDocument(
      parseXMLDocument('<recipe><title>Food</title></recipe>'),
      parseXMLDocument(schemaDocument1),
    );
    editor.document = recipe;
    expect(editor.insertChild(recipe.root, 'ingredients')).toBe(true);
    expect(new XMLSerializer().serializeToString(recipe.getXML()))
      .toContain('<ingredients><ingredient><name/></ingredient></ingredients>');
  });

  it('does not construct ambiguous or attribute-dependent sections', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element ref="section" minOccurs="0"/>
        <xs:element ref="image" minOccurs="0"/>
      </xs:sequence></xs:complexType></xs:element>
      <xs:element name="section"><xs:complexType><xs:choice>
        <xs:element ref="a"/><xs:element ref="b"/>
      </xs:choice></xs:complexType></xs:element>
      <xs:element name="a" type="xs:string"/><xs:element name="b" type="xs:string"/>
      <xs:element name="image"><xs:complexType><xs:attribute name="src" type="xs:string" use="required"/></xs:complexType></xs:element>
    </xs:schema>`;
    const doc = new ComplexDocument(parseXMLDocument('<doc/>'), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    expect(editor.getInsertableNames(doc.root)).toEqual([]);
    expect(editor.insertChild(doc.root, 'section')).toBe(false);
    expect(editor.insertChild(doc.root, 'image')).toBe(false);
    expect(editor.canUndo).toBe(false);
  });

  it('respects nested sequence constraints when inserting and removing', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:sequence><xs:element ref="a"/><xs:element ref="b"/></xs:sequence>
      </xs:sequence></xs:complexType></xs:element>
      <xs:element name="a" type="xs:string"/><xs:element name="b" type="xs:string"/>
    </xs:schema>`;
    const doc = new ComplexDocument(parseXMLDocument('<doc><a/><b/></doc>'), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    expect(doc.root.acceptsChildren(doc.root.childNodes)).toBe(true);
    expect(editor.removeNode(doc.root.firstElementChild)).toBe(false);
    expect(editor.getInsertableNames(doc.root)).toEqual([]);
  });

  it('emits serialized XML without editor metadata', () => {
    const doc = model('<doc><p>one</p></doc>');
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    const saved = jest.fn();
    editor.on('save', saved);
    editor.save();
    expect(saved).toHaveBeenCalledWith({ name: 'save', data: '<doc><p>one</p></doc>' });
  });

  it('undoes and redoes text and structural edits and clears redo after a new edit', () => {
    const doc = model('<doc><p>one</p></doc>');
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', doc.root.firstElementChild.uuid);
    el.textContent = 'two';
    editor.handleInput({ currentTarget: el, stopPropagation() {} } as unknown as Event);
    expect(editor.insertChild(doc.root, 'p')).toBe(true);
    editor.undo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>two</p></doc>');
    editor.undo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>one</p></doc>');
    editor.redo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>two</p></doc>');
    expect(editor.canRedo).toBe(true);
    expect(editor.insertChild(doc.root, 'p')).toBe(true);
    expect(editor.canRedo).toBe(false);
  });

  it('groups composition changes into one undo step', () => {
    const doc = model('<doc><p>a</p></doc>');
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    const el = document.createElement('p');
    el.setAttribute('data-editor-node-id', doc.root.firstElementChild.uuid);
    editor.handleCompositionStart();
    el.textContent = 'ab';
    editor.handleInput({ currentTarget: el, stopPropagation() {} } as unknown as Event);
    el.textContent = 'abc';
    editor.handleInput({ currentTarget: el, stopPropagation() {} } as unknown as Event);
    editor.handleCompositionEnd();
    editor.undo();
    expect(new XMLSerializer().serializeToString(doc.getXML())).toBe('<doc><p>a</p></doc>');
    expect(editor.canUndo).toBe(false);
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
