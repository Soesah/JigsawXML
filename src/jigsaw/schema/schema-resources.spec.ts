import { resolveSchemaResources } from './schema-resources';
import { SchemaParser } from './parser/schema-parser';
import { validateDocument } from './schema-validation';
import { parseXMLDocument } from '../util/dom.util';
import { ComplexDocument } from '../document/complex-document';

const xsd = (body: string, attrs = '') =>
  `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" ${attrs}>${body}</xs:schema>`;
const headers = new Headers({ Authorization: 'secret', 'X-CMS-Key': 'private' });
const controller = new AbortController();
const main = xsd(`<xs:include schemaLocation="local/common.xsd"/>
  <xs:import namespace="urn:other" schemaLocation="https://other.example/ext/schema.xsd"/>
  <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="o:item"/></xs:sequence>
    <xs:attribute ref="o:code" use="required"/></xs:complexType></xs:element>`,
  'targetNamespace="urn:main" xmlns:o="urn:other" elementFormDefault="qualified"');
const resources: Record<string, string> = {
  'https://app.example/schemas/local/common.xsd': xsd('<xs:simpleType name="Local"><xs:restriction base="xs:string"/></xs:simpleType>',
    'targetNamespace="urn:main" elementFormDefault="qualified"'),
  'https://other.example/ext/schema.xsd': xsd(`<xs:include schemaLocation="../common.xsd"/>
    <xs:element name="item" type="o:Value"/><xs:attribute name="code" type="xs:string"/>`,
  'targetNamespace="urn:other" xmlns:o="urn:other" elementFormDefault="qualified"'),
  'https://other.example/common.xsd': xsd(`<xs:simpleType name="Value"><xs:restriction base="xs:string">
    <xs:maxLength value="3"/></xs:restriction></xs:simpleType>`, 'targetNamespace="urn:other" elementFormDefault="qualified"'),
};

describe('external schema resources', () => {
  const originalFetch = globalThis.fetch;
  const fetcher = jest.fn(async (url: RequestInfo | URL, _options?: RequestInit) => ({
    ok: Object.hasOwn(resources, String(url)), status: Object.hasOwn(resources, String(url)) ? 200 : 404,
    text: async () => resources[String(url)],
  }) as Response);
  beforeEach(() => { fetcher.mockClear(); globalThis.fetch = fetcher; });
  afterEach(() => { globalThis.fetch = originalFetch; });
  const resolve = (source = main, supplied: Record<string, string> = {}) =>
    resolveSchemaResources(source, 'https://app.example/schemas/main.xsd', 'https://app.example', headers, controller.signal, supplied);

  it('resolves namespace-only imports only from the explicitly located graph, including later imports', async () => {
    const source = xsd(`<xs:import namespace="urn:a" schemaLocation="a.xsd"/>
      <xs:import namespace="urn:b" schemaLocation="b.xsd"/>`);
    const result = await resolve(source, {
      'a.xsd': xsd('<xs:import/><xs:import namespace="urn:b"/>', 'targetNamespace="urn:a"'),
      'b.xsd': xsd('<xs:element name="item" type="xs:string"/>', 'targetNamespace="urn:b"'),
    });
    expect(result?.imports.get('urn:a')).toEqual(new Set([null, 'urn:b']));
    expect(fetcher).not.toHaveBeenCalled();
    await expect(resolve(xsd('<xs:import namespace="https://unresolved.example/schema"/>')))
      .rejects.toThrow(/without a location/);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('resolves relative includes and imports and validates namespaced declarations and types', async () => {
    const result = await resolve();
    expect(result).not.toBeNull();
    const schema = new SchemaParser().parse(result!.documents[0], result!.documents.slice(1), result!.imports);
    const valid = '<doc xmlns="urn:main" xmlns:o="urn:other" o:code="x"><o:item>yes</o:item></doc>';
    expect(() => validateDocument(parseXMLDocument(valid), schema)).not.toThrow();
    expect(() => new ComplexDocument(parseXMLDocument(valid), result!.documents[0], result!)).not.toThrow();
    expect(() => validateDocument(parseXMLDocument(valid.replace('yes', 'long')), schema)).toThrow(/length/i);
    expect(() => validateDocument(parseXMLDocument(valid.replace(' o:code="x"', '')), schema)).toThrow(/required/i);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      'https://app.example/schemas/local/common.xsd', 'https://other.example/ext/schema.xsd',
      'https://other.example/common.xsd',
    ]);
    expect(fetcher.mock.calls[0][1]).toMatchObject({ headers, redirect: 'error' });
    for (const [, options] of fetcher.mock.calls.slice(1)) {
      expect(options).toMatchObject({ credentials: 'omit', redirect: 'error' });
      expect(options).not.toHaveProperty('headers');
    }
  });

  it('uses explicit overrides without fetching and detects namespace mismatch and cycles', async () => {
    const source = xsd('<xs:include schemaLocation="a.xsd"/><xs:element name="doc" type="xs:string"/>');
    await expect(resolve(source, { 'a.xsd': xsd('') })).resolves.not.toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
    await expect(resolve(source, { 'a.xsd': xsd('', 'targetNamespace="urn:other"') })).rejects.toThrow(/namespace/i);
    await expect(resolve(source, { 'a.xsd': xsd('<xs:include schemaLocation="a.xsd"/>') })).rejects.toThrow(/circular/i);
    const aliased = xsd('<xs:include schemaLocation="a.xsd"/><xs:include schemaLocation="./a.xsd"/>');
    await expect(resolve(aliased, { 'a.xsd': xsd(''), './a.xsd': xsd('<xs:element name="x" type="xs:string"/>') }))
      .rejects.toThrow(/conflicting/i);
  });

  it('accepts differing form defaults only when the shared target namespace is absent', async () => {
    const source = xsd('<xs:include schemaLocation="a.xsd"/><xs:element name="doc" type="T"/>',
      'elementFormDefault="qualified"');
    const included = xsd('<xs:complexType name="T"><xs:sequence><xs:element name="item" type="xs:string"/></xs:sequence></xs:complexType>');
    const result = await resolve(source, { 'a.xsd': included });
    const schema = new SchemaParser().parse(result!.documents[0], result!.documents.slice(1), result!.imports);
    expect(() => validateDocument(parseXMLDocument('<doc><item>ok</item></doc>'), schema)).not.toThrow();
    const namespaced = xsd('<xs:include schemaLocation="a.xsd"/>',
      'targetNamespace="urn:test" elementFormDefault="qualified"');
    await expect(resolve(namespaced, { 'a.xsd': xsd('', 'targetNamespace="urn:test"') }))
      .rejects.toThrow(/form defaults/i);
  });

  it('resolves model and attribute group redefinitions without losing the original groups', async () => {
    const source = xsd(`<xs:redefine schemaLocation="base.xsd">
      <xs:group name="content"><xs:choice><xs:group ref="t:content"/><xs:element name="b" type="xs:string"/></xs:choice></xs:group>
      <xs:attributeGroup name="metadata"><xs:attributeGroup ref="t:metadata"/>
        <xs:attribute name="extra" type="xs:string" use="required"/></xs:attributeGroup>
      </xs:redefine>
      <xs:element name="doc"><xs:complexType><xs:group ref="t:content"/>
        <xs:attributeGroup ref="t:metadata"/></xs:complexType></xs:element>`,
    'targetNamespace="urn:test" xmlns:t="urn:test" elementFormDefault="qualified"');
    const base = xsd(`<xs:group name="content"><xs:sequence><xs:element name="a" type="xs:string"/></xs:sequence></xs:group>
      <xs:attributeGroup name="metadata"><xs:attribute name="id" type="xs:string" use="required"/></xs:attributeGroup>`,
    'targetNamespace="urn:test" elementFormDefault="qualified"');
    const result = await resolve(source, { 'base.xsd': base });
    const model = new SchemaParser().parse(result!.documents[0], result!.documents.slice(1), result!.imports);
    for (const element of ['a', 'b']) {
      expect(() => validateDocument(parseXMLDocument(`<t:doc xmlns:t="urn:test" id="1" extra="2"><t:${element}/></t:doc>`), model)).not.toThrow();
    }
    expect(() => validateDocument(parseXMLDocument('<t:doc xmlns:t="urn:test" id="1"><t:a/></t:doc>'), model)).toThrow(/required/i);
    expect(() => validateDocument(parseXMLDocument('<t:doc xmlns:t="urn:test" id="1" extra="2"><t:c/></t:doc>'), model)).toThrow();
  });

  it('rejects unsupported or ambiguous schema redefinitions', async () => {
    const wrap = (definition: string) => xsd(`<xs:redefine schemaLocation="base.xsd">${definition}</xs:redefine>`);
    const base = xsd('<xs:group name="g"><xs:sequence/></xs:group>');
    await expect(resolve(wrap('<xs:group name="g"><xs:choice><xs:group ref="g"/><xs:group ref="g"/></xs:choice></xs:group>'),
      { 'base.xsd': base })).rejects.toThrow(/redefinition/i);
    await expect(resolve(wrap('<xs:group name="missing"><xs:sequence><xs:group ref="missing"/></xs:sequence></xs:group>'),
      { 'base.xsd': base })).rejects.toThrow(/target/i);
    await expect(resolve(wrap('<xs:complexType name="g"/>'), { 'base.xsd': base })).rejects.toThrow(/redefine/i);
    await expect(resolve(wrap('<xs:group name="g"><xs:sequence><xs:group ref="g"/></xs:sequence></xs:group>'),
      { 'base.xsd': xsd('<xs:include schemaLocation="other.xsd"/>') })).rejects.toThrow(/dependencies/i);
  });

  it('rejects invalid import namespaces and sanitizes failed resource errors', async () => {
    const same = xsd('<xs:import namespace="urn:main" schemaLocation="https://other.example/private?token=secret"/>',
      'targetNamespace="urn:main"');
    await expect(resolve(same)).rejects.toThrow(/different namespace/i);
    const missing = xsd('<xs:include schemaLocation="https://other.example/private?token=secret"/>');
    await expect(resolve(missing)).rejects.toThrow('Failed to load schema resource: HTTP 404.');
    try { await resolve(missing); } catch (error) {
      expect(String(error)).not.toContain('secret');
      expect(String(error)).not.toContain('other.example');
    }
    fetcher.mockClear();
    await expect(resolve(xsd('<xs:include schemaLocation="javascript:alert(1)"/>'))).rejects.toThrow(/failed to load/i);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('resolves imported complex types and rejects undeclared cross-namespace references', async () => {
    const source = xsd(`<xs:import namespace="urn:other" schemaLocation="other"/>
      <xs:element name="doc" type="o:Container"/>`, 'xmlns:o="urn:other"');
    const included = xsd(`<xs:complexType name="Container"><xs:sequence>
      <xs:element name="value" type="xs:string"/></xs:sequence></xs:complexType>`,
    'targetNamespace="urn:other" elementFormDefault="qualified"');
    const result = await resolve(source, { other: included });
    const schema = new SchemaParser().parse(result!.documents[0], result!.documents.slice(1), result!.imports);
    expect(() => validateDocument(parseXMLDocument('<doc xmlns:o="urn:other"><o:value>ok</o:value></doc>'), schema)).not.toThrow();
    const unrelated = result!.imports.get(null)!;
    unrelated.clear();
    expect(() => new SchemaParser().parse(result!.documents[0], result!.documents.slice(1), result!.imports))
      .toThrow(/not imported/i);
  });

  it('rejects xml:base rather than resolving references against the wrong location', async () => {
    const source = xsd('<xs:include schemaLocation="a.xsd" xml:base="elsewhere/"/>');
    await expect(resolve(source)).rejects.toThrow(/xml:base/i);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('passes cancellation through to pending schema requests', async () => {
    const signal = new AbortController();
    fetcher.mockImplementationOnce((_url, options) => new Promise((_resolve, reject) => {
      options!.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    const pending = resolveSchemaResources(xsd('<xs:include schemaLocation="a.xsd"/>'),
      'https://app.example/main.xsd', 'https://app.example', headers, signal.signal, {});
    signal.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});
