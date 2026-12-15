/// <reference types="node" />
import { readFileSync } from 'fs';
import { join } from 'path';
import { ComplexDocument } from './document/complex-document';
import { ComplexNode } from './document/elements/complex-node';
import { JigsawEditor } from './jigsaw-editor';
import { NodeConfiguration } from './node-config/node-configuration';
import { parseXMLDocument } from './util/dom.util';
import { DOMRenderer } from './renderer/dom-renderer';

const schema = readFileSync(join(process.cwd(), 'demo/recipe/recipe.xsd'), 'utf8');
const articleSchema = readFileSync(join(process.cwd(), 'demo/article/article.xsd'), 'utf8');
const articleConfig = JSON.parse(readFileSync(join(process.cwd(), 'demo/article/config.json'), 'utf8'));
const config = {
  nodes: [
    { node: 'strong', name: 'Strong', roles: ['bold'] }, { node: 'emphasis', name: 'Emphasis', roles: ['italic'] },
    { node: 'underline', name: 'Underline', roles: ['underline'] },
    { node: 'paragraph', name: 'Paragraph', roles: ['paragraph'] }, { node: 'list', name: 'List', roles: ['bulletList'] },
    { node: 'ordered-list', name: 'Ordered', roles: ['orderedList'] }, { node: 'item', name: 'Item', roles: ['listItem'] },
  ],
};
const makeEditor = (xml: string, xsd = schema, mappings: unknown = config) => {
  const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
  Object.assign(editor, {
    subscribers: [], document: new ComplexDocument(parseXMLDocument(xml), parseXMLDocument(xsd)),
    nodeConfig: new NodeConfiguration(mappings),
  });
  return editor;
};
const recipe = (description: string) =>
  `<recipe id="1" slug="x" servings="2" preparation_time="3" category_id="4" xml:lang="nl"><title>X</title><description>${description}</description></recipe>`;
const xml = (editor: JigsawEditor) => new XMLSerializer().serializeToString(editor.document.getXML());
const select = (node: ComplexNode, html: string, start: number, end: number) => {
  const element = document.createElement('p');
  element.setAttribute('data-editor-node-id', node.uuid);
  element.setAttribute('contenteditable', 'true');
  element.innerHTML = html;
  const mapChildren = (model: ComplexNode, dom: Element) => {
    model.elementChildNodes.forEach((child, index) => {
      const rendered = dom.children[index];
      if (rendered) {
        rendered.setAttribute('data-editor-node-id', child.uuid);
        mapChildren(child, rendered);
      }
    });
  };
  mapChildren(node, element);
  document.body.appendChild(element);
  const range = document.createRange();
  range.setStart(element.firstChild!, start);
  range.setEnd(element.firstChild!, end);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  return element;
};

afterEach(() => {
  document.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

it('inserts an empty Cook, accepts a caret and text, and preserves save and undo', () => {
  const editor = makeEditor(recipe('<paragraph>Hello</paragraph>'));
  expect(editor.insertChild(editor.document.root, 'cook')).toBe(true);
  const cook = editor.document.root.elementChildNodes.find((child) => child.name === 'cook')!;
  expect(cook.childNodes).toHaveLength(0);
  expect(xml(editor)).toContain('<cook/>');
  const output = new DOMRenderer(editor.document).render(parseXMLDocument(
    `<p> van <span class="cook"><?editor-id ${cook.uuid}?></span></p>`).documentElement, {
    keydown: editor.handleDomEvent.bind(editor), input: editor.handleInput.bind(editor),
    beforeInput: editor.handleBeforeInput.bind(editor), paste: editor.handlePaste.bind(editor),
    compositionStart: editor.handleCompositionStart.bind(editor),
    compositionEnd: editor.handleCompositionEnd.bind(editor),
    editAttribute: jest.fn(), attributeLabel: () => '',
  });
  document.body.append(output);
  const element = output.querySelector<HTMLElement>('.cook')!;
  expect(element.getAttribute('contenteditable')).toBe('true');
  expect(element.childNodes).toHaveLength(0);
  element.focus();
  const range = document.createRange();
  range.setStart(element, 0); range.collapse(true);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  expect(document.activeElement).toBe(element);
  expect(editor.captureSelection()).toEqual({ id: cook.uuid, offset: 0 });
  element.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: 'Carl', bubbles: true }));
  element.append(document.createTextNode('Carl'));
  element.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'Carl', bubbles: true }));
  const saved = jest.fn();
  editor.on('save', saved);
  editor.save();
  expect(saved).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.stringContaining('<cook>Carl</cook>') }));
  editor.undo();
  expect(xml(editor)).toContain('<cook/>');
  editor.redo();
  expect(xml(editor)).toContain('<cook>Carl</cook>');
  expect(xml(editor)).not.toContain('<cook> van ');
});

it('wraps selected text, preserves inline elements and supports undo and redo', () => {
  const editor = makeEditor(recipe('<paragraph>Hello <strong>world</strong></paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, 'Hello <b>world</b>', 0, 5);
  expect(editor.applyInline('italic')).toBe(true);
  expect(xml(editor)).toContain('<paragraph><emphasis>Hello</emphasis> <strong>world</strong></paragraph>');
  expect(xml(editor)).toContain('xml:lang="nl"');
  editor.undo();
  expect(xml(editor)).toContain('<paragraph>Hello <strong>world</strong></paragraph>');
  editor.redo();
  expect(xml(editor)).toContain('<emphasis>Hello</emphasis>');
  element.remove();
});

it('unwraps only a complete mapped element without losing attributes', () => {
  const editor = makeEditor(recipe('<paragraph><strong>Hello</strong></paragraph>'));
  const strong = editor.document.root.elementChildNodes[1].firstElementChild.firstElementChild;
  select(strong, 'Hello', 0, 5);
  expect(editor.applyInline('bold')).toBe(true);
  expect(xml(editor)).toContain('<paragraph>Hello</paragraph>');
  const protectedEditor = makeEditor(recipe('<paragraph><strong xml:lang="en">Hello</strong></paragraph>'));
  const protectedNode = protectedEditor.document.root.elementChildNodes[1].firstElementChild.firstElementChild;
  select(protectedNode, 'Hello', 0, 5);
  expect(protectedEditor.applyInline('bold')).toBe(false);
  expect(xml(protectedEditor)).toContain('<strong xml:lang="en">Hello</strong>');
});

it('unwraps only the selected part of a bold element and retains the selection', () => {
  const editor = makeEditor(recipe('<paragraph>Before <strong>Hello</strong> after</paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, 'Before <b>Hello</b> after', 0, 0);
  const bold = element.querySelector('b')!;
  bold.setAttribute('contenteditable', 'true');
  const range = document.createRange();
  range.setStart(bold.firstChild!, 1);
  range.setEnd(bold.firstChild!, 4);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  const changed = jest.fn();
  editor.on('changedDocument', changed);
  expect(editor.canApplyInline('bold')).toBe(true);
  expect(editor.applyInline('bold')).toBe(true);
  expect(xml(editor)).toContain('<paragraph>Before <strong>H</strong>ell<strong>o</strong> after</paragraph>');
  expect(changed).toHaveBeenCalledWith({ name: 'changedDocument',
    data: { id: paragraph.uuid, offset: 8, selectionEnd: 11 } });
  editor.undo();
  expect(xml(editor)).toContain('<paragraph>Before <strong>Hello</strong> after</paragraph>');
  editor.redo();
  expect(xml(editor)).toContain('<strong>H</strong>ell<strong>o</strong>');
});

it('splits bold at a caret and inserts subsequent text outside the formatting', () => {
  const editor = makeEditor(recipe('<paragraph><strong>Hello</strong></paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, '<b>Hello</b>', 0, 0);
  const bold = element.querySelector('b')!;
  bold.setAttribute('contenteditable', 'true');
  const range = document.createRange();
  range.setStart(bold.firstChild!, 2);
  range.collapse(true);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  expect(editor.canApplyInline('bold')).toBe(true);
  expect(editor.applyInline('bold')).toBe(true);
  expect(xml(editor)).toContain('<strong>He</strong><strong>llo</strong>');
  const first = paragraph.firstElementChild;
  const marker = document.createTextNode('');
  bold.after(marker);
  range.setStart(marker, 0);
  range.collapse(true);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  bold.setAttribute('data-editor-node-id', first.uuid);
  const event = new InputEvent('beforeinput', { inputType: 'insertText', data: 'X', bubbles: true, cancelable: true });
  element.addEventListener('beforeinput', editor.handleBeforeInput.bind(editor), { once: true });
  element.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(xml(editor)).toContain('<strong>He</strong>X<strong>llo</strong>');
  editor.undo();
  editor.undo();
  expect(xml(editor)).toContain('<strong>Hello</strong>');
});

it('commits boundary composition only when complete and records one undo step', () => {
  const editor = makeEditor(recipe('<paragraph><strong>Hello</strong></paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, '<b>Hello</b>', 0, 0);
  const bold = element.querySelector('b')!;
  bold.setAttribute('contenteditable', 'true');
  const range = document.createRange();
  range.setStart(bold.firstChild!, 2);
  range.collapse(true);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  expect(editor.applyInline('bold')).toBe(true);
  const [first, second] = paragraph.elementChildNodes;
  const before = document.createElement('b');
  before.dataset.editorNodeId = first.uuid; before.textContent = 'He';
  const after = document.createElement('b');
  after.dataset.editorNodeId = second.uuid; after.textContent = 'llo';
  const marker = document.createTextNode('');
  element.replaceChildren(before, marker, after);
  range.setStart(marker, 0);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  const history = jest.fn();
  editor.on('changedHistory', history);
  editor.handleCompositionStart();
  const event = new InputEvent('beforeinput', { inputType: 'insertCompositionText', data: '字', bubbles: true, cancelable: true });
  element.addEventListener('beforeinput', editor.handleBeforeInput.bind(editor));
  element.addEventListener('input', editor.handleInput.bind(editor));
  element.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
  marker.data = 'z';
  element.dispatchEvent(new InputEvent('input', { inputType: 'insertCompositionText', data: 'z' }));
  element.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertCompositionText', data: '字' }));
  marker.data = '字';
  element.dispatchEvent(new InputEvent('input', { inputType: 'insertCompositionText', data: '字' }));
  expect(history).not.toHaveBeenCalled();
  expect(xml(editor)).toContain('<strong>He</strong><strong>llo</strong>');
  editor.handleCompositionEnd();
  expect(history).toHaveBeenCalledTimes(1);
  expect(xml(editor)).toContain('<strong>He</strong>字<strong>llo</strong>');
  editor.undo();
  expect(xml(editor)).toContain('<strong>He</strong><strong>llo</strong>');
  editor.undo();
  expect(xml(editor)).toContain('<strong>Hello</strong>');
  editor.redo(); editor.redo();
  expect(xml(editor)).toContain('<strong>He</strong>字<strong>llo</strong>');
});

it('unwraps a selection nested inside bold while preserving other markup', () => {
  const editor = makeEditor(recipe('<paragraph><strong>ab<emphasis>cd</emphasis>ef</strong></paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, '<b>ab<i>cd</i>ef</b>', 0, 0);
  const bold = element.querySelector('b')!;
  const italic = element.querySelector('i')!;
  bold.setAttribute('contenteditable', 'true');
  italic.setAttribute('contenteditable', 'true');
  const range = document.createRange();
  range.setStart(italic.firstChild!, 1);
  range.setEnd(italic.firstChild!, 2);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  expect(editor.isInlineActive('bold')).toBe(true);
  expect(editor.applyInline('bold')).toBe(true);
  expect(xml(editor)).toContain('<strong>ab<emphasis>c</emphasis></strong><emphasis>d</emphasis><strong>ef</strong>');
});

it('formats selections spanning inline boundaries but refuses formats not allowed by the schema', () => {
  const editor = makeEditor(recipe('<paragraph>Hello <strong>world</strong></paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, 'Hello <b>world</b>', 0, 3);
  const range = document.createRange();
  range.setStart(element.firstChild!, 0);
  range.setEnd(element.lastChild!.firstChild!, 3);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  expect(editor.applyInline('italic')).toBe(true);
  expect(xml(editor)).toContain('<paragraph><emphasis>Hello <strong>wor</strong></emphasis><strong>ld</strong></paragraph>');
  editor.undo();
  expect(xml(editor)).toContain('<paragraph>Hello <strong>world</strong></paragraph>');
  const title = editor.document.root.firstElementChild;
  select(title, 'X', 0, 1);
  expect(editor.applyInline('bold')).toBe(false);
  expect(xml(editor)).toContain('<paragraph>Hello <strong>world</strong></paragraph>');
});

it('removes formatting from a selection spanning adjacent mapped inline nodes without nested duplicates', () => {
  const editor = makeEditor(recipe('<paragraph><strong>ab</strong><strong>cd</strong></paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, '<b>ab</b><b>cd</b>', 0, 0);
  const range = document.createRange();
  range.setStart(element.firstElementChild!.firstChild!, 1);
  range.setEnd(element.lastElementChild!.firstChild!, 1);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  expect(editor.isInlineActive('bold')).toBe(true);
  expect(editor.applyInline('bold')).toBe(true);
  expect(xml(editor)).toContain('<paragraph><strong>a</strong>bc<strong>d</strong></paragraph>');
  editor.undo();
  expect(xml(editor)).toContain('<paragraph><strong>ab</strong><strong>cd</strong></paragraph>');
});

it('routes cross-node replacement to its shared editable block and preserves history', () => {
  const editor = makeEditor(recipe('<paragraph><strong>bold</strong> plain</paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, '<b>bold</b> plain', 0, 0);
  const bold = element.firstElementChild as HTMLElement;
  bold.setAttribute('contenteditable', 'true');
  const range = document.createRange();
  range.setStart(bold.firstChild!, 2);
  range.setEnd(element.lastChild!, 3);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  bold.addEventListener('beforeinput', editor.handleBeforeInput.bind(editor));
  element.addEventListener('input', editor.handleInput.bind(editor));
  const before = new InputEvent('beforeinput', { inputType: 'insertText', data: 'X', cancelable: true });
  bold.dispatchEvent(before);
  expect(before.defaultPrevented).toBe(false);
  range.deleteContents(); range.insertNode(document.createTextNode('X'));
  element.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'X' }));
  expect(xml(editor)).toContain('<paragraph><strong>bo</strong>Xain</paragraph>');
  editor.undo();
  expect(xml(editor)).toContain('<paragraph><strong>bold</strong> plain</paragraph>');
  editor.redo();
  expect(xml(editor)).toContain('<paragraph><strong>bo</strong>Xain</paragraph>');
});

it('refuses cross-node formatting that would split attributed markup', () => {
  const source = recipe('<paragraph>Text <strong xml:lang="en">bold</strong></paragraph>');
  const editor = makeEditor(source);
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, 'Text <b>bold</b>', 0, 0);
  const range = document.createRange();
  range.setStart(element.firstChild!, 1);
  range.setEnd(element.lastElementChild!.firstChild!, 2);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  expect(editor.applyInline('italic')).toBe(false);
  expect(xml(editor)).toBe(source);
  expect(editor.canUndo).toBe(false);
});

it('rejects selections that split a Unicode surrogate pair', () => {
  const editor = makeEditor(recipe('<paragraph>A😀B</paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  select(paragraph, 'A😀B', 1, 2);
  expect(editor.applyInline('bold')).toBe(false);
  expect(xml(editor)).toContain('<paragraph>A😀B</paragraph>');
});

it('rejects rendered markup that no longer matches XML text boundaries', () => {
  const editor = makeEditor(recipe('<paragraph>A<strong>A</strong></paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = document.createElement('p');
  element.setAttribute('data-editor-node-id', paragraph.uuid);
  element.setAttribute('contenteditable', 'true');
  const bold = document.createElement('b');
  bold.setAttribute('data-editor-node-id', paragraph.firstElementChild.uuid);
  bold.textContent = 'A';
  element.append(bold, document.createTextNode('A'));
  document.body.appendChild(element);
  const range = document.createRange();
  range.setStart(element.lastChild!, 0);
  range.setEnd(element.lastChild!, 1);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  expect(editor.applyInline('italic')).toBe(false);
  expect(xml(editor)).toContain('<paragraph>A<strong>A</strong></paragraph>');
});

it('converts an allowed block to a mapped list and restores it on undo', () => {
  const editor = makeEditor(recipe('<paragraph>Hello <strong>world</strong></paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  expect(editor.canConvertBlock('bulletList', paragraph)).toBe(true);
  expect(editor.convertBlock('bulletList', paragraph)).toBe(true);
  expect(xml(editor)).toContain('<list><item>Hello <strong>world</strong></item></list>');
  expect(editor.canConvertBlock('orderedList', paragraph)).toBe(false);
  editor.undo();
  expect(xml(editor)).toContain('<paragraph>Hello <strong>world</strong></paragraph>');
  const title = editor.document.root.firstElementChild;
  expect(editor.convertBlock('bulletList', title)).toBe(false);
});

it('inserts a section with the mapped paragraph choice and focuses its heading', () => {
  const editor = makeEditor('<article><title>Example</title><section><heading>Existing</heading><paragraph>Text</paragraph></section></article>',
    articleSchema, articleConfig);
  const focus = jest.fn();
  editor.on('changedFocus', focus);
  expect(editor.getInsertableNames(editor.document.root)).toContain('section');
  expect(editor.insertChild(editor.document.root, 'section')).toBe(true);
  expect(xml(editor)).toContain('<section><heading/><paragraph/></section>');
  expect(focus).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ name: 'heading' }) }));
  editor.undo();
  expect(xml(editor)).not.toContain('<section><heading/><paragraph/></section>');
  editor.redo();
  expect(xml(editor)).toContain('<section><heading/><paragraph/></section>');
});

it.each(['ul', 'ol'] as const)('toggles an article %s into paragraphs without losing inline or XML nodes', listName => {
  const source = `<article><title>Example</title><section><heading>Heading</heading><${listName}>\n<li>One <bold>two</bold><![CDATA[!]]><!--note--></li>\n<li>Next</li>\n</${listName}></section></article>`;
  const editor = makeEditor(source, articleSchema, articleConfig);
  const list = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const item = list.firstElementChild;
  const id = item.uuid;
  select(item, 'One <b>two</b>!', 1, 1);
  const role = listName === 'ul' ? 'bulletList' : 'orderedList';
  expect(editor.isListActive(role, item)).toBe(true);
  expect(editor.canConvertBlock(role, item)).toBe(true);
  expect(editor.convertBlock(role, item)).toBe(true);
  expect(xml(editor)).toContain('<paragraph>One <bold>two</bold><![CDATA[!]]><!--note--></paragraph>\n<paragraph>Next</paragraph>');
  expect(editor.document.root.getComplexNode(id)?.name).toBe('paragraph');
  editor.undo();
  expect(xml(editor)).toContain(`<${listName}>`);
  editor.redo();
  expect(xml(editor)).toContain('<paragraph>Next</paragraph>');
});

it('toggles recipe lists off while preserving item order and formatting', () => {
  const editor = makeEditor(recipe('<list><item>One <strong>bold</strong></item><item>Two</item></list>'));
  const item = editor.document.root.elementChildNodes[1].firstElementChild.firstElementChild;
  expect(editor.convertBlock('bulletList', item)).toBe(true);
  expect(xml(editor)).toContain('<paragraph>One <strong>bold</strong></paragraph><paragraph>Two</paragraph>');
  editor.undo();
  expect(xml(editor)).toContain('<list><item>One <strong>bold</strong></item><item>Two</item></list>');
});

it.each([
  '<ul xml:lang="en"><li>One</li></ul>',
  '<ul><li xml:lang="en">One</li></ul>',
])('refuses to toggle a list when doing so would discard attributes: %s', content => {
  const editor = makeEditor(`<article><title>Example</title><section><heading>Heading</heading>${content}</section></article>`,
    articleSchema, articleConfig);
  const item = editor.document.root.elementChildNodes[1].elementChildNodes[1].firstElementChild;
  const before = xml(editor);
  const error = jest.fn();
  editor.on('editError', error);
  expect(editor.canConvertBlock('bulletList', item)).toBe(false);
  expect(editor.convertBlock('bulletList', item)).toBe(false);
  expect(error).toHaveBeenCalledWith(expect.objectContaining({ data: expect.stringContaining('cannot be converted') }));
  expect(xml(editor)).toBe(before);
  expect(editor.canUndo).toBe(false);
});

it('refuses to toggle a list if multiple paragraphs violate the parent schema', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType><xs:choice><xs:element ref="p"/><xs:element ref="ul"/></xs:choice></xs:complexType></xs:element>
    <xs:element name="p" type="xs:string"/>
    <xs:element name="ul"><xs:complexType><xs:sequence><xs:element ref="li" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>
    <xs:element name="li" type="xs:string"/>
  </xs:schema>`;
  const editor = makeEditor('<doc><ul><li>One</li><li>Two</li></ul></doc>', xsd,
    { nodes: [{ node: 'p', name: 'P', roles: ['paragraph'] }, { node: 'ul', name: 'UL', roles: ['bulletList'] },
      { node: 'li', name: 'LI', roles: ['listItem'] }] });
  const item = editor.document.root.firstElementChild.firstElementChild;
  expect(editor.canConvertBlock('bulletList', item)).toBe(false);
  expect(editor.convertBlock('bulletList', item)).toBe(false);
  expect(xml(editor)).toBe('<doc><ul><li>One</li><li>Two</li></ul></doc>');
});

it('refuses to create a paragraph that violates its configured values', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType><xs:choice maxOccurs="unbounded"><xs:element ref="p"/><xs:element ref="ul"/></xs:choice></xs:complexType></xs:element>
    <xs:element name="p" type="xs:string"/>
    <xs:element name="ul"><xs:complexType><xs:sequence><xs:element ref="li" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>
    <xs:element name="li" type="xs:string"/>
  </xs:schema>`;
  const editor = makeEditor('<doc><ul><li>One</li></ul></doc>', xsd, { nodes: [
    { node: 'p', name: 'P', roles: ['paragraph'], values: [{ name: 'Two', value: 'Two' }] },
    { node: 'ul', name: 'UL', roles: ['bulletList'] }, { node: 'li', name: 'LI', roles: ['listItem'] },
  ] });
  const item = editor.document.root.firstElementChild.firstElementChild;
  expect(editor.convertBlock('bulletList', item)).toBe(false);
  expect(xml(editor)).toBe('<doc><ul><li>One</li></ul></doc>');
});

it('converts mapped blocks only when schema and attributes can be preserved', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="urn:test" targetNamespace="urn:test">
    <xs:element name="doc"><xs:complexType><xs:choice><xs:element ref="t:p"/><xs:element ref="t:h"/></xs:choice></xs:complexType></xs:element>
    <xs:element name="p" type="xs:string"/>
    <xs:element name="h" type="xs:string"/>
  </xs:schema>`;
  const mappings = { nodes: [{ node: 'p', name: 'P', namespaceURI: 'urn:test', roles: ['paragraph'] },
    { node: 'h', name: 'H', namespaceURI: 'urn:test', roles: ['heading1'] }] };
  const editor = makeEditor('<t:doc xmlns:t="urn:test"><t:p>Hello</t:p></t:doc>', xsd, mappings);
  expect(editor.convertBlock('heading1', editor.document.root.firstElementChild)).toBe(true);
  expect(xml(editor)).toBe('<t:doc xmlns:t="urn:test"><t:h>Hello</t:h></t:doc>');
  editor.undo();
  expect(xml(editor)).toBe('<t:doc xmlns:t="urn:test"><t:p>Hello</t:p></t:doc>');
  const withAttribute = makeEditor('<t:doc xmlns:t="urn:test"><t:p xml:lang="nl">Hello</t:p></t:doc>', xsd, mappings);
  expect(withAttribute.convertBlock('heading1', withAttribute.document.root.firstElementChild)).toBe(false);
  expect(xml(withAttribute)).toContain('xml:lang="nl"');
});

it('preserves namespace-qualified names in mapped inline edits', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="urn:test" targetNamespace="urn:test">
    <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="t:p"/></xs:sequence></xs:complexType></xs:element>
    <xs:element name="p"><xs:complexType mixed="true"><xs:sequence><xs:element ref="t:b" minOccurs="0" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>
    <xs:element name="b" type="xs:string"/>
  </xs:schema>`;
  const editor = makeEditor('<t:doc xmlns:t="urn:test" xml:lang="nl"><t:p>Hello</t:p></t:doc>', xsd,
    { nodes: [{ node: 'b', name: 'B', namespaceURI: 'urn:test', roles: ['bold'] }] });
  select(editor.document.root.firstElementChild, 'Hello', 1, 4);
  expect(editor.applyInline('bold')).toBe(true);
  expect(xml(editor)).toBe('<t:doc xmlns:t="urn:test" xml:lang="nl"><t:p>H<t:b>ell</t:b>o</t:p></t:doc>');
});
