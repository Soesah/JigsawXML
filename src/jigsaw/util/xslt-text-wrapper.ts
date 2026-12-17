import { EDITOR_NAMESPACE } from '../core/info';
import { isPresentationSurface } from './presentation-wrapper';
import { isStaticAttributeCopy } from './xslt-attribute-copy';

const XSL = 'http://www.w3.org/1999/XSL/Transform';
const XML = 'http://www.w3.org/XML/1998/namespace';
const elementPattern = /^(?:[A-Za-z_][\w.-]*(?::(?:[A-Za-z_][\w.-]*|\*))?|\*)(?:\/(?:[A-Za-z_][\w.-]*(?::(?:[A-Za-z_][\w.-]*|\*))?|\*))*$/;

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
    if (!isPresentationSurface(wrapper)) continue;
    let parent = wrapper.parentElement;
    if (!parent) continue;
    if (parent.namespaceURI !== XSL) {
      if (!isPresentationSurface(parent)) continue;
      while (parent.parentElement && parent.parentElement.namespaceURI !== XSL) {
        parent = parent.parentElement;
        if (!isPresentationSurface(parent)) break;
      }
      if (!isPresentationSurface(parent) || !parent.parentElement) continue;
      parent = parent.parentElement;
    }
    if (parent.namespaceURI !== XSL || parent.localName !== 'template') continue;
    const content = Array.from(wrapper.childNodes).filter(node =>
      node.nodeType !== Node.TEXT_NODE || /\S/.test(node.textContent ?? ''));
    while (content[0] instanceof Element && isStaticAttributeCopy(content[0])) content.shift();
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
