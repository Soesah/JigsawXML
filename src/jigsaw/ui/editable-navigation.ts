import { readTextSelection, restoreTextSelection } from '../util/text-selection';

const targetSelector = '[data-editor-node-id][contenteditable="true"], ' +
  '[data-jigsaw-attribute-owner], [data-jigsaw-attribute-action]';

function isTextTarget(element: HTMLElement): boolean {
  return element.getAttribute('contenteditable') === 'true' ||
    element.getAttribute('contenteditable') === 'plaintext-only';
}

export function editableTargets(content: HTMLElement): HTMLElement[] {
  return Array.from(content.querySelectorAll<HTMLElement>(targetSelector)).filter(element => {
    if (element.matches(':disabled') || element.closest('[hidden], [aria-hidden="true"]') ||
        getComputedStyle(element).visibility !== 'visible' || !element.getClientRects().length) return false;
    for (let ancestor: HTMLElement | null = element; ancestor && ancestor !== content; ancestor = ancestor.parentElement) {
      if (getComputedStyle(ancestor).opacity === '0') return false;
    }
    if (!element.matches('[data-editor-node-id]')) return true;
    const ancestor = element.parentElement?.closest<HTMLElement>('[contenteditable]');
    return ancestor?.getAttribute('contenteditable') !== 'true';
  });
}

function textRects(element: HTMLElement): DOMRect[] {
  if (!isTextTarget(element)) return [element.getBoundingClientRect()];
  const rects: DOMRect[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const range = document.createRange();
    range.selectNodeContents(walker.currentNode);
    rects.push(...Array.from(range.getClientRects()).filter(rect => rect.height > 0));
  }
  return rects.length ? rects : [element.getBoundingClientRect()];
}

function caretRect(element: HTMLElement, range: Range): DOMRect {
  const rect = range.getBoundingClientRect();
  if (rect.height > 0) return rect;
  const node = range.startContainer;
  if (node.nodeType === Node.TEXT_NODE && node.textContent?.length) {
    const position = range.startOffset;
    const probe = range.cloneRange();
    const start = position === node.textContent.length ? Math.max(0, position - 1) : position;
    probe.setStart(node, start);
    probe.setEnd(node, Math.min(node.textContent.length, start + 1));
    const character = probe.getBoundingClientRect();
    if (character.height > 0) {
      const end = position === node.textContent.length;
      const rtl = getComputedStyle(element).direction === 'rtl';
      const x = end !== rtl ? character.right : character.left;
      return new DOMRect(x, character.top, 0, character.height);
    }
  }
  return element.getBoundingClientRect();
}

function verticalDistance(current: DOMRect, candidate: DOMRect, direction: -1 | 1): number | null {
  const delta = (candidate.top + candidate.bottom - current.top - current.bottom) / 2;
  return direction * delta > Math.min(current.height, candidate.height) / 2 ? Math.abs(delta) : null;
}

function horizontalDistance(rect: DOMRect, x: number): number {
  return x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
}

function focusAt(element: HTMLElement, offset: number): void {
  element.focus({ preventScroll: true });
  if (isTextTarget(element)) restoreTextSelection(element, offset);
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function focusAtPosition(element: HTMLElement, line: DOMRect, x: number): void {
  if (!isTextTarget(element)) { focusAt(element, 0); return; }
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let base = 0;
  let bestOffset = 0;
  let bestDistance = Infinity;
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent ?? '';
    const range = document.createRange();
    const offsets = typeof Intl.Segmenter === 'function'
      ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map(segment => segment.index)
      : Array.from(text).reduce<number[]>((positions, character) => {
        positions.push((positions.at(-1) ?? 0) + character.length);
        return positions;
      }, [0]);
    if (offsets.at(-1) !== text.length) offsets.push(text.length);
    for (const offset of offsets) {
      range.setStart(walker.currentNode, offset);
      range.collapse(true);
      const rect = range.getBoundingClientRect();
      if (!rect.height || Math.abs((rect.top + rect.bottom - line.top - line.bottom) / 2) >
          Math.max(rect.height, line.height) / 2) continue;
      const distance = Math.abs(rect.left - x);
      if (distance < bestDistance) { bestDistance = distance; bestOffset = base + offset; }
    }
    base += text.length;
  }
  focusAt(element, bestOffset);
}

/** Installs navigation on the editing surface, not on the editor chrome. */
export function installEditableNavigation(content: HTMLElement): void {
  let composing = false;
  content.addEventListener('compositionstart', () => { composing = true; }, true);
  content.addEventListener('compositionend', () => { composing = false; }, true);
  content.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || composing ||
        event.shiftKey || event.altKey || event.ctrlKey || event.metaKey ||
        !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) ||
        !(event.target instanceof Element) || event.target.closest('input, textarea, select')) return;
    const targets = editableTargets(content);
    const target = event.target.closest<HTMLElement>(targetSelector);
    if (!target) return;
    const source = targets.find(element => element === target || element.contains(target));
    if (!source) return;
    const index = targets.indexOf(source);
    const selection = document.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (isTextTarget(source) && (!range || !range.collapsed || !source.contains(range.startContainer))) return;
    const selected = isTextTarget(source) ? readTextSelection(source) : null;
    const direction: -1 | 1 = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      if (selected && (direction < 0 ? selected.offset !== 0 : selected.offset !== (source.textContent ?? '').length)) return;
      const next = targets[index + direction];
      if (!next) return;
      event.preventDefault();
      event.stopPropagation();
      focusAt(next, direction < 0 ? (next.textContent ?? '').length : 0);
      return;
    }
    // Choice controls already use Up/Down to open their menus.
    if (source instanceof HTMLButtonElement) return;
    const current = isTextTarget(source) && range ? caretRect(source, range) : source.getBoundingClientRect();
    if (textRects(source).some(rect => verticalDistance(current, rect, direction) !== null)) return;
    const x = current.left;
    let best: { element: HTMLElement; rect: DOMRect; vertical: number; horizontal: number } | undefined;
    for (const element of targets) {
      if (element === source) continue;
      for (const rect of textRects(element)) {
        const vertical = verticalDistance(current, rect, direction);
        if (vertical === null) continue;
        const horizontal = horizontalDistance(rect, x);
        if (!best || vertical < best.vertical - 1 ||
            (Math.abs(vertical - best.vertical) <= 1 && horizontal < best.horizontal)) {
          best = { element, rect, vertical, horizontal };
        }
      }
    }
    const next = best?.element ?? targets[index + direction];
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    if (best) focusAtPosition(next, best.rect, x);
    else focusAt(next, direction < 0 ? (next.textContent ?? '').length : 0);
  }, true);
}
