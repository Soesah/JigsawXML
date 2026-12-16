import { EDITOR_NAMESPACE } from '../core/info';

const XSL = 'http://www.w3.org/1999/XSL/Transform';
const XML = 'http://www.w3.org/XML/1998/namespace';
const attribute = '@[A-Za-z_][\\w.-]*(?::[A-Za-z_][\\w.-]*)?';
const attributeUnion = new RegExp(`^\\s*${attribute}(?:\\s*\\|\\s*${attribute})*\\s*$`);

export function isStaticAttributeCopy(node: Element): boolean {
  if (node.namespaceURI !== XSL || node.localName !== 'copy-of' ||
      Array.from(node.attributes).some(attribute =>
        attribute.namespaceURI !== 'http://www.w3.org/2000/xmlns/' && attribute.name !== 'select')) return false;
  const select = node.getAttribute('select') ?? '';
  return attributeUnion.test(select) && !select.split('|').some(part => {
    const name = part.trim().slice(1);
    const prefix = name.includes(':') ? name.split(':')[0] : null;
    return prefix !== null && node.lookupNamespaceURI(prefix) === EDITOR_NAMESPACE;
  });
}

/** Place the editor marker after statically known leading attribute copies. */
export function markAttributeCopyOutputs(stylesheet: Document): void {
  if (Array.from(stylesheet.getElementsByTagName('*')).some(element =>
    element.hasAttribute('extension-element-prefixes') || element.hasAttributeNS(XSL, 'extension-element-prefixes'))) return;
  const instructions = ['attribute', 'copy', 'copy-of'].flatMap(name =>
    Array.from(stylesheet.getElementsByTagNameNS(XSL, name)));
  const literalAncestor = (node: Element): boolean => {
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      if (parent.namespaceURI !== XSL) return true;
    }
    return false;
  };
  if (instructions.some(instruction => !literalAncestor(instruction))) return;
  for (const template of Array.from(stylesheet.getElementsByTagNameNS(XSL, 'template'))) {
    for (const output of Array.from(template.children)) {
      if (output.namespaceURI === XSL || output.hasAttributeNS(EDITOR_NAMESPACE, 'attribute-copy-output')) continue;
      let preservesWhitespace = false;
      for (let ancestor: Element | null = output; ancestor; ancestor = ancestor.parentElement) {
        if (ancestor.getAttributeNS(XML, 'space') === 'preserve') preservesWhitespace = true;
      }
      if (preservesWhitespace) continue;
      const leading: Element[] = [];
      for (const node of Array.from(output.childNodes)) {
        if (node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()) continue;
        if (!(node instanceof Element) || !isStaticAttributeCopy(node)) break;
        leading.push(node);
      }
      if (!leading.length || instructions.some(instruction =>
        output.contains(instruction) && !leading.includes(instruction))) continue;
      const marker = stylesheet.createElementNS(XSL, 'xsl:processing-instruction');
      marker.setAttribute('name', 'editor-id');
      const apply = stylesheet.createElementNS(XSL, 'xsl:apply-templates');
      apply.setAttribute('select', '@editor:node-id');
      marker.append(apply);
      leading[leading.length - 1].after(marker);
      output.setAttributeNS(EDITOR_NAMESPACE, 'editor:attribute-copy-output', 'true');
    }
  }
}
