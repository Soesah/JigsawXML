export interface TextSelection { offset: number; selectionEnd?: number }

export function readTextSelection(element: HTMLElement): TextSelection | null {
  const selection = document.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  if (!range || !element.contains(range.startContainer) || !element.contains(range.endContainer)) return null;
  const prefix = range.cloneRange();
  prefix.selectNodeContents(element);
  prefix.setEnd(range.startContainer, range.startOffset);
  return { offset: prefix.toString().length,
    ...(range.collapsed ? {} : { selectionEnd: prefix.toString().length + range.toString().length }) };
}

export function restoreTextSelection(element: HTMLElement, offset: number, end = offset): void {
  const point = (position: number): [Node, number] => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let remaining = Math.max(0, position);
    let last: Node = element;
    while (walker.nextNode()) {
      last = walker.currentNode;
      if (remaining <= (last.textContent?.length ?? 0)) return [last, remaining];
      remaining -= last.textContent?.length ?? 0;
    }
    return [last, last === element ? 0 : last.textContent?.length ?? 0];
  };
  const range = document.createRange();
  range.setStart(...point(offset));
  range.setEnd(...point(end));
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}
