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
  const isDirective = (element: Element) => element.namespaceURI === XSD && ['include', 'import', 'redefine'].includes(element.localName);
  if (![...first.documentElement.children].some(isDirective)) return null;
  const schemas = new Map<Namespace, Document>();
  const imports = new Map<Namespace, Set<Namespace>>();
  const seen = new Map<string, { namespace: Namespace; text: string }>();
  const form = (root: Element, name: string) => root.getAttribute(name) || 'unqualified';
  const rootURL = new URL(base);
  rootURL.hash = '';
  let redefinitionId = 0;

  const copyDeclaration = (combined: Document, child: Element): Element => {
    const copy = combined.importNode(child, true);
    for (let ancestor = child.parentElement; ancestor; ancestor = ancestor.parentElement) {
      for (const attribute of [...ancestor.attributes]) {
        if (attribute.namespaceURI === XMLNS && !copy.hasAttributeNS(XMLNS, attribute.localName)) {
          copy.setAttributeNS(XMLNS, attribute.name, attribute.value);
        }
      }
    }
    if (!child.lookupNamespaceURI(null) && !copy.hasAttribute('xmlns')) copy.setAttributeNS(XMLNS, 'xmlns', '');
    return copy;
  };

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
      !['qualified', 'unqualified'].includes(form(root, name)) ||
      (namespace !== null && form(root, name) !== form(combined!.documentElement, name)))) {
      throw new Error('Schemas in the same namespace must have matching form defaults.');
    }
    for (const child of [...root.children]) {
      if (!isDirective(child)) {
        combined.documentElement.append(copyDeclaration(combined, child));
        continue;
      }
      const kind = child.localName;
      const location = child.getAttribute('schemaLocation');
      if (child.hasAttributeNS('http://www.w3.org/XML/1998/namespace', 'base')) throw new Error('Schema xml:base is not supported.');
      if ((!location && (kind !== 'import' || child.hasAttribute('schemaLocation'))) ||
          [...child.attributes].some(attribute => attribute.namespaceURI === null &&
          !(kind === 'import' ? ['schemaLocation', 'namespace', 'id'] : ['schemaLocation', 'id']).includes(attribute.name)) ||
          [...child.children].some(node => node.namespaceURI !== XSD ||
            !(kind === 'redefine' ? ['annotation', 'group', 'attributeGroup'] : ['annotation']).includes(node.localName))) {
        throw new Error(`Invalid schema ${kind}.`);
      }
      const importedNamespace = kind !== 'import' ? namespace : child.getAttribute('namespace') || null;
      if (kind === 'import') {
        if (importedNamespace === namespace) throw new Error('A schema import must specify a different namespace.');
        imports.get(namespace)!.add(importedNamespace);
      }
      if (location === null) continue;
      let target: URL;
      try { target = new URL(location, url); }
      catch { throw new Error(`Invalid schema ${kind} location.`); }
      target.hash = '';
      const key = target.href;
      if (stack.has(key)) throw new Error('Circular schema references are not supported.');
      if (seen.has(key)) {
        if (kind === 'redefine') throw new Error('Redefining an already included schema is not supported.');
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
      const referenced = parseXMLDocument(text);
      if (kind === 'redefine' && [...referenced.documentElement.children].some(isDirective)) {
        throw new Error('Redefining a schema with dependencies is not supported.');
      }
      await visit(referenced, key, new Set([...stack, key]), { kind, namespace: importedNamespace });
      seen.set(key, { namespace: importedNamespace, text });
      if (kind === 'redefine') {
        for (const declaration of [...child.children].filter(element => element.localName !== 'annotation')) {
          const name = declaration.getAttribute('name');
          const originals = [...referenced.documentElement.children].filter(element =>
            element.namespaceURI === XSD && element.localName === declaration.localName && element.getAttribute('name') === name);
          const targets = [...combined.documentElement.children].filter(element =>
            element.namespaceURI === XSD && element.localName === declaration.localName && element.getAttribute('name') === name);
          if (!name || originals.length !== 1 || targets.length !== 1) throw new Error('Invalid schema redefinition target.');
          const replacement = copyDeclaration(combined, declaration);
          const refs = [...replacement.getElementsByTagNameNS(XSD, declaration.localName)].filter(element => {
            const ref = element.getAttribute('ref');
            if (!ref) return false;
            const parts = ref.split(':');
            return parts.length <= 2 && parts.every(Boolean) && parts.at(-1) === name &&
              (element.lookupNamespaceURI(parts.length === 2 ? parts[0] : null) || null) === namespace;
          });
          if (refs.length !== 1 ||
              (declaration.localName === 'attributeGroup' && refs[0].parentElement !== replacement) ||
              (declaration.localName === 'group' && (refs[0].parentElement?.parentElement !== replacement ||
                !['sequence', 'choice'].includes(refs[0].parentElement?.localName ?? '') ||
                !['1', null].includes(refs[0].getAttribute('minOccurs')) ||
                !['1', null].includes(refs[0].getAttribute('maxOccurs'))))) {
            throw new Error('Unsupported schema redefinition.');
          }
          const originalName = `__jigsaw_redefined_${++redefinitionId}_${name}`;
          const ref = refs[0].getAttribute('ref')!;
          refs[0].setAttribute('ref', ref.includes(':') ? `${ref.split(':')[0]}:${originalName}` : originalName);
          targets[0].setAttribute('name', originalName);
          combined.documentElement.append(replacement);
        }
      }
    }
  };
  await visit(first, rootURL.href, new Set([rootURL.href]));
  for (const namespaces of imports.values()) {
    if ([...namespaces].some(namespace => !schemas.has(namespace))) {
      throw new Error('A schema import without a location requires an explicitly supplied schema for that namespace.');
    }
  }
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
