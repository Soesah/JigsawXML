import { readFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { resolveSchemaResources } from './schema-resources';
import { SchemaParser } from './parser/schema-parser';
import { validateDocument } from './schema-validation';
import { parseXMLDocument } from '../util/dom.util';
import { NodeConfiguration } from '../node-config/node-configuration';

it('validates the scholarly article with the official JATS declarations and explicitly denies MathML', async () => {
  const dir = resolve('demo/jats');
  const fetcher = globalThis.fetch;
  globalThis.fetch = jest.fn(async url => {
    const file = resolve(dir, new URL(String(url)).pathname.slice(1));
    if (relative(dir, file).startsWith('..')) throw new Error('Unexpected schema path');
    return { ok: true, status: 200, text: async () => readFileSync(file, 'utf8') } as Response;
  });
  try {
    const result = await resolveSchemaResources(readFileSync(`${dir}/jats-editor-profile.xsd`, 'utf8'),
      'https://app.example/jats-editor-profile.xsd', 'https://app.example', new Headers(), new AbortController().signal, {});
    const schema = new SchemaParser().parse(result!.documents[0], result!.documents.slice(1), result!.imports);
    expect(schema.validationIssues).toEqual([]);
    const source = readFileSync(`${dir}/article.xml`, 'utf8');
    const validate = (input: string) => validateDocument(parseXMLDocument(input), schema);
    expect(() => validate(source)).not.toThrow();
    expect(() => new NodeConfiguration(JSON.parse(readFileSync(`${dir}/config.json`, 'utf8')))
      .validateSchema(schema)).not.toThrow();
    for (const math of ['<m:math/>', '<m:math><m:mi>x</m:mi></m:math>']) {
      expect(() => validate(source.replace('<title>Introduction</title>',
        `<title>Introduction</title><p><inline-formula xmlns:m="http://www.w3.org/1998/Math/MathML">${math}</inline-formula></p>`)))
        .toThrow();
    }
    expect(() => validate(source.replace('<title>Introduction</title>', 'Direct text<title>Introduction</title>'))).toThrow(/text/);
    expect(() => validate(source.replace('<title>Introduction</title>', ''))).toThrow(/child order/);
    expect(() => validate(source.replace('rid="ref1 ref2"', 'rid="ref1 missing"'))).toThrow(/Unresolved XML ID reference/);
  } finally { globalThis.fetch = fetcher; }
}, 20000);
