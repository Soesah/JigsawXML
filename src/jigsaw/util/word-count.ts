import { ComplexNode } from '../document/elements/complex-node';
import { isElement, isText } from '../document/elements/complex-node-base';

export function countDocumentWords(root: ComplexNode, locale?: string): { words: number; approximate: boolean } {
  const text = (node: ComplexNode): string => {
    const parts = node.childNodes.flatMap((child) =>
      isText(child) ? [child.value] : isElement(child) ? [text(child)] : []);
    return node.mixed || !node.schema.isComplexType ? parts.join('') : parts.join(' ');
  };
  const value = text(root).replaceAll('\u200b', '');
  if (typeof Intl.Segmenter === 'function') {
    const segments = new Intl.Segmenter(locale, { granularity: 'word' }).segment(value);
    let words = 0;
    for (const segment of segments) {
      if (segment.isWordLike || /[\p{L}\p{N}]/u.test(segment.segment)) words++;
    }
    return { words, approximate: false };
  }
  return { words: value.match(/[\p{L}\p{N}\p{M}]+(?:['’][\p{L}\p{N}\p{M}]+)*/gu)?.length ?? 0, approximate: true };
}
