import { parseXMLDocument } from '../util/dom.util';

const XSD = 'http://www.w3.org/2001/XMLSchema';
const XMLNS = 'http://www.w3.org/2000/xmlns/';

/** Resolves only explicitly supplied same-namespace includes; never fetches resources. */
export function resolveSchemaIncludes(schema: Document, resources: Readonly<Record<string, string>> = {}): Document {
  const result = schema.cloneNode(true) as Document;
  const main = result.documentElement;
  if (main.namespaceURI !== XSD || main.localName !== 'schema') return result;
  const namespace = main.getAttribute('targetNamespace') || null;
  const form = (root: Element, name: string) => root.getAttribute(name) || 'unqualified';
  const seen = new Set<string>();
  let usedIncludes = false;

  const expand = (root: Element, stack: string[]): void => {
    if (root.namespaceURI !== XSD || root.localName !== 'schema') throw new Error('Included resource is not an XML Schema.');
    if ((root.getAttribute('targetNamespace') || null) !== namespace ||
        ['elementFormDefault', 'attributeFormDefault'].some(name =>
          !['qualified', 'unqualified'].includes(form(root, name)) || form(root, name) !== form(main, name))) {
      throw new Error('Included schemas must have the same target namespace and form defaults.');
    }
    if (root !== main && [...root.attributes].some(attribute =>
      attribute.namespaceURI === null && !['targetNamespace', 'elementFormDefault', 'attributeFormDefault', 'id', 'version'].includes(attribute.name))) {
      throw new Error('Unsupported included schema defaults.');
    }
    for (const include of [...root.children].filter(child => child.namespaceURI === XSD && child.localName === 'include')) {
      usedIncludes = true;
      const location = include.getAttribute('schemaLocation');
      if (!location || [...include.attributes].some(attribute => attribute.namespaceURI === null &&
          !['schemaLocation', 'id'].includes(attribute.name)) ||
          [...include.children].some(child => child.namespaceURI !== XSD || child.localName !== 'annotation')) {
        throw new Error('Invalid schema include.');
      }
      if (stack.includes(location)) throw new Error('Circular schema include is not supported.');
      if (seen.has(location)) { include.remove(); continue; }
      if (seen.size + stack.length >= 100) throw new Error('Too many schema includes.');
      if (!Object.prototype.hasOwnProperty.call(resources, location)) {
        throw new Error('A schema include was not supplied by the host.');
      }
      const included = parseXMLDocument(resources[location]);
      expand(included.documentElement, [...stack, location]);
      seen.add(location);
      for (const declaration of [...included.documentElement.children]) {
        const copy = root.ownerDocument.importNode(declaration, true);
        for (const attribute of [...included.documentElement.attributes]) {
          if (attribute.namespaceURI === XMLNS && !copy.hasAttributeNS(XMLNS, attribute.localName)) {
            copy.setAttributeNS(XMLNS, attribute.name, attribute.value);
          }
        }
        if (!included.documentElement.lookupNamespaceURI(null) && !copy.hasAttribute('xmlns')) {
          copy.setAttributeNS(XMLNS, 'xmlns', '');
        }
        root.insertBefore(copy, include);
      }
      include.remove();
    }
  };
  expand(main, []);
  if (usedIncludes) {
    const names = new Set<string>();
    for (const child of [...main.children]) {
      if (child.namespaceURI !== XSD || !child.hasAttribute('name')) continue;
      const space = ['simpleType', 'complexType'].includes(child.localName) ? 'type' : child.localName;
      const key = `${space}|${child.getAttribute('name')}`;
      if (names.has(key)) throw new Error('Duplicate schema declaration in included schemas.');
      names.add(key);
    }
  }
  return result;
}
