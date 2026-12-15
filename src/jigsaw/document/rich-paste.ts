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
const transparentInlineTags = new Set(['span', 'font', 'o:p']);
const clipboardMetadataTags = new Set(['meta', 'link', 'style', 'base', 'title']);

function styleRoles(element: HTMLElement): InlineRole[] {
  const roles: InlineRole[] = [];
  for (const declaration of (element.getAttribute('style') ?? '').split(';')) {
    const match = /^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i.exec(declaration);
    if (!match) continue;
    const property = match[1].toLowerCase();
    const value = match[2].replace(/\s*!important\s*$/i, '').toLowerCase();
    if (property === 'font-weight' && (value === 'bold' || /^[6-9]00$/.test(value))) roles.push('bold');
    else if (property === 'font-style' && value === 'italic') roles.push('italic');
    else if (property === 'text-decoration' || property === 'text-decoration-line') {
      const parts = value.split(/\s+/);
      if (parts.includes('underline')) roles.push('underline');
      if (parts.includes('line-through')) roles.push('strikethrough');
    } else if (property === 'vertical-align' && (value === 'super' || value === 'sub')) {
      roles.push(value === 'super' ? 'superscript' : 'subscript');
    }
  }
  return [...new Set(roles)];
}

function decorate(parts: RichInline[], roles: InlineRole[]): RichInline[] {
  return parts.length ? roles.reduce<RichInline[]>((children, role) => [{ role, children }], parts) : parts;
}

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
      if (clipboardMetadataTags.has(tag)) continue;
      if (tag === 'br') {
        result.push('\n');
        continue;
      }
      if (!transparentInlineTags.has(tag) && tag !== 'a' && !inlineTags[tag]) return fail(`unsupported element <${tag}>.`);
      let children = inline(child.childNodes, depth + 1);
      if (tag === 'a') {
        const href = child.getAttribute('href');
        if (href !== null) {
          if (/[\u0000-\u001f\u007f]/.test(href) ||
              (/^\s*[a-z][a-z0-9+.-]*:/i.test(href) && !/^\s*(https?|mailto|tel):/i.test(href))) {
            return fail('a link has an unsafe destination.');
          }
          children = [{ role: 'link', href, children }];
        }
      } else if (inlineTags[tag]) children = [{ role: inlineTags[tag], children }];
      result.push(...decorate(children, styleRoles(child).filter(role => role !== inlineTags[tag])));
    }
    return result;
  };
  const blocks: RichBlock[] = [];
  let pending: ChildNode[] = [];
  const flush = (styles: InlineRole[]) => {
    if (pending.length && pending.some(item => item.nodeType !== Node.COMMENT_NODE &&
        (item.nodeType !== Node.TEXT_NODE || /[^ \t\r\n]/.test(item.textContent ?? '')))) {
      const holder = document.createElement('template');
      pending.forEach(item => holder.content.append(item.cloneNode(true)));
      blocks.push({ kind: 'text', role: 'paragraph', children: decorate(inline(holder.content.childNodes), styles) });
    }
    pending = [];
  };
  const walk = (nodes: NodeListOf<ChildNode>, depth = 0, inherited: InlineRole[] = []): void => {
    if (depth > 32) fail('content is nested too deeply.');
    for (const child of Array.from(nodes)) {
      if (++count > 10000) fail('content is too large.');
      if (child instanceof HTMLElement && clipboardMetadataTags.has(child.localName)) {
        continue;
      } else if (child instanceof HTMLElement && (child.localName === 'div' || child.localName === 'section')) {
        flush(inherited);
        walk(child.childNodes, depth + 1, [...new Set([...inherited, ...styleRoles(child)])]);
        flush(inherited);
      } else if (child instanceof HTMLElement && /^(p|h[1-6]|pre|blockquote|ul|ol)$/.test(child.localName)) {
        flush(inherited);
        const styles = [...new Set([...inherited, ...styleRoles(child)])];
        if (child.localName === 'ul' || child.localName === 'ol') {
          const items: RichInline[][] = [];
          for (const item of Array.from(child.childNodes)) {
            if (item.nodeType === Node.COMMENT_NODE || (item.nodeType === Node.TEXT_NODE &&
                !/[^ \t\r\n]/.test(item.textContent ?? ''))) continue;
            if (!(item instanceof HTMLElement) || item.localName !== 'li') return fail('lists must contain plain list items.');
            const significant = Array.from(item.childNodes).filter(node => node.nodeType !== Node.COMMENT_NODE &&
              (node.nodeType !== Node.TEXT_NODE || /[^ \t\r\n]/.test(node.textContent ?? '')));
            const wrapper = significant.length === 1 && significant[0] instanceof HTMLElement &&
              ['p', 'div'].includes(significant[0].localName) ? significant[0] : null;
            const itemStyles = [...new Set([...styles, ...styleRoles(item), ...(wrapper ? styleRoles(wrapper) : [])])];
            items.push(decorate(inline(wrapper?.childNodes ?? item.childNodes), itemStyles));
          }
          if (!items.length) fail('an empty list cannot be mapped.');
          blocks.push({ kind: 'list', role: child.localName === 'ul' ? 'bulletList' : 'orderedList', items });
        } else {
          const role: Extract<RichBlock, { kind: 'text' }>['role'] =
            child.localName === 'p' ? 'paragraph' : child.localName === 'pre' ? 'codeBlock'
            : child.localName === 'blockquote' ? 'blockquote'
              : `heading${child.localName.slice(1)}` as `heading${1 | 2 | 3 | 4 | 5 | 6}`;
          const code = child.localName === 'pre' && child.childNodes.length === 1 &&
            child.firstElementChild?.localName === 'code'
            ? child.firstElementChild : null;
          blocks.push({ kind: 'text', role, children: decorate(inline(code?.childNodes ?? child.childNodes), styles) });
        }
      } else pending.push(child);
    }
  };
  const hasBlocks = Array.from(template.content.querySelectorAll('p,div,section,h1,h2,h3,h4,h5,h6,pre,blockquote,ul,ol')).length > 0;
  if (!hasBlocks) return { inline: inline(template.content.childNodes) };
  walk(template.content.childNodes);
  flush([]);
  if (!blocks.length) fail('there is no mappable content.');
  return { blocks };
}
