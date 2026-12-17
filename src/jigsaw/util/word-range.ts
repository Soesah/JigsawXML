export function wordRangeAtCaret(element: Element, range: Range,
  isBlock: (element: Element) => boolean): { start: number; end: number } | null {
  const texts: { start: number; end: number; offset: number }[] = [];
  let value = '';
  let offset = 0;
  let caret = -1;
  const collect = (current: Node): void => {
    if (current instanceof Text) {
      if (current === range.startContainer) caret = value.length + range.startOffset;
      texts.push({ start: value.length, end: value.length + current.length, offset });
      value += current.data;
      offset += current.length;
      return;
    }
    if (current instanceof Element && current !== element &&
        (current.matches('br, hr, img, input, textarea, select') ||
          current.getAttribute('contenteditable') === 'false' || isBlock(current))) {
      value += '\n';
      offset += current.textContent?.length ?? 0;
      return;
    }
    current.childNodes.forEach((child, index) => {
      if (current === range.startContainer && range.startOffset === index) caret = value.length;
      collect(child);
    });
    if (current === range.startContainer && range.startOffset === current.childNodes.length) caret = value.length;
  };
  collect(element);
  if (caret < 0 || (caret > 0 && /[\uD800-\uDBFF]/.test(value[caret - 1]) &&
      /[\uDC00-\uDFFF]/.test(value[caret] ?? ''))) return null;

  const words: { start: number; end: number }[] = [];
  if (typeof Intl.Segmenter === 'function') {
    for (const segment of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(value)) {
      if (segment.isWordLike) words.push({ start: segment.index, end: segment.index + segment.segment.length });
    }
  } else {
    for (const match of value.matchAll(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu)) {
      words.push({ start: match.index, end: match.index + match[0].length });
    }
  }
  const candidates = words.filter(word => word.start <= caret && caret <= word.end);
  if (candidates.length !== 1) return null;
  const word = candidates[0];
  const first = texts.find(text => text.start <= word.start && word.start < text.end);
  const last = texts.find(text => text.start < word.end && word.end <= text.end);
  return first && last ? {
    start: first.offset + word.start - first.start,
    end: last.offset + word.end - last.start,
  } : null;
}
