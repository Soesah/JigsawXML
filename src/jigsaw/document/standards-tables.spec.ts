import { readFileSync } from 'node:fs';
import { ComplexDocument } from './complex-document';
import { ComplexNode } from './elements/complex-node';
import { JigsawEditor } from '../jigsaw-editor';
import { EditorConfiguration, EditorRole, NodeConfiguration } from '../node-config/node-configuration';
import { parseXMLDocument } from '../util/dom.util';
import { ResolvedSchemas, resolveSchemaResources } from '../schema/schema-resources';
import { validateDocument } from '../schema/schema-validation';

type Demo = 'docbook' | 'jats';
const schemas = new Map<Demo, ResolvedSchemas>();
const source = (demo: Demo) => readFileSync(`demo/${demo}/${demo === 'docbook' ? 'guide' : 'article'}.xml`, 'utf8');
const xml = (document: ComplexDocument) => new XMLSerializer().serializeToString(document.getXML());
const descendants = (node: ComplexNode, name: string): ComplexNode[] =>
  [node, ...node.elementChildNodes.flatMap(child => descendants(child, name))].filter(child => child.schema.name === name);

beforeAll(async () => {
  const fetcher = globalThis.fetch;
  globalThis.fetch = jest.fn(async url => ({
    ok: true, status: 200, text: async () => readFileSync(new URL(String(url)).pathname.slice(1), 'utf8'),
  }) as Response);
  try {
    for (const demo of ['docbook', 'jats'] as const) {
      const path = `demo/${demo}/${demo === 'docbook' ? 'oasis-docbook-5.0/docbook.xsd' : 'jats-editor-profile.xsd'}`;
      const result = await resolveSchemaResources(readFileSync(path, 'utf8'), `https://app.example/${path}`,
        'https://app.example', new Headers(), new AbortController().signal, {});
      schemas.set(demo, result!);
    }
  } finally { globalThis.fetch = fetcher; }
});

function setup(demo: Demo, input = source(demo)) {
  const resolved = schemas.get(demo)!;
  const document = new ComplexDocument(parseXMLDocument(input), resolved.documents[0], resolved);
  const config: EditorConfiguration = JSON.parse(readFileSync(`demo/${demo}/config.json`, 'utf8'));
  const roles: Record<string, EditorRole[]> = demo === 'docbook' ? {
    table: ['table'], tgroup: ['tableGrid'], thead: ['tableHeader'], tbody: ['tableBody'],
    row: ['tableRow'], entry: ['tableHeaderCell', 'tableCell'],
  } : {
    'table-wrap': ['table'], table: ['tableGrid'], thead: ['tableHeader'], tbody: ['tableBody'],
    tr: ['tableRow'], th: ['tableHeaderCell'], td: ['tableCell'],
  };
  for (const entry of config.nodes) {
    if (roles[entry.node]) entry.roles = roles[entry.node];
    if (demo === 'docbook' && entry.node === 'table') {
      entry.tableModel = 'cals';
      entry.insertTemplate = '<table xmlns="http://docbook.org/ns/docbook"><title>Table</title>' +
        '<tgroup cols="1"><tbody><row><entry/></row></tbody></tgroup></table>';
    }
    if (demo === 'jats' && entry.node === 'table') {
      entry.insertTemplate = '<table><tbody><tr><td/></tr></tbody></table>';
    }
  }
  const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
  Object.assign(editor, { document, subscribers: [], nodeConfig: new NodeConfiguration(config) });
  validateDocument(document.getXML(), document.schema);
  return { editor, document, config };
}

it.each<Demo>(['docbook', 'jats'])('creates and edits real %s tables with atomic save/history', demo => {
  const { editor, document } = setup(demo);
  const original = xml(document);
  const paragraph = descendants(document.root, demo === 'docbook' ? 'para' : 'p')
    .find(node => node.parentNode?.schema.name === (demo === 'docbook' ? 'section' : 'sec'))!;
  const gridName = demo === 'docbook' ? 'tgroup' : 'table';
  const previous = new Set(descendants(document.root, gridName).map(node => node.uuid));
  expect(editor.editTable('insert', paragraph, 3, 2)).toBeNull();
  const group = descendants(document.root, gridName).find(node => !previous.has(node.uuid))!;
  const body = group.elementChildNodes.find(node => node.schema.name === 'tbody')!;
  const cell = body.firstElementChild.firstElementChild;
  expect(editor.editTable('addRowAfter', cell)).toBeNull();
  expect(editor.editTable('addColumnAfter', cell)).toBeNull();
  expect(editor.editTable('mergeRight', cell)).toBeNull();
  expect(editor.editTable('splitCell', cell)).toBeNull();
  expect(editor.editTable('deleteColumn', body.firstElementChild.elementChildNodes.at(-1)!)).toBeNull();
  expect(editor.editTable('deleteRow', body.elementChildNodes.at(-1)!.firstElementChild)).toBeNull();
  expect(body.elementChildNodes).toHaveLength(2);
  expect(body.firstElementChild.elementChildNodes).toHaveLength(2);
  if (demo === 'docbook') expect(group.attributes.find(attribute => attribute.name === 'cols')?.value).toBe('2');
  validateDocument(document.getXML(), document.schema);
  const changed = xml(document);
  for (let index = 0; index < 7; index++) editor.undo();
  expect(xml(document)).toBe(original);
  for (let index = 0; index < 7; index++) editor.redo();
  expect(xml(document)).toBe(changed);
  validateDocument(document.getXML(), document.schema);
});

it('updates CALS named spans, column counts and specifications without dropping widths or wrapper metadata', () => {
  const input = source('docbook').replace('<tgroup cols="3">', '<tgroup cols="3" align="left">' +
    '<colspec colnum="1" colname="left" colwidth="2*"/><colspec colname="middle"/><colspec colname="right"/>');
  const { editor, document } = setup('docbook', input);
  const group = descendants(document.root, 'tgroup')[0];
  const cell = descendants(group, 'tbody')[0].firstElementChild.firstElementChild;
  const header = descendants(group, 'thead')[0].firstElementChild.elementChildNodes[1];
  const original = xml(document);
  expect(editor.editTable('mergeRight', cell)).toBeNull();
  expect(xml(document)).toContain('namest="left" nameend="middle"');
  expect(editor.editTable('addColumnBefore', header)).toBeNull();
  expect(group.attributes.find(attribute => attribute.name === 'cols')?.value).toBe('4');
  expect(editor.editTable('splitColumns', cell)).toBeNull();
  expect(xml(document)).toContain('colwidth="2*"');
  expect(xml(document)).toContain('xml:id="operational-settings"');
  validateDocument(document.getXML(), document.schema);
  editor.undo(); editor.undo(); editor.undo();
  expect(xml(document)).toBe(original);
});

it('moves a surviving CALS row span with its metadata and restores the original XML', () => {
  const input = source('docbook').replace(/<tgroup cols="3">[\s\S]*?<\/tgroup>/,
    '<tgroup cols="2"><tbody><row><entry morerows="1">Keep<!--note--></entry><entry>One</entry></row>' +
    '<row><entry>Two</entry></row><row><entry>Last</entry><entry>End</entry></row></tbody></tgroup>');
  const { editor, document } = setup('docbook', input);
  const body = descendants(document.root, 'tgroup')[0].firstElementChild;
  const cell = body.firstElementChild.firstElementChild;
  const original = xml(document);
  expect(editor.editTable('deleteRow', cell)).toBeNull();
  expect(body.firstElementChild.firstElementChild).toBe(cell);
  expect(xml(document)).toContain('<entry>Keep<!--note--></entry>');
  validateDocument(document.getXML(), document.schema);
  editor.undo();
  expect(xml(document)).toBe(original);
});

it('refuses unsupported CALS span declarations and read-only geometry without mutation', () => {
  const input = source('docbook').replace('<tgroup cols="3">', '<tgroup cols="3">' +
    '<colspec colname="a"/><colspec colname="b"/><spanspec spanname="s" namest="a" nameend="b"/>');
  const unsupported = setup('docbook', input);
  const cell = descendants(unsupported.document.root, 'tbody')[0].firstElementChild.firstElementChild;
  const original = xml(unsupported.document);
  expect(unsupported.editor.editTable('addRowAfter', cell)).toBe('structure');
  expect(xml(unsupported.document)).toBe(original);
  const { editor, document, config } = setup('docbook');
  config.nodes.find(node => node.node === 'tgroup')!.attributes = [{ attribute: 'cols', readOnly: true }];
  editor.nodeConfig = new NodeConfiguration(config);
  const before = xml(document);
  expect(editor.editTable('addColumnAfter', descendants(document.root, 'tbody')[0].firstElementChild.firstElementChild))
    .toBe('schema');
  expect(xml(document)).toBe(before);
  expect(editor.canUndo).toBe(false);
});

it('edits an untitled CALS table and shrinks a named span when its first column is deleted', () => {
  const input = source('docbook').replace('<table xml:id="operational-settings">', '<informaltable xml:id="operational-settings">')
    .replace('<title>Example operational settings</title>', '').replace('</table>', '</informaltable>');
  const { editor, document } = setup('docbook', input);
  const group = descendants(document.root, 'tgroup')[0];
  const cell = descendants(group, 'tbody')[0].firstElementChild.firstElementChild;
  const header = descendants(group, 'thead')[0].firstElementChild.firstElementChild;
  const original = xml(document);
  expect(editor.editTable('mergeRight', cell)).toBeNull();
  expect(editor.editTable('deleteColumn', header)).toBeNull();
  expect(group.attributes.find(attribute => attribute.name === 'cols')?.value).toBe('2');
  validateDocument(document.getXML(), document.schema);
  editor.undo(); editor.undo();
  expect(xml(document)).toBe(original);
});

it.each([
  ['colname="missing"', 'structure'], ['morerows="999"', 'size'],
])('refuses unsupported CALS geometry %s without mutation', (attribute, failure) => {
  const { editor, document } = setup('docbook', source('docbook').replace('<entry>Setting', `<entry ${attribute}>Setting`));
  const original = xml(document);
  expect(editor.editTable('addRowAfter', descendants(document.root, 'tbody')[0].firstElementChild.firstElementChild))
    .toBe(failure);
  expect(xml(document)).toBe(original);
  expect(editor.canUndo).toBe(false);
});

it('preserves JATS table IDs, row metadata, captions and footnotes and refuses destructive merges/deletions', () => {
  const input = source('jats').replace('<table>', '<table id="grid1">').replace('<tr><td>', '<tr id="row1"><td>');
  const { editor, document } = setup('jats', input);
  const row = descendants(document.root, 'tr').find(node => node.attributes.some(attribute => attribute.name === 'id'))!;
  const cell = row.firstElementChild;
  const original = xml(document);
  expect(editor.editTable('addRowAfter', cell)).toBeNull();
  expect(xml(document)).toContain('id="grid1"');
  expect(xml(document)).toContain('id="row1"');
  expect(xml(document)).toContain('<table-wrap-foot>');
  validateDocument(document.getXML(), document.schema);
  expect(editor.editTable('deleteRow', cell)).toBe('metadata');
  editor.undo();
  expect(xml(document)).toBe(original);
});
