import { parseXMLDocument } from '../util/dom.util';
import { loadResource } from '../services/resource-loader';

const XSD = 'http://www.w3.org/2001/XMLSchema';
const XMLNS = 'http://www.w3.org/2000/xmlns/';
type Namespace = string | null;
export interface ResolvedSchemas {
  documents: Document[];
  imports: Map<Namespace, Set<Namespace>>;
}

/** Loads the schema graph, without passing host headers or credentials to other origins. */
export async function resolveSchemaResources(source: string, base: string, trustedOrigin: string,
  headers: Headers, signal: AbortSignal, supplied: Readonly<Record<string, string>>): Promise<ResolvedSchemas | null> {
  const first = parseXMLDocument(source);
  const isDirective = (element: Element) => element.namespaceURI === XSD && ['include', 'import'].includes(element.localName);
  if (![...first.documentElement.children].some(isDirective)) return null;
  const schemas = new Map<Namespace, Document>();
  const imports = new Map<Namespace, Set<Namespace>>();
  const seen = new Map<string, { namespace: Namespace; text: string }>();
  const form = (root: Element, name: string) => root.getAttribute(name) || 'unqualified';
  const rootURL = new URL(base);
  rootURL.hash = '';

  const visit = async (document: Document, url: string, stack: Set<string>, expected?: { kind: string; namespace: Namespace }) => {
    const root = document.documentElement;
    if (root.namespaceURI !== XSD || root.localName !== 'schema') throw new Error('Referenced resource is not an XML Schema.');
    if (root.hasAttributeNS('http://www.w3.org/XML/1998/namespace', 'base')) throw new Error('Schema xml:base is not supported.');
    const namespace = root.getAttribute('targetNamespace') || null;
    if (expected && namespace !== expected.namespace) throw new Error(`Schema ${expected.kind} has an unexpected target namespace.`);
    if ([...root.attributes].some(attribute => attribute.namespaceURI === null &&
        !['targetNamespace', 'elementFormDefault', 'attributeFormDefault', 'id', 'version'].includes(attribute.name))) {
      throw new Error('Unsupported referenced schema defaults.');
    }
    let combined = schemas.get(namespace);
    if (!combined) {
      combined = document.cloneNode(true) as Document;
      combined.documentElement.replaceChildren();
      schemas.set(namespace, combined);
      imports.set(namespace, new Set());
    }
    if (['elementFormDefault', 'attributeFormDefault'].some(name =>
      !['qualified', 'unqualified'].includes(form(root, name)) || form(root, name) !== form(combined!.documentElement, name))) {
      throw new Error('Schemas in the same namespace must have matching form defaults.');
    }
    for (const child of [...root.children]) {
      if (!isDirective(child)) {
        const copy = combined.importNode(child, true);
        for (const attribute of [...root.attributes]) {
          if (attribute.namespaceURI === XMLNS && !copy.hasAttributeNS(XMLNS, attribute.localName)) {
            copy.setAttributeNS(XMLNS, attribute.name, attribute.value);
          }
        }
        if (!root.lookupNamespaceURI(null) && !copy.hasAttribute('xmlns')) copy.setAttributeNS(XMLNS, 'xmlns', '');
        combined.documentElement.append(copy);
        continue;
      }
      const kind = child.localName;
      const location = child.getAttribute('schemaLocation');
      if (child.hasAttributeNS('http://www.w3.org/XML/1998/namespace', 'base')) throw new Error('Schema xml:base is not supported.');
      if (!location || [...child.attributes].some(attribute => attribute.namespaceURI === null &&
          !(kind === 'import' ? ['schemaLocation', 'namespace', 'id'] : ['schemaLocation', 'id']).includes(attribute.name)) ||
          [...child.children].some(node => node.namespaceURI !== XSD || node.localName !== 'annotation')) {
        throw new Error(`Invalid schema ${kind}.`);
      }
      const importedNamespace = kind === 'include' ? namespace : child.getAttribute('namespace') || null;
      if (kind === 'import') {
        if (importedNamespace === namespace) throw new Error('A schema import must specify a different namespace.');
        imports.get(namespace)!.add(importedNamespace);
      }
      let target: URL;
      try { target = new URL(location, url); }
      catch { throw new Error(`Invalid schema ${kind} location.`); }
      target.hash = '';
      const key = target.href;
      if (stack.has(key)) throw new Error('Circular schema references are not supported.');
      if (seen.has(key)) {
        const previous = seen.get(key)!;
        if (previous.namespace !== importedNamespace) throw new Error(`Schema ${kind} has an unexpected target namespace.`);
        if (Object.prototype.hasOwnProperty.call(supplied, location) && supplied[location] !== previous.text) {
          throw new Error('Conflicting schema overrides for one location.');
        }
        continue;
      }
      if (seen.size + stack.size >= 101) throw new Error('Too many referenced schemas.');
      const text = Object.prototype.hasOwnProperty.call(supplied, location) ? supplied[location] :
        await loadResource('schema', key, url, headers, signal, trustedOrigin);
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      await visit(parseXMLDocument(text), key, new Set([...stack, key]), { kind, namespace: importedNamespace });
      seen.set(key, { namespace: importedNamespace, text });
    }
  };
  await visit(first, rootURL.href, new Set([rootURL.href]));
  for (const document of schemas.values()) {
    const names = new Set<string>();
    for (const child of [...document.documentElement.children]) {
      if (child.namespaceURI !== XSD || !child.hasAttribute('name')) continue;
      const space = ['simpleType', 'complexType'].includes(child.localName) ? 'type' : child.localName;
      const key = `${space}|${child.getAttribute('name')}`;
      if (names.has(key)) throw new Error('Duplicate schema declaration in referenced schemas.');
      names.add(key);
    }
  }
  return { documents: [...schemas.values()], imports };
}
