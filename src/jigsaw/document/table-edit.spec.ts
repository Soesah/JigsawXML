/// <reference types="node" />
import { readFileSync } from 'fs';
import { join } from 'path';
import { ComplexDocument } from './complex-document';
import { JigsawEditor } from '../jigsaw-editor';
import { NodeConfiguration } from '../node-config/node-configuration';
import { parseXMLDocument } from '../util/dom.util';
import { ComplexComment } from './elements/complex-comment';
import { ComplexText } from './elements/complex-text';

const fixture = (name: string) => readFileSync(join(process.cwd(), 'demo/article', name), 'utf8');
const serialize = (doc: ComplexDocument) => new XMLSerializer().serializeToString(doc.getXML());
const setup = () => {
  const document = new ComplexDocument(parseXMLDocument(fixture('article.xml')), parseXMLDocument(fixture('article.xsd')));
  const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
  Object.assign(editor, { document, subscribers: [], nodeConfig: new NodeConfiguration(JSON.parse(fixture('config.json'))) });
  return { document, editor };
};

describe('table operations', () => {
  it('creates a configured table and applies row and column edits as separate undoable changes', () => {
    const { editor, document } = setup();
    const section = document.root.elementChildNodes.find(node => node.name === 'section')!;
    const original = serialize(document);
    expect(editor.editTable('insert', section, 3, 2)).toBeNull();
    const inserted = section.elementChildNodes.at(-1)!;
    expect(inserted.name).toBe('table');
    expect(inserted.elementChildNodes.map(child => child.name)).toEqual(['thead', 'tbody']);
    const header = inserted.firstElementChild.firstElementChild;
    const body = inserted.elementChildNodes[1];
    expect(header.elementChildNodes).toHaveLength(2);
    expect(body.elementChildNodes).toHaveLength(2);
    let cell = body.firstElementChild.firstElementChild;
    expect(editor.editTable('addRowAfter', cell)).toBeNull();
    expect(body.elementChildNodes).toHaveLength(3);
    cell = body.elementChildNodes[1].firstElementChild;
    expect(editor.editTable('addColumnAfter', cell)).toBeNull();
    expect([header, ...body.elementChildNodes].map(row => row.elementChildNodes.length)).toEqual([3, 3, 3, 3]);
    expect(editor.editTable('deleteColumn', cell)).toBeNull();
    cell = body.elementChildNodes[1].firstElementChild;
    expect(editor.editTable('deleteRow', cell)).toBeNull();
    const result = serialize(document);
    editor.undo();
    editor.undo();
    editor.undo();
    editor.undo();
    editor.undo();
    expect(serialize(document)).toBe(original);
    for (let index = 0; index < 5; index++) editor.redo();
    expect(serialize(document)).toBe(result);
    expect(editor.editTable('addRowAfter', cell)).toBe('context');
  });

  it('refuses spanned tables and never alters the XML', () => {
    const { editor, document } = setup();
    const section = document.root.elementChildNodes.find(node => node.name === 'section')!;
    const table = section.elementChildNodes.find(node => node.name === 'table')!;
    const cell = table.elementChildNodes[1].firstElementChild.firstElementChild;
    const original = serialize(document);
    expect(editor.editTable('addColumnAfter', cell)).toBe('spans');
    expect(editor.editTable('deleteRow', cell)).toBe('spans');
    expect(serialize(document)).toBe(original);
    expect(editor.canUndo).toBe(false);
  });

  it('protects the last body row and column and validates picker bounds', () => {
    const { editor, document } = setup();
    const section = document.root.elementChildNodes.find(node => node.name === 'section')!;
    expect(editor.editTable('insert', section, 1, 1)).toBe('schema');
    expect(editor.editTable('insert', section, 2, 1)).toBeNull();
    const cell = section.elementChildNodes.at(-1)!.elementChildNodes[1].firstElementChild.firstElementChild;
    expect(editor.editTable('deleteRow', cell)).toBe('schema');
    expect(editor.editTable('deleteColumn', cell)).toBe('schema');
  });

  it('creates the largest picker size', () => {
    const { editor, document } = setup();
    const section = document.root.elementChildNodes.find(node => node.name === 'section')!;
    expect(editor.editTable('insert', section, 12, 12)).toBeNull();
    const table = section.elementChildNodes.at(-1)!;
    const rows = table.elementChildNodes.flatMap(part => part.elementChildNodes);
    expect(rows).toHaveLength(12);
    expect(rows.every(row => row.elementChildNodes.length === 12)).toBe(true);
    expect(editor.editTable('insert', section, 12, 13)).toBe('schema');
  });

  it('creates and edits qualified table elements without losing namespaces', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:test"
        xmlns:t="urn:test" elementFormDefault="qualified">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element name="table" minOccurs="0" maxOccurs="unbounded"><xs:complexType><xs:sequence>
          <xs:element name="head"><xs:complexType><xs:sequence>
            <xs:element name="row"><xs:complexType><xs:sequence>
              <xs:element name="header" type="xs:string" maxOccurs="unbounded"/>
            </xs:sequence></xs:complexType></xs:element>
          </xs:sequence></xs:complexType></xs:element>
          <xs:element name="body"><xs:complexType><xs:sequence>
            <xs:element name="row" maxOccurs="unbounded"><xs:complexType><xs:sequence>
              <xs:element name="cell" type="xs:string" maxOccurs="unbounded"/>
            </xs:sequence></xs:complexType></xs:element>
          </xs:sequence></xs:complexType></xs:element>
        </xs:sequence></xs:complexType></xs:element>
      </xs:sequence></xs:complexType></xs:element>
    </xs:schema>`;
    const document = new ComplexDocument(parseXMLDocument('<t:doc xmlns:t="urn:test"/>'), parseXMLDocument(schema));
    const mapping = (name: string) => ({ name, namespaceURI: 'urn:test' });
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document, subscribers: [], nodeConfig: new NodeConfiguration({ nodes: [], table: {
      table: mapping('table'), header: mapping('head'), body: mapping('body'),
      row: mapping('row'), headerCell: mapping('header'), cell: mapping('cell'),
    } }) });
    expect(editor.editTable('insert', document.root, 2, 1)).toBeNull();
    const body = document.root.firstElementChild.elementChildNodes[1];
    expect(editor.editTable('addColumnAfter', body.firstElementChild.firstElementChild)).toBeNull();
    const xml = document.getXML();
    expect(xml.getElementsByTagNameNS('urn:test', 'header')).toHaveLength(2);
    expect(xml.getElementsByTagNameNS('urn:test', 'cell')).toHaveLength(2);
  });

  it('refuses deletion that would discard XML metadata', () => {
    const { editor, document } = setup();
    const section = document.root.elementChildNodes.find(node => node.name === 'section')!;
    expect(editor.editTable('insert', section, 3, 2)).toBeNull();
    const body = section.elementChildNodes.at(-1)!.elementChildNodes[1];
    const cell = body.firstElementChild.firstElementChild;
    cell.setChildNodes([new ComplexComment('keep', cell, 0)]);
    const original = serialize(document);
    expect(editor.editTable('deleteRow', cell)).toBe('metadata');
    expect(editor.editTable('deleteColumn', cell)).toBe('metadata');
    expect(serialize(document)).toBe(original);
  });

  it('aborts an entire table change if a derived change hook fails', () => {
    const { editor, document } = setup();
    const section = document.root.elementChildNodes.find(node => node.name === 'section')!;
    expect(editor.editTable('insert', section, 3, 2)).toBeNull();
    const body = section.elementChildNodes.at(-1)!.elementChildNodes[1];
    const cell = body.firstElementChild.firstElementChild;
    cell.setChildNodes([new ComplexText('data', cell, 0)]);
    editor.changeHooks = [{ element: { name: 'table' }, child: { name: 'tbody' },
      apply: () => { throw new Error('Rejected'); } }];
    const original = serialize(document);
    const error = jest.fn();
    editor.on('editError', error);
    expect(editor.editTable('deleteRow', cell)).toBeNull();
    expect(editor.changeHookFailed).toBe(true);
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ data: expect.any(Error) }));
    expect(serialize(document)).toBe(original);
  });
});
