import { EDITOR_NAMESPACE } from '../core/info';

const XSL = 'http://www.w3.org/1999/XSL/Transform';
const XML = 'http://www.w3.org/XML/1998/namespace';
const elementPattern = /^(?:[A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?|\*)(?:\/(?:[A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?|\*))*$/;

export function markTextWrappers(stylesheet: Document, token: string): void {
  const elements = Array.from(stylesheet.getElementsByTagName('*'));
  if (elements.some(element => element.hasAttributeNS(EDITOR_NAMESPACE, 'text-wrapper'))) {
    throw new Error('The stylesheet uses reserved Jigsaw enrichment metadata.');
  }
  if (elements.some(element => element.getAttributeNS(XML, 'space') === 'preserve')) return;
  const top = Array.from(stylesheet.documentElement.children);
  if (top.some(element => element.namespaceURI === XSL && ['include', 'import', 'namespace-alias'].includes(element.localName))) return;
  const builtinTextDispatch = top.filter(element =>
    element.namespaceURI === XSL && element.localName === 'template' &&
    element.hasAttribute('match') && !element.hasAttribute('mode'))
    .every(template => template.getAttribute('match')!.split('|').every(part => {
      const pattern = part.trim();
      return pattern === '/' || /^@[A-Za-z_][\w.:-]*$/.test(pattern) || elementPattern.test(pattern);
    }));

  for (const wrapper of elements) {
    if (wrapper.namespaceURI && wrapper.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
    if (!['p', 'div', 'span'].includes(wrapper.localName.toLowerCase())) continue;
    const parent = wrapper.parentElement;
    if (!parent || !parent.parentElement || parent.parentElement.namespaceURI !== XSL ||
        parent.parentElement.localName !== 'template' ||
        (parent.namespaceURI && parent.namespaceURI !== 'http://www.w3.org/1999/xhtml')) continue;
    const content = Array.from(wrapper.childNodes).filter(node =>
      node.nodeType !== Node.TEXT_NODE || /\S/.test(node.textContent ?? ''));
    if (content.length !== 1 || !(content[0] instanceof Element)) continue;
    const instruction = content[0];
    if (instruction.namespaceURI !== XSL || instruction.childNodes.length) continue;
    const attrs = Array.from(instruction.attributes).filter(attribute => attribute.namespaceURI !== 'http://www.w3.org/2000/xmlns/');
    const select = instruction.getAttribute('select')?.trim();
    const identityApply = builtinTextDispatch && instruction.localName === 'apply-templates' &&
      (!select || select === 'node()') && attrs.every(attribute => attribute.name === 'select');
    const identityValue = instruction.localName === 'value-of' && select === '.' &&
      attrs.every(attribute => attribute.name === 'select');
    if (identityApply || identityValue) wrapper.setAttributeNS(EDITOR_NAMESPACE, 'editor:text-wrapper', token);
  }
}
