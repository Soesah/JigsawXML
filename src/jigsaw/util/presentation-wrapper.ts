const approvedWrappers = new WeakSet<Element>();

export function approvePresentationWrapper(element: Element): void {
  approvedWrappers.add(element);
}

export function isApprovedPresentationWrapper(element: Element): boolean {
  return approvedWrappers.has(element) && isPresentationWrapper(element);
}

export function isPresentationWrapper(element: Element): boolean {
  return (!element.namespaceURI || element.namespaceURI === 'http://www.w3.org/1999/xhtml') &&
    ['span', 'div', 'p'].includes(element.localName.toLowerCase()) &&
    !element.hasAttribute('contenteditable') && !element.hasAttribute('hidden') &&
    element.getAttribute('aria-hidden') !== 'true' &&
    !element.hasAttribute('role') && !element.hasAttribute('tabindex') &&
    !element.hasAttribute('data-editor-node-id') &&
    !element.hasAttribute('data-jigsaw-edit-attribute') && !element.hasAttribute('data-jigsaw-auto-source');
}

export function presentationParts(
  root: Element,
  nodeId: (element: Element) => string | null,
  isWrapper: (element: Element) => boolean,
  allowWrappedText: (wrapper: Element) => boolean = () => true,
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
          (child as ProcessingInstruction).target === 'editor-id' && element === root) {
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
