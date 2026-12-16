import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { resolveSchemaResources } from './schema-resources';
import { SchemaParser } from './parser/schema-parser';
import { validateDocument } from './schema-validation';
import { parseXMLDocument } from '../util/dom.util';
import { ComplexDocument } from '../document/complex-document';

it('loads the official DITA 1.3 Base topic grammar and validates the demo', async () => {
  const dir = 'demo/dita/oasis-dita-1.3/base/xsd';
  const fetcher = globalThis.fetch;
  globalThis.fetch = jest.fn(async url => ({
    ok: true, status: 200, text: async () => readFileSync(join(dir, basename(new URL(String(url)).pathname)), 'utf8'),
  }) as Response);
  try {
    const result = await resolveSchemaResources(readFileSync(join(dir, 'basetopic.xsd'), 'utf8'),
      'https://app.example/base/xsd/basetopic.xsd', 'https://app.example', new Headers(), new AbortController().signal, {});
    expect(result).not.toBeNull();
    const schema = new SchemaParser().parse(result!.documents[0], result!.documents.slice(1), result!.imports);
    expect(schema.validationIssues).toEqual([]);
    validateDocument(parseXMLDocument(readFileSync('demo/dita/topic.xml', 'utf8')), schema);
    expect(() => new ComplexDocument(parseXMLDocument(readFileSync('demo/dita/topic.xml', 'utf8')),
      result!.documents[0], result!)).not.toThrow();
    expect(() => validateDocument(parseXMLDocument(
      '<topic id="duplicate"><title>Outer</title><topic id="duplicate"><title>Inner</title></topic></topic>'), schema))
      .toThrow(/duplicate XML ID/i);
    expect(() => validateDocument(parseXMLDocument(
      '<topic id="test"><body/><title>Wrong order</title></topic>'), schema))
      .toThrow(/child order/i);
    const foreign = '<topic id="test"><title>Title</title><body><p>Before <foreign>text</foreign> after</p></body></topic>';
    expect(() => validateDocument(parseXMLDocument(foreign), schema)).not.toThrow();
    const model = new ComplexDocument(parseXMLDocument(foreign), result!.documents[0], result!);
    expect(new XMLSerializer().serializeToString(model.getXML())).toBe(foreign);
    expect(() => validateDocument(parseXMLDocument(foreign.replace('text</foreign>', '<x/>text</foreign>')), schema))
      .toThrow(/wildcard/i);
  } finally { globalThis.fetch = fetcher; }
});
