import { InlineRole } from '../node-config/node-configuration';

export type RichInline = string | { role: InlineRole | 'link'; children: RichInline[]; href?: string };
export type RichBlock =
  | { kind: 'text'; role: 'paragraph' | 'codeBlock' | 'blockquote' | `heading${1 | 2 | 3 | 4 | 5 | 6}`; children: RichInline[] }
  | { kind: 'list'; role: 'bulletList' | 'orderedList'; items: RichInline[][] };

export interface RichPaste { inline?: RichInline[]; blocks?: RichBlock[] }

export class RichPasteError extends Error {}

const inlineTags: Record<string, InlineRole> = {
  b: 'bold', strong: 'bold', i: 'italic', em: 'italic', u: 'underline',
  s: 'strikethrough', strike: 'strikethrough', del: 'strikethrough',
  code: 'code', sup: 'superscript', sub: 'subscript',
};

/** Parse in an inert template: clipboard HTML is never inserted into the document. */
export function parseRichPaste(html: string): RichPaste {
  if (html.length > 1_000_000) throw new RichPasteError('Rich paste: content is too large.');
  const template = document.createElement('template');
  template.innerHTML = html;
  let count = 0;
  const fail = (message: string): never => { throw new RichPasteError(`Rich paste: ${message}`); };
  const inline = (nodes: NodeListOf<ChildNode>, depth = 0): RichInline[] => {
    if (depth > 32) return fail('content is nested too deeply.');
    const result: RichInline[] = [];
    for (const child of Array.from(nodes)) {
      if (++count > 10000) return fail('content is too large.');
      if (child.nodeType === Node.COMMENT_NODE) continue;
      if (child.nodeType === Node.TEXT_NODE) {
        if (child.textContent) result.push(child.textContent);
        continue;
      }
      if (!(child instanceof HTMLElement)) return fail('unsupported content.');
      const tag = child.localName;
      if (tag === 'br') {
        if (child.attributes.length) return fail('a line break has unsupported attributes.');
        result.push('\n');
        continue;
      }
      if (tag !== 'span' && tag !== 'a' && !inlineTags[tag]) return fail(`unsupported element <${tag}>.`);
      const styles: InlineRole[] = [];
      for (const attribute of Array.from(child.attributes)) {
        if (attribute.name === 'href' && tag === 'a') continue;
        if (attribute.name !== 'style') return fail(`unsupported attribute '${attribute.name}' on <${tag}>.`);
        const properties = new Set<string>();
        for (const declaration of attribute.value.split(';').map(value => value.trim()).filter(Boolean)) {
          const match = /^([a-z-]+)\s*:\s*([^;]+)$/i.exec(declaration);
          if (!match) return fail('unsupported inline style.');
          const property = match[1].toLowerCase();
          const value = match[2].trim().toLowerCase();
          if (properties.has(property)) return fail(`repeated style '${property}'.`);
          properties.add(property);
          if (property === 'font-weight' && (value === 'bold' || /^[6-9]00$/.test(value))) styles.push('bold');
          else if (property === 'font-style' && value === 'italic') styles.push('italic');
          else if (property === 'text-decoration' || property === 'text-decoration-line') {
            const parts = value.split(/\s+/);
            if (parts.some(part => part !== 'underline' && part !== 'line-through')) return fail('unsupported text decoration.');
            if (parts.includes('underline')) styles.push('underline');
            if (parts.includes('line-through')) styles.push('strikethrough');
          } else if (property === 'vertical-align' && (value === 'super' || value === 'sub')) {
            styles.push(value === 'super' ? 'superscript' : 'subscript');
          } else return fail(`unsupported style '${property}'.`);
        }
      }
      let children = inline(child.childNodes, depth + 1);
      if (tag === 'a') {
        const href = child.getAttribute('href');
        if (href === null) return fail('a link has no destination.');
        children = [{ role: 'link', href, children }];
      } else if (inlineTags[tag]) children = [{ role: inlineTags[tag], children }];
      for (const role of [...new Set(styles)].filter(role => role !== inlineTags[tag])) children = [{ role, children }];
      result.push(...children);
    }
    return result;
  };
  const blocks: RichBlock[] = [];
  let pending: ChildNode[] = [];
  const flush = () => {
    if (pending.length && pending.some(item => item.nodeType !== Node.COMMENT_NODE &&
        (item.nodeType !== Node.TEXT_NODE || /[^ \t\r\n]/.test(item.textContent ?? '')))) {
      const holder = document.createElement('template');
      pending.forEach(item => holder.content.append(item.cloneNode(true)));
      blocks.push({ kind: 'text', role: 'paragraph', children: inline(holder.content.childNodes) });
    }
    pending = [];
  };
  const walk = (nodes: NodeListOf<ChildNode>, depth = 0): void => {
    if (depth > 32) fail('content is nested too deeply.');
    for (const child of Array.from(nodes)) {
      if (++count > 10000) fail('content is too large.');
      if (child instanceof HTMLElement && (child.localName === 'div' || child.localName === 'section')) {
        if (child.attributes.length) fail(`unsupported attributes on <${child.localName}>.`);
        flush();
        walk(child.childNodes, depth + 1);
        flush();
      } else if (child instanceof HTMLElement && /^(p|h[1-6]|pre|blockquote|ul|ol)$/.test(child.localName)) {
        flush();
        if (child.attributes.length) fail(`unsupported attributes on <${child.localName}>.`);
        if (child.localName === 'ul' || child.localName === 'ol') {
          const items: RichInline[][] = [];
          for (const item of Array.from(child.childNodes)) {
            if (item.nodeType === Node.COMMENT_NODE || (item.nodeType === Node.TEXT_NODE &&
                !/[^ \t\r\n]/.test(item.textContent ?? ''))) continue;
            if (!(item instanceof HTMLElement) || item.localName !== 'li' || item.attributes.length) {
              fail('lists must contain plain list items.');
            }
            items.push(inline(item.childNodes));
          }
          if (!items.length) fail('an empty list cannot be mapped.');
          blocks.push({ kind: 'list', role: child.localName === 'ul' ? 'bulletList' : 'orderedList', items });
        } else {
          const role: Extract<RichBlock, { kind: 'text' }>['role'] =
            child.localName === 'p' ? 'paragraph' : child.localName === 'pre' ? 'codeBlock'
            : child.localName === 'blockquote' ? 'blockquote'
              : `heading${child.localName.slice(1)}` as `heading${1 | 2 | 3 | 4 | 5 | 6}`;
          const code = child.localName === 'pre' && child.childNodes.length === 1 &&
            child.firstElementChild?.localName === 'code' && !child.firstElementChild.attributes.length
            ? child.firstElementChild : null;
          blocks.push({ kind: 'text', role, children: inline(code?.childNodes ?? child.childNodes) });
        }
      } else pending.push(child);
    }
  };
  const hasBlocks = Array.from(template.content.querySelectorAll('p,div,section,h1,h2,h3,h4,h5,h6,pre,blockquote,ul,ol')).length > 0;
  if (!hasBlocks) return { inline: inline(template.content.childNodes) };
  walk(template.content.childNodes);
  flush();
  if (!blocks.length) fail('there is no mappable content.');
  return { blocks };
}
