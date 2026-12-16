/// <reference types="node" />
import { readFileSync } from 'fs';
import { join } from 'path';
import { ComplexDocument } from './complex-document';
import { JigsawEditor } from '../jigsaw-editor';
import { NodeConfiguration } from '../node-config/node-configuration';
import { parseXMLDocument } from '../util/dom.util';
import { ComplexComment } from './elements/complex-comment';
import { ComplexText } from './elements/complex-text';
import { ComplexAttribute } from './elements/complex-attribute';
import { validateDocument } from '../schema/schema-validation';

const fixture = (name: string) => readFileSync(join(process.cwd(), 'demo/article', name), 'utf8');
const serialize = (doc: ComplexDocument) => new XMLSerializer().serializeToString(doc.getXML());
const setup = (xml = fixture('article.xml'), schema = fixture('article.xsd')) => {
  const document = new ComplexDocument(parseXMLDocument(xml), parseXMLDocument(schema));
  const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
  Object.assign(editor, { document, subscribers: [], nodeConfig: new NodeConfiguration(JSON.parse(fixture('config.json'))) });
  return { document, editor };
};

describe('table operations', () => {
  it.each(['existing', 'inserted'])('rejects duplicate IDs in %s content of a staged table plan', source => {
    const schema = fixture('article.xsd').replace(
      '      <xs:element ref="link"/>\n    </xs:choice>\n  </xs:complexType>',
      '      <xs:element ref="link"/>\n    </xs:choice>\n    <xs:attribute name="id" type="xs:ID"/>\n  </xs:complexType>');
    const paragraph = source === 'existing' ? '<paragraph id="duplicate">Outside</paragraph>' : '';
    const xml = `<article><title>A</title><section><heading>H</heading>${paragraph}
      <table><thead><row><thcell>A</thcell><thcell>B</thcell></row></thead>
      <tbody><row><cell>One</cell><cell>Two</cell></row></tbody></table></section></article>`;
    const { editor, document } = setup(xml, schema);
    const section = document.root.elementChildNodes[1];
    const cell = section.elementChildNodes.find(node => node.name === 'table')!
      .elementChildNodes[1].firstElementChild.firstElementChild;
    const create = editor['createInsertionNode'].bind(editor);
    let cellsCreated = 0;
    editor['createInsertionNode'] = (parent, name, namespaceURI, ancestors) => {
      const result = create(parent, name, namespaceURI, ancestors);
      if (result && name === 'cell' && (source === 'inserted' || cellsCreated++ % 2 === 0)) {
        const definition = result.schema.attributes.find(attribute => attribute.name === 'id')!;
        result.setAttributes([new ComplexAttribute('id', 'duplicate', definition)]);
      }
      return result;
    };
    const original = serialize(document);
    expect(editor.tableFailure('addRowAfter', cell)).toBe('schema');
    expect(editor.editTable('addRowAfter', cell)).toBe('schema');
    expect(serialize(document)).toBe(original);
    expect(editor.canUndo).toBe(false);
    if (source === 'existing') {
      section.elementChildNodes.find(node => node.name === 'paragraph')!.attributes[0].value = 'different';
      expect(editor.tableFailure('addRowAfter', cell)).toBeNull();
      expect(editor.editTable('addRowAfter', cell)).toBeNull();
      validateDocument(document.getXML(), document.schema);
    }
  });

  it('preserves spans and history when inserting a row into a large table', () => {
    const columns = 12;
    const rows = 20;
    const header = `<row>${'<thcell>Header</thcell>'.repeat(columns)}</row>`;
    const body = Array.from({ length: rows }, (_, row) => '<row>' +
      Array.from({ length: columns }, (_, column) => {
        if (row === 0 && column === 1 || row === 1 && column < 2) return '';
        const spans = row === 0 && column === 0 ? ' colspan="2" rowspan="2"' : '';
        return `<cell${spans}>${row}-${column}<bold>text</bold></cell>`;
      }).join('') + '</row>').join('');
    const { editor, document } = setup(`<article><title>A</title><section><heading>H</heading>
      <table><thead>${header}</thead><tbody>${body}</tbody></table></section></article>`);
    const table = document.root.elementChildNodes[1].elementChildNodes[1];
    const cell = table.elementChildNodes[1].firstElementChild.firstElementChild;
    const original = serialize(document);
    expect(editor.editTable('addRowAfter', cell)).toBeNull();
    expect(table.elementChildNodes[1].elementChildNodes).toHaveLength(rows + 1);
    expect(table.elementChildNodes[1].elementChildNodes[1].elementChildNodes).toHaveLength(columns - 2);
    expect(cell.attributes.find(attribute => attribute.name === 'rowspan')?.value).toBe('3');
    expect(cell.firstElementChild.name).toBe('bold');
    validateDocument(document.getXML(), document.schema);
    const changed = serialize(document);
    editor.undo();
    expect(serialize(document)).toBe(original);
    editor.redo();
    expect(serialize(document)).toBe(changed);
    validateDocument(document.getXML(), document.schema);
  });

  it('inserts a table near a caret inside a section and restores it with history', () => {
    const { editor, document } = setup('<article><title>A</title><section><heading>Title</heading><paragraph>Text</paragraph><paragraph>Next</paragraph></section></article>');
    const section = document.root.elementChildNodes[1];
    const paragraph = section.elementChildNodes[1];
    jest.spyOn(editor, 'captureSelection').mockReturnValue({ id: paragraph.uuid, offset: 0 });
    const original = serialize(document);
    expect(editor.editTable('insert', paragraph, 2, 1)).toBeNull();
    expect(section.elementChildNodes.map(node => node.name)).toEqual(['heading', 'table', 'paragraph', 'paragraph']);
    const result = serialize(document);
    editor.undo();
    expect(serialize(document)).toBe(original);
    editor.redo();
    expect(serialize(document)).toBe(result);
  });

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

  it('moves a surviving row-spanning cell and preserves its content, identity and metadata', () => {
    const xml = fixture('article.xml').replace(/<table>[\s\S]*?<\/table>/, `<table>
      <thead><row><thcell>A</thcell><thcell>B</thcell><thcell>C</thcell></row></thead>
      <tbody><row><cell colspan="2" rowspan="2"><bold>Keep</bold><!--note--></cell><cell>Remove</cell></row>
      <row><cell>Other</cell></row></tbody></table>`);
    const { editor, document } = setup(xml);
    const body = document.root.elementChildNodes.find(node => node.name === 'section')!
      .elementChildNodes.find(node => node.name === 'table')!.elementChildNodes[1];
    const cell = body.firstElementChild.firstElementChild;
    const original = serialize(document);
    expect(editor.editTable('deleteRow', cell)).toBeNull();
    expect(body.firstElementChild.firstElementChild).toBe(cell);
    expect(serialize(document)).toContain('<cell colspan="2"><bold>Keep</bold><!--note--></cell>');
    validateDocument(document.getXML(), document.schema);
    const result = serialize(document);
    editor.undo();
    expect(serialize(document)).toBe(original);
    editor.redo();
    expect(serialize(document)).toBe(result);
  });

  it('shrinks crossing row and column spans without losing surviving cells', () => {
    const xml = fixture('article.xml').replace(/<table>[\s\S]*?<\/table>/, `<table>
      <thead><row><thcell>A</thcell><thcell>B</thcell><thcell>C</thcell></row></thead>
      <tbody><row><cell colspan="2" rowspan="3">Keep</cell><cell>One</cell></row>
      <row><cell>Two</cell></row><row><cell>Three</cell></row></tbody></table>`);
    const { editor, document } = setup(xml);
    const table = document.root.elementChildNodes.find(node => node.name === 'section')!
      .elementChildNodes.find(node => node.name === 'table')!;
    const body = table.elementChildNodes[1];
    const merged = body.firstElementChild.firstElementChild;
    const original = serialize(document);
    expect(editor.editTable('deleteRow', body.elementChildNodes[1].firstElementChild)).toBeNull();
    expect(merged.attributes.find(attribute => attribute.name === 'rowspan')?.value).toBe('2');
    expect(editor.editTable('deleteColumn', table.firstElementChild.firstElementChild.firstElementChild)).toBeNull();
    expect(merged.attributes.some(attribute => attribute.name === 'colspan')).toBe(false);
    expect(serialize(document)).toContain('>Keep</cell>');
    validateDocument(document.getXML(), document.schema);
    const result = serialize(document);
    editor.undo();
    editor.undo();
    expect(serialize(document)).toBe(original);
    editor.redo();
    editor.redo();
    expect(serialize(document)).toBe(result);
  });

  it('refuses span deletion when the span attribute is read-only', () => {
    const { editor, document } = setup();
    const config = JSON.parse(fixture('config.json'));
    config.nodes.find((entry: { node: string }) => entry.node === 'cell').attributes
      .find((entry: { attribute: string }) => entry.attribute === 'rowspan').readOnly = true;
    editor.nodeConfig = new NodeConfiguration(config);
    const body = document.root.elementChildNodes.find(node => node.name === 'section')!
      .elementChildNodes.find(node => node.name === 'table')!.elementChildNodes[1];
    const cell = body.firstElementChild.firstElementChild;
    const original = serialize(document);
    expect(editor.editTable('deleteRow', cell)).toBe('schema');
    expect(serialize(document)).toBe(original);
    expect(editor.canUndo).toBe(false);
  });

  it('refuses to delete an unspanned cell containing metadata in a spanned table', () => {
    const xml = fixture('article.xml').replace(/<table>[\s\S]*?<\/table>/, `<table>
      <thead><row><thcell>A</thcell><thcell>B</thcell><thcell>C</thcell></row></thead>
      <tbody><row><cell colspan="2">Keep</cell><cell><!--note-->Remove</cell></row>
      <row><cell>One</cell><cell>Two</cell><cell>Three</cell></row></tbody></table>`);
    const { editor, document } = setup(xml);
    const body = document.root.elementChildNodes.find(node => node.name === 'section')!
      .elementChildNodes.find(node => node.name === 'table')!.elementChildNodes[1];
    const original = serialize(document);
    expect(editor.editTable('deleteColumn', body.firstElementChild.elementChildNodes[1])).toBe('metadata');
    expect(editor.editTable('deleteRow', body.firstElementChild.firstElementChild)).toBe('metadata');
    expect(serialize(document)).toBe(original);
    expect(editor.canUndo).toBe(false);
  });

  it('inserts a row across a rowspan with unit cells and preserves coverage', () => {
    const xml = fixture('article.xml').replace(/<table>[\s\S]*?<\/table>/, `<table>
      <thead><row><thcell>A</thcell><thcell>B</thcell><thcell>C</thcell></row></thead>
      <tbody><row><cell colspan="2" rowspan="2">Keep</cell><cell>One</cell></row>
      <row><cell>Two</cell></row></tbody></table>`);
    const { editor, document } = setup(xml);
    const table = document.root.elementChildNodes.find(node => node.name === 'section')!
      .elementChildNodes.find(node => node.name === 'table')!;
    const body = table.elementChildNodes[1];
    const merged = body.firstElementChild.firstElementChild;
    const original = serialize(document);
    expect(editor.editTable('addRowAfter', merged)).toBeNull();
    expect(merged.attributes.find(attribute => attribute.name === 'rowspan')?.value).toBe('3');
    expect(body.elementChildNodes).toHaveLength(3);
    expect(body.elementChildNodes[1].elementChildNodes).toHaveLength(1);
    expect(body.elementChildNodes[1].firstElementChild.attributes).toHaveLength(0);
    expect(serialize(document)).toContain('>Keep</cell>');
    validateDocument(document.getXML(), document.schema);
    const result = serialize(document);
    editor.undo();
    expect(serialize(document)).toBe(original);
    editor.redo();
    expect(serialize(document)).toBe(result);
  });

  it('inserts a column through a two-dimensional span without adding spanned cells', () => {
    const xml = fixture('article.xml').replace(/<table>[\s\S]*?<\/table>/, `<table>
      <thead><row><thcell>A</thcell><thcell>B</thcell><thcell>C</thcell></row></thead>
      <tbody><row><cell colspan="2" rowspan="2">Keep</cell><cell>One</cell></row>
      <row><cell>Two</cell></row></tbody></table>`);
    const { editor, document } = setup(xml);
    const table = document.root.elementChildNodes.find(node => node.name === 'section')!
      .elementChildNodes.find(node => node.name === 'table')!;
    const header = table.firstElementChild.firstElementChild;
    const body = table.elementChildNodes[1];
    const merged = body.firstElementChild.firstElementChild;
    const original = serialize(document);
    expect(editor.editTable('addColumnBefore', header.elementChildNodes[1])).toBeNull();
    expect(header.elementChildNodes).toHaveLength(4);
    expect(header.elementChildNodes[1].attributes).toHaveLength(0);
    expect(merged.attributes.find(attribute => attribute.name === 'colspan')?.value).toBe('3');
    expect(merged.attributes.find(attribute => attribute.name === 'rowspan')?.value).toBe('2');
    expect(body.elementChildNodes.map(row => row.elementChildNodes.length)).toEqual([2, 1]);
    validateDocument(document.getXML(), document.schema);
    const result = serialize(document);
    editor.undo();
    expect(serialize(document)).toBe(original);
    editor.redo();
    expect(serialize(document)).toBe(result);
  });

  it('refuses insertion when a crossing span is read-only', () => {
    const { editor, document } = setup();
    const config = JSON.parse(fixture('config.json'));
    config.nodes.find((entry: { node: string }) => entry.node === 'cell').attributes
      .find((entry: { attribute: string }) => entry.attribute === 'rowspan').readOnly = true;
    editor.nodeConfig = new NodeConfiguration(config);
    const table = document.root.elementChildNodes.find(node => node.name === 'section')!
      .elementChildNodes.find(node => node.name === 'table')!;
    const cell = table.elementChildNodes[1].firstElementChild.firstElementChild;
    const original = serialize(document);
    expect(editor.editTable('addRowAfter', cell)).toBe('schema');
    expect(serialize(document)).toBe(original);
    expect(editor.canUndo).toBe(false);
  });

  it('inserts plain cells in every uncovered row when columns are added alongside a rowspan', () => {
    const { editor, document } = setup();
    const table = document.root.elementChildNodes.find(node => node.name === 'section')!
      .elementChildNodes.find(node => node.name === 'table')!;
    const body = table.elementChildNodes[1];
    const spanned = body.firstElementChild.firstElementChild;
    expect(editor.editTable('addColumnAfter', spanned)).toBeNull();
    expect(spanned.attributes.find(attribute => attribute.name === 'rowspan')?.value).toBe('2');
    for (const row of body.elementChildNodes) {
      expect(row.elementChildNodes.find(cell => cell.childNodes.length === 0)?.attributes).toHaveLength(0);
    }
    validateDocument(document.getXML(), document.schema);
  });

  it.each(['splitRows', 'splitColumns'] as const)('splits a two-dimensional span by %s while preserving the other dimension', action => {
    const xml = fixture('article.xml').replace(/<table>[\s\S]*?<\/table>/, `<table>
      <thead><row><thcell>A</thcell><thcell>B</thcell><thcell>C</thcell></row></thead>
      <tbody><row><cell colspan="2" rowspan="2"><bold>Keep</bold></cell><cell>One</cell></row>
      <row><cell>Two</cell></row></tbody></table>`);
    const { editor, document } = setup(xml);
    const body = document.root.elementChildNodes.find(node => node.name === 'section')!
      .elementChildNodes.find(node => node.name === 'table')!.elementChildNodes[1];
    const cell = body.firstElementChild.firstElementChild;
    const original = serialize(document);
    expect(editor.editTable(action, cell)).toBeNull();
    const result = serialize(document);
    if (action === 'splitRows') {
      expect(result).toContain('<cell colspan="2"><bold>Keep</bold></cell>');
      expect(body.elementChildNodes[1].firstElementChild.attributes.find(attribute => attribute.name === 'colspan')?.value).toBe('2');
    } else {
      expect(result).toContain('<cell rowspan="2"><bold>Keep</bold></cell><cell rowspan="2"/>');
    }
    validateDocument(document.getXML(), document.schema);
    editor.undo();
    expect(serialize(document)).toBe(original);
    editor.redo();
    expect(serialize(document)).toBe(result);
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
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document, subscribers: [], nodeConfig: new NodeConfiguration({ nodes: [
      { node: 'table', name: 'Table', namespaceURI: 'urn:test', roles: ['table'] },
      { node: 'head', name: 'Head', namespaceURI: 'urn:test', roles: ['tableHeader'] },
      { node: 'body', name: 'Body', namespaceURI: 'urn:test', roles: ['tableBody'] },
      { node: 'row', name: 'Row', namespaceURI: 'urn:test', roles: ['tableRow'] },
      { node: 'header', name: 'Header', namespaceURI: 'urn:test', roles: ['tableHeaderCell'] },
      { node: 'cell', name: 'Cell', namespaceURI: 'urn:test', roles: ['tableCell'] },
    ] }) });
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

  it('splits existing column and row spans without losing their contents and supports undo', () => {
    const { editor, document } = setup();
    const section = document.root.elementChildNodes.find(node => node.name === 'section')!;
    const table = section.elementChildNodes.find(node => node.name === 'table')!;
    const header = table.firstElementChild.firstElementChild;
    const body = table.elementChildNodes[1];
    const original = serialize(document);
    const headerCell = header.elementChildNodes[1];
    expect(editor.editTable('splitCell', headerCell)).toBeNull();
    expect(header.elementChildNodes).toHaveLength(3);
    expect(headerCell.attributes.some(attribute => attribute.name === 'colspan')).toBe(false);
    const cell = body.firstElementChild.firstElementChild;
    expect(editor.editTable('splitCell', cell)).toBeNull();
    expect(body.elementChildNodes[1].elementChildNodes).toHaveLength(3);
    expect(cell.attributes.some(attribute => attribute.name === 'rowspan')).toBe(false);
    const result = serialize(document);
    expect(result).toContain('Samengevoegde Header');
    expect(result).toContain('Hoge cel');
    editor.undo();
    editor.undo();
    expect(serialize(document)).toBe(original);
    editor.redo();
    editor.redo();
    expect(serialize(document)).toBe(result);
  });

  it('merges adjacent cells in document order without losing inline content', () => {
    const { editor, document } = setup();
    const section = document.root.elementChildNodes.find(node => node.name === 'section')!;
    expect(editor.editTable('insert', section, 3, 2)).toBeNull();
    const body = section.elementChildNodes.at(-1)!.elementChildNodes[1];
    const [left, right] = body.firstElementChild.elementChildNodes;
    left.setChildNodes([new ComplexText('left', left, 0)]);
    right.setChildNodes([new ComplexText('right', right, 0)]);
    const original = serialize(document);
    expect(editor.editTable('mergeLeft', right)).toBeNull();
    expect(serialize(document)).toContain('<cell colspan="2">leftright</cell>');
    expect(body.firstElementChild.elementChildNodes).toHaveLength(1);
    const merged = serialize(document);
    editor.undo();
    expect(serialize(document)).toBe(original);
    editor.redo();
    expect(serialize(document)).toBe(merged);
  });

  it('preserves attributed inline nodes, comments and CDATA through merge history', () => {
    const xml = fixture('article.xml').replace(/<table>[\s\S]*?<\/table>/, `<table>
      <thead><row><thcell>A</thcell><thcell>B</thcell></row></thead>
      <tbody><row><cell><bold>One</bold><!--keep--></cell>
      <cell><link href="https://example.com">Two</link><![CDATA[Three]]></cell></row></tbody></table>`);
    const { editor, document } = setup(xml);
    const section = document.root.elementChildNodes.find(node => node.name === 'section')!;
    const body = section.elementChildNodes.find(node => node.name === 'table')!.elementChildNodes[1];
    const [left, right] = body.firstElementChild.elementChildNodes;
    const link = right.firstElementChild;
    const original = serialize(document);
    expect(editor.editTable('mergeRight', left)).toBeNull();
    expect(left.elementChildNodes[1]).toBe(link);
    expect(serialize(document)).toContain('<cell colspan="2"><bold>One</bold><!--keep--><link href="https://example.com">Two</link><![CDATA[Three]]></cell>');
    const merged = serialize(document);
    validateDocument(document.getXML(), document.schema);
    editor.undo();
    expect(serialize(document)).toBe(original);
    editor.redo();
    expect(serialize(document)).toBe(merged);
  });

  it('merges vertically inside a section and rejects boundaries and mismatched edges', () => {
    const { editor, document } = setup();
    const section = document.root.elementChildNodes.find(node => node.name === 'section')!;
    expect(editor.editTable('insert', section, 3, 2)).toBeNull();
    const table = section.elementChildNodes.at(-1)!;
    const body = table.elementChildNodes[1];
    const top = body.firstElementChild.firstElementChild;
    expect(editor.editTable('mergeUp', top)).toBe('boundary');
    expect(editor.editTable('mergeDown', top)).toBeNull();
    expect(top.attributes.find(attribute => attribute.name === 'rowspan')?.value).toBe('2');
    expect(editor.editTable('mergeRight', top)).toBe('geometry');
    expect(editor.editTable('splitCell', top)).toBeNull();
    expect(body.elementChildNodes[1].elementChildNodes).toHaveLength(2);
    expect(editor.editTable('splitCell', top)).toBe('boundary');
  });

  it('validates configured values against the complete planned result', () => {
    const xml = fixture('article.xml').replace(/<table>[\s\S]*?<\/table>/, `<table>
      <thead><row><thcell>A</thcell><thcell>B</thcell></row></thead>
      <tbody><row><cell>One</cell><cell>Two</cell></row></tbody></table>`);
    const { editor, document } = setup(xml);
    const config = JSON.parse(fixture('config.json'));
    config.nodes.find((entry: { node: string }) => entry.node === 'row').values =
      [{ name: 'Both', value: 'OneTwo' }];
    editor.nodeConfig = new NodeConfiguration(config);
    const section = document.root.elementChildNodes.find(node => node.name === 'section')!;
    const cell = section.elementChildNodes.find(node => node.name === 'table')!
      .elementChildNodes[1].firstElementChild.firstElementChild;
    expect(editor.editTable('mergeRight', cell)).toBeNull();
    expect(serialize(document)).toContain('<cell colspan="2">OneTwo</cell>');
  });

  it('splits a two-dimensional span while preserving inline markup and XML comments', () => {
    const xml = fixture('article.xml').replace(/<table>[\s\S]*?<\/table>/, `<table>
      <thead><row><thcell>A</thcell><thcell>B</thcell><thcell>C</thcell></row></thead>
      <tbody><row><cell colspan="2" rowspan="2"><bold>X</bold><!--keep--></cell><cell>Y</cell></row>
      <row><cell>Z</cell></row></tbody></table>`);
    const { editor, document } = setup(xml);
    const section = document.root.elementChildNodes.find(node => node.name === 'section')!;
    const table = section.elementChildNodes.find(node => node.name === 'table')!;
    const body = table.elementChildNodes[1];
    const cell = body.firstElementChild.firstElementChild;
    const bold = cell.firstElementChild;
    expect(editor.editTable('splitCell', cell)).toBeNull();
    expect(body.elementChildNodes.map(row => row.elementChildNodes.length)).toEqual([3, 3]);
    expect(cell.firstElementChild).toBe(bold);
    expect(serialize(document)).toContain('<cell><bold>X</bold><!--keep--></cell>');
    validateDocument(document.getXML(), document.schema);
  });

  it('refuses oversized splits before allocating cells', () => {
    const header = '<thcell/>'.repeat(33);
    const rest = '<row><cell/></row>'.repeat(31);
    const xml = fixture('article.xml').replace(/<table>[\s\S]*?<\/table>/,
      `<table><thead><row>${header}</row></thead><tbody><row><cell colspan="32" rowspan="32"/><cell/></row>${rest}</tbody></table>`);
    const { editor, document } = setup(xml);
    const section = document.root.elementChildNodes.find(node => node.name === 'section')!;
    const cell = section.elementChildNodes.find(node => node.name === 'table')!
      .elementChildNodes[1].firstElementChild.firstElementChild;
    const original = serialize(document);
    expect(editor.editTable('splitCell', cell)).toBe('size');
    expect(serialize(document)).toBe(original);
  });

  it('reports the grid size limit rather than treating a wide table as malformed', () => {
    const header = '<thcell/>'.repeat(101);
    const cells = '<cell/>'.repeat(101);
    const xml = fixture('article.xml').replace(/<table>[\s\S]*?<\/table>/,
      `<table><thead><row>${header}</row></thead><tbody><row>${cells}</row></tbody></table>`);
    const { editor, document } = setup(xml);
    const section = document.root.elementChildNodes.find(node => node.name === 'section')!;
    const cell = section.elementChildNodes.find(node => node.name === 'table')!
      .elementChildNodes[1].firstElementChild.firstElementChild;
    expect(editor.tableFailure('mergeRight', cell)).toBe('size');
  });

  it("validates alignment choices and refuses to discard another cell's alignment", () => {
    const xml = fixture('article.xml').replace(/<table>[\s\S]*?<\/table>/, `<table>
      <thead><row><thcell>A</thcell><thcell>B</thcell></row></thead>
      <tbody><row><cell>Left</cell><cell align="center">Right</cell></row></tbody></table>`);
    const { editor, document } = setup(xml);
    validateDocument(document.getXML(), document.schema);
    expect(() => validateDocument(parseXMLDocument(xml.replace('align="center"', 'align="justify"')), document.schema))
      .toThrow(/enumeration/);
    const section = document.root.elementChildNodes.find(node => node.name === 'section')!;
    const table = section.elementChildNodes.find(node => node.name === 'table')!;
    const cells = table.elementChildNodes[1].firstElementChild.elementChildNodes;
    const original = serialize(document);
    expect(editor.editTable('mergeRight', cells[0])).toBe('attributes');
    expect(serialize(document)).toBe(original);
    expect(editor.editTable('addColumnBefore', cells[1])).toBeNull();
    expect(serialize(document)).toContain('align="center"');
  });

  it('retains the surviving cell alignment through merge and split', () => {
    const xml = fixture('article.xml').replace(/<table>[\s\S]*?<\/table>/, `<table>
      <thead><row><thcell>A</thcell><thcell>B</thcell></row></thead>
      <tbody><row><cell align="right">One</cell><cell>Two</cell></row></tbody></table>`);
    const { editor, document } = setup(xml);
    const section = document.root.elementChildNodes.find(node => node.name === 'section')!;
    const cell = section.elementChildNodes.find(node => node.name === 'table')!
      .elementChildNodes[1].firstElementChild.firstElementChild;
    expect(editor.editTable('mergeRight', cell)).toBeNull();
    expect(serialize(document)).toContain('align="right"');
    expect(editor.editTable('splitCell', cell)).toBeNull();
    expect(serialize(document)).toContain('<cell align="right">OneTwo</cell>');
  });

  it('protects table structure from generic insertion and removal', () => {
    const { editor, document } = setup();
    const section = document.root.elementChildNodes.find(node => node.name === 'section')!;
    expect(editor.editTable('insert', section, 3, 2)).toBeNull();
    const table = section.elementChildNodes.at(-1)!;
    const body = table.elementChildNodes[1];
    const row = body.firstElementChild;
    const cell = row.firstElementChild;
    expect(editor.getInsertableNames(row)).not.toContain('cell');
    expect(editor.getInsertableNames(body)).not.toContain('row');
    expect(editor.canRemoveNode(cell)).toBe(false);
    expect(editor.canRemoveNode(row)).toBe(false);
    const original = serialize(document);
    expect(editor.removeNode(cell)).toBe(false);
    expect(editor.removeNode(row)).toBe(false);
    expect(serialize(document)).toBe(original);
    expect(editor.canRemoveNode(table)).toBe(true);
    expect(editor.editTable('deleteColumn', cell)).toBeNull();
  });
});
