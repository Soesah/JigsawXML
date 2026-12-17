/// <reference types="node" />
import { readFileSync } from 'fs';
import { join } from 'path';
import { ComplexDocument } from './document/complex-document';
import { ComplexNode } from './document/elements/complex-node';
import { ComplexText } from './document/elements/complex-text';
import { JigsawEditor } from './jigsaw-editor';
import { EditorConfiguration, inlineRoles, InlineRole, NodeConfiguration } from './node-config/node-configuration';
import { parseXMLDocument } from './util/dom.util';
import { DOMRenderer } from './renderer/dom-renderer';
import { validateDocument } from './schema/schema-validation';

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
  range.setStart(element.firstChild ?? element, start);
  range.setEnd(element.firstChild ?? element, end);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  return element;
};

afterEach(() => {
  document.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

describe('mixed block container classification', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="section"/></xs:sequence></xs:complexType></xs:element>
    <xs:element name="section"><xs:complexType mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded">
      <xs:element ref="p"/><xs:element ref="bold"/>
    </xs:choice></xs:complexType></xs:element>
    <xs:element name="p"><xs:complexType mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded">
      <xs:element ref="bold"/>
    </xs:choice></xs:complexType></xs:element>
    <xs:element name="bold" type="xs:string"/>
  </xs:schema>`;
  const roles = { nodes: [
    { node: 'section', name: 'Section', roles: ['blockContainer'] },
    { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
    { node: 'bold', name: 'Bold', roles: ['bold'] },
  ] };

  it('inserts and splits children without changing mixed schema or whitespace and supports undo', () => {
    const source = '<doc><section>\n<p>Alpha</p>\n<p>Next</p>\n</section></doc>';
    const editor = makeEditor(source, xsd, roles);
    const section = editor.document.root.firstElementChild;
    expect(section.mixed).toBe(true);
    expect(editor.isBlockContainer(section)).toBe(true);
    expect(editor.getInsertableNames(section)).toContain('p');
    const paragraph = section.firstElementChild;
    const element = select(paragraph, 'Alpha', 2, 2);
    element.addEventListener('keydown', event => editor.handleDomEvent(event));
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(xml(editor)).toBe('<doc><section>\n<p>Al</p><p>pha</p>\n<p>Next</p>\n</section></doc>');
    validateDocument(editor.document.getXML(), editor.document.schema);
    editor.undo();
    expect(xml(editor)).toBe(source);
    editor.redo();
    expect(xml(editor)).toContain('<p>Al</p><p>pha</p>');
    const liveSection = editor.document.root.firstElementChild;
    expect(editor.insertChild(liveSection, 'p')).toBe(true);
    validateDocument(editor.document.getXML(), editor.document.schema);
    editor.undo();
    expect(xml(editor)).toContain('<p>Al</p><p>pha</p>');
  });

  it.each([
    '<section>direct<bold>inline</bold><p>Alpha</p></section>',
    '<section><![CDATA[ ]]><p>Alpha</p></section>',
    '<section><!--keep--><p>Alpha</p></section>',
    '<section><?keep value?><p>Alpha</p></section>',
    '<section xml:space="preserve"> <p>Alpha</p></section>',
  ])('falls back for meaningful direct content or metadata: %s', content => {
    const source = `<doc>${content}</doc>`;
    const editor = makeEditor(source, xsd, roles);
    const section = editor.document.root.firstElementChild;
    expect(section.mixed).toBe(true);
    expect(editor.isBlockContainer(section)).toBe(false);
    expect(editor.getInsertableNames(section)).not.toContain('p');
    const paragraph = section.elementChildNodes.find(child => child.name === 'p')!;
    const element = select(paragraph, 'Alpha', 2, 2);
    element.addEventListener('keydown', event => editor.handleDomEvent(event));
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(xml(editor)).toBe(source);
    expect(editor.canUndo).toBe(false);
  });

  it.each([
    { separator: '', result: '<doc><section><p>AB</p></section></doc>' },
    { separator: '\n', result: '<doc><section><p>A</p>\n<p>B</p></section></doc>' },
  ])('merges only without intervening mixed content', ({ separator, result }) => {
    const source = `<doc><section><p>A</p>${separator}<p>B</p></section></doc>`;
    const editor = makeEditor(source, xsd, roles);
    const second = editor.document.root.firstElementChild.elementChildNodes[1];
    const element = select(second, 'B', 0, 0);
    element.addEventListener('keydown', event => editor.handleDomEvent(event));
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
    expect(xml(editor)).toBe(result);
    if (!separator) {
      editor.undo();
      expect(xml(editor)).toBe(source);
    } else {
      expect(editor.canUndo).toBe(false);
    }
  });

  it('respects inherited xml:space', () => {
    const source = '<doc xml:space="preserve"><section> <p>Alpha</p></section></doc>';
    const editor = makeEditor(source, xsd, roles);
    expect(editor.isBlockContainer(editor.document.root.firstElementChild)).toBe(false);
    expect(xml(editor)).toBe(source);
  });

  it('moves a mixed-container block with its inline selection and undo/redo', () => {
    const source = '<doc><section><p>A<bold>X</bold></p>\n<p>B</p></section></doc>';
    const result = '<doc><section><p>B</p>\n<p>A<bold>X</bold></p></section></doc>';
    const editor = makeEditor(source, xsd, roles);
    const section = editor.document.root.firstElementChild;
    const first = section.elementChildNodes[0], bold = first.firstElementChild;
    const selection = { id: bold.uuid, offset: 1 };
    jest.spyOn(editor, 'captureSelection').mockReturnValue(selection);
    const changed = jest.fn();
    editor.on('changedDocument', changed);
    expect(editor.canMoveBlock('down', bold)).toBe(true);
    expect(editor.moveBlock('down', bold)).toBe(true);
    expect(xml(editor)).toBe(result);
    expect(section.elementChildNodes[1]).toBe(first);
    expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ data: selection }));
    validateDocument(editor.document.getXML(), editor.document.schema);
    editor.undo();
    expect(xml(editor)).toBe(source);
    expect(editor.moveBlock('up', first)).toBe(false);
    editor.redo();
    expect(xml(editor)).toBe(result);
  });

  it.each([
    '<section>direct<p>A</p><p>B</p></section>',
    '<section><p>A</p><!--keep--><p>B</p></section>',
    '<section><p>A</p><?keep value?><p>B</p></section>',
    '<section xml:space="preserve"><p>A</p> <p>B</p></section>',
  ])('refuses block moves across mixed metadata: %s', content => {
    const source = `<doc>${content}</doc>`;
    const editor = makeEditor(source, xsd, roles);
    const paragraph = editor.document.root.firstElementChild.elementChildNodes[0];
    expect(editor.canMoveBlock('down', paragraph)).toBe(false);
    expect(editor.moveBlock('down', paragraph)).toBe(false);
    expect(xml(editor)).toBe(source);
    expect(editor.canUndo).toBe(false);
  });
});

const pasteHTML = (editor: JigsawEditor, element: HTMLElement, html: string) => {
  const preventDefault = jest.fn();
  editor.handlePaste({
    currentTarget: element, preventDefault, stopPropagation() {},
    clipboardData: { types: ['text/plain', 'text/html'], getData: (type: string) => type === 'text/html' ? html : 'plain' },
  } as unknown as ClipboardEvent);
  expect(preventDefault).toHaveBeenCalled();
};

function selectParagraphs(editor: JigsawEditor, start: number, end: number,
  paragraphs = editor.document.root.elementChildNodes[1].elementChildNodes): [HTMLElement, HTMLElement] {
  const wrapper = document.createElement('div');
  const elements = paragraphs.map(node => {
    const element = document.createElement('p');
    element.dataset.editorNodeId = node.uuid;
    element.setAttribute('contenteditable', 'true');
    element.textContent = editor.textValue(node);
    wrapper.append(element);
    return element;
  });
  document.body.append(wrapper);
  const range = document.createRange();
  range.setStart(elements[0].firstChild!, start);
  range.setEnd(elements[elements.length - 1].firstChild!, end);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  return [elements[0], elements[elements.length - 1]];
}

it('replaces selected text across paragraphs atomically and restores selection on undo', () => {
  const editor = makeEditor(recipe('<paragraph>First</paragraph><paragraph>Middle</paragraph><paragraph>Last</paragraph>'));
  const [first] = selectParagraphs(editor, 2, 2);
  const before = xml(editor);
  const paragraphs = editor.document.root.elementChildNodes[1].elementChildNodes;
  const selection = { id: paragraphs[0].uuid, offset: 2, endId: paragraphs[2].uuid, selectionEnd: 2 };
  expect(editor.captureSelection()).toEqual(selection);
  const changed = jest.fn();
  editor.on('changedDocument', changed);
  const event = new InputEvent('beforeinput', { inputType: 'insertText', data: 'X', bubbles: true, cancelable: true });
  first.addEventListener('beforeinput', editor.handleBeforeInput.bind(editor));
  first.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(xml(editor)).toContain('<paragraph>FiXst</paragraph>');
  editor.undo();
  expect(xml(editor)).toBe(before);
  expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ data: selection }));
  editor.redo();
  expect(xml(editor)).toContain('<paragraph>FiXst</paragraph>');
});

it('formats text across paragraphs as one undoable edit', () => {
  const editor = makeEditor(recipe('<paragraph>First</paragraph><paragraph>Middle</paragraph><paragraph>Last</paragraph>'));
  selectParagraphs(editor, 2, 2);
  const before = xml(editor);
  expect(editor.canApplyInline('bold')).toBe(true);
  expect(editor.applyInline('bold')).toBe(true);
  expect(xml(editor)).toContain('<paragraph>Fi<strong>rst</strong></paragraph>' +
    '<paragraph><strong>Middle</strong></paragraph><paragraph><strong>La</strong>st</paragraph>');
  editor.undo();
  expect(xml(editor)).toBe(before);
  editor.redo();
  expect(xml(editor)).toContain('<paragraph>Fi<strong>rst</strong></paragraph>');
});

it('formats and replaces adjacent list items without losing text and history', () => {
  const editor = makeEditor(recipe('<list><item>First</item><item>Middle</item><item>Last</item></list>'));
  const list = editor.document.root.elementChildNodes[1].firstElementChild;
  selectParagraphs(editor, 2, 2, list.elementChildNodes);
  const before = xml(editor);
  expect(editor.applyInline('bold')).toBe(true);
  expect(xml(editor)).toContain('<item>Fi<strong>rst</strong></item><item><strong>Middle</strong></item>' +
    '<item><strong>La</strong>st</item>');
  editor.undo();
  expect(xml(editor)).toBe(before);
  const currentList = editor.document.root.elementChildNodes[1].firstElementChild;
  document.body.replaceChildren();
  const [target] = selectParagraphs(editor, 2, 2, currentList.elementChildNodes);
  pasteHTML(editor, target, '<b>X</b>');
  expect(xml(editor)).toContain('<list><item>Fi<strong>X</strong>st</item></list>');
  editor.undo();
  expect(xml(editor)).toBe(before);
});

it('refuses list-item replacement when it would discard attributes', () => {
  const editor = makeEditor(recipe('<list><item>First</item><item xml:lang="en">Last</item></list>'));
  const list = editor.document.root.elementChildNodes[1].firstElementChild;
  const [first] = selectParagraphs(editor, 2, 2, list.elementChildNodes);
  const before = xml(editor);
  const error = jest.fn();
  editor.on('editError', error);
  pasteHTML(editor, first, '<b>X</b>');
  expect(error).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.any(Error) }));
  expect(xml(editor)).toBe(before);
  expect(editor.canUndo).toBe(false);
});

it('edits compatible unmapped steps while preserving formatting whitespace and first-step attributes', () => {
  const source = recipe('<paragraph>Intro</paragraph>').replace('</recipe>',
    '<preparation>\n  <step duration="5">First</step>\n  <step>Last</step>\n</preparation></recipe>');
  const editor = makeEditor(source);
  const steps = editor.document.root.elementChildNodes.at(-1)!;
  const [first] = selectParagraphs(editor, 2, 2, steps.elementChildNodes);
  const before = xml(editor);
  const selection = { id: steps.elementChildNodes[0].uuid, offset: 2,
    endId: steps.elementChildNodes[1].uuid, selectionEnd: 2 };
  const changed = jest.fn();
  editor.on('changedDocument', changed);
  pasteHTML(editor, first, '<p><b>X</b></p>');
  expect(xml(editor)).toContain('<preparation>\n  <step duration="5">Fi<strong>X</strong>st</step>\n  \n</preparation>');
  validateDocument(editor.document.getXML(), editor.document.schema);
  editor.undo();
  expect(xml(editor)).toBe(before);
  expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ data: selection }));
  editor.redo();
  expect(xml(editor)).toContain('<step duration="5">Fi<strong>X</strong>st</step>');
});

it('formats unmapped steps with attributes without moving or discarding them', () => {
  const source = recipe('<paragraph>Intro</paragraph>').replace('</recipe>',
    '<preparation><step duration="5">First</step>\n<step duration="9">Last</step></preparation></recipe>');
  const editor = makeEditor(source);
  const steps = editor.document.root.elementChildNodes.at(-1)!;
  selectParagraphs(editor, 2, 2, steps.elementChildNodes);
  const before = xml(editor);
  expect(editor.applyInline('bold')).toBe(true);
  expect(xml(editor)).toContain('<step duration="5">Fi<strong>rst</strong></step>\n' +
    '<step duration="9"><strong>La</strong>st</step>');
  editor.undo();
  expect(xml(editor)).toBe(before);
  editor.redo();
  expect(xml(editor)).toContain('<step duration="9"><strong>La</strong>st</step>');
});

it('refuses to merge steps when an affected step or separator has protected metadata', () => {
  for (const preparation of [
    '<step>First</step>\n<step duration="9">Last</step>',
    '<step>First</step><!-- keep --><step>Last</step>',
    '<step>First</step><![CDATA[\n]]><step>Last</step>',
  ]) {
    const source = recipe('<paragraph>Intro</paragraph>').replace('</recipe>', `<preparation>${preparation}</preparation></recipe>`);
    const editor = makeEditor(source);
    const steps = editor.document.root.elementChildNodes.at(-1)!;
    const [first] = selectParagraphs(editor, 2, 2, steps.elementChildNodes);
    const before = xml(editor);
    const range = document.getSelection()!.getRangeAt(0);
    expect(editor.canSelectAcrossBlocks(range)).toBe(true);
    const error = jest.fn();
    editor.on('editError', error);
    pasteHTML(editor, first, '<b>X</b>');
    expect(error).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.anything() }));
    expect(xml(editor)).toBe(before);
    expect(editor.canUndo).toBe(false);
    document.body.replaceChildren();
  }
});

it('does not treat different mapped block types or inline hosts as compatible steps', () => {
  const article = makeEditor('<article><title>A</title><section><heading>First</heading><paragraph>Last</paragraph></section></article>',
    articleSchema, articleConfig);
  const section = article.document.root.elementChildNodes[1];
  selectParagraphs(article, 2, 2, section.elementChildNodes);
  expect(article.canSelectAcrossBlocks(document.getSelection()!.getRangeAt(0))).toBe(false);
  document.body.replaceChildren();

  const source = recipe('<paragraph>Intro</paragraph>').replace('</recipe>',
    '<preparation><step>First</step><step>Last</step></preparation></recipe>');
  const editor = makeEditor(source);
  const steps = editor.document.root.elementChildNodes.at(-1)!;
  const [first, last] = selectParagraphs(editor, 2, 2, steps.elementChildNodes);
  first.style.display = 'inline';
  last.style.display = 'inline';
  expect(editor.canSelectAcrossBlocks(document.getSelection()!.getRangeAt(0))).toBe(false);
});

it('refuses a step merge when the parent requires both steps', () => {
  const source = recipe('<paragraph>Intro</paragraph>').replace('</recipe>',
    '<preparation><step>First</step>\n<step>Last</step></preparation></recipe>');
  const requiredSteps = schema.replace('<xs:element ref="step" maxOccurs="unbounded"/>',
    '<xs:element ref="step" minOccurs="2" maxOccurs="unbounded"/>');
  const editor = makeEditor(source, requiredSteps);
  const steps = editor.document.root.elementChildNodes.at(-1)!;
  const [first] = selectParagraphs(editor, 2, 2, steps.elementChildNodes);
  const before = xml(editor);
  const error = jest.fn();
  editor.on('editError', error);
  pasteHTML(editor, first, '<b>X</b>');
  expect(error).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.any(Error) }));
  expect(xml(editor)).toBe(before);
  expect(editor.canUndo).toBe(false);
  expect(editor.applyInline('bold')).toBe(true);
  expect(xml(editor)).toContain('<step>Fi<strong>rst</strong></step>\n<step><strong>La</strong>st</step>');
});

it('refuses cross-paragraph replacement that would discard attributes', () => {
  const editor = makeEditor(recipe('<paragraph>First</paragraph><paragraph xml:lang="en">Last</paragraph>'));
  const [first] = selectParagraphs(editor, 2, 2);
  const before = xml(editor);
  const event = new InputEvent('beforeinput', { inputType: 'insertText', data: 'X', bubbles: true, cancelable: true });
  first.addEventListener('beforeinput', editor.handleBeforeInput.bind(editor));
  first.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(xml(editor)).toBe(before);
  expect(editor.canUndo).toBe(false);
});

it('pastes rich inline content across paragraphs as one edit and restores the selection', () => {
  const editor = makeEditor(recipe('<paragraph>First</paragraph><paragraph>Middle</paragraph><paragraph>Last</paragraph>'));
  const [first] = selectParagraphs(editor, 2, 2);
  const before = xml(editor);
  const paragraphs = editor.document.root.elementChildNodes[1].elementChildNodes;
  const selection = { id: paragraphs[0].uuid, offset: 2, endId: paragraphs[2].uuid, selectionEnd: 2 };
  const changed = jest.fn();
  editor.on('changedDocument', changed);
  pasteHTML(editor, first, '<b>X</b><i>Y</i>');
  expect(xml(editor)).toContain('<paragraph>Fi<strong>X</strong><emphasis>Y</emphasis>st</paragraph>');
  expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ data: { id: paragraphs[0].uuid, offset: 4 } }));
  editor.undo();
  expect(xml(editor)).toBe(before);
  expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ data: selection }));
  editor.redo();
  expect(xml(editor)).toContain('<paragraph>Fi<strong>X</strong><emphasis>Y</emphasis>st</paragraph>');
});

it('pastes structured content across paragraphs without losing surrounding text', () => {
  const editor = makeEditor(recipe('<paragraph>First</paragraph><paragraph>Middle</paragraph><paragraph>Last</paragraph>'));
  const [first] = selectParagraphs(editor, 2, 2);
  const before = xml(editor);
  pasteHTML(editor, first, '<p>One <b>bold</b></p><ul><li>Two</li><li>Three</li></ul>');
  const result = '<paragraph>Fi</paragraph><paragraph>One <strong>bold</strong></paragraph>' +
    '<list><item>Two</item><item>Three</item></list><paragraph>st</paragraph>';
  expect(xml(editor)).toContain(result);
  validateDocument(editor.document.getXML(), editor.document.schema);
  editor.undo();
  expect(xml(editor)).toBe(before);
  editor.redo();
  expect(xml(editor)).toContain(result);
});

it('retains parent whitespace when structured paste replaces several paragraphs', () => {
  const editor = makeEditor(recipe('<paragraph>First</paragraph>\n  <paragraph>Middle</paragraph>\n  <paragraph>Last</paragraph>'));
  const [first] = selectParagraphs(editor, 2, 2);
  const before = xml(editor);
  pasteHTML(editor, first, '<p>One</p><p>Two</p>');
  expect(xml(editor)).toContain('<description><paragraph>Fi</paragraph><paragraph>One</paragraph>' +
    '<paragraph>Two</paragraph><paragraph>st</paragraph>\n  \n  </description>');
  editor.undo();
  expect(xml(editor)).toBe(before);
  editor.redo();
  expect(xml(editor)).toContain('<paragraph>Two</paragraph><paragraph>st</paragraph>');
});

it('preserves unselected formatted content on both sides of a rich paste', () => {
  const editor = makeEditor(recipe('<paragraph><strong>Keep</strong>First</paragraph>' +
    '<paragraph>Last<emphasis>After</emphasis></paragraph>'));
  const paragraphs = editor.document.root.elementChildNodes[1].elementChildNodes;
  const wrapper = document.createElement('div');
  wrapper.innerHTML = '<p contenteditable="true"><strong>Keep</strong>First</p>' +
    '<p contenteditable="true">Last<em>After</em></p>';
  const [first, last] = Array.from(wrapper.querySelectorAll('p'));
  first.dataset.editorNodeId = paragraphs[0].uuid;
  last.dataset.editorNodeId = paragraphs[1].uuid;
  first.firstElementChild!.setAttribute('data-editor-node-id', paragraphs[0].firstElementChild.uuid);
  last.firstElementChild!.setAttribute('data-editor-node-id', paragraphs[1].firstElementChild.uuid);
  document.body.append(wrapper);
  const range = document.createRange();
  range.setStart(first.lastChild!, 2);
  range.setEnd(last.firstChild!, 2);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  const before = xml(editor);
  pasteHTML(editor, first, '<b>X</b>');
  expect(xml(editor)).toContain('<paragraph><strong>Keep</strong>Fi<strong>X</strong>st<emphasis>After</emphasis></paragraph>');
  editor.undo();
  expect(xml(editor)).toBe(before);
});

it('refuses rich paste that would discard metadata or split a surrogate pair', () => {
  for (const [description, start, html] of [
    ['<paragraph>First</paragraph><paragraph xml:lang="en">Last</paragraph>', 2, '<b>X</b>'],
    ['<paragraph>A😀B</paragraph><paragraph>Last</paragraph>', 2, '<b>X</b>'],
    ['<paragraph>First</paragraph><paragraph>Last</paragraph>', 2, '<img src="https://invalid.example/x">'],
  ] as const) {
    const editor = makeEditor(recipe(description));
    const [first] = selectParagraphs(editor, start, 2);
    const before = xml(editor);
    const error = jest.fn();
    editor.on('editError', error);
    pasteHTML(editor, first, html);
    expect(xml(editor)).toBe(before);
    expect(error).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.any(Error) }));
    expect(editor.canUndo).toBe(false);
    document.body.replaceChildren();
  }
});

it('continues to paste plain text across paragraphs', () => {
  const editor = makeEditor(recipe('<paragraph>First</paragraph><paragraph>Last</paragraph>'));
  const [first] = selectParagraphs(editor, 2, 2);
  const before = xml(editor);
  editor.handlePaste({
    currentTarget: first, preventDefault() {}, stopPropagation() {},
    clipboardData: { types: ['text/plain'], getData: () => 'X' },
  } as unknown as ClipboardEvent);
  expect(xml(editor)).toContain('<paragraph>FiXst</paragraph>');
  editor.undo();
  expect(xml(editor)).toBe(before);
});

it('does not split surrogate pairs when replacing across paragraphs', () => {
  const editor = makeEditor(recipe('<paragraph>A😀B</paragraph><paragraph>Last</paragraph>'));
  const [first] = selectParagraphs(editor, 2, 2);
  const before = xml(editor);
  const event = new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true });
  first.addEventListener('beforeinput', editor.handleBeforeInput.bind(editor));
  first.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(xml(editor)).toBe(before);
  expect(editor.canUndo).toBe(false);
});

it('pastes rich inline content using roles as one undoable edit', () => {
  const editor = makeEditor(recipe('<paragraph>abcd</paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, 'abcd', 1, 3);
  pasteHTML(editor, element, '<strong>X</strong><span style="font-style: italic">Y</span>');
  expect(xml(editor)).toContain('<paragraph>a<strong>X</strong><emphasis>Y</emphasis>d</paragraph>');
  editor.undo();
  expect(xml(editor)).toContain('<paragraph>abcd</paragraph>');
  editor.redo();
  expect(xml(editor)).toContain('<paragraph>a<strong>X</strong><emphasis>Y</emphasis>d</paragraph>');
});

it('pastes paragraphs and lists in schema order without losing surrounding content', () => {
  const editor = makeEditor(recipe('<paragraph>Before</paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, 'Before', 6, 6);
  pasteHTML(editor, element, '<p>One <b>bold</b></p><ul><li>First</li><li><i>Second</i></li></ul>');
  expect(xml(editor)).toContain('<paragraph>Before</paragraph><paragraph>One <strong>bold</strong></paragraph>' +
    '<list><item>First</item><item><emphasis>Second</emphasis></item></list>');
  editor.undo();
  expect(xml(editor)).toContain('<description><paragraph>Before</paragraph></description>');
  editor.redo();
  expect(xml(editor)).toContain('<item><emphasis>Second</emphasis></item>');
});

it('pastes a table with headers, spans and formatted cell text as one edit', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>Old</heading><paragraph>BeforeAfter</paragraph></section></article>',
    articleSchema, articleConfig);
  const before = xml(editor);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = select(paragraph, 'BeforeAfter', 6, 6);
  const changes = jest.fn();
  editor.on('changedDocument', changes);
  pasteHTML(editor, element, '<table class="MsoTable"><thead><tr><th colspan="2">Group</th><th>Qty</th></tr></thead>' +
    '<tbody><tr><td rowspan="2">A</td><td><p>one <b>bold</b></p></td><td>1</td></tr>' +
    '<tr><td>two</td><td>2</td></tr></tbody></table>');
  const expected = '<paragraph>Before</paragraph><table><thead><row><thcell colspan="2">Group</thcell>' +
    '<thcell>Qty</thcell></row></thead><tbody><row><cell rowspan="2">A</cell>' +
    '<cell>one <bold>bold</bold></cell><cell>1</cell></row><row><cell>two</cell><cell>2</cell></row></tbody>' +
    '</table><paragraph>After</paragraph>';
  expect(xml(editor)).toContain(expected);
  expect(changes).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ offset: 1 }) }));
  editor.undo();
  expect(xml(editor)).toBe(before);
  editor.redo();
  expect(xml(editor)).toContain(expected);
});

it('promotes an initial header row and flattens unmappable tables without losing cell text', () => {
  const article = makeEditor('<article><title>A</title><section><heading>Old</heading><paragraph>Before</paragraph></section></article>',
    articleSchema, articleConfig);
  const paragraph = article.document.root.elementChildNodes[1].elementChildNodes[1];
  pasteHTML(article, select(paragraph, 'Before', 6, 6),
    '<table><tr><th>Name</th><th>Value</th></tr><tr><td>Alpha</td><td>Beta</td></tr></table>');
  expect(xml(article)).toContain('<thead><row><thcell>Name</thcell><thcell>Value</thcell></row></thead>' +
    '<tbody><row><cell>Alpha</cell><cell>Beta</cell></row></tbody>');

  const editor = makeEditor(recipe('<paragraph>Before</paragraph>'));
  const original = xml(editor);
  const node = editor.document.root.elementChildNodes[1].firstElementChild;
  pasteHTML(editor, select(node, 'Before', 6, 6),
    '<table><tr><th>Name</th><th>Value</th></tr><tr><td>Alpha</td><td><b>Beta</b></td></tr></table>');
  expect(xml(editor)).toContain('<paragraph>Name\tValue</paragraph><paragraph>Alpha\t<strong>Beta</strong></paragraph>');
  editor.undo();
  expect(xml(editor)).toBe(original);
  editor.redo();
  expect(xml(editor)).toContain('Alpha\t<strong>Beta</strong>');
});

it('simplifies invalid spans and refuses unsafe table content without mutating XML', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>Old</heading><paragraph>Before</paragraph></section></article>',
    articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  pasteHTML(editor, select(paragraph, 'Before', 6, 6),
    '<table><tr><td colspan="0">Alpha</td><td>Beta</td></tr></table>');
  expect(xml(editor)).toContain('<paragraph>Alpha\tBeta</paragraph>');
  editor.undo();
  const before = xml(editor);
  const live = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const error = jest.fn();
  editor.on('editError', error);
  pasteHTML(editor, select(live, 'Before', 6, 6), '<table><tr><td>A<img src="https://invalid.example/a"></td></tr></table>');
  expect(xml(editor)).toBe(before);
  expect(error).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
    message: expect.stringContaining('unsupported element <img>'),
  }) }));
});

it('preserves table text inside the current paragraph when sibling blocks cannot fit', () => {
  const limited = articleSchema.replace('<xs:choice maxOccurs="unbounded">', '<xs:choice maxOccurs="1">');
  const editor = makeEditor('<article><title>A</title><section><heading>Old</heading><paragraph>BeforeAfter</paragraph></section></article>',
    limited, articleConfig);
  const before = xml(editor);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  pasteHTML(editor, select(paragraph, 'BeforeAfter', 6, 6),
    '<table><tr><td>One</td><td>Two</td></tr><tr><td>Three</td><td>Four</td></tr></table>');
  expect(xml(editor)).toContain('<paragraph>BeforeOne\tTwo\nThree\tFourAfter</paragraph>');
  editor.undo();
  expect(xml(editor)).toBe(before);
});

const nestedListSchema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="doc"><xs:complexType><xs:choice maxOccurs="unbounded">
    <xs:element ref="p"/><xs:element ref="ul"/><xs:element ref="ol"/>
  </xs:choice></xs:complexType></xs:element>
  <xs:element name="p" type="xs:string"/>
  <xs:element name="ul" type="listType"/><xs:element name="ol" type="listType"/>
  <xs:complexType name="listType"><xs:sequence><xs:element ref="li" maxOccurs="unbounded"/></xs:sequence></xs:complexType>
  <xs:element name="li"><xs:complexType mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded">
    <xs:element ref="ul"/><xs:element ref="ol"/><xs:element name="strong" type="xs:string"/>
  </xs:choice></xs:complexType></xs:element>
</xs:schema>`;
const nestedListConfig = { nodes: [
  { node: 'p', name: 'Paragraph', roles: ['paragraph'] }, { node: 'ul', name: 'Bullets', roles: ['bulletList'] },
  { node: 'ol', name: 'Numbers', roles: ['orderedList'] }, { node: 'li', name: 'Item', roles: ['listItem'] },
  { node: 'strong', name: 'Bold', roles: ['bold'] },
] };

const clipboardFixtures = ['google-docs', 'microsoft-word', 'pages'].map(name => ({
  name, html: readFileSync(join(process.cwd(), 'src/jigsaw/document/fixtures/clipboard', `${name}.html`), 'utf8'),
}));

it.each(clipboardFixtures.flatMap(fixture => [0, 6, 11].map(offset => ({ ...fixture, offset }))))(
  'pastes $name into an article at offset $offset with separate flattened list items',
  ({ html, offset }) => {
    const source = '<article><title>A</title><section><heading>Old</heading><paragraph>BeforeAfter</paragraph></section></article>';
    const editor = makeEditor(source, articleSchema, articleConfig);
    const original = xml(editor);
    const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
    const error = jest.fn();
    editor.on('editError', error);
    pasteHTML(editor, select(paragraph, 'BeforeAfter', offset, offset), html);
    const result = xml(editor);
    expect(error.mock.calls.filter(([event]) => event.data)).toEqual([]);
    expect(result).toContain('<paragraph><bold>Bold Heading</bold></paragraph>');
    expect(result).toContain('<ul><li>Parent item</li><li>Nested item</li></ul>');
    expect(result).toContain('<cell><bold>Header 1</bold></cell><cell><bold>Header 2</bold></cell>');
    expect(result).toContain('<cell>Cell A1</cell><cell>Cell B1</cell>');
    if (offset > 0) expect(result).toContain(`<paragraph>${'BeforeAfter'.slice(0, offset)}</paragraph>`);
    if (offset < 11) expect(result).toContain(`<paragraph>${'BeforeAfter'.slice(offset)}</paragraph>`);
    validateDocument(parseXMLDocument(result), editor.document.schema);
    editor.undo();
    expect(xml(editor)).toBe(original);
    editor.redo();
    expect(xml(editor)).toBe(result);
  },
);

it.each(clipboardFixtures)('preserves $name nesting when the article schema supports it', ({ html }) => {
  const nestedArticle = articleSchema
    .replace('<xs:element name="li" type="inlineContentType" maxOccurs="unbounded"/>',
      '<xs:element name="li" type="nestedItemType" maxOccurs="unbounded"/>')
    .replace('</xs:schema>', `<xs:complexType name="nestedItemType" mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded">
      <xs:element name="bold" type="inlineContentType"/><xs:element ref="ul"/><xs:element ref="ol"/>
    </xs:choice></xs:complexType></xs:schema>`);
  const editor = makeEditor('<article><title>A</title><section><heading>Old</heading><paragraph>Before</paragraph></section></article>',
    nestedArticle, articleConfig);
  const original = xml(editor);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  pasteHTML(editor, select(paragraph, 'Before', 6, 6), html);
  const result = xml(editor);
  expect(result).toContain('<ul><li>Parent item<ul><li>Nested item</li></ul></li></ul>');
  validateDocument(parseXMLDocument(result), editor.document.schema);
  editor.undo();
  expect(xml(editor)).toBe(original);
  editor.redo();
  expect(xml(editor)).toBe(result);
});

it('preserves nested list kinds, ordering and inline formatting as one edit', () => {
  const editor = makeEditor('<doc><p>BeforeAfter</p></doc>', nestedListSchema, nestedListConfig);
  const before = xml(editor);
  const paragraph = editor.document.root.firstElementChild;
  const element = select(paragraph, 'BeforeAfter', 6, 6);
  const changes = jest.fn();
  editor.on('changedDocument', changes);
  pasteHTML(editor, element, '<ul><li><p>First <b>bold</b></p><ol><li>Nested</li>' +
    '<li>Second<ul><li>Deep</li></ul></li></ol> tail</li><li>Last</li></ul>');
  const expected = '<p>Before</p><ul><li>First <strong>bold</strong><ol><li>Nested</li>' +
    '<li>Second<ul><li>Deep</li></ul></li></ol> tail</li><li>Last</li></ul><p>After</p>';
  expect(xml(editor)).toContain(expected);
  const last = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  expect(changes).toHaveBeenLastCalledWith(expect.objectContaining({ data: { id: last.uuid, offset: 4 } }));
  editor.undo();
  expect(xml(editor)).toBe(before);
  expect(changes).toHaveBeenLastCalledWith(expect.objectContaining({ data: { id: paragraph.uuid, offset: 6 } }));
  editor.redo();
  expect(xml(editor)).toContain(expected);
});

it('maps list items with required paragraph wrappers and nested lists', () => {
  const structured = nestedListSchema.replace(
    /<xs:element name="li"><xs:complexType mixed="true">[\s\S]*?<\/xs:complexType><\/xs:element>/,
    '<xs:element name="li"><xs:complexType><xs:sequence><xs:element ref="p"/>' +
      '<xs:choice minOccurs="0" maxOccurs="unbounded"><xs:element ref="ul"/><xs:element ref="ol"/>' +
      '</xs:choice></xs:sequence></xs:complexType></xs:element>');
  const editor = makeEditor('<doc><p>Before</p></doc>', structured, nestedListConfig);
  const paragraph = editor.document.root.firstElementChild;
  pasteHTML(editor, select(paragraph, 'Before', 6, 6),
    '<ul><li>Parent<ol><li>Child</li></ol></li><li>Last</li></ul>');
  expect(xml(editor)).toContain('<ul><li><p>Parent</p><ol><li><p>Child</p></li></ol></li><li><p>Last</p></li></ul>');
});

it('simplifies unsupported nesting while preserving text order and undo', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>Old</heading><paragraph>Before</paragraph></section></article>',
    articleSchema, articleConfig);
  const original = xml(editor);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  pasteHTML(editor, select(paragraph, 'Before', 6, 6),
    '<ul><li><p>Parent</p><ol><li><b>Child</b><ul><li>Deep</li></ul></li></ol> after</li><li>Last</li></ul>');
  const expected = '<ul><li>Parent</li><li><bold>Child</bold></li><li>Deep\n after</li><li>Last</li></ul>';
  expect(xml(editor)).toContain(expected);
  editor.undo();
  expect(xml(editor)).toBe(original);
  editor.redo();
  expect(xml(editor)).toContain(expected);
});

it('preserves supported nesting when another nested list kind is not allowed', () => {
  const bulletsOnly = nestedListSchema.replace(
    '<xs:element ref="ul"/><xs:element ref="ol"/><xs:element name="strong" type="xs:string"/>',
    '<xs:element ref="ul"/><xs:element name="strong" type="xs:string"/>');
  const editor = makeEditor('<doc><p>Before</p></doc>', bulletsOnly, nestedListConfig);
  const paragraph = editor.document.root.firstElementChild;
  pasteHTML(editor, select(paragraph, 'Before', 6, 6),
    '<ul><li>Parent<ul><li>Kept</li></ul><ol><li>Flattened</li></ol> tail</li></ul>');
  expect(xml(editor)).toContain('<ul><li>Parent<ul><li>Kept</li></ul></li><li>Flattened\n tail</li></ul>');
});

it('replaces adjacent article paragraphs with a clipboard fixture as one edit', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>Old</heading><paragraph>First</paragraph><paragraph>Last</paragraph></section></article>',
    articleSchema, articleConfig);
  const original = xml(editor);
  const [first] = selectParagraphs(editor, 2, 2, editor.document.root.elementChildNodes[1].elementChildNodes.slice(1));
  pasteHTML(editor, first, clipboardFixtures[0].html);
  const result = xml(editor);
  expect(result).toContain('<paragraph>Fi</paragraph><paragraph><bold>Bold Heading</bold></paragraph><ul><li>Parent item</li><li>Nested item</li></ul>');
  expect(result).toContain('<paragraph>st</paragraph>');
  validateDocument(parseXMLDocument(result), editor.document.schema);
  editor.undo();
  expect(xml(editor)).toBe(original);
  editor.redo();
  expect(xml(editor)).toBe(result);
});

it('refuses unknown Word list markers without changing the document', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>Old</heading><paragraph>Before</paragraph></section></article>',
    articleSchema, articleConfig);
  const original = xml(editor);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const error = jest.fn();
  editor.on('editError', error);
  pasteHTML(editor, select(paragraph, 'Before', 6, 6),
    '<p style="mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">unknown</span>Content</p>');
  expect(xml(editor)).toBe(original);
  expect(error.mock.calls.some(([event]) => /Word list marker/.test(String(event.data)))).toBe(true);
});

it('retains Word paragraph formatting when reconstructing list items', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>Old</heading><paragraph>Before</paragraph></section></article>',
    articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  pasteHTML(editor, select(paragraph, 'Before', 6, 6),
    '<p style="font-weight:bold;mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">•</span>Item</p>');
  expect(xml(editor)).toContain('<ul><li><bold>Item</bold></li></ul>');
});

it('retains Apple tab spans that are not leading list decorations', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>Old</heading><paragraph>Before</paragraph></section></article>',
    articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  pasteHTML(editor, select(paragraph, 'Before', 6, 6),
    '<ul><li>Text<span class="Apple-tab-span">\t</span>after</li></ul>');
  expect(xml(editor)).toContain('<ul><li>Text\tafter</li></ul>');
});

it('honors inline formatting overrides and stylesheet order for simple span classes', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>Old</heading><paragraph>Before</paragraph></section></article>',
    articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  pasteHTML(editor, select(paragraph, 'Before', 6, 6),
    '<style>span.first {font-weight:bold} span.second {font-weight:normal}</style>' +
    '<p><span class="second first">Plain</span><span class="second" style="font-weight : 700">Bold</span></p>');
  expect(xml(editor)).toContain('<paragraph>BeforePlain<bold>Bold</bold></paragraph>');
});

it('retains explicit preformatted whitespace in pasted paragraphs and list items', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>Old</heading><paragraph>Before</paragraph></section></article>',
    articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  pasteHTML(editor, select(paragraph, 'Before', 6, 6),
    '<div style="white-space:pre-wrap"><p>\n  Text\n</p><ul><li>\n  Item\n</li></ul></div>');
  expect(xml(editor)).toContain('<paragraph>\n  Text\n</paragraph><ul><li>\n  Item\n</li></ul>');
});

it('falls back to paragraphs when list roles are unavailable', () => {
  const noLists = { nodes: [{ node: 'paragraph', name: 'Paragraph', roles: ['paragraph'] }] };
  const editor = makeEditor(recipe('<paragraph>Before</paragraph>'), schema, noLists);
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  pasteHTML(editor, select(paragraph, 'Before', 6, 6),
    '<ul><li>One<ul><li>Nested</li></ul></li><li>Two</li></ul>');
  expect(xml(editor)).toContain('<paragraph>One\nNested</paragraph><paragraph>Two</paragraph>');
});

it('preserves nested list text inside table cells without creating invalid cell structures', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>Old</heading><paragraph>Before</paragraph></section></article>',
    articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  pasteHTML(editor, select(paragraph, 'Before', 6, 6),
    '<table><tr><td>Start<ul><li>One<ol><li><b>Nested</b></li></ol></li><li>Two</li></ul>End</td></tr></table>');
  expect(xml(editor)).toContain('<cell>Start\nOne\n<bold>Nested</bold>\nTwo\nEnd</cell>');
});

it('refuses unsafe destinations inside a nested list without changing the model', () => {
  const editor = makeEditor(recipe('<paragraph>Before</paragraph>'));
  const before = xml(editor);
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const error = jest.fn();
  editor.on('editError', error);
  pasteHTML(editor, select(paragraph, 'Before', 6, 6),
    '<ul><li>One<ul><li><a href="javascript:alert(1)">Unsafe</a></li></ul></li></ul>');
  expect(xml(editor)).toBe(before);
  expect(error).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
    message: expect.stringContaining('unsafe destination'),
  }) }));
});

it('refuses nested-list text when no schema-valid representation can hold it', () => {
  const restricted = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="p"/></xs:sequence></xs:complexType></xs:element>
    <xs:element name="p"><xs:simpleType><xs:restriction base="xs:string">
      <xs:enumeration value="Before"/>
    </xs:restriction></xs:simpleType></xs:element>
  </xs:schema>`;
  const mappings = { nodes: [{ node: 'p', name: 'Paragraph', roles: ['paragraph'] }] };
  const editor = makeEditor('<doc><p>Before</p></doc>', restricted, mappings);
  const before = xml(editor);
  const error = jest.fn();
  editor.on('editError', error);
  pasteHTML(editor, select(editor.document.root.firstElementChild, 'Before', 6, 6),
    '<ul><li>One<ul><li>Nested</li></ul></li></ul>');
  expect(xml(editor)).toBe(before);
  expect(editor.canUndo).toBe(false);
  expect(error).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
    message: expect.stringContaining('not allowed'),
  }) }));
});

it('wraps pasted headings in schema-required sections', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>Old</heading><paragraph>Before</paragraph></section></article>',
    articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = select(paragraph, 'Before', 6, 6);
  pasteHTML(editor, element, '<h2>New heading</h2><p>Body</p>');
  expect(xml(editor)).toContain('<paragraph>Before</paragraph><section><heading>New heading</heading>' +
    '<paragraph>Body</paragraph></section>');
  editor.undo();
  expect(xml(editor)).not.toContain('New heading');
  editor.redo();
  expect(xml(editor)).toContain('<heading>New heading</heading>');
});

it('creates required body content and nested sections for heading-only rich text', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>Old</heading><paragraph>Before</paragraph></section></article>',
    articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = select(paragraph, 'Before', 6, 6);
  pasteHTML(editor, element, '<h1>Parent</h1><h2>Child</h2>');
  expect(xml(editor)).toContain('<section><heading>Parent</heading><paragraph/><section><heading>Child</heading><paragraph/></section></section>');
});

it('falls back to paragraphs when a pasted section would put existing content out of schema order', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>Old</heading><paragraph>BeforeAfter</paragraph><codeblock>Later</codeblock></section></article>',
    articleSchema, articleConfig);
  const original = xml(editor);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = select(paragraph, 'BeforeAfter', 6, 6);
  pasteHTML(editor, element, '<p>First</p><div><h2>Heading</h2><p>Body</p><p>Last</p></div>');
  const expected = '<paragraph>Before</paragraph><paragraph>First</paragraph><paragraph>Heading</paragraph>' +
    '<paragraph>Body</paragraph><paragraph>Last</paragraph><paragraph>After</paragraph><codeblock>Later</codeblock>';
  expect(xml(editor)).toContain(expected);
  editor.undo();
  expect(xml(editor)).toBe(original);
  editor.redo();
  expect(xml(editor)).toContain(expected);
});

it('preserves existing inline content when simplifying a heading at the start of a block', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>Old</heading>' +
    '<paragraph>Before<bold>Inline</bold>After</paragraph><paragraph>Existing</paragraph></section></article>',
  articleSchema, articleConfig);
  const original = xml(editor);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = select(paragraph, 'Before<strong>Inline</strong>After', 0, 0);
  pasteHTML(editor, element, '<p>First</p><h2>Heading</h2><p>Body</p>');
  const expected = '<paragraph>First</paragraph><paragraph>Heading</paragraph><paragraph>Body</paragraph>' +
    '<paragraph>Before<bold>Inline</bold>After</paragraph><paragraph>Existing</paragraph>';
  expect(xml(editor)).toContain(expected);
  editor.undo();
  expect(xml(editor)).toBe(original);
  editor.redo();
  expect(xml(editor)).toContain(expected);
});

it('preserves a safe outer heading when only a nested heading needs to be simplified', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType><xs:sequence><xs:element name="body"><xs:complexType>
      <xs:choice maxOccurs="unbounded"><xs:element ref="p"/><xs:element ref="section"/></xs:choice>
    </xs:complexType></xs:element></xs:sequence></xs:complexType></xs:element>
    <xs:element name="p" type="xs:string"/>
    <xs:element name="section"><xs:complexType><xs:sequence><xs:element name="title" type="xs:string"/>
      <xs:element ref="p" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>
  </xs:schema>`;
  const mappings = { nodes: [
    { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
    { node: 'section', name: 'Section', roles: ['section'] },
    { node: 'title', name: 'Heading', roles: ['sectionHeading'] },
  ] };
  const editor = makeEditor('<doc><body><p>Before</p></body></doc>', xsd, mappings);
  const paragraph = editor.document.root.firstElementChild.firstElementChild;
  const element = select(paragraph, 'Before', 6, 6);
  pasteHTML(editor, element, '<h1>Top</h1><p>A</p><h2>Sub</h2><p>B</p>');
  expect(xml(editor)).toContain('<p>Before</p><section><title>Top</title><p>A</p><p>Sub</p><p>B</p></section>');
});

it('finds a valid mixed heading plan when neither preserving nor simplifying every heading fits', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType><xs:sequence><xs:element name="body"><xs:complexType><xs:sequence>
      <xs:element ref="p" minOccurs="0" maxOccurs="3"/><xs:element ref="section" maxOccurs="2"/>
    </xs:sequence></xs:complexType></xs:element></xs:sequence></xs:complexType></xs:element>
    <xs:element name="p" type="xs:string"/>
    <xs:element name="section"><xs:complexType><xs:sequence><xs:element name="title" type="xs:string"/>
      <xs:element ref="p" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>
  </xs:schema>`;
  const mappings = { nodes: [
    { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
    { node: 'section', name: 'Section', roles: ['section'] },
    { node: 'title', name: 'Heading', roles: ['sectionHeading'] },
  ] };
  const editor = makeEditor('<doc><body><p>Before</p><section><title>Existing</title><p>Keep</p></section></body></doc>',
    xsd, mappings);
  const paragraph = editor.document.root.firstElementChild.firstElementChild;
  const element = select(paragraph, 'Before', 6, 6);
  pasteHTML(editor, element, '<h1>One</h1><p>A</p><h1>Two</h1><p>B</p>');
  expect(xml(editor)).toContain('<p>Before</p><p>One</p><p>A</p><section><title>Two</title><p>B</p></section>' +
    '<section><title>Existing</title><p>Keep</p></section>');
});

it('refuses rich blocks when neither sections nor paragraphs fit without losing content', () => {
  const limited = articleSchema.replace('<xs:choice maxOccurs="unbounded">', '<xs:choice maxOccurs="1">');
  const editor = makeEditor('<article><title>A</title><section><heading>Old</heading><paragraph>Before</paragraph></section></article>',
    limited, articleConfig);
  const original = xml(editor);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = select(paragraph, 'Before', 6, 6);
  const error = jest.fn();
  editor.on('editError', error);
  pasteHTML(editor, element, '<p>First</p><h2>Heading</h2><p>Body</p>');
  expect(xml(editor)).toBe(original);
  expect(editor.canUndo).toBe(false);
  expect(error).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
    message: expect.stringContaining('schema'),
  }) }));
});

it('maps preformatted code without introducing an inline code element', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>Old</heading><paragraph>Before</paragraph></section></article>',
    articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = select(paragraph, 'Before', 6, 6);
  pasteHTML(editor, element, '<pre><code>line 1\n  line 2</code></pre><p>After</p>');
  expect(xml(editor)).toContain('<codeblock>line 1\n  line 2</codeblock><paragraph>After</paragraph>');
});

it('refuses rich paste at a UTF-16 surrogate boundary', () => {
  const editor = makeEditor(recipe('<paragraph>A😀B</paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, 'A😀B', 2, 2);
  const error = jest.fn();
  editor.on('editError', error);
  pasteHTML(editor, element, '<b>X</b>');
  expect(xml(editor)).toContain('<paragraph>A😀B</paragraph>');
  expect(editor.canUndo).toBe(false);
  expect(error).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
    message: expect.stringContaining('cannot preserve'),
  }) }));
});

it('ignores unmapped word-processor attributes and styles while preserving supported formatting', () => {
  const editor = makeEditor(recipe('<paragraph>Before</paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, 'Before', 6, 6);
  pasteHTML(editor, element, '<span class="MsoNormal" lang="en" onclick="evil()" ' +
    'style="font-weight:700;color:red;mso-list:l0">Text</span><font face="Arial"> more</font><o:p>!</o:p>');
  expect(xml(editor)).toContain('<paragraph>Before<strong>Text</strong> more!</paragraph>');
  editor.undo();
  expect(xml(editor)).toContain('<paragraph>Before</paragraph>');
  editor.redo();
  expect(xml(editor)).toContain('<paragraph>Before<strong>Text</strong> more!</paragraph>');
});

it('preserves word-processor headings, paragraph styling and list item wrappers', () => {
  const editor = makeEditor(recipe('<paragraph>Before</paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, 'Before', 6, 6);
  pasteHTML(editor, element, '<meta charset="utf-8"><style>.MsoNormal { color: red }</style>' +
    '<link rel="stylesheet" href="https://invalid.example/style.css">' +
    '<div class="WordSection1"><p class="MsoNormal" style="font-weight:bold;margin:0">' +
    'Word text</p><ul style="margin:0"><li class="MsoListParagraph"><p style="font-style:italic">' +
    'First</p></li><li data-extra="ignored">Second</li></ul></div>');
  expect(xml(editor)).toContain('<paragraph>Before</paragraph><paragraph><strong>Word text</strong></paragraph>' +
    '<list><item><emphasis>First</emphasis></item><item>Second</item></list>');
});

it('preserves text when inline roles or link mappings are unavailable', () => {
  const editor = makeEditor(recipe('<paragraph>Before</paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, 'Before', 6, 6);
  pasteHTML(editor, element, '<span style="color:red"><s>struck</s> <a href="https://example.com">link</a></span>');
  expect(xml(editor)).toContain('<paragraph>Beforestruck link</paragraph>');
});

it('rejects unsafe clipboard link destinations without changing XML', () => {
  const editor = makeEditor(recipe('<paragraph>Before</paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, 'Before', 6, 6);
  const error = jest.fn();
  editor.on('editError', error);
  pasteHTML(editor, element, '<a href="javascript:alert(1)">Text</a>');
  expect(xml(editor)).toContain('<paragraph>Before</paragraph>');
  expect(editor.canUndo).toBe(false);
  expect(error).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
    message: expect.stringContaining('unsafe destination'),
  }) }));
});

it('preserves pasted links and their configured destination attributes', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>B</heading><paragraph>Text</paragraph></section></article>',
    articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = select(paragraph, 'Text', 4, 4);
  pasteHTML(editor, element, '<a href="https://example.com/?a=1&amp;b=2">Link</a>');
  expect(xml(editor)).toContain('<paragraph>Text<link href="https://example.com/?a=1&amp;b=2">Link</link></paragraph>');
  editor.undo();
  expect(xml(editor)).toContain('<paragraph>Text</paragraph>');
});

it('refuses rich paste that would discard an attributed inline element', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>B</heading><paragraph><link href="old">Text</link></paragraph></section></article>',
    articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = document.createElement('p');
  element.setAttribute('data-editor-node-id', paragraph.uuid);
  element.setAttribute('contenteditable', 'true');
  element.innerHTML = '<a>Text</a>';
  element.firstElementChild!.setAttribute('data-editor-node-id', paragraph.firstElementChild.uuid);
  document.body.append(element);
  const range = document.createRange();
  range.selectNodeContents(element);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  const error = jest.fn();
  editor.on('editError', error);
  pasteHTML(editor, element, '<b>Replacement</b>');
  expect(xml(editor)).toContain('<link href="old">Text</link>');
  expect(editor.canUndo).toBe(false);
  expect(error).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
    message: expect.stringContaining('protected XML attributes'),
  }) }));
});

it('rejects unsupported rich content without falling back or changing XML', () => {
  const editor = makeEditor(recipe('<paragraph>Before</paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, 'Before', 2, 4);
  const error = jest.fn();
  editor.on('editError', error);
  pasteHTML(editor, element, '<p>Safe <img src="https://invalid.example/a.png"></p>');
  expect(xml(editor)).toContain('<paragraph>Before</paragraph>');
  expect(editor.canUndo).toBe(false);
  expect(error).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
    message: expect.stringContaining('unsupported element <img>'),
  }) }));
});

it('rejects rich edits atomically when a change hook fails', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>B</heading><paragraph>Text</paragraph></section></article>',
    articleSchema, articleConfig);
  editor.changeHooks = [{ element: { name: 'section' }, child: { name: 'paragraph' },
    apply: () => { throw new Error('Rejected'); } }];
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = select(paragraph, 'Text', 0, 4);
  pasteHTML(editor, element, '<strong>Change</strong>');
  expect(xml(editor)).toContain('<paragraph>Text</paragraph>');
  expect(editor.canUndo).toBe(false);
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

describe('inline words at a collapsed caret', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="p"/></xs:sequence></xs:complexType></xs:element>
    <xs:element name="p" type="inlineText"/>
    <xs:complexType name="inlineText" mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded">
      ${inlineRoles.map(role => `<xs:element ref="${role}"/>`).join('')}
      <xs:element name="a"><xs:complexType mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded">
        ${inlineRoles.map(role => `<xs:element ref="${role}"/>`).join('')}
      </xs:choice><xs:attribute name="href" type="xs:string" use="required"/></xs:complexType></xs:element>
      <xs:element name="img"><xs:complexType/></xs:element>
    </xs:choice></xs:complexType>
    ${inlineRoles.map(role => `<xs:element name="${role}" type="inlineText"/>`).join('')}
  </xs:schema>`;
  const mappings = { nodes: [
    { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
    ...inlineRoles.map(role => ({ node: role, name: role, roles: [role] })),
  ] };
  const setupWord = (content: string, offset: number) => {
    const source = `<doc><p>${content}</p></doc>`;
    const editor = makeEditor(source, xsd, mappings);
    const paragraph = editor.document.root.firstElementChild;
    const element = select(paragraph, content, 0, 0);
    element.querySelectorAll('[data-editor-node-id]').forEach(child => child.setAttribute('contenteditable', 'true'));
    const range = document.createRange();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let remaining = offset;
    let point: Node = element;
    while (walker.nextNode()) {
      point = walker.currentNode;
      if (remaining <= point.textContent!.length) break;
      remaining -= point.textContent!.length;
    }
    range.setStart(point, remaining); range.collapse(true);
    document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
    return { editor, source, paragraph, element };
  };

  it.each(inlineRoles)('formats the whole word at its beginning, middle and end with %s', role => {
    for (const offset of [0, 2, 5]) {
      const { editor, source, paragraph } = setupWord('hello world', offset);
      const changed = jest.fn();
      editor.on('changedDocument', changed);
      expect(editor.canApplyInline(role)).toBe(true);
      expect(editor.applyInline(role)).toBe(true);
      expect(xml(editor)).toBe(`<doc><p><${role}>hello</${role}> world</p></doc>`);
      expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({
        data: { id: paragraph.uuid, offset, selectionEnd: offset },
      }));
      const formatted = xml(editor);
      editor.undo();
      expect(xml(editor)).toBe(source);
      editor.redo();
      expect(xml(editor)).toBe(formatted);
    }
  });

  it.each(inlineRoles)('does nothing without a single word for %s', role => {
    for (const [content, offset] of [['', 0], ['foo  bar', 4], ['...', 1], ['hello世界', 5], ['😀', 1]] as const) {
      const { editor, source } = setupWord(content, offset);
      const error = jest.fn(); const changed = jest.fn();
      editor.on('editError', error); editor.on('changedDocument', changed);
      expect(editor.canApplyInline(role)).toBe(false);
      expect(editor.applyInline(role)).toBe(false);
      expect(xml(editor)).toBe(source.replace('<p></p>', '<p/>'));
      expect(editor.canUndo).toBe(false);
      expect(error).not.toHaveBeenCalled();
      expect(changed).not.toHaveBeenCalled();
    }
  });

  it.each(inlineRoles)('retains nested and adjacent other formats and links with %s', role => {
    const other: InlineRole = role === 'italic' ? 'bold' : 'italic';
    const content = `un<${other}>believ</${other}>able <a href="/friend">café</a>`;
    const { editor } = setupWord(content, 5);
    expect(editor.applyInline(role)).toBe(true);
    expect(xml(editor)).toBe(`<doc><p><${role}>un<${other}>believ</${other}>able</${role}> <a href="/friend">café</a></p></doc>`);
  });

  it.each(['café', 'élan', '𐐀word', '42'])('uses complete Unicode word boundaries for %s', word => {
    const { editor } = setupWord(`${word} next`, 2);
    expect(editor.applyInline('bold')).toBe(true);
    expect(xml(editor)).toBe(`<doc><p><bold>${word}</bold> next</p></doc>`);
  });

  it('uses the Unicode fallback when Intl.Segmenter is unavailable', () => {
    const descriptor = Object.getOwnPropertyDescriptor(Intl, 'Segmenter')!;
    Object.defineProperty(Intl, 'Segmenter', { value: undefined, configurable: true });
    try {
      const { editor } = setupWord('élan 42', 2);
      expect(editor.applyInline('italic')).toBe(true);
      expect(xml(editor)).toBe('<doc><p><italic>élan</italic> 42</p></doc>');
    } finally { Object.defineProperty(Intl, 'Segmenter', descriptor); }
  });

  it.each([
    '<italic>un</italic><underline>believable</underline>',
    'pre<a href="/friend">fix</a>ed',
  ])('formats across adjacent markup without discarding it: %s', content => {
    const { editor } = setupWord(content, 4);
    expect(editor.applyInline('bold')).toBe(true);
    expect(xml(editor)).toBe(`<doc><p><bold>${content}</bold></p></doc>`);
  });

  it('refuses word formatting when the schema does not allow the mapped wrapper', () => {
    const source = '<doc><p>hello</p></doc>';
    const editor = makeEditor(source, xsd.replace('name="p" type="inlineText"', 'name="p" type="xs:string"'), mappings);
    select(editor.document.root.firstElementChild, 'hello', 2, 2);
    const error = jest.fn();
    editor.on('editError', error);
    expect(editor.canApplyInline('bold')).toBe(false);
    expect(editor.applyInline('bold')).toBe(false);
    expect(xml(editor)).toBe(source);
    expect(editor.canUndo).toBe(false);
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ data: expect.stringContaining('not allowed') }));
  });

  it('keeps images outside the adjacent word', () => {
    const { editor } = setupWord('foo<img/>bar', 3);
    expect(editor.applyInline('bold')).toBe(true);
    expect(xml(editor)).toBe('<doc><p><bold>foo</bold><img/>bar</p></doc>');
  });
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

it('unwraps the active inline ancestor at a caret while preserving nested and adjacent markup', () => {
  const source = recipe('<paragraph>Before <strong>ab<emphasis>cd</emphasis>ef</strong><strong>next</strong></paragraph>');
  const editor = makeEditor(source);
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, 'Before <b>ab<i>cd</i>ef</b><b>next</b>', 0, 0);
  const bold = element.querySelector('b')!;
  const italic = element.querySelector('i')!;
  bold.setAttribute('contenteditable', 'true');
  italic.setAttribute('contenteditable', 'true');
  const range = document.createRange();
  range.setStart(italic.firstChild!, 1); range.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  const changed = jest.fn();
  editor.on('changedDocument', changed);
  expect(editor.isInlineActive('bold')).toBe(true);
  expect(editor.applyInline('bold')).toBe(true);
  expect(xml(editor)).toContain('<paragraph>Before ab<emphasis>cd</emphasis>ef<strong>next</strong></paragraph>');
  expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ data: {
    id: paragraph.uuid, offset: 10, selectionEnd: 10,
  } }));
  const result = xml(editor);
  editor.undo();
  expect(xml(editor)).toBe(source);
  editor.redo();
  expect(xml(editor)).toBe(result);
});

it('unwraps a context-selected inline node without discarding nested attributes or selection', () => {
  const source = recipe('<paragraph>Before <strong>ab<emphasis xml:lang="en">cd</emphasis>ef</strong> after</paragraph>');
  const editor = makeEditor(source);
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const strong = paragraph.firstElementChild;
  const emphasis = strong.firstElementChild;
  const element = select(paragraph, 'Before <b>ab<i>cd</i>ef</b> after', 0, 0);
  const range = document.createRange();
  range.setStart(element.querySelector('i')!.firstChild!, 1); range.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  const changed = jest.fn();
  editor.on('changedDocument', changed);
  expect(editor.canRemoveNode(strong)).toBe(false);
  expect(editor.unwrapInline(strong)).toBe(true);
  expect(xml(editor)).toContain('<paragraph>Before ab<emphasis xml:lang="en">cd</emphasis>ef after</paragraph>');
  expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ data: { id: emphasis.uuid, offset: 1 } }));
  editor.undo();
  expect(xml(editor)).toBe(source);
});

it.each([
  '<strong xml:lang="en">Keep</strong>',
  '<strong>Keep<!--note--></strong>',
  '<strong>Keep<![CDATA[ data]]></strong>',
])('refuses inline removal that would discard metadata: %s', content => {
  const source = recipe(`<paragraph>${content}</paragraph>`);
  const editor = makeEditor(source);
  const strong = editor.document.root.elementChildNodes[1].firstElementChild.firstElementChild;
  expect(editor.canRemoveNode(strong)).toBe(false);
  expect(editor.unwrapInline(strong)).toBe(false);
  expect(xml(editor)).toBe(source);
  expect(editor.canUndo).toBe(false);
});

it('refuses inline removal when its parent schema requires the wrapper', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType mixed="true"><xs:sequence>
      <xs:element name="strong" type="xs:string"/>
    </xs:sequence></xs:complexType></xs:element></xs:schema>`;
  const source = '<doc><strong>Keep</strong></doc>';
  const editor = makeEditor(source, xsd, config);
  expect(editor.unwrapInline(editor.document.root.firstElementChild)).toBe(false);
  expect(xml(editor)).toBe(source);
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

it('unwraps bold at a caret and inserts subsequent text outside the formatting', () => {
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
  expect(xml(editor)).toContain('<paragraph>Hello</paragraph>');
  element.textContent = 'Hello';
  range.setStart(element.firstChild!, 2);
  range.collapse(true);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  const event = new InputEvent('beforeinput', { inputType: 'insertText', data: 'X', bubbles: true, cancelable: true });
  element.addEventListener('beforeinput', editor.handleBeforeInput.bind(editor));
  element.addEventListener('input', editor.handleInput.bind(editor));
  element.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
  element.firstChild!.textContent = 'HeXllo';
  element.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'X', bubbles: true }));
  expect(xml(editor)).toContain('<paragraph>HeXllo</paragraph>');
  editor.undo();
  editor.undo();
  expect(xml(editor)).toContain('<strong>Hello</strong>');
});

it('commits composition after unwrapping only when complete and records one undo step', () => {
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
  const marker = document.createTextNode('Hello');
  element.replaceChildren(marker);
  range.setStart(marker, 2);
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
  marker.data = 'Hezllo';
  element.dispatchEvent(new InputEvent('input', { inputType: 'insertCompositionText', data: 'z' }));
  element.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertCompositionText', data: '字' }));
  marker.data = 'He字llo';
  element.dispatchEvent(new InputEvent('input', { inputType: 'insertCompositionText', data: '字' }));
  expect(history).not.toHaveBeenCalled();
  expect(xml(editor)).toContain('<paragraph>Hello</paragraph>');
  editor.handleCompositionEnd();
  expect(history).toHaveBeenCalledTimes(1);
  expect(xml(editor)).toContain('<paragraph>He字llo</paragraph>');
  editor.undo();
  expect(xml(editor)).toContain('<paragraph>Hello</paragraph>');
  editor.undo();
  expect(xml(editor)).toContain('<strong>Hello</strong>');
  editor.redo(); editor.redo();
  expect(xml(editor)).toContain('<paragraph>He字llo</paragraph>');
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

it('inserts a newline in a mapped code block and preserves whitespace through history', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>B</heading><codeblock>one\n  two</codeblock></section></article>',
    articleSchema, articleConfig);
  const code = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = select(code, 'one\n  two', 3, 3);
  const changed = jest.fn();
  editor.on('changedDocument', changed);
  element.addEventListener('keydown', editor.handleDomEvent.bind(editor));
  const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  element.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(xml(editor)).toContain('<codeblock>one\n\n  two</codeblock>');
  expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ data: { id: code.uuid, offset: 4 } }));
  editor.undo();
  expect(xml(editor)).toContain('<codeblock>one\n  two</codeblock>');
  editor.redo();
  expect(xml(editor)).toContain('<codeblock>one\n\n  two</codeblock>');
});

it('handles beforeinput line breaks in code blocks without splitting surrogate pairs or losing CDATA', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>B</heading><codeblock><![CDATA[A😀B]]></codeblock></section></article>',
    articleSchema, articleConfig);
  const code = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = select(code, 'A😀B', 2, 2);
  element.addEventListener('beforeinput', editor.handleBeforeInput.bind(editor));
  const refused = new InputEvent('beforeinput', { inputType: 'insertParagraph', cancelable: true });
  const error = jest.fn(); editor.on('editError', error);
  element.dispatchEvent(refused);
  expect(refused.defaultPrevented).toBe(true);
  expect(error).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.stringContaining('line break') }));
  expect(xml(editor)).toContain('<![CDATA[A😀B]]>');
  const range = document.createRange();
  range.setStart(element.firstChild!, 3); range.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  const accepted = new InputEvent('beforeinput', { inputType: 'insertLineBreak', cancelable: true });
  element.dispatchEvent(accepted);
  expect(accepted.defaultPrevented).toBe(true);
  expect(xml(editor)).toContain('<![CDATA[A😀\nB]]>');
  editor.undo();
  expect(xml(editor)).toContain('<![CDATA[A😀B]]>');
});

it('replaces a selected code block range with one undoable newline', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>B</heading><codeblock>A😀B</codeblock></section></article>',
    articleSchema, articleConfig);
  const code = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = select(code, 'A😀B', 1, 3);
  element.addEventListener('keydown', editor.handleDomEvent.bind(editor));
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(xml(editor)).toContain('<codeblock>A\nB</codeblock>');
  editor.undo();
  expect(xml(editor)).toContain('<codeblock>A😀B</codeblock>');
  editor.redo();
  expect(xml(editor)).toContain('<codeblock>A\nB</codeblock>');
});

it('inserts an image only with a valid source and restores it through history', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>B</heading><paragraph>Text</paragraph></section></article>',
    articleSchema, articleConfig);
  const section = editor.document.root.elementChildNodes[1];
  expect(editor.getInsertableNames(section)).toContain('image');
  const plan = editor.prepareImageInsertion(section)!;
  expect(editor.insertImage(plan, '\u0000', null)).toBeTruthy();
  expect(xml(editor)).not.toContain('<image');
  expect(editor.insertImage(plan, '/images/example.png', null)).toBeNull();
  expect(xml(editor)).toContain('<image src="/images/example.png"/>');
  editor.undo();
  expect(xml(editor)).not.toContain('<image');
  editor.redo();
  expect(xml(editor)).toContain('<image src="/images/example.png"/>');
  expect(editor.insertImage(plan, '/other.png', null)).toBeTruthy();
});

it('uses the saved caret when inserting an image from its dialog', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>B</heading><paragraph>Text</paragraph><paragraph>Next</paragraph></section></article>',
    articleSchema, articleConfig);
  const section = editor.document.root.elementChildNodes[1];
  const paragraph = section.elementChildNodes[1];
  const plan = editor.prepareImageInsertion(section)!;
  expect(editor.insertImage(plan, '/image.png', { id: paragraph.uuid, offset: 0 })).toBeNull();
  expect(section.elementChildNodes.map(node => node.name)).toEqual(['heading', 'image', 'paragraph', 'paragraph']);
  editor.undo();
  expect(xml(editor)).not.toContain('<image');
  editor.redo();
  expect(xml(editor)).toContain('<image src="/image.png"/><paragraph>Text</paragraph>');
});

it('requires and validates additional mandatory image attributes atomically', () => {
  const withRequiredAlt = articleSchema.replace(
    '<xs:attribute name="src" type="xs:anyURI" use="required"/>',
    '<xs:attribute name="src" type="xs:anyURI" use="required"/><xs:attribute name="alt" type="xs:string" use="required"/>',
  );
  const editor = makeEditor('<article><title>A</title><section><heading>B</heading><paragraph>Text</paragraph></section></article>',
    withRequiredAlt, articleConfig);
  const section = editor.document.root.elementChildNodes[1];
  const plan = editor.prepareImageInsertion(section)!;
  expect(editor.getInsertableNames(section)).toContain('image');
  expect(editor.insertImage(plan, '/image.png', null)).toContain('required');
  expect(xml(editor)).not.toContain('<image');
  expect(editor.insertImage(plan, '/image.png', null,
    [{ name: 'alt', namespaceURI: null, present: true, value: 'A cat' }])).toBeNull();
  expect(xml(editor)).toContain('<image src="/image.png" alt="A cat"/>');
  editor.undo();
  expect(xml(editor)).not.toContain('<image');
});

it('inserts a link from selected plain text and restores it through history', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>B</heading><paragraph>Hello world</paragraph></section></article>',
    articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  select(paragraph, 'Hello world', 6, 11);
  const selection = editor.captureSelection();
  const plan = editor.prepareLinkInsertion()!;
  expect(plan).toBeTruthy();
  expect(editor.insertLink(plan, 'https://example.com', 'Earth', selection)).toBeNull();
  expect(xml(editor)).toContain('<paragraph>Hello <link href="https://example.com">Earth</link></paragraph>');
  editor.undo();
  expect(xml(editor)).toContain('<paragraph>Hello world</paragraph>');
  editor.redo();
  expect(xml(editor)).toContain('<paragraph>Hello <link href="https://example.com">Earth</link></paragraph>');
});

it('refuses stale link selections and selections spanning inline markup', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>B</heading><paragraph>Hello <bold>world</bold></paragraph></section></article>',
    articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = select(paragraph, 'Hello <b>world</b>', 0, 5);
  const plan = editor.prepareLinkInsertion()!;
  const first = paragraph.childNodes[0];
  if (!(first instanceof ComplexText)) throw new Error('Expected text');
  first.value = 'Changed ';
  expect(editor.insertLink(plan, 'new', 'Hello', null)).toMatch(/changed/);
  const range = document.createRange();
  range.setStart(element.firstChild!, 0);
  range.setEnd(element.querySelector('b')!.firstChild!, 3);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  expect(editor.prepareLinkInsertion()).toBeNull();
  expect(editor.canUndo).toBe(false);
});

it('edits and removes a link as individual undoable operations', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>B</heading><paragraph>A <link href="old">old text</link> B</paragraph></section></article>',
    articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const link = paragraph.firstElementChild;
  expect(editor.editLink(link, 'new', 'new text', editor.linkSignature(link), null)).toBeNull();
  expect(xml(editor)).toContain('<link href="new">new text</link>');
  expect(editor.removeLink(link, editor.linkSignature(link), null)).toBeNull();
  expect(xml(editor)).toContain('<paragraph>A new text B</paragraph>');
  editor.undo();
  expect(xml(editor)).toContain('<link href="new">new text</link>');
  editor.undo();
  expect(xml(editor)).toContain('<link href="old">old text</link>');
  editor.redo();
  editor.redo();
  expect(xml(editor)).toContain('<paragraph>A new text B</paragraph>');
});

it('protects nested link markup while allowing URL edits and safe removal', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded">
      <xs:element ref="link"/><xs:element ref="strong"/>
    </xs:choice></xs:complexType></xs:element>
    <xs:element name="strong" type="xs:string"/>
    <xs:element name="link"><xs:complexType mixed="true"><xs:sequence>
      <xs:element ref="strong" minOccurs="0"/>
    </xs:sequence><xs:attribute name="href" type="xs:string" use="required"/></xs:complexType></xs:element>
  </xs:schema>`;
  const editor = makeEditor('<doc><link href="old">Hello <strong>world</strong></link></doc>', xsd,
    { nodes: [{ node: 'link', name: 'Link', roles: ['link'] }] });
  const link = editor.document.root.firstElementChild;
  const selection = { id: link.firstElementChild.uuid, offset: 2 };
  const changed = jest.fn();
  editor.on('changedDocument', changed);
  expect(editor.linkTextEditable(link)).toBe(false);
  expect(editor.editLink(link, 'new', 'flattened', editor.linkSignature(link), null)).toMatch(/without losing/);
  expect(editor.editLink(link, 'new', 'Hello world', editor.linkSignature(link), selection)).toBeNull();
  expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ data: selection }));
  expect(xml(editor)).toContain('<link href="new">Hello <strong>world</strong></link>');
  expect(editor.removeLink(link, editor.linkSignature(link), selection)).toBeNull();
  expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ data: selection }));
  expect(xml(editor)).toBe('<doc>Hello <strong>world</strong></doc>');
});

it('rejects link edits atomically if a change hook fails', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>B</heading><paragraph><link href="old">Text</link></paragraph></section></article>',
    articleSchema, articleConfig);
  const link = editor.document.root.elementChildNodes[1].elementChildNodes[1].firstElementChild;
  editor.changeHooks = [{ element: { name: 'section' }, child: { name: 'paragraph' },
    apply: () => { throw new Error('Rejected'); } }];
  expect(editor.editLink(link, 'new', 'Changed', editor.linkSignature(link), null)).toContain('Rejected');
  expect(xml(editor)).toContain('<link href="old">Text</link>');
  expect(editor.canUndo).toBe(false);
});

it('preserves CDATA when editing link text and refuses removal of read-only destinations', () => {
  const editor = makeEditor('<article><title>A</title><section><heading>B</heading><paragraph><link href="old"><![CDATA[Text]]></link></paragraph></section></article>',
    articleSchema, articleConfig);
  const link = editor.document.root.elementChildNodes[1].elementChildNodes[1].firstElementChild;
  expect(editor.linkTextEditable(link)).toBe(true);
  expect(editor.editLink(link, 'new', 'More', editor.linkSignature(link), null)).toBeNull();
  expect(xml(editor)).toContain('<link href="new"><![CDATA[More]]></link>');
  editor.nodeConfig = new NodeConfiguration({ nodes: [{
    node: 'link', name: 'Link', roles: ['link'], attributes: [{ attribute: 'href', name: 'URL', readOnly: true }],
  }] });
  expect(editor.removeLink(link, editor.linkSignature(link), null)).toMatch(/not editable/);
  expect(xml(editor)).toContain('<link href="new"><![CDATA[More]]></link>');
});

it('refuses invalid, stale or metadata-losing link edits atomically', () => {
  const xsd = articleSchema.replace('name="href" type="xs:anyURI" use="required"',
    'name="href" use="required"><xs:simpleType><xs:restriction base="xs:string"><xs:minLength value="2"/></xs:restriction></xs:simpleType></xs:attribute><xs:attribute name="extra" type="xs:string"');
  const editor = makeEditor('<article><title>A</title><section><heading>B</heading><paragraph><link href="old" extra="keep">Text</link></paragraph></section></article>',
    xsd, articleConfig);
  const link = editor.document.root.elementChildNodes[1].elementChildNodes[1].firstElementChild;
  const signature = editor.linkSignature(link);
  expect(editor.editLink(link, 'x', 'Text', signature, null)).toMatch(/at least/);
  expect(editor.removeLink(link, signature, null)).toMatch(/other attributes/);
  expect(editor.editLink(link, 'new', 'Text', 'stale', null)).toMatch(/changed/);
  expect(xml(editor)).toContain('<link href="old" extra="keep">Text</link>');
  expect(editor.canUndo).toBe(false);
});

it.each([
  ['-', 'list'], ['1.', 'ordered-list'],
] as const)('converts a typed %s marker to a list without losing its suffix', (marker, listName) => {
  const editor = makeEditor(recipe(`<paragraph>${marker}tail <strong>bold</strong></paragraph>`));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, `${marker}tail <b>bold</b>`, marker.length, marker.length);
  element.addEventListener('beforeinput', editor.handleBeforeInput.bind(editor));
  const event = new InputEvent('beforeinput', { inputType: 'insertText', data: ' ', cancelable: true });
  element.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(xml(editor)).toContain(`<${listName}><item>tail <strong>bold</strong></item></${listName}>`);
  editor.undo();
  expect(xml(editor)).toContain(`<paragraph>${marker}tail <strong>bold</strong></paragraph>`);
  editor.redo();
  expect(xml(editor)).toContain(`<${listName}><item>tail <strong>bold</strong></item></${listName}>`);
});

it('keeps list-like input literal outside the shortcut conditions', () => {
  for (const [content, offset, inputType, composing, mappings] of [
    ['x-', 2, 'insertText', false, config],
    ['-', 1, 'insertFromPaste', false, config],
    ['-', 1, 'insertText', true, config],
    ['-', 1, 'insertText', false, { nodes: config.nodes.filter(node => !node.roles.includes('bulletList')) }],
  ] as const) {
    const editor = makeEditor(recipe(`<paragraph>${content}</paragraph>`), schema, mappings);
    const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
    const element = select(paragraph, content, offset, offset);
    element.addEventListener('beforeinput', editor.handleBeforeInput.bind(editor));
    const event = new InputEvent('beforeinput', { inputType, data: ' ', isComposing: composing, cancelable: true });
    element.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(xml(editor)).toContain(`<paragraph>${content}</paragraph>`);
    element.remove();
  }
});

it('keeps a marker literal when a list is not permitted in the parent', () => {
  const editor = makeEditor(recipe('<paragraph>Text</paragraph>').replace(
    '<description><paragraph>Text</paragraph></description>',
    '<description><paragraph>Text</paragraph></description><notes><note><paragraph>-</paragraph><author>Me</author></note></notes>'));
  const note = editor.document.root.elementChildNodes.find(child => child.name === 'notes')!.firstElementChild;
  const paragraph = note.firstElementChild;
  const element = select(paragraph, '-', 1, 1);
  element.addEventListener('beforeinput', editor.handleBeforeInput.bind(editor));
  const event = new InputEvent('beforeinput', { inputType: 'insertText', data: ' ', cancelable: true });
  element.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
  expect(xml(editor)).toContain('<note><paragraph>-</paragraph><author>Me</author></note>');
});

it('does not convert a non-collapsed selection', () => {
  const editor = makeEditor(recipe('<paragraph>-text</paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, '-text', 1, 2);
  element.addEventListener('beforeinput', editor.handleBeforeInput.bind(editor));
  const event = new InputEvent('beforeinput', { inputType: 'insertText', data: ' ', cancelable: true });
  element.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
});

it('accepts a complete typed marker before existing content', () => {
  const editor = makeEditor(recipe('<paragraph>tail</paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, 'tail', 0, 0);
  element.addEventListener('beforeinput', editor.handleBeforeInput.bind(editor));
  const event = new InputEvent('beforeinput', { inputType: 'insertText', data: '- ', cancelable: true });
  element.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(xml(editor)).toContain('<list><item>tail</item></list>');
});

it('refuses a shortcut that would discard marker formatting', () => {
  const editor = makeEditor(recipe('<paragraph><strong>-</strong>tail</paragraph>'));
  const paragraph = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(paragraph, '<b>-</b>tail', 0, 0);
  const range = document.createRange();
  range.setStart(element.querySelector('b')!.firstChild!, 1);
  range.collapse(true);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  const error = jest.fn();
  editor.on('editError', error);
  element.addEventListener('beforeinput', editor.handleBeforeInput.bind(editor));
  const event = new InputEvent('beforeinput', { inputType: 'insertText', data: ' ', cancelable: true });
  element.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(xml(editor)).toContain('<paragraph><strong>-</strong>tail</paragraph>');
  expect(error).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.stringContaining('cannot preserve') }));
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

it('indents and outdents sections atomically while preserving descendants and history', () => {
  const source = '<article><title>Example</title><section><heading>A</heading><paragraph>A</paragraph></section>' +
    '<section><heading>B</heading><paragraph>B <bold>bold</bold><![CDATA[!]]><!--note--></paragraph>' +
    '<section><heading>Child</heading><paragraph>Inside</paragraph></section></section>' +
    '<section><heading>C</heading><paragraph>C</paragraph></section></article>';
  const editor = makeEditor(source, articleSchema, articleConfig);
  const section = editor.document.root.elementChildNodes[2];
  const content = section.elementChildNodes[1];
  select(content, 'B <b>bold</b>!', 1, 1);
  expect(editor.sectionFailure('indentSection', content)).toBeNull();
  expect(editor.editSection('indentSection', content)).toBeNull();
  expect(section.parentNode?.elementChildNodes[0].name).toBe('heading');
  expect(xml(editor)).toContain('<section><heading>A</heading><paragraph>A</paragraph><section><heading>B</heading>');
  expect(xml(editor)).toContain('<bold>bold</bold><![CDATA[!]]><!--note-->');
  validateDocument(editor.document.getXML(), editor.document.schema);
  expect(editor.editSection('outdentSection', content)).toBeNull();
  expect(section.parentNode).toBe(editor.document.root);
  expect(xml(editor)).toBe(source);
  editor.undo();
  expect(xml(editor)).toContain('<paragraph>A</paragraph><section><heading>B</heading>');
  editor.redo();
  expect(xml(editor)).toBe(source);
});

it('uses the nearest movable section ancestor for each indentation direction', () => {
  const source = '<article><title>Example</title><section><heading>A</heading><paragraph>A</paragraph></section>' +
    '<section><heading>B</heading><paragraph>B</paragraph><section><heading>C</heading>' +
    '<paragraph>C</paragraph></section></section></article>';
  const editor = makeEditor(source, articleSchema, articleConfig);
  const parent = editor.document.root.elementChildNodes[2];
  const child = parent.elementChildNodes[2];
  const content = child.elementChildNodes[1];
  expect(editor.sectionMoveTarget('indentSection', content)).toBe(parent);
  expect(editor.sectionMoveTarget('outdentSection', content)).toBe(child);
  expect(editor.editSection('indentSection', content)).toBeNull();
  expect(parent.parentNode).toBe(editor.document.root.elementChildNodes[1]);
  expect(content.parentNode).toBe(child);
  editor.undo();
  expect(xml(editor)).toBe(source);
  editor.redo();
  expect(xml(editor)).toContain('<paragraph>A</paragraph><section><heading>B</heading>');
});

it('moves the nearest valid ancestor of an ingredient name and retains selection and history', () => {
  const source = '<recipe id="1" slug="x" servings="2" preparation_time="3" category_id="4">' +
    '<title>X</title><ingredients><ingredient><name>A</name><amount>1</amount></ingredient>' +
    '<ingredient><name>B</name><amount>2</amount></ingredient>' +
    '<ingredient><name>C</name><amount>3</amount></ingredient></ingredients></recipe>';
  const editor = makeEditor(source);
  const ingredients = editor.document.root.elementChildNodes[1];
  const ingredient = ingredients.elementChildNodes[1];
  const name = ingredient.firstElementChild;
  const selection = { id: name.uuid, offset: 1 };
  jest.spyOn(editor, 'captureSelection').mockReturnValue(selection);
  const changed = jest.fn();
  editor.on('changedDocument', changed);
  expect(editor.moveBlockTarget(name, 'up')).toBe(ingredient);
  expect(editor.moveBlockTarget(name, 'down')).toBe(ingredient);
  expect(editor.moveBlock('up', name)).toBe(true);
  expect(ingredients.elementChildNodes[0]).toBe(ingredient);
  expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ data: selection }));
  validateDocument(editor.document.getXML(), editor.document.schema);
  const moved = xml(editor);
  editor.undo();
  expect(xml(editor)).toBe(source);
  expect(editor.moveBlock('down', name)).toBe(false);
  editor.redo();
  expect(xml(editor)).toBe(moved);
});

it('refuses section moves that cross siblings or XML metadata', () => {
  const source = '<article><title>Example</title><section><heading>A</heading><paragraph>A</paragraph>' +
    '<section><heading>B</heading><paragraph>B</paragraph></section><section><heading>C</heading><paragraph>C</paragraph></section>' +
    '</section><!--boundary--><section><heading>D</heading><paragraph>D</paragraph></section></article>';
  const editor = makeEditor(source, articleSchema, articleConfig);
  const first = editor.document.root.elementChildNodes[1];
  const nested = first.elementChildNodes[2];
  const last = editor.document.root.elementChildNodes[2];
  expect(editor.sectionFailure('indentSection', first)).toBe('boundary');
  expect(editor.sectionFailure('outdentSection', nested)).toBe('boundary');
  expect(editor.sectionFailure('indentSection', last)).toBe('boundary');
  expect(editor.editSection('outdentSection', nested)).toBe('boundary');
  expect(xml(editor)).toBe(source);
  expect(editor.canUndo).toBe(false);
});

it.each([
  '<section xml:lang="nl"><heading>A</heading><paragraph>A</paragraph></section>',
  '<section xmlns:p="urn:other"><heading>A</heading><paragraph>A</paragraph></section>',
])('refuses to change inherited XML context when indenting under %s', previous => {
  const source = `<article><title>Example</title>${previous}<section><heading>B</heading><paragraph>B</paragraph></section></article>`;
  const editor = makeEditor(source, articleSchema, articleConfig);
  const section = editor.document.root.elementChildNodes[2];
  expect(editor.sectionFailure('indentSection', section)).toBe('boundary');
  expect(editor.editSection('indentSection', section)).toBe('boundary');
  expect(xml(editor)).toBe(source);
});

it('refuses to outdent across inherited XML context', () => {
  const source = '<article><title>Example</title><section xml:lang="nl"><heading>A</heading><paragraph>A</paragraph>' +
    '<section><heading>B</heading><paragraph>B</paragraph></section></section></article>';
  const editor = makeEditor(source, articleSchema, articleConfig);
  const nested = editor.document.root.elementChildNodes[1].elementChildNodes[2];
  expect(editor.sectionFailure('outdentSection', nested)).toBe('boundary');
  expect(xml(editor)).toBe(source);
});

it('preserves expanded names while moving namespace-qualified sections', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="urn:test" targetNamespace="urn:test">
    <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="t:section" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>
    <xs:element name="section" type="t:Section"/>
    <xs:complexType name="Section"><xs:sequence><xs:element ref="t:heading"/><xs:element ref="t:p"/>
      <xs:element ref="t:section" minOccurs="0" maxOccurs="unbounded"/></xs:sequence></xs:complexType>
    <xs:element name="heading" type="xs:string"/><xs:element name="p" type="xs:string"/>
  </xs:schema>`;
  const source = '<t:doc xmlns:t="urn:test"><t:section><t:heading>A</t:heading><t:p>A</t:p></t:section>' +
    '<t:section><t:heading>B</t:heading><t:p>B</t:p></t:section></t:doc>';
  const roles = { nodes: [
    { node: 'section', name: 'Section', namespaceURI: 'urn:test', roles: ['section'] },
    { node: 'heading', name: 'Heading', namespaceURI: 'urn:test', roles: ['sectionHeading'] },
    { node: 'p', name: 'P', namespaceURI: 'urn:test', roles: ['paragraph'] },
  ] };
  const editor = makeEditor(source, xsd, roles);
  const section = editor.document.root.elementChildNodes[1];
  expect(editor.editSection('indentSection', section)).toBeNull();
  expect(xml(editor)).toContain('<t:p>A</t:p><t:section><t:heading>B</t:heading>');
  expect(editor.editSection('outdentSection', section)).toBeNull();
  expect(xml(editor)).toBe(source);
});

it('creates a sibling section on Enter in a terminal empty paragraph', () => {
  const source = '<article><title>Example</title><section><heading>A</heading><paragraph>Text</paragraph><paragraph/></section></article>';
  const editor = makeEditor(source, articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[2];
  const focus = jest.fn();
  editor.on('changedFocus', focus);
  const element = document.createElement('p');
  element.setAttribute('data-editor-node-id', paragraph.uuid);
  element.setAttribute('contenteditable', 'true');
  element.addEventListener('keydown', event => editor.handleDomEvent(event));
  document.body.append(element);
  const range = document.createRange();
  range.setStart(element, 0); range.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(xml(editor)).toBe('<article><title>Example</title><section><heading>A</heading><paragraph>Text</paragraph><paragraph/></section><section><heading/><paragraph/></section></article>');
  expect(editor.document.root.elementChildNodes[1].elementChildNodes[2]).toBe(paragraph);
  expect(focus).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ name: 'heading' }) }));
  editor.undo();
  expect(xml(editor)).toBe(source);
  editor.redo();
  expect(xml(editor)).toContain('<section><heading/><paragraph/></section>');
});

it('refuses block moves that violate sibling order and preserves intervening comments', () => {
  const source = '<article><title>Example</title><section><heading>A</heading><!--keep--><paragraph>Text</paragraph></section></article>';
  const editor = makeEditor(source, articleSchema, articleConfig);
  const section = editor.document.root.elementChildNodes[1];
  const paragraph = section.elementChildNodes[1];
  expect(editor.canMoveBlock('up', paragraph)).toBe(false);
  expect(editor.moveBlock('up', paragraph)).toBe(false);
  expect(xml(editor)).toBe(source);
  expect(editor.canUndo).toBe(false);
  const noComment = makeEditor(source.replace('<!--keep-->', ''), articleSchema, articleConfig);
  expect(noComment.canMoveBlock('up', noComment.document.root.elementChildNodes[1].elementChildNodes[1])).toBe(false);
});

it('creates and focuses a paragraph when the new section has no required heading', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="section" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>
    <xs:element name="section"><xs:complexType mixed="true"><xs:sequence>
      <xs:element ref="heading" minOccurs="0"/><xs:element ref="p" minOccurs="0" maxOccurs="unbounded"/>
    </xs:sequence></xs:complexType></xs:element>
    <xs:element name="heading" type="xs:string"/><xs:element name="p" type="xs:string"/>
  </xs:schema>`;
  const source = '<doc><section><heading>A</heading><p/></section></doc>';
  const editor = makeEditor(source, xsd, { nodes: [
    { node: 'section', name: 'Section', roles: ['section', 'blockContainer'] },
    { node: 'heading', name: 'Heading', roles: ['sectionHeading'] },
    { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
  ] });
  const paragraph = editor.document.root.firstElementChild.elementChildNodes[1];
  const element = document.createElement('p');
  element.setAttribute('data-editor-node-id', paragraph.uuid);
  element.setAttribute('contenteditable', 'true');
  element.addEventListener('keydown', event => editor.handleDomEvent(event));
  document.body.append(element);
  const range = document.createRange();
  range.setStart(element, 0); range.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  const focus = jest.fn();
  editor.on('changedFocus', focus);
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(xml(editor)).toBe('<doc><section><heading>A</heading><p/></section><section><p/></section></doc>');
  expect(focus).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ name: 'p' }) }));
  validateDocument(editor.document.getXML(), editor.document.schema);
  editor.undo();
  expect(xml(editor)).toBe(source);
  editor.redo();
  expect(xml(editor)).toContain('<section><p/></section>');

  const limited = makeEditor(source, xsd.replace('ref="section" maxOccurs="unbounded"', 'ref="section" maxOccurs="1"'), {
    nodes: [
      { node: 'section', name: 'Section', roles: ['section', 'blockContainer'] },
      { node: 'heading', name: 'Heading', roles: ['sectionHeading'] },
      { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
    ],
  });
  const blockedParagraph = limited.document.root.firstElementChild.elementChildNodes[1];
  const blockedElement = document.createElement('p');
  blockedElement.setAttribute('data-editor-node-id', blockedParagraph.uuid);
  blockedElement.setAttribute('contenteditable', 'true');
  blockedElement.addEventListener('keydown', event => limited.handleDomEvent(event));
  document.body.append(blockedElement);
  const blockedRange = document.createRange();
  blockedRange.setStart(blockedElement, 0); blockedRange.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(blockedRange);
  const error = jest.fn();
  limited.on('editError', error);
  blockedElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(xml(limited)).toBe(source);
  expect(limited.canUndo).toBe(false);
  expect(error).toHaveBeenLastCalledWith(expect.objectContaining({
    data: expect.stringContaining('section or its editable content'),
  }));
});

it('retains the last required empty paragraph when creating a section', () => {
  const editor = makeEditor('<article><title>Example</title><section><heading>A</heading><paragraph/></section></article>',
    articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = document.createElement('p');
  element.setAttribute('data-editor-node-id', paragraph.uuid);
  element.setAttribute('contenteditable', 'true');
  element.addEventListener('keydown', event => editor.handleDomEvent(event));
  document.body.append(element);
  const range = document.createRange();
  range.setStart(element, 0); range.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(xml(editor)).toContain('<section><heading>A</heading><paragraph/></section><section><heading/><paragraph/></section>');
  validateDocument(editor.document.getXML(), editor.document.schema);
});

it('retains required paragraphs across repeated section creation and history', () => {
  const source = '<article><title>Example</title><section><heading>A</heading><paragraph/></section></article>';
  const editor = makeEditor(source, articleSchema, articleConfig);
  const snapshots = [source];
  for (let i = 0; i < 2; i++) {
    const section = editor.document.root.elementChildNodes.at(-1)!;
    const paragraph = section.elementChildNodes.at(-1)!;
    const element = document.createElement('p');
    element.setAttribute('data-editor-node-id', paragraph.uuid);
    element.setAttribute('contenteditable', 'true');
    element.addEventListener('keydown', event => editor.handleDomEvent(event));
    document.body.append(element);
    const range = document.createRange();
    range.setStart(element, 0); range.collapse(true);
    document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    validateDocument(editor.document.getXML(), editor.document.schema);
    snapshots.push(xml(editor));
  }
  expect(snapshots[2]).toBe('<article><title>Example</title><section><heading>A</heading><paragraph/></section>' +
    '<section><heading/><paragraph/></section><section><heading/><paragraph/></section></article>');
  editor.undo(); expect(xml(editor)).toBe(snapshots[1]);
  editor.undo(); expect(xml(editor)).toBe(snapshots[0]);
  editor.redo(); expect(xml(editor)).toBe(snapshots[1]);
  editor.redo(); expect(xml(editor)).toBe(snapshots[2]);
});

it.each([
  ['<section label="template"><heading/></section>', 'heading'],
  ['<section label="template"><p/></section>', 'p'],
])('uses an explicit section insertion template: %s', (template, expectedFocus) => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="section" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>
    <xs:element name="section"><xs:complexType mixed="true"><xs:sequence>
      <xs:element ref="heading" minOccurs="0"/><xs:element ref="p" minOccurs="0" maxOccurs="unbounded"/>
    </xs:sequence><xs:attribute name="label" type="xs:string"/></xs:complexType></xs:element>
    <xs:element name="heading" type="xs:string"/><xs:element name="p" type="xs:string"/>
  </xs:schema>`;
  const source = '<doc><section label="keep"><heading>A</heading><!--keep--><p/></section></doc>';
  const editor = makeEditor(source, xsd, { nodes: [
    { node: 'section', name: 'Section', roles: ['section', 'blockContainer'], insertTemplate: template },
    { node: 'heading', name: 'Heading', roles: ['sectionHeading'] },
    { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
  ] });
  const paragraph = editor.document.root.firstElementChild.elementChildNodes[1];
  const element = document.createElement('p');
  element.setAttribute('data-editor-node-id', paragraph.uuid);
  element.setAttribute('contenteditable', 'true');
  element.addEventListener('keydown', event => editor.handleDomEvent(event));
  document.body.append(element);
  const range = document.createRange();
  range.setStart(element, 0); range.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  const focus = jest.fn();
  editor.on('changedFocus', focus);
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(xml(editor)).toBe(`<doc><section label="keep"><heading>A</heading><!--keep--><p/></section>${template}</doc>`);
  expect(focus).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ name: expectedFocus }) }));
  validateDocument(editor.document.getXML(), editor.document.schema);
  editor.undo();
  expect(xml(editor)).toBe(source);
});

it('refuses section creation when the rendered empty paragraph has unmapped children', () => {
  const editor = makeEditor('<article><title>Example</title><section><heading>A</heading><paragraph/></section></article>',
    articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = document.createElement('p');
  element.setAttribute('data-editor-node-id', paragraph.uuid);
  element.setAttribute('contenteditable', 'true');
  element.innerHTML = '<span></span>';
  element.addEventListener('keydown', event => editor.handleDomEvent(event));
  document.body.append(element);
  const range = document.createRange();
  range.setStart(element, 0); range.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  const before = xml(editor);
  const error = jest.fn();
  editor.on('editError', error);
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(xml(editor)).toBe(before);
  expect(error).toHaveBeenLastCalledWith(expect.objectContaining({
    data: expect.stringContaining('section or its editable content'),
  }));
  expect(editor.canUndo).toBe(false);
});

it.each([
  ['Heading', 3, 'Hea', 'ding'],
  ['Heading', 0, '', 'Heading'],
  ['Heading', 7, 'Heading', ''],
  ['', 0, '', ''],
])('splits a section heading %s at offset %i into a paragraph', (value, offset, before, after) => {
  const source = `<article><title>Example</title><section><heading>${value}</heading><paragraph>Existing</paragraph></section></article>`;
  const editor = makeEditor(source, articleSchema, articleConfig);
  const heading = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = document.createElement('h2');
  element.setAttribute('data-editor-node-id', heading.uuid);
  element.setAttribute('contenteditable', 'true');
  element.textContent = value;
  element.addEventListener('keydown', event => editor.handleDomEvent(event));
  document.body.append(element);
  const range = document.createRange();
  range.setStart(element.firstChild ?? element, offset); range.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  const focus = jest.fn();
  editor.on('changedFocus', focus);
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  const section = editor.document.root.elementChildNodes[1];
  expect(section.elementChildNodes.map(child => child.name)).toEqual(['heading', 'paragraph', 'paragraph']);
  expect(section.elementChildNodes[0].buildXML(new Document(), false).textContent).toBe(before);
  expect(section.elementChildNodes[1].buildXML(new Document(), false).textContent).toBe(after);
  expect(focus).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ name: 'paragraph' }) }));
  validateDocument(editor.document.getXML(), editor.document.schema);
  editor.undo();
  expect(editor.document.root.elementChildNodes[1].elementChildNodes).toHaveLength(2);
  editor.redo();
  expect(editor.document.root.elementChildNodes[1].elementChildNodes).toHaveLength(3);
});

it('splits inline heading markup into the new paragraph without losing it', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="section"/></xs:sequence></xs:complexType></xs:element>
    <xs:element name="section"><xs:complexType><xs:sequence><xs:element ref="heading"/><xs:element ref="p" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>
    <xs:complexType name="text" mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded"><xs:element ref="bold"/></xs:choice></xs:complexType>
    <xs:element name="heading" type="text"/><xs:element name="p" type="text"/><xs:element name="bold" type="xs:string"/>
  </xs:schema>`;
  const source = '<doc><section><heading>Start <bold>Bold</bold> End</heading><p>Existing</p></section></doc>';
  const editor = makeEditor(source, xsd, { nodes: [
    { node: 'section', name: 'Section', roles: ['section'] },
    { node: 'heading', name: 'Heading', roles: ['sectionHeading'] },
    { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
  ] });
  const heading = editor.document.root.firstElementChild.firstElementChild;
  const element = document.createElement('h2');
  element.setAttribute('data-editor-node-id', heading.uuid);
  element.setAttribute('contenteditable', 'true');
  element.innerHTML = 'Start <b>Bold</b> End';
  element.querySelector('b')!.setAttribute('data-editor-node-id', heading.firstElementChild.uuid);
  element.addEventListener('keydown', event => editor.handleDomEvent(event));
  document.body.append(element);
  const range = document.createRange();
  range.setStart(element.querySelector('b')!.firstChild!, 2); range.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(xml(editor)).toBe('<doc><section><heading>Start <bold>Bo</bold></heading><p><bold>ld</bold> End</p><p>Existing</p></section></doc>');
  editor.undo();
  expect(xml(editor)).toBe(source);
});

it('refuses to split a surrogate pair in a section heading', () => {
  const editor = makeEditor('<article><title>Example</title><section><heading>A😀B</heading><paragraph>Text</paragraph></section></article>',
    articleSchema, articleConfig);
  const heading = editor.document.root.elementChildNodes[1].firstElementChild;
  const element = select(heading, 'A😀B', 2, 2);
  element.addEventListener('keydown', event => editor.handleDomEvent(event));
  const before = xml(editor);
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(xml(editor)).toBe(before);
  expect(editor.canUndo).toBe(false);
});

it.each([
  ['<paragraph>Not empty</paragraph>', 3, '<paragraph>Not</paragraph><paragraph> empty</paragraph>'],
  ['<paragraph/><paragraph>Later</paragraph>', 0, '<paragraph/><paragraph/><paragraph>Later</paragraph>'],
  ['<paragraph/><section><heading>Nested</heading><paragraph>Inside</paragraph></section>', 0,
    '<paragraph/><paragraph/><section><heading>Nested</heading><paragraph>Inside</paragraph></section>'],
])('splits an ordinary section paragraph on Enter: %s', (content, offset, expected) => {
  const source = `<article><title>Example</title><section><heading>A</heading>${content}</section></article>`;
  const editor = makeEditor(source, articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = document.createElement('p');
  element.setAttribute('data-editor-node-id', paragraph.uuid);
  element.setAttribute('contenteditable', 'true');
  element.textContent = content.includes('Not empty') ? 'Not empty' : '';
  element.addEventListener('keydown', event => editor.handleDomEvent(event));
  document.body.append(element);
  const range = document.createRange();
  range.setStart(element.firstChild ?? element, offset); range.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(xml(editor)).toBe(`<article><title>Example</title><section><heading>A</heading>${expected}</section></article>`);
  editor.undo();
  expect(xml(editor)).toBe(source);
  editor.redo();
  expect(xml(editor)).toContain(expected);
});

it('splits a section paragraph when Enter is pressed inside inline content', () => {
  const source = '<article><title>Example</title><section><heading>A</heading><paragraph><bold>Hello</bold></paragraph></section></article>';
  const editor = makeEditor(source, articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = select(paragraph, '<b>Hello</b>', 0, 0);
  const bold = element.querySelector('b')!;
  const range = document.createRange();
  range.setStart(bold.firstChild!, 2); range.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  bold.addEventListener('keydown', event => editor.handleDomEvent(event));
  bold.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(xml(editor)).toContain('<paragraph><bold>He</bold></paragraph><paragraph><bold>llo</bold></paragraph>');
  editor.undo();
  expect(xml(editor)).toBe(source);
});

it('replaces a selected range when splitting an ordinary section paragraph', () => {
  const source = '<article><title>Example</title><section><heading>A</heading><paragraph>Hello world</paragraph></section></article>';
  const editor = makeEditor(source, articleSchema, articleConfig);
  const paragraph = editor.document.root.elementChildNodes[1].elementChildNodes[1];
  const element = select(paragraph, 'Hello world', 2, 8);
  element.addEventListener('keydown', event => editor.handleDomEvent(event));
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(xml(editor)).toContain('<paragraph>He</paragraph><paragraph>rld</paragraph>');
  editor.undo();
  expect(xml(editor)).toBe(source);
});

it('does not route Enter in a table cell to section creation', () => {
  const source = '<article><title>Example</title><section><heading>A</heading><table><tbody><row><cell>Cell</cell></row></tbody></table></section></article>';
  const editor = makeEditor(source, articleSchema, articleConfig);
  const cell = editor.document.root.elementChildNodes[1].elementChildNodes[1]
    .firstElementChild.firstElementChild.firstElementChild;
  const element = select(cell, 'Cell', 2, 2);
  const error = jest.fn();
  editor.on('editError', error);
  element.addEventListener('keydown', event => editor.handleDomEvent(event));
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(error).toHaveBeenLastCalledWith(expect.objectContaining({ data: 'A new item is not allowed at this position.' }));
  expect(xml(editor)).toBe(source);
  expect(editor.canUndo).toBe(false);
});

describe('shared schema-valid content construction', () => {
  it('pastes blocks into a structurally classified mixed container without changing surrounding XML', () => {
    const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType mixed="true"><xs:sequence>
        <xs:element ref="p" maxOccurs="unbounded"/>
      </xs:sequence></xs:complexType></xs:element>
      <xs:element name="p" type="xs:string"/>
    </xs:schema>`;
    const source = '<doc>\n<p xmlns:x="urn:kept">Before</p>\n<p>After</p>\n</doc>';
    const editor = makeEditor(source, xsd, { nodes: [
      { node: 'doc', name: 'Document', roles: ['blockContainer'] },
      { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
    ] });
    pasteHTML(editor, select(editor.document.root.firstElementChild, 'Before', 6, 6), '<p>One</p><p>Two</p>');
    const expected = '<doc>\n<p xmlns:x="urn:kept">Before</p><p>One</p><p>Two</p>\n<p>After</p>\n</doc>';
    expect(xml(editor)).toBe(expected);
    editor.undo();
    expect(xml(editor)).toBe(source);
    editor.redo();
    expect(xml(editor)).toBe(expected);
  });

  const key = (editor: JigsawEditor, element: HTMLElement, value = 'Enter') => {
    element.addEventListener('keydown', event => editor.handleDomEvent(event));
    element.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));
  };
  const paragraphSchema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType><xs:sequence>
      <xs:element ref="p" maxOccurs="unbounded"/>
    </xs:sequence></xs:complexType></xs:element>
    <xs:element name="p"><xs:complexType mixed="true"><xs:sequence>
      <xs:element name="mark" type="xs:string"/>
    </xs:sequence><xs:attribute name="id" type="xs:ID"/></xs:complexType></xs:element>
  </xs:schema>`;
  const paragraphRoles = { nodes: [{ node: 'p', name: 'Paragraph', roles: ['paragraph'] }] };

  it('completes required mixed children on split and restores exact XML with history', () => {
    const source = '<doc><p><mark/>First</p></doc>';
    const editor = makeEditor(source, paragraphSchema, paragraphRoles);
    const paragraph = editor.document.root.firstElementChild;
    const element = select(paragraph, '<span></span>First', 0, 0);
    const range = document.createRange();
    range.setStart(element.lastChild!, 2);
    range.collapse(true);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    key(editor, element);
    const expected = '<doc><p><mark/>Fi</p><p><mark/>rst</p></doc>';
    expect(xml(editor)).toBe(expected);
    validateDocument(editor.document.getXML(), editor.document.schema);
    editor.undo();
    expect(xml(editor)).toBe(source);
    editor.redo();
    expect(xml(editor)).toBe(expected);
  });

  it('uses supplied split content rather than guessing an otherwise ambiguous required choice', () => {
    const xsd = paragraphSchema.replace('<xs:element name="mark" type="xs:string"/>',
      '<xs:choice><xs:element name="strong" type="xs:string"/><xs:element name="em" type="xs:string"/></xs:choice>');
    const source = '<doc><p><strong>First</strong></p></doc>';
    const editor = makeEditor(source, xsd, paragraphRoles);
    const paragraph = editor.document.root.firstElementChild;
    const element = select(paragraph, '<strong>First</strong>', 0, 0);
    const range = document.createRange();
    range.setStart(element.firstChild!.firstChild!, 2);
    range.collapse(true);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    key(editor, element);
    const expected = '<doc><p><strong>Fi</strong></p><p><strong>rst</strong></p></doc>';
    expect(xml(editor)).toBe(expected);
    editor.undo();
    expect(xml(editor)).toBe(source);
    editor.redo();
    expect(xml(editor)).toBe(expected);
  });

  it('refuses a split whose template duplicates an existing ID without changing live nodes', () => {
    const xsd = paragraphSchema.replace('<xs:element name="mark" type="xs:string"/>', '');
    const source = '<doc><p id="reserved">Other</p><p>First</p></doc>';
    const editor = makeEditor(source, xsd, { nodes: [
      { node: 'p', name: 'Paragraph', roles: ['paragraph'], insertTemplate: '<p id="reserved"/>' },
    ] });
    const root = editor.document.root;
    const paragraph = root.elementChildNodes[1];
    const error = jest.fn();
    editor.on('editError', error);
    key(editor, select(paragraph, 'First', 2, 2));
    expect(error).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.any(String) }));
    expect(xml(editor)).toBe(source);
    expect(editor.document.root).toBe(root);
    expect(paragraph.parentNode).toBe(root);
    expect(editor.canUndo).toBe(false);
  });

  it('does not drop required children to force a merge', () => {
    const source = '<doc><p><mark>One</mark>A</p><p><mark>Two</mark>B</p></doc>';
    const editor = makeEditor(source, paragraphSchema, paragraphRoles);
    const root = editor.document.root;
    const paragraph = root.elementChildNodes[1];
    const marker = paragraph.firstElementChild;
    key(editor, select(paragraph, '<span>Two</span>B', 0, 0), 'Backspace');
    expect(xml(editor)).toBe(source);
    expect(paragraph.firstElementChild).toBe(marker);
    expect(marker.parentNode).toBe(paragraph);
    expect(paragraph.parentNode).toBe(root);
    expect(editor.canUndo).toBe(false);
  });

  it('merges compatible text blocks without losing metadata, node identity or history', () => {
    const xsd = paragraphSchema.replace('<xs:element name="mark" type="xs:string"/>', '');
    const source = '<doc><p>A<!--keep--><![CDATA[B]]></p><p>C<?keep value?></p></doc>';
    const editor = makeEditor(source, xsd, paragraphRoles);
    const first = editor.document.root.firstElementChild;
    const originalChildren = [...first.childNodes];
    key(editor, select(editor.document.root.elementChildNodes[1], 'C', 0, 0), 'Backspace');
    const expected = '<doc><p>A<!--keep--><![CDATA[B]]>C<?keep value?></p></doc>';
    expect(xml(editor)).toBe(expected);
    expect(editor.document.root.firstElementChild).toBe(first);
    expect(first.childNodes.slice(0, originalChildren.length)).toEqual(originalChildren);
    editor.undo();
    expect(xml(editor)).toBe(source);
    editor.redo();
    expect(xml(editor)).toBe(expected);
  });

  it('shares nested templates between insertion and configured item splitting', () => {
    const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element ref="item" maxOccurs="unbounded"/>
      </xs:sequence></xs:complexType></xs:element>
      <xs:element name="item"><xs:complexType><xs:sequence>
        <xs:element ref="p"/><xs:element ref="tag"/>
      </xs:sequence></xs:complexType></xs:element>
      <xs:element name="p" type="xs:string"/>
      <xs:element name="tag"><xs:complexType mixed="true">
        <xs:attribute name="code" type="xs:integer" use="required"/>
      </xs:complexType></xs:element>
    </xs:schema>`;
    const mappings = { nodes: [
      { node: 'item', name: 'Item', roles: ['listItem'], insertTemplate: '<item/>' },
      { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
      { node: 'tag', name: 'Tag', insertTemplate: '<tag code="1">New</tag>' },
    ] };
    const source = '<doc><item><p>First</p><tag code="7">Keep</tag></item></doc>';
    const editor = makeEditor(source, xsd, mappings);
    key(editor, select(editor.document.root.firstElementChild.firstElementChild, 'First', 2, 2));
    const expected = '<doc><item><p>Fi</p><tag code="7">Keep</tag></item><item><p>rst</p><tag code="1">New</tag></item></doc>';
    expect(xml(editor)).toBe(expected);
    validateDocument(editor.document.getXML(), editor.document.schema);
    editor.undo();
    expect(xml(editor)).toBe(source);
    editor.redo();
    expect(xml(editor)).toBe(expected);
    expect(editor.insertChild(editor.document.root, 'item')).toBe(true);
    expect(xml(editor)).toContain('<item><p/><tag code="1">New</tag></item>');
  });

  it('pastes paragraph-containing items and empty items using contextual defaults and templates', () => {
    const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:choice maxOccurs="unbounded">
        <xs:element ref="p"/><xs:element ref="list"/>
      </xs:choice></xs:complexType></xs:element>
      <xs:element name="list"><xs:complexType><xs:sequence>
        <xs:element ref="item" maxOccurs="unbounded"/>
      </xs:sequence></xs:complexType></xs:element>
      <xs:element name="item"><xs:complexType><xs:sequence>
        <xs:element ref="p" maxOccurs="unbounded"/>
      </xs:sequence><xs:attribute name="kind" type="xs:string" use="required"/></xs:complexType></xs:element>
      <xs:element name="p"><xs:complexType mixed="true"><xs:sequence>
        <xs:element ref="strong" minOccurs="0" maxOccurs="unbounded"/>
      </xs:sequence></xs:complexType></xs:element>
      <xs:element name="strong"><xs:complexType mixed="true">
        <xs:attribute name="kind" type="xs:string" use="required"/>
      </xs:complexType></xs:element>
    </xs:schema>`;
    const mappings = { nodes: [
      { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
      { node: 'list', name: 'List', roles: ['bulletList'] },
      { node: 'item', name: 'Item', roles: ['listItem'], insertTemplate: '<item kind="bullet"><p/></item>' },
      { node: 'strong', name: 'Strong', roles: ['bold'], insertTemplate: '<strong kind="bold"/>' },
    ] };
    const source = '<doc><p>Before</p></doc>';
    const editor = makeEditor(source, xsd, mappings);
    pasteHTML(editor, select(editor.document.root.firstElementChild, 'Before', 6, 6),
      '<ul><li>One <b>bold</b></li><li></li></ul>');
    const expected = '<doc><p>Before</p><list><item kind="bullet"><p>One <strong kind="bold">bold</strong></p></item>' +
      '<item kind="bullet"><p/></item></list></doc>';
    expect(xml(editor)).toBe(expected);
    validateDocument(editor.document.getXML(), editor.document.schema);
    editor.undo();
    expect(xml(editor)).toBe(source);
    editor.redo();
    expect(xml(editor)).toBe(expected);
  });

  it('pastes cell text into an independently selected required paragraph variant', () => {
    const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:choice maxOccurs="unbounded">
        <xs:element ref="p"/><xs:element ref="table"/>
      </xs:choice></xs:complexType></xs:element>
      <xs:element name="p" type="xs:string"/><xs:element name="q" type="xs:string"/>
      <xs:element name="table"><xs:complexType><xs:sequence>
        <xs:element ref="thead" minOccurs="0"/><xs:element ref="tbody"/>
      </xs:sequence></xs:complexType></xs:element>
      <xs:element name="thead"><xs:complexType><xs:sequence><xs:element ref="row" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="tbody"><xs:complexType><xs:sequence><xs:element ref="row" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="row"><xs:complexType><xs:choice maxOccurs="unbounded">
        <xs:element ref="th"/><xs:element ref="td"/>
      </xs:choice></xs:complexType></xs:element>
      <xs:element name="th"><xs:complexType><xs:sequence><xs:element ref="p"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="td"><xs:complexType><xs:choice><xs:element ref="p"/><xs:element ref="q"/></xs:choice></xs:complexType></xs:element>
    </xs:schema>`;
    const mappings = {
      nodes: [
        { node: 'p', name: 'Paragraph', roles: ['paragraph'] }, { node: 'q', name: 'Cell text', roles: ['paragraph'] },
        { node: 'table', name: 'Table', roles: ['table'] },
        { node: 'thead', name: 'Header', roles: ['tableHeader'] }, { node: 'tbody', name: 'Body', roles: ['tableBody'] },
        { node: 'row', name: 'Row', roles: ['tableRow'] }, { node: 'th', name: 'Heading cell', roles: ['tableHeaderCell'] },
        { node: 'td', name: 'Cell', roles: ['tableCell'] },
      ],
      defaultChildren: [{ parent: { name: 'td' }, child: { name: 'q' } }],
    };
    const source = '<doc><p>Before</p></doc>';
    const editor = makeEditor(source, xsd, mappings);
    pasteHTML(editor, select(editor.document.root.firstElementChild, 'Before', 6, 6),
      '<table><tr><td>Cell</td></tr></table>');
    const expected = '<doc><p>Before</p><table><tbody><row><td><q>Cell</q></td></row></tbody></table></doc>';
    expect(xml(editor)).toBe(expected);
    validateDocument(editor.document.getXML(), editor.document.schema);
    editor.undo();
    expect(xml(editor)).toBe(source);
    editor.redo();
    expect(xml(editor)).toBe(expected);
  });

});

describe('configured optional split fields', () => {
  const namespaceURI = 'urn:split';
  const fields = `<xs:sequence><xs:element ref="t:name"/>
    <xs:element ref="t:remark" minOccurs="0"/><xs:element ref="t:amount" minOccurs="0"/></xs:sequence>`;
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="${namespaceURI}"
      targetNamespace="${namespaceURI}" elementFormDefault="qualified">
    <xs:element name="doc"><xs:complexType><xs:sequence>
      <xs:element ref="t:item" maxOccurs="unbounded"/>
    </xs:sequence></xs:complexType></xs:element>
    <xs:element name="item"><xs:complexType>${fields}</xs:complexType></xs:element>
    <xs:element name="name" type="xs:string"/><xs:element name="amount" type="xs:string"/>
    <xs:element name="remark"><xs:complexType mixed="true"><xs:attribute name="id" type="xs:ID"/></xs:complexType></xs:element>
  </xs:schema>`;
  const input = (extra = '') => `<doc xmlns="${namespaceURI}"><item><!--original--><name>Original</name>` +
    `<remark>AlphaBeta</remark><amount>7</amount></item>${extra}</doc>`;
  const configuration = (inside = '', remarkTemplate?: string) => ({
    nodes: [
      { node: 'item', namespaceURI, name: 'Item', insertTemplate: `<item xmlns="${namespaceURI}">` +
        `<!--defaults--><name>New name</name>${inside}<amount>Default amount</amount><?keep defaults?></item>` },
      ...(remarkTemplate ? [{ node: 'remark', namespaceURI, name: 'Remark', insertTemplate: remarkTemplate }] : []),
    ],
    splitItems: [{
      container: { name: 'doc', namespaceURI }, item: { name: 'item', namespaceURI },
      content: { name: 'remark', namespaceURI },
    }],
  });
  const enter = (editor: JigsawEditor, offset = 5) => {
    const remark = editor.document.root.firstElementChild.elementChildNodes[1];
    const element = select(remark, 'AlphaBeta', offset, offset);
    element.addEventListener('keydown', event => editor.handleDomEvent(event));
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  };

  it.each(['missing', 'item-default', 'field-default'])(
    'retains namespaces, defaults and split text in schema order for %s content', mode => {
      const source = input();
      const mappings = configuration(mode === 'item-default' ? '<remark>Seed</remark>' : '',
        mode === 'field-default' ? `<remark xmlns="${namespaceURI}">Seed</remark>` : undefined);
      const editor = makeEditor(source, xsd, mappings);
      const originalItem = editor.document.root.firstElementChild;
      const originalName = originalItem.firstElementChild;
      const originalAmount = originalItem.elementChildNodes[2];
      const changed = jest.fn();
      editor.on('changedDocument', changed);
      enter(editor);
      const next = editor.document.root.elementChildNodes[1];
      expect(next.elementChildNodes.map(child => child.schema.name)).toEqual(['name', 'remark', 'amount']);
      expect(next.elementChildNodes.map(child => child.namespaceURI)).toEqual([namespaceURI, namespaceURI, namespaceURI]);
      expect(next.elementChildNodes.map(child => editor.textValue(child))).toEqual([
        'New name', mode === 'missing' ? 'Beta' : 'SeedBeta', 'Default amount',
      ]);
      expect(originalItem.firstElementChild).toBe(originalName);
      expect(originalItem.elementChildNodes[2]).toBe(originalAmount);
      expect(editor.textValue(originalItem.elementChildNodes[1])).toBe('Alpha');
      expect(xml(editor)).toContain('<!--original-->');
      expect(xml(editor)).toContain('<!--defaults-->');
      expect(xml(editor)).toContain('<?keep defaults?>');
      expect(changed).toHaveBeenLastCalledWith({
        name: 'changedDocument', data: { id: next.elementChildNodes[1].uuid, offset: 0 },
      });
      validateDocument(editor.document.getXML(), editor.document.schema);
      const result = xml(editor);
      editor.undo();
      expect(xml(editor)).toBe(source);
      editor.redo();
      expect(xml(editor)).toBe(result);
    });

  it.each(['ambiguous-order', 'multiple-targets', 'duplicate-id', 'invalid-value'])(
    'refuses %s without changing XML, live references or history', failure => {
      let schema = xsd;
      let source = input();
      let mappings = configuration();
      if (failure === 'ambiguous-order') {
        schema = schema.replace(fields, `<xs:choice maxOccurs="unbounded">
          <xs:element ref="t:name"/><xs:element ref="t:remark"/><xs:element ref="t:amount"/>
        </xs:choice>`).replace('<xs:complexType mixed="true"><xs:attribute name="id" type="xs:ID"/></xs:complexType>',
          '<xs:simpleType><xs:restriction base="xs:string"/></xs:simpleType>');
      } else if (failure === 'multiple-targets') {
        schema = schema.replace('ref="t:remark" minOccurs="0"', 'ref="t:remark" minOccurs="0" maxOccurs="2"');
        source = source.replace('<remark>AlphaBeta</remark>', '<remark>AlphaBeta</remark><remark>Other</remark>');
        mappings = configuration('<remark/><remark/>');
      } else if (failure === 'duplicate-id') {
        source = input('<item><name>Other</name><remark id="reserved"/></item>');
        mappings = configuration('', `<remark xmlns="${namespaceURI}" id="reserved"/>`);
      } else {
        schema = schema.replace('<xs:complexType mixed="true"><xs:attribute name="id" type="xs:ID"/></xs:complexType>',
          '<xs:simpleType><xs:restriction base="xs:string"><xs:minLength value="1"/></xs:restriction></xs:simpleType>');
      }
      const editor = makeEditor(source, schema, mappings);
      const originalItem = editor.document.root.firstElementChild;
      const originalChildren = [...originalItem.childNodes];
      const error = jest.fn();
      editor.on('editError', error);
      enter(editor, failure === 'invalid-value' ? 0 : 5);
      expect(xml(editor)).toBe(source);
      expect(editor.document.root.firstElementChild).toBe(originalItem);
      expect(originalItem.childNodes).toEqual(originalChildren);
      for (const child of originalChildren) expect(child.parentNode).toBe(originalItem);
      expect(editor.canUndo).toBe(false);
      expect(error).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.stringContaining('not allowed') }));
    });

  const parentSchema = xsd.replace(fields, `<xs:sequence><xs:element ref="t:name"/>
    <xs:element ref="t:amount" minOccurs="0"/><xs:element ref="t:remark" minOccurs="0"/></xs:sequence>`);
  const parentInput = (text = 'AlphaBeta', attributes = '', emptySiblings = false) =>
    `<doc xmlns="${namespaceURI}"><item><name>${emptySiblings ? '' : 'Original'}</name>` +
    `<amount>${emptySiblings ? '' : '7'}</amount><remark${attributes}>${text}</remark></item></doc>`;
  const parentConfiguration = () => ({
    ...configuration(),
    splitItems: [{
      container: { name: 'doc', namespaceURI }, item: { name: 'item', namespaceURI },
      content: { name: 'name', namespaceURI },
    }],
  });
  const parentEnter = (editor: JigsawEditor, offset: number) => {
    const remark = editor.document.root.firstElementChild.elementChildNodes[2];
    const element = select(remark, editor.textValue(remark), offset, offset);
    element.addEventListener('keydown', event => editor.handleDomEvent(event));
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  };

  it.each([
    { offset: 0 }, { offset: 5 }, { offset: 9 }, { offset: 0, emptySiblings: true },
    { offset: 0, identity: true }, { offset: 9, identity: true }, { offset: 0, empty: true },
    { offset: 5, role: true },
  ])('splits the qualified parent without a field mapping: %j', options => {
    const source = parentInput(options.empty ? '' : 'AlphaBeta', options.identity ? ' id="kept"' : '', options.emptySiblings);
    const mappings = parentConfiguration();
    if (options.role) {
      mappings.splitItems = [];
      Object.assign(mappings.nodes[0], { roles: ['listItem'] });
    }
    const editor = makeEditor(source, parentSchema, mappings);
    const before = xml(editor);
    const changed = jest.fn();
    editor.on('changedDocument', changed);
    parentEnter(editor, options.offset);
    const [first, next] = editor.document.root.elementChildNodes;
    expect(editor.document.root.elementChildNodes).toHaveLength(2);
    expect(first.elementChildNodes.slice(0, 2).map(child => editor.textValue(child))).toEqual(
      options.emptySiblings ? ['', ''] : ['Original', '7']);
    const continuation = !options.empty && options.offset < 9;
    expect(first.elementChildNodes.map(child => child.schema.name)).toEqual(
      options.offset === 0 && !options.empty ? ['name', 'amount'] : ['name', 'amount', 'remark']);
    const firstRemark = first.elementChildNodes.find(child => child.schema.name === 'remark');
    if (firstRemark) expect(editor.textValue(firstRemark)).toBe(options.empty ? '' : 'AlphaBeta'.slice(0, options.offset));
    expect(next.elementChildNodes.map(child => child.schema.name)).toEqual(
      continuation ? ['name', 'amount', 'remark'] : ['name', 'amount']);
    expect(next.elementChildNodes.slice(0, 2).map(child => editor.textValue(child))).toEqual(['New name', 'Default amount']);
    if (continuation) expect(editor.textValue(next.elementChildNodes[2])).toBe('AlphaBeta'.slice(options.offset));
    const focus = continuation ? next.elementChildNodes[2] : next.firstElementChild;
    expect(changed).toHaveBeenLastCalledWith({
      name: 'changedDocument', data: { id: focus.uuid, offset: 0 },
    });
    if (options.identity) expect(xml(editor).match(/id="kept"/g)).toHaveLength(1);
    expect(xml(editor)).toContain('<!--defaults-->');
    expect(xml(editor)).toContain('<?keep defaults?>');
    validateDocument(editor.document.getXML(), editor.document.schema);
    const result = xml(editor);
    editor.undo();
    expect(xml(editor)).toBe(before);
    editor.redo();
    expect(xml(editor)).toBe(result);
  });

  it.each(['unqualified-parent', 'wrong-namespace', 'attributed-middle', 'metadata', 'invalid-value'])(
    'refuses unsafe parent fallback for %s without changing XML or history', failure => {
      let source = parentInput('AlphaBeta', failure === 'attributed-middle' ? ' id="kept"' : '');
      let schema = parentSchema;
      const mappings = parentConfiguration();
      if (failure === 'unqualified-parent') mappings.splitItems = [];
      if (failure === 'wrong-namespace') mappings.splitItems[0].item.namespaceURI = 'urn:other';
      if (failure === 'metadata') source = source.replace('<amount>7</amount>', '<amount>7</amount><!--keep-->');
      if (failure === 'invalid-value') schema = schema.replace(
        '<xs:complexType mixed="true"><xs:attribute name="id" type="xs:ID"/></xs:complexType>',
        '<xs:simpleType><xs:restriction base="xs:string"><xs:minLength value="6"/></xs:restriction></xs:simpleType>');
      const editor = makeEditor(source, schema, mappings);
      const error = jest.fn();
      editor.on('editError', error);
      parentEnter(editor, 5);
      expect(xml(editor)).toBe(source);
      expect(editor.canUndo).toBe(false);
      expect(error).toHaveBeenCalledWith(expect.objectContaining({ data: expect.stringContaining('not allowed') }));
    });

  it.each([false, true])('preserves following siblings without overwriting protected defaults: %s', protectedDefault => {
    const source = input().replace('<!--original-->', '');
    const mappings = parentConfiguration();
    if (!protectedDefault) mappings.nodes[0].insertTemplate =
      mappings.nodes[0].insertTemplate!.replace('Default amount', '');
    const editor = makeEditor(source, xsd, mappings);
    const error = jest.fn();
    editor.on('editError', error);
    enter(editor);
    if (protectedDefault) {
      expect(xml(editor)).toBe(source);
      expect(editor.canUndo).toBe(false);
      expect(error).toHaveBeenCalled();
      return;
    }
    const [first, next] = editor.document.root.elementChildNodes;
    expect(first.elementChildNodes.map(child => editor.textValue(child))).toEqual(['Original', 'Alpha']);
    expect(next.elementChildNodes.map(child => child.schema.name)).toEqual(['name', 'remark', 'amount']);
    expect(next.elementChildNodes.map(child => editor.textValue(child))).toEqual(['New name', 'Beta', '7']);
    validateDocument(editor.document.getXML(), editor.document.schema);
    expect(error).not.toHaveBeenCalled();
    const result = xml(editor);
    editor.undo();
    expect(xml(editor)).toBe(source);
    editor.redo();
    expect(xml(editor)).toBe(result);
  });

  it('does not replace a refused explicit split with a different parent-role split', () => {
    const schema = xsd.replace('ref="t:remark" minOccurs="0"', 'ref="t:remark" minOccurs="0" maxOccurs="2"');
    const source = input().replace('<!--original-->', '')
      .replace('<remark>AlphaBeta</remark>', '<remark>AlphaBeta</remark><remark>Other</remark>');
    const mappings = configuration('<remark/><remark/>');
    Object.assign(mappings.nodes[0], { roles: ['listItem'] });
    mappings.nodes[0].insertTemplate = mappings.nodes[0].insertTemplate!.replace('Default amount', '')
      .replace('<!--defaults-->', '').replace('<?keep defaults?>', '');
    const editor = makeEditor(source, schema, mappings);
    const item = editor.document.root.firstElementChild;
    const remark = item.elementChildNodes[1];
    const element = select(remark, 'AlphaBeta', 5, 5);
    const parent = document.createElement('div');
    parent.setAttribute('data-editor-node-id', item.uuid);
    parent.append(document.createTextNode('Original'), element, document.createTextNode('Other7'));
    document.body.append(parent);
    const range = document.createRange();
    range.setStart(element.firstChild!, 5);
    range.collapse(true);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    const error = jest.fn();
    editor.on('editError', error);
    element.addEventListener('keydown', event => editor.handleDomEvent(event));
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(xml(editor)).toBe(source);
    expect(editor.canUndo).toBe(false);
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ data: expect.stringContaining('not allowed') }));
  });
});

describe('opt-in split empty-child cleanup', () => {
  const namespaceURI = 'urn:cleanup';
  const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="${namespaceURI}"
      targetNamespace="${namespaceURI}" elementFormDefault="qualified">
    <xs:element name="doc"><xs:complexType><xs:sequence>
      <xs:element ref="t:item" maxOccurs="unbounded"/>
    </xs:sequence></xs:complexType></xs:element>
    <xs:element name="item"><xs:complexType><xs:sequence>
      <xs:element ref="t:name"/><xs:element ref="t:amount" minOccurs="0"/>
      <xs:element ref="t:remark" minOccurs="0"/>
    </xs:sequence></xs:complexType></xs:element>
    <xs:element name="name" type="xs:string"/><xs:element name="remark" type="xs:string"/>
    <xs:element name="amount"><xs:complexType mixed="true"><xs:sequence>
      <xs:element name="unit" type="xs:string" minOccurs="0"/>
    </xs:sequence><xs:attribute name="mark" type="xs:string"/><xs:attribute name="id" type="xs:ID"/>
    </xs:complexType></xs:element>
  </xs:schema>`;
  const configuration = (sides: 'original' | 'new' | 'both'): EditorConfiguration => ({
    nodes: [{ node: 'item', namespaceURI, name: 'Item',
      insertTemplate: `<item xmlns="${namespaceURI}"><name/><amount/></item>` }],
    splitItems: ['name', 'amount'].map((name, index) => ({
      container: { name: 'doc', namespaceURI }, item: { name: 'item', namespaceURI },
      content: { name, namespaceURI },
      ...(index === 0 ? { cleanupEmpty: { children: [{ name: 'amount', namespaceURI }], sides } } : {}),
    })),
  });
  const input = (amount = '<amount/>') => `<doc xmlns="${namespaceURI}"><item>` +
    `<name>AlphaBeta</name>${amount}<remark>AlphaBeta</remark></item></doc>`;
  const enter = (editor: JigsawEditor, field = 'name', offset = 5) => {
    const node = editor.document.root.firstElementChild.elementChildNodes.find(child => child.schema.name === field)!;
    const element = select(node, editor.textValue(node), offset, offset);
    const changed = jest.fn();
    editor.on('changedDocument', changed);
    element.addEventListener('keydown', event => editor.handleDomEvent(event));
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    return changed;
  };
  const hasAmount = (node: ComplexNode) => node.elementChildNodes.some(child => child.schema.name === 'amount');

  it.each(['original', 'new', 'both'] as const)(
    'cleans only %s sides on explicit and parent-aware item splits with atomic history', sides => {
      for (const field of ['name', 'remark']) {
        const editor = makeEditor(input(), schema, configuration(sides));
        const before = xml(editor);
        const changed = enter(editor, field);
        const [original, next] = editor.document.root.elementChildNodes;
        expect(editor.document.root.elementChildNodes).toHaveLength(2);
        expect(hasAmount(original)).toBe(sides === 'new');
        expect(hasAmount(next)).toBe(sides === 'original');
        const target = next.elementChildNodes.find(child => child.schema.name === field)!;
        expect(editor.textValue(target)).toBe('Beta');
        expect(changed).toHaveBeenLastCalledWith({
          name: 'changedDocument', data: { id: target.uuid, offset: 0 },
        });
        validateDocument(editor.document.getXML(), editor.document.schema);
        const after = xml(editor);
        editor.undo();
        expect(xml(editor)).toBe(before);
        editor.redo();
        expect(xml(editor)).toBe(after);
      }
    });

  it('preserves required fields while cleaning other eligible children', () => {
    const config = configuration('both');
    config.splitItems![0].cleanupEmpty!.children.push({ name: 'name', namespaceURI });
    const editor = makeEditor(input(), schema, config);
    enter(editor, 'name', 0);
    const [original, next] = editor.document.root.elementChildNodes;
    expect(original.elementChildNodes.map(child => child.schema.name)).toEqual(['name', 'remark']);
    expect(next.elementChildNodes.map(child => child.schema.name)).toEqual(['name']);
    validateDocument(editor.document.getXML(), editor.document.schema);
  });

  it('retains required amounts without refusing an otherwise valid split', () => {
    const required = schema.replace('ref="t:amount" minOccurs="0"', 'ref="t:amount"');
    const editor = makeEditor(input(), required, configuration('both'));
    enter(editor);
    expect(editor.document.root.elementChildNodes.map(hasAmount)).toEqual([true, true]);
    expect(editor.canUndo).toBe(true);
    validateDocument(editor.document.getXML(), editor.document.schema);
  });

  it('leaves empty children untouched when cleanup is not opted in', () => {
    const config = configuration('both');
    delete config.splitItems![0].cleanupEmpty;
    const editor = makeEditor(input(), schema, config);
    enter(editor);
    expect(editor.document.root.elementChildNodes.map(hasAmount)).toEqual([true, true]);
  });

  it('can clean an optional group whose children must be removed together', () => {
    const grouped = schema.replace(/<xs:element ref="t:amount" minOccurs="0"\/>\s*<xs:element ref="t:remark" minOccurs="0"\/>/,
      '<xs:sequence minOccurs="0"><xs:element ref="t:amount"/><xs:element ref="t:remark"/></xs:sequence>');
    const config = configuration('both');
    config.splitItems![0].cleanupEmpty!.children.push({ name: 'remark', namespaceURI });
    config.nodes[0].insertTemplate = `<item xmlns="${namespaceURI}"><name/><amount/><remark/></item>`;
    const editor = makeEditor(input().replace('<remark>AlphaBeta</remark>', '<remark/>'), grouped, config);
    enter(editor);
    expect(editor.document.root.elementChildNodes.map(node => node.elementChildNodes.map(child => child.schema.name)))
      .toEqual([['name'], ['name']]);
    validateDocument(editor.document.getXML(), editor.document.schema);
  });

  it.each([
    '<amount> </amount>', '<amount>\n</amount>', '<amount>\u00a0</amount>', '<amount>0</amount>',
    '<amount mark=""/>', '<amount id="kept"/>', '<amount><!--keep--></amount>',
    '<amount><?keep yes?></amount>', '<amount><![CDATA[]]></amount>', '<amount><unit/></amount>',
  ])('preserves non-disposable XML during cleanup: %s', amount => {
    const editor = makeEditor(input(amount), schema, configuration('original'));
    const before = xml(editor);
    enter(editor);
    expect(editor.document.root.elementChildNodes).toHaveLength(2);
    expect(xml(editor)).toContain(amount);
    editor.undo();
    expect(xml(editor)).toBe(before);
  });

  it('cleans namespace declarations alone but not another expanded name', () => {
    const editor = makeEditor(input('<amount xmlns:q="urn:kept"/>'), schema, configuration('original'));
    enter(editor);
    expect(hasAmount(editor.document.root.firstElementChild)).toBe(false);
    const config = configuration('both');
    config.splitItems![0].cleanupEmpty!.children[0].namespaceURI = null;
    const other = makeEditor(input(), schema, config);
    enter(other);
    expect(other.document.root.elementChildNodes.map(hasAmount)).toEqual([true, true]);
  });

  it('preserves nonempty template defaults even on a selected cleanup side', () => {
    const config = configuration('both');
    config.nodes[0].insertTemplate = `<item xmlns="${namespaceURI}"><name/><amount>Seed</amount></item>`;
    const editor = makeEditor(input(), schema, config);
    enter(editor);
    expect(editor.document.root.elementChildNodes.map(hasAmount)).toEqual([false, true]);
    expect(editor.textValue(editor.document.root.elementChildNodes[1].elementChildNodes[1])).toBe('Seed');
  });

  it('moves focus to a retained default if cleanup removes the new split field', () => {
    const editor = makeEditor(input('<amount>AlphaBeta</amount>'), schema, configuration('new'));
    const before = xml(editor);
    const changed = enter(editor, 'amount', 9);
    const [original, next] = editor.document.root.elementChildNodes;
    expect(editor.textValue(original.elementChildNodes[1])).toBe('AlphaBeta');
    expect(next.elementChildNodes.map(child => child.schema.name)).toEqual(['name']);
    expect(changed).toHaveBeenLastCalledWith({
      name: 'changedDocument', data: { id: next.firstElementChild.uuid, offset: 0 },
    });
    editor.undo();
    expect(xml(editor)).toBe(before);
  });
});

describe('Enter in paragraph-containing listItem roles', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType><xs:choice maxOccurs="unbounded">
      <xs:element ref="list"/><xs:element ref="p"/>
    </xs:choice></xs:complexType></xs:element>
    <xs:element name="list"><xs:complexType><xs:sequence>
      <xs:element ref="item" maxOccurs="unbounded"/>
    </xs:sequence><xs:attribute name="id" type="xs:ID"/><xs:attribute name="kind" type="xs:string"/></xs:complexType></xs:element>
    <xs:element name="item"><xs:complexType><xs:sequence>
      <xs:element ref="p" minOccurs="1" maxOccurs="unbounded"/>
    </xs:sequence><xs:attribute name="id" type="xs:ID"/></xs:complexType></xs:element>
    <xs:element name="p"><xs:complexType mixed="true"><xs:sequence>
      <xs:element name="em" type="xs:string" minOccurs="0" maxOccurs="unbounded"/>
    </xs:sequence><xs:attribute name="id" type="xs:ID"/></xs:complexType></xs:element>
  </xs:schema>`;
  const roles = { nodes: [
    { node: 'item', name: 'Item', roles: ['listItem'], insertTemplate: '<item><p/></item>' },
    { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
  ] };
  const enter = (editor: JigsawEditor, node: ComplexNode, html = '', offset = 0) => {
    const change = jest.fn();
    editor.on('changedDocument', change);
    const element = select(node, html, offset, offset);
    element.addEventListener('keydown', event => editor.handleDomEvent(event));
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    element.remove();
    const id = change.mock.calls.at(-1)?.[0].data.id;
    return id ? editor.document.root.getComplexNode(id) : null;
  };

  it('recognizes multiple paragraph elements while resolving a unique schema-valid exit target', () => {
    const schema = xsd.replace('<xs:element ref="p" minOccurs="1" maxOccurs="unbounded"/>',
      '<xs:choice maxOccurs="unbounded"><xs:element ref="p"/><xs:element ref="para"/></xs:choice>')
      .replace('</xs:schema>', '<xs:element name="para" type="xs:string"/></xs:schema>');
    const mappings = { nodes: [
      { node: 'item', name: 'Item', roles: ['listItem'], insertTemplate: '<item><para/></item>' },
      { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
      { node: 'para', name: 'Other paragraph', roles: ['paragraph'] },
    ] };
    const editor = makeEditor('<doc><list><item><p>First</p><p/></item></list></doc>', schema, mappings);
    const next = enter(editor, editor.document.root.firstElementChild.firstElementChild.elementChildNodes[1])!;
    expect(next.schema.name).toBe('para');
    expect(xml(editor)).toContain('<item><para/></item>');
    enter(editor, next);
    expect(xml(editor)).toBe('<doc><list><item><p>First</p></item></list><p/></doc>');
    editor.undo();
    expect(xml(editor)).toContain('<item><para/></item>');
  });

  it('uses a contextual default independently of the paragraph command target for required item content', () => {
    const schema = xsd.replace('<xs:element ref="p" minOccurs="1" maxOccurs="unbounded"/>',
      '<xs:choice maxOccurs="unbounded"><xs:element ref="p"/><xs:element ref="para"/></xs:choice>')
      .replace('</xs:schema>', '<xs:element name="para" type="xs:string"/></xs:schema>');
    const nodes = [
      { node: 'item', name: 'Item', roles: ['listItem'] },
      { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
      { node: 'para', name: 'Other paragraph', roles: ['paragraph'] },
    ];
    const source = '<doc><list><item><p>First</p></item></list></doc>';
    const ambiguous = makeEditor(source, schema, { nodes });
    expect(ambiguous.getInsertableNames(ambiguous.document.root.firstElementChild)).not.toContain('item');
    const editor = makeEditor(source, schema, { nodes,
      roleTargets: [{ role: 'paragraph', target: { name: 'p' } }],
      defaultChildren: [{ parent: { name: 'item' }, child: { name: 'para' } }],
    });
    expect(editor.insertChild(editor.document.root.firstElementChild, 'item')).toBe(true);
    expect(xml(editor)).toBe('<doc><list><item><p>First</p></item><item><para/></item></list></doc>');
    validateDocument(editor.document.getXML(), editor.document.schema);
    editor.undo();
    expect(xml(editor)).toBe(source);
  });

  it('toggles an existing semantic inline variant rather than substituting the command target', () => {
    const schema = xsd.replace('<xs:element name="em" type="xs:string" minOccurs="0" maxOccurs="unbounded"/>',
      '<xs:choice minOccurs="0" maxOccurs="unbounded"><xs:element name="em" type="xs:string"/><xs:element name="strong" type="xs:string"/></xs:choice>');
    const editor = makeEditor('<doc><p><em>word</em></p></doc>', schema, { nodes: [
      { node: 'p', name: 'P', roles: ['paragraph'] },
      { node: 'em', name: 'Emphasis', roles: ['bold'] },
      { node: 'strong', name: 'Strong', roles: ['bold'] },
    ], roleTargets: [{ role: 'bold', target: { name: 'strong' } }] });
    select(editor.document.root.firstElementChild.firstElementChild, 'word', 0, 4);
    expect(editor.isInlineActive('bold')).toBe(true);
    expect(editor.applyInline('bold')).toBe(true);
    expect(xml(editor)).toBe('<doc><p>word</p></doc>');
    editor.undo();
    expect(xml(editor)).toBe('<doc><p><em>word</em></p></doc>');
  });

  it.each([null, 'urn:lists'])('creates a paragraph, then an item, then exits using exact namespace roles: %s', namespaceURI => {
    const namespace = namespaceURI ? ` xmlns="${namespaceURI}"` : '';
    const schema = namespaceURI ? xsd.replace('<xs:schema ',
      `<xs:schema xmlns="${namespaceURI}" targetNamespace="${namespaceURI}" elementFormDefault="qualified" `) : xsd;
    const mappings = { nodes: roles.nodes.map(node => ({ ...node, namespaceURI,
      ...(node.node === 'item' ? { insertTemplate: `<item${namespace}><p/></item>` } : {}),
    })) };
    const snapshots = [
      `<doc${namespace}><list kind="bullet"><item><p>First</p></item></list></doc>`,
      `<doc${namespace}><list kind="bullet"><item><p>First</p><p/></item></list></doc>`,
      `<doc${namespace}><list kind="bullet"><item><p>First</p></item><item><p/></item></list></doc>`,
      `<doc${namespace}><list kind="bullet"><item><p>First</p></item></list><p/></doc>`,
    ];
    const editor = makeEditor(snapshots[0], schema, mappings);
    let focus = editor.document.root.firstElementChild.firstElementChild.firstElementChild;
    for (let step = 1; step <= 3; step++) {
      focus = enter(editor, focus, step === 1 ? 'First' : '', step === 1 ? 5 : 0)!;
      expect(xml(editor)).toBe(snapshots[step]);
      expect(focus).toMatchObject({ name: 'p', namespaceURI });
      validateDocument(editor.document.getXML(), editor.document.schema);
    }
    for (let step = 2; step >= 0; step--) {
      editor.undo();
      expect(xml(editor)).toBe(snapshots[step]);
    }
    for (let step = 1; step <= 3; step++) {
      editor.redo();
      expect(xml(editor)).toBe(snapshots[step]);
    }
  });

  it('splits a list around a newly emptied middle item without losing following items or list style', () => {
    const source = '<doc><list kind="order"><item><p>First</p></item><item><p>Last</p></item></list></doc>';
    const editor = makeEditor(source, xsd, roles);
    const paragraph = editor.document.root.firstElementChild.firstElementChild.firstElementChild;
    const empty = enter(editor, paragraph, 'First', 5)!;
    const next = enter(editor, empty)!;
    const outside = enter(editor, next)!;
    expect(outside.parentNode).toBe(editor.document.root);
    expect(xml(editor)).toBe('<doc><list kind="order"><item><p>First</p></item></list><p/><list kind="order"><item><p>Last</p></item></list></doc>');
    validateDocument(editor.document.getXML(), editor.document.schema);
    editor.undo();
    expect(xml(editor)).toContain('<item><p>First</p></item><item><p/></item><item><p>Last</p></item>');
    editor.redo();
    expect(xml(editor)).toContain('</list><p/><list kind="order">');
  });

  it.each([
    ['<list><item><p/></item></list>', '<p/>'],
    ['<list kind="order"><item><p/></item><item><p>Last</p></item></list>',
      '<p/><list kind="order"><item><p>Last</p></item></list>'],
    ['<list>\n<item>\n<p/>\n</item>\n</list>', '\n\n\n\n<p/>'],
  ])('exits an initially empty paragraph item and preserves whitespace: %s', (body, expected) => {
    const editor = makeEditor(`<doc>${body}</doc>`, xsd, roles);
    enter(editor, editor.document.root.firstElementChild.firstElementChild.firstElementChild);
    expect(xml(editor)).toBe(`<doc>${expected}</doc>`);
    editor.undo();
    expect(xml(editor)).toBe(`<doc>${body}</doc>`);
  });

  it('preserves preceding XML metadata, attributed items and live child identity when advancing', () => {
    const source = '<doc><list><item id="keep"><p><![CDATA[First]]><!--note--><?keep value?></p>\n<p/>\n</item></list></doc>';
    const editor = makeEditor(source, xsd, roles);
    const item = editor.document.root.firstElementChild.firstElementChild;
    const first = item.firstElementChild;
    const next = enter(editor, item.elementChildNodes[1])!;
    expect(next.parentNode).not.toBe(item);
    expect(item.firstElementChild).toBe(first);
    expect(xml(editor)).toBe('<doc><list><item id="keep"><p><![CDATA[First]]><!--note--><?keep value?></p>\n\n</item><item><p/></item></list></doc>');
    editor.undo();
    expect(xml(editor)).toBe(source);
  });

  it('uses the item insertion template without overwriting its default content', () => {
    const mappings = { nodes: roles.nodes.map(node => node.node === 'item' ?
      { ...node, insertTemplate: '<item><p>Seed</p></item>' } : node) };
    const source = '<doc><list><item><p>First</p><p/></item></list></doc>';
    const editor = makeEditor(source, xsd, mappings);
    const focus = enter(editor, editor.document.root.firstElementChild.firstElementChild.elementChildNodes[1])!;
    expect(focus.childNodes[0]).toMatchObject({ value: 'Seed' });
    expect(xml(editor)).toBe('<doc><list><item><p>First</p></item><item><p>Seed</p></item></list></doc>');
    editor.undo();
    expect(xml(editor)).toBe(source);
  });

  it('uses the paragraph insertion template on exit', () => {
    const mappings = { nodes: roles.nodes.map(node => node.node === 'p' ?
      { ...node, insertTemplate: '<p>After</p>' } : node) };
    const editor = makeEditor('<doc><list><item><p/></item></list></doc>', xsd, mappings);
    enter(editor, editor.document.root.firstElementChild.firstElementChild.firstElementChild);
    expect(xml(editor)).toBe('<doc><p>After</p></doc>');
  });

  it('creates required paragraphs using the same schema defaults as ordinary insertion', () => {
    const schema = xsd.replace('ref="p" minOccurs="1"', 'ref="p" minOccurs="2"');
    const mappings = { nodes: roles.nodes.map(({ insertTemplate: _template, ...node }) => node) };
    const source = '<doc><list><item><p>First</p><p>Second</p><p/></item></list></doc>';
    const editor = makeEditor(source, schema, mappings);
    const focus = enter(editor, editor.document.root.firstElementChild.firstElementChild.elementChildNodes[2])!;
    expect(xml(editor)).toBe('<doc><list><item><p>First</p><p>Second</p></item><item><p/><p/></item></list></doc>');
    expect(focus).toBe(editor.document.root.firstElementChild.elementChildNodes[1].firstElementChild);
    validateDocument(editor.document.getXML(), editor.document.schema);
  });

  it('uses item template required attributes without copying the original ID', () => {
    const schema = xsd.replace('<xs:attribute name="id" type="xs:ID"/></xs:complexType></xs:element>',
      '<xs:attribute name="id" type="xs:ID" use="required"/></xs:complexType></xs:element>');
    const mappings = { nodes: roles.nodes.map(node => node.node === 'item' ?
      { ...node, insertTemplate: '<item id="new"><p/></item>' } : node) };
    const editor = makeEditor('<doc><list><item id="original"><p>First</p><p/></item></list></doc>', schema, mappings);
    enter(editor, editor.document.root.firstElementChild.firstElementChild.elementChildNodes[1]);
    expect(xml(editor)).toBe('<doc><list><item id="original"><p>First</p></item><item id="new"><p/></item></list></doc>');
    validateDocument(editor.document.getXML(), editor.document.schema);
  });

  it.each([
    ['<xs:element name="label" type="xs:string" minOccurs="0"/><xs:element ref="item" maxOccurs="unbounded"/>',
      '<label>Keep</label><item><p/></item><item><p>Last</p></item>',
      '<p/><list><label>Keep</label><item><p>Last</p></item></list>'],
    ['<xs:element ref="item" maxOccurs="unbounded"/><xs:element name="note" type="xs:string" minOccurs="0"/>',
      '<item><p>First</p></item><item><p/></item><note>Keep</note>',
      '<list><item><p>First</p></item><note>Keep</note></list><p/>'],
  ])('does not mistake list metadata for preceding or following items', (content, body, expected) => {
    const schema = xsd.replace('<xs:element ref="item" maxOccurs="unbounded"/>', content);
    const editor = makeEditor(`<doc><list>${body}</list></doc>`, schema, roles);
    const item = editor.document.root.firstElementChild.elementChildNodes.find(child =>
      child.name === 'item' && !child.firstElementChild.childNodes.length)!;
    enter(editor, item.firstElementChild);
    expect(xml(editor)).toBe(`<doc>${expected}</doc>`);
    validateDocument(editor.document.getXML(), editor.document.schema);
  });

  it.each([
    '<list><item><p>First</p><p id="draft"/></item></list>',
    '<list><item><p>First</p><p><![CDATA[]]></p></item></list>',
    '<list><item><p>First</p><p><em/></p></item></list>',
    '<list><item><p>First</p><p><!--keep--></p></item></list>',
    '<list><item><p>First</p><p><?keep value?></p></item></list>',
    '<list><item id="keep"><p/></item></list>',
    '<list id="keep"><item><p/></item></list>',
    '<list><!--keep--><item><p/></item></list>',
    '<list id="unique"><item><p>First</p></item><item><p/></item><item><p>Last</p></item></list>',
  ])('refuses transitions that would discard metadata, markup or duplicate an ID: %s', body => {
    const source = `<doc>${body}</doc>`;
    const editor = makeEditor(source, xsd, roles);
    const list = editor.document.root.firstElementChild;
    const item = list.elementChildNodes.find(child => child.elementChildNodes.at(-1)?.childNodes.every(
      node => !(node instanceof ComplexText) || node.value === ''))!;
    const error = jest.fn();
    editor.on('editError', error);
    enter(editor, item.elementChildNodes.at(-1)!);
    expect(xml(editor)).toBe(source);
    expect(editor.canUndo).toBe(false);
    expect(error).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.stringContaining('cannot advance or exit') }));
  });

  it.each([
    xsd.replace('ref="p" minOccurs="1"', 'ref="p" minOccurs="2"'),
    xsd.replace('ref="item" maxOccurs="unbounded"', 'ref="item" maxOccurs="1"'),
  ])('refuses a new item when required content or the container would become invalid', schema => {
    const source = '<doc><list><item><p>First</p><p/></item></list></doc>';
    const editor = makeEditor(source, schema, roles);
    enter(editor, editor.document.root.firstElementChild.firstElementChild.elementChildNodes[1]);
    expect(xml(editor)).toBe(source);
    expect(editor.canUndo).toBe(false);
  });

  it('splits an item when its paragraph cannot have a following paragraph, without splitItems config', () => {
    const schema = xsd.replace('ref="p" minOccurs="1" maxOccurs="unbounded"', 'ref="p" minOccurs="1" maxOccurs="1"');
    const source = '<doc><list><item><p>First</p></item></list></doc>';
    const editor = makeEditor(source, schema, roles);
    enter(editor, editor.document.root.firstElementChild.firstElementChild.firstElementChild, 'First', 2);
    expect(xml(editor)).toBe('<doc><list><item><p>Fi</p></item><item><p>rst</p></item></list></doc>');
    editor.undo();
    expect(xml(editor)).toBe(source);
  });

  it('splits a string paragraph before creating another item', () => {
    const schema = xsd.replace(/<xs:element name="p"><xs:complexType mixed="true">[\s\S]*?<\/xs:complexType><\/xs:element>/,
      '<xs:element name="p" type="xs:string"/>');
    const editor = makeEditor('<doc><list><item><p>First</p></item></list></doc>', schema, roles);
    enter(editor, editor.document.root.firstElementChild.firstElementChild.firstElementChild, 'First', 2);
    expect(xml(editor)).toBe('<doc><list><item><p>Fi</p><p>rst</p></item></list></doc>');
  });

  it.each([0, 2])('checks supplied split text against nonempty string facets at offset %s', offset => {
    const schema = xsd.replace(/<xs:element name="p"><xs:complexType mixed="true">[\s\S]*?<\/xs:complexType><\/xs:element>/,
      '<xs:element name="p"><xs:simpleType><xs:restriction base="xs:string"><xs:minLength value="1"/></xs:restriction></xs:simpleType></xs:element>');
    const source = '<doc><list><item><p>First</p></item></list></doc>';
    const editor = makeEditor(source, schema, roles);
    enter(editor, editor.document.root.firstElementChild.firstElementChild.firstElementChild, 'First', offset);
    if (offset === 0) {
      expect(xml(editor)).toBe(source);
      expect(editor.canUndo).toBe(false);
    } else {
      expect(xml(editor)).toBe('<doc><list><item><p>Fi</p><p>rst</p></item></list></doc>');
      editor.undo();
      expect(xml(editor)).toBe(source);
    }
  });

  it('supports direct string list items without requiring a list-style role', () => {
    const schema = xsd.replace(/<xs:element name="item"><xs:complexType>[\s\S]*?<\/xs:complexType><\/xs:element>/,
      '<xs:element name="item" type="xs:string"/>');
    const mappings = { nodes: roles.nodes.map(({ insertTemplate: _template, ...node }) => node) };
    const editor = makeEditor('<doc><list><item>First</item></list></doc>', schema, mappings);
    enter(editor, editor.document.root.firstElementChild.firstElementChild, 'First', 2);
    expect(xml(editor)).toBe('<doc><list><item>Fi</item><item>rst</item></list></doc>');
    const empty = makeEditor('<doc><list><item/></list></doc>', schema, mappings);
    enter(empty, empty.document.root.firstElementChild.firstElementChild);
    expect(xml(empty)).toBe('<doc><p/></doc>');
  });

  it('refuses list exit when the enclosing schema does not allow a paragraph', () => {
    const schema = xsd.replace('<xs:element ref="list"/><xs:element ref="p"/>', '<xs:element ref="list"/>');
    const source = '<doc><list><item><p/></item></list></doc>';
    const editor = makeEditor(source, schema, roles);
    enter(editor, editor.document.root.firstElementChild.firstElementChild.firstElementChild);
    expect(xml(editor)).toBe(source);
    expect(editor.canUndo).toBe(false);
  });
});

it.each(['ul', 'ol'] as const)('exits a terminal empty %s item to a paragraph with undo and redo', listName => {
  for (const leading of ['', '<li>First</li>']) {
    const source = `<article><title>Example</title><section><heading>A</heading><${listName}>${leading}<li/></${listName}></section></article>`;
    const editor = makeEditor(source, articleSchema, articleConfig);
    const list = editor.document.root.elementChildNodes[1].elementChildNodes[1];
    const item = list.elementChildNodes.at(-1)!;
    const element = document.createElement('li');
    element.setAttribute('data-editor-node-id', item.uuid);
    element.setAttribute('contenteditable', 'true');
    document.body.append(element);
    const range = document.createRange();
    range.setStart(element, 0); range.collapse(true);
    document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
    const focus = jest.fn();
    editor.on('changedFocus', focus);
    element.addEventListener('keydown', event => editor.handleDomEvent(event));
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const expected = leading ? `<${listName}>${leading}</${listName}><paragraph/>` : '<paragraph/>';
    expect(xml(editor)).toContain(expected);
    expect(focus).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ name: 'paragraph' }) }));
    validateDocument(editor.document.getXML(), editor.document.schema);
    editor.undo();
    expect(xml(editor)).toBe(source);
    editor.redo();
    expect(xml(editor)).toContain(expected);
    element.remove();
  }
});

it.each(['ul', 'ol'] as const)('splits a non-empty or non-terminal empty %s item normally', listName => {
  for (const [items, text, offset, expected] of [
    ['<li>Hello</li>', 'Hello', 2, '<li>He</li><li>llo</li>'],
    ['<li/><li>Next</li>', '', 0, '<li/><li/><li>Next</li>'],
  ] as const) {
    const editor = makeEditor(`<article><title>Example</title><section><heading>A</heading><${listName}>${items}</${listName}></section></article>`,
      articleSchema, articleConfig);
    const item = editor.document.root.elementChildNodes[1].elementChildNodes[1].firstElementChild;
    const element = document.createElement('li');
    element.setAttribute('data-editor-node-id', item.uuid);
    element.setAttribute('contenteditable', 'true');
    element.textContent = text;
    document.body.append(element);
    const range = document.createRange();
    range.setStart(element.firstChild ?? element, offset); range.collapse(true);
    document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
    element.addEventListener('keydown', event => editor.handleDomEvent(event));
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(xml(editor)).toContain(`<${listName}>${expected}</${listName}>`);
    element.remove();
  }
});

it('retains the existing list split behavior when no paragraph role is configured', () => {
  const source = '<article><title>Example</title><section><heading>A</heading><ul><li/></ul></section></article>';
  const withoutParagraph = { nodes: articleConfig.nodes.filter((node: { roles?: string[] }) => !node.roles?.includes('paragraph')) };
  const editor = makeEditor(source, articleSchema, withoutParagraph);
  const item = editor.document.root.elementChildNodes[1].elementChildNodes[1].firstElementChild;
  const element = document.createElement('li');
  element.setAttribute('data-editor-node-id', item.uuid);
  document.body.append(element);
  const range = document.createRange();
  range.setStart(element, 0); range.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  element.addEventListener('keydown', event => editor.handleDomEvent(event));
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(xml(editor)).toContain('<ul><li/><li/></ul>');
});

it('preserves list whitespace when the only item exits', () => {
  const source = '<article><title>Example</title><section><heading>A</heading><ul>\n  <li/>\n</ul></section></article>';
  const editor = makeEditor(source, articleSchema, articleConfig);
  const item = editor.document.root.elementChildNodes[1].elementChildNodes[1].firstElementChild;
  const element = document.createElement('li');
  element.setAttribute('data-editor-node-id', item.uuid);
  document.body.append(element);
  const range = document.createRange();
  range.setStart(element, 0); range.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  element.addEventListener('keydown', event => editor.handleDomEvent(event));
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(xml(editor)).toContain('<heading>A</heading>\n  \n<paragraph/>');
  editor.undo();
  expect(xml(editor)).toBe(source);
});

it('exits a recipe list item using the configured paragraph role', () => {
  const source = recipe('<list><item>First</item><item/></list>');
  const editor = makeEditor(source);
  const item = editor.document.root.elementChildNodes[1].firstElementChild.elementChildNodes[1];
  const element = document.createElement('li');
  element.setAttribute('data-editor-node-id', item.uuid);
  document.body.append(element);
  const range = document.createRange();
  range.setStart(element, 0); range.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  element.addEventListener('keydown', event => editor.handleDomEvent(event));
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(xml(editor)).toContain('<list><item>First</item></list><paragraph/>');
  editor.undo();
  expect(xml(editor)).toBe(source);
});

it.each([
  '<ul><li xml:lang="en"/></ul>',
  '<ul xml:lang="en"><li/></ul>',
  '<ul><!--keep--><li/></ul>',
])('refuses to exit a list when it would discard XML metadata: %s', content => {
  const source = `<article><title>Example</title><section><heading>A</heading>${content}</section></article>`;
  const editor = makeEditor(source, articleSchema, articleConfig);
  const item = editor.document.root.elementChildNodes[1].elementChildNodes[1].firstElementChild;
  const element = document.createElement('li');
  element.setAttribute('data-editor-node-id', item.uuid);
  document.body.append(element);
  const range = document.createRange();
  range.setStart(element, 0); range.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  const error = jest.fn();
  editor.on('editError', error);
  element.addEventListener('keydown', event => editor.handleDomEvent(event));
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(error).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.stringContaining('cannot be converted') }));
  expect(xml(editor)).toBe(source);
  expect(editor.canUndo).toBe(false);
});

it('refuses to exit a list when the parent schema requires the list', () => {
  const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="ul"/></xs:sequence></xs:complexType></xs:element>
    <xs:element name="ul"><xs:complexType><xs:sequence><xs:element name="li" type="xs:string" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>
    <xs:element name="paragraph" type="xs:string"/>
  </xs:schema>`;
  const source = '<doc><ul><li/></ul></doc>';
  const editor = makeEditor(source, xsd, articleConfig);
  const item = editor.document.root.firstElementChild.firstElementChild;
  const element = document.createElement('li');
  element.setAttribute('data-editor-node-id', item.uuid);
  document.body.append(element);
  const range = document.createRange();
  range.setStart(element, 0); range.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  element.addEventListener('keydown', event => editor.handleDomEvent(event));
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(xml(editor)).toBe(source);
  expect(editor.canUndo).toBe(false);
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

describe('inserting over a fully selected block', () => {
  const blockSchema = (max = '1') => `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="doc"><xs:complexType><xs:choice maxOccurs="${max}">
      <xs:element ref="p"/><xs:element ref="h"/><xs:element ref="plain"/><xs:element ref="ul"/>
    </xs:choice></xs:complexType></xs:element>
    <xs:complexType name="text" mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded"><xs:element ref="b"/></xs:choice>
      <xs:attribute name="id" type="xs:string"/></xs:complexType>
    <xs:element name="p" type="text"/><xs:element name="h" type="text"/>
    <xs:element name="plain" type="xs:string"/><xs:element name="b" type="xs:string"/>
    <xs:element name="ul"><xs:complexType><xs:sequence><xs:element ref="li" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>
    <xs:element name="li" type="text"/>
  </xs:schema>`;
  const mappings = { nodes: [
    { node: 'p', name: 'Paragraph', roles: ['paragraph'] }, { node: 'h', name: 'Heading', roles: ['heading1'] },
    { node: 'ul', name: 'List', roles: ['bulletList'] }, { node: 'li', name: 'Item', roles: ['listItem'] },
  ] };

  it('updates replacement options when the selection changes without a structural edit', () => {
    const editor = makeEditor('<doc><p>Hello</p></doc>', blockSchema(), mappings);
    const paragraph = editor.document.root.firstElementChild;
    const element = select(paragraph, 'Hello', 0, 0);
    expect(editor.getInsertableNames(editor.document.root)).not.toContain('h');
    const range = document.createRange();
    range.selectNodeContents(element);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    expect(editor.getInsertableNames(editor.document.root)).toContain('h');
    range.collapse(true);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    expect(editor.getInsertableNames(editor.document.root)).not.toContain('h');
  });

  it('rechecks value-dependent replacements after text changes', () => {
    const restricted = { nodes: [
      ...mappings.nodes.filter(entry => entry.node !== 'h'),
      { node: 'h', name: 'Heading', roles: ['heading1'], values: [{ name: 'Hello', value: 'Hello' }] },
    ] };
    const editor = makeEditor('<doc><p>Hello</p></doc>', blockSchema(), restricted);
    const paragraph = editor.document.root.firstElementChild;
    const element = select(paragraph, 'Hello', 0, 5);
    expect(editor.getInsertableNames(editor.document.root)).toContain('h');
    expect(editor.replaceAllText('Hello', 'World')).toBe(1);
    element.textContent = 'World';
    const range = document.createRange();
    range.selectNodeContents(element);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    expect(editor.getInsertableNames(editor.document.root)).not.toContain('h');
    expect(editor.replaceAllText('World', 'Hello')).toBe(1);
    element.textContent = 'Hello';
    range.selectNodeContents(element);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    expect(editor.getInsertableNames(editor.document.root)).toContain('h');
  });

  it.each([['h', '<h>A<b>bold</b>C</h>'], ['ul', '<ul><li>A<b>bold</b>C</li></ul>']])(
    'replaces a selected block with %s even when insertion exceeds the schema maximum', (name, expected) => {
      const original = '<doc><p>A<b>bold</b>C</p></doc>';
      const editor = makeEditor(original, blockSchema(), mappings);
      const paragraph = editor.document.root.firstElementChild;
      const element = select(paragraph, 'A<b>bold</b>C', 0, 1);
      const range = document.createRange();
      range.selectNodeContents(element);
      document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
      expect(editor.getInsertableNames(editor.document.root)).toContain(name);
      expect(editor.insertChild(editor.document.root, name)).toBe(true);
      expect(xml(editor)).toBe(`<doc>${expected}</doc>`);
      editor.undo();
      expect(xml(editor)).toBe(original);
      editor.redo();
      expect(xml(editor)).toBe(`<doc>${expected}</doc>`);
    });

  it('preserves CDATA and comments when replacing the whole block', () => {
    const original = '<doc><p><![CDATA[hello]]><!--note--></p></doc>';
    const editor = makeEditor(original, blockSchema(), mappings);
    select(editor.document.root.firstElementChild, 'hello', 0, 5);
    expect(editor.insertChild(editor.document.root, 'h')).toBe(true);
    expect(xml(editor)).toBe('<doc><h><![CDATA[hello]]><!--note--></h></doc>');
    editor.undo();
    expect(xml(editor)).toBe(original);
  });

  it.each([
    ['<doc><p id="keep">Hello</p></doc>', 'Hello', 'h'],
    ['<doc><p>A<b>bold</b>C</p></doc>', 'A<b>bold</b>C', 'plain'],
    ['<doc><p>Hello</p></doc>', 'Changed', 'h'],
  ])('refuses unsafe replacement without deleting content', (original, html, name) => {
    const editor = makeEditor(original, blockSchema('unbounded'), mappings);
    const element = select(editor.document.root.firstElementChild, html, 0, 1);
    const range = document.createRange();
    range.selectNodeContents(element);
    document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
    const errors = jest.fn();
    editor.on('editError', errors);
    expect(editor.insertChild(editor.document.root, name)).toBe(false);
    expect(errors).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.stringContaining('cannot be replaced') }));
    expect(xml(editor)).toBe(original);
  });

  it('retains ordinary insertion for a partially selected block', () => {
    const editor = makeEditor('<doc><p>Hello</p></doc>', blockSchema('unbounded'), mappings);
    select(editor.document.root.firstElementChild, 'Hello', 0, 2);
    expect(editor.insertChild(editor.document.root, 'h')).toBe(true);
    expect(xml(editor)).toBe('<doc><p>Hello</p><h/></doc>');
  });

  it('refuses to silently discard a destination insertion template', () => {
    const configured = { nodes: [...mappings.nodes, { node: 'h', name: 'Template', insertTemplate: '<h>Default</h>' }] };
    const original = '<doc><p>Hello</p></doc>';
    const editor = makeEditor(original, blockSchema('unbounded'), configured);
    select(editor.document.root.firstElementChild, 'Hello', 0, 5);
    expect(editor.insertChild(editor.document.root, 'h')).toBe(false);
    expect(xml(editor)).toBe(original);
  });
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
