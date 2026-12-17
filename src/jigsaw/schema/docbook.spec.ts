import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { resolveSchemaResources } from './schema-resources';
import { SchemaParser } from './parser/schema-parser';
import { validateDocument } from './schema-validation';
import { parseXMLDocument } from '../util/dom.util';
import { NodeConfiguration } from '../node-config/node-configuration';

it('validates the technical demo with the unmodified official DocBook 5.0 XSD', async () => {
  const dir = 'demo/docbook/oasis-docbook-5.0';
  const fetcher = globalThis.fetch;
  globalThis.fetch = jest.fn(async url => ({
    ok: true, status: 200, text: async () => readFileSync(join(dir, basename(new URL(String(url)).pathname)), 'utf8'),
  }) as Response);
  try {
    const result = await resolveSchemaResources(readFileSync(join(dir, 'docbook.xsd'), 'utf8'),
      'https://app.example/docbook.xsd', 'https://app.example', new Headers(), new AbortController().signal, {});
    const schema = new SchemaParser().parse(result!.documents[0], result!.documents.slice(1), result!.imports);
    expect(schema.validationIssues).toEqual([]);
    const source = readFileSync('demo/docbook/guide.xml', 'utf8');
    expect(() => validateDocument(parseXMLDocument(source), schema)).not.toThrow();
    expect(() => new NodeConfiguration(JSON.parse(readFileSync('demo/docbook/config.json', 'utf8')))
      .validateSchema(schema)).not.toThrow();
    expect(() => validateDocument(parseXMLDocument(source.replace('linkend="recovery"', 'linkend="missing"')), schema))
      .toThrow(/Unresolved XML ID reference/);
    expect(() => validateDocument(parseXMLDocument(source.replace('<title>Architecture and responsibilities</title>',
      'Direct container text<title>Architecture and responsibilities</title>')), schema))
      .toThrow(/text/);
    expect(() => validateDocument(parseXMLDocument(source.replace('xml:id="recovery"', 'xml:id="deployment"')), schema))
      .toThrow(/Duplicate XML ID/);
  } finally { globalThis.fetch = fetcher; }
}, 20000);
