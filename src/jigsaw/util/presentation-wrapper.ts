const approvedWrappers = new WeakSet<Element>();
const surfaceElements = new Set([
  'address', 'article', 'aside', 'b', 'blockquote', 'cite', 'code', 'dd', 'dfn', 'div', 'dt', 'em',
  'figcaption', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'i',
  'kbd', 'li', 'main', 'mark', 'p', 'pre', 'q', 's', 'samp', 'section', 'small', 'span', 'strong', 'sub',
  'sup', 'td', 'th', 'time', 'u', 'var',
]);

export function isPresentationSurface(element: Element): boolean {
  return (!element.namespaceURI || element.namespaceURI === 'http://www.w3.org/1999/xhtml') &&
    surfaceElements.has(element.localName.toLowerCase()) &&
    !element.hasAttribute('contenteditable') && !element.hasAttribute('hidden') &&
    !element.hasAttribute('inert') && element.getAttribute('aria-hidden') !== 'true' &&
    !element.hasAttribute('role') && !element.hasAttribute('tabindex') &&
    !element.hasAttribute('data-editor-node-id') &&
    !element.hasAttribute('data-jigsaw-edit-attribute') && !element.hasAttribute('data-jigsaw-auto-source') &&
    !Array.from(element.attributes).some(attribute => /^on/i.test(attribute.name));
}

export function approvePresentationWrapper(element: Element): void {
  approvedWrappers.add(element);
}

export function isApprovedPresentationWrapper(element: Element): boolean {
  return approvedWrappers.has(element) && isPresentationWrapper(element);
}

export function isPresentationWrapper(element: Element): boolean {
  return isPresentationSurface(element);
}

export function presentationParts(
  root: Element,
  nodeId: (element: Element) => string | null,
  isWrapper: (element: Element) => boolean,
  allowWrappedText: (wrapper: Element) => boolean = () => true,
  ignoreIdentity: (wrapper: Element) => boolean = () => false,
): Array<string | Element> | null {
  const parts: Array<string | Element> = [];
  const appendText = (value: string) => {
    if (!value) return;
    const last = parts.length - 1;
    if (typeof parts[last] === 'string') parts[last] += value;
    else parts.push(value);
  };
  const visit = (element: Element, insideWrapper = false): boolean => {
    for (const child of Array.from(element.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE) {
        if (insideWrapper && !allowWrappedText(element) && child.textContent) return false;
        appendText(child.textContent ?? '');
      } else if (child.nodeType === Node.PROCESSING_INSTRUCTION_NODE &&
          (child as ProcessingInstruction).target === 'editor-id' && (element === root || ignoreIdentity(element))) {
        continue;
      } else if (child instanceof Element) {
        if (nodeId(child)) parts.push(child);
        else if (!isWrapper(child) ||
            (!allowWrappedText(child) && !Array.from(child.querySelectorAll('*')).some(descendant => nodeId(descendant))) ||
            !visit(child, true)) return false;
      } else return false;
    }
    return true;
  };
  return visit(root) ? parts : null;
}
