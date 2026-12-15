import { InlineRole } from '../node-config/node-configuration';

export type RichInline = string | { role: InlineRole | 'link'; children: RichInline[]; href?: string };
export interface RichTableCell { header: boolean; colspan: number; rowspan: number; children: RichInline[] }
export interface RichList {
  kind: 'list';
  role: 'bulletList' | 'orderedList';
  items: ({ kind: 'inline'; children: RichInline[] } | RichList)[][];
}
export type RichBlock =
  | { kind: 'text'; role: 'paragraph' | 'codeBlock' | 'blockquote' | `heading${1 | 2 | 3 | 4 | 5 | 6}`; children: RichInline[] }
  | RichList
  | { kind: 'table'; groups: { header: boolean; rows: RichTableCell[][] }[]; valid: boolean };

export interface RichPaste { inline?: RichInline[]; blocks?: RichBlock[] }

export class RichPasteError extends Error {}

export function flattenRichListItem(item: RichList['items'][number]): RichInline[] {
  const parts: RichInline[] = [];
  let previousList = false;
  for (const part of item) {
    if (part.kind === 'inline') {
      if (previousList && part.children.length) parts.push('\n');
      parts.push(...part.children);
      if (part.children.length) previousList = false;
    } else {
      if (parts.length) parts.push('\n');
      part.items.forEach((nested, index) => {
        if (index) parts.push('\n');
        parts.push(...flattenRichListItem(nested));
      });
      previousList = true;
    }
  }
  return parts;
}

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
  const parseList = (element: HTMLElement, depth: number, inherited: InlineRole[]): RichList => {
    if (depth > 32) return fail('content is nested too deeply.');
    const styles = [...new Set([...inherited, ...styleRoles(element)])];
    const items: RichList['items'] = [];
    for (const item of Array.from(element.childNodes)) {
      if (++count > 10000) return fail('content is too large.');
      if (item.nodeType === Node.COMMENT_NODE || (item.nodeType === Node.TEXT_NODE &&
          !/[^ \t\r\n]/.test(item.textContent ?? ''))) continue;
      if (!(item instanceof HTMLElement) || item.localName !== 'li') return fail('lists must contain list items.');
      const parts: RichList['items'][number] = [];
      const visitItem = (nodes: NodeListOf<ChildNode>, level: number, active: InlineRole[]): void => {
        if (level > 32) return fail('content is nested too deeply.');
        let pending: ChildNode[] = [];
        const flush = () => {
          if (pending.some(node => node.nodeType !== Node.COMMENT_NODE &&
              (node.nodeType !== Node.TEXT_NODE || /[^ \t\r\n]/.test(node.textContent ?? '')))) {
            const holder = document.createElement('template');
            pending.forEach(node => holder.content.append(node.cloneNode(true)));
            parts.push({ kind: 'inline', children: decorate(inline(holder.content.childNodes, level), active) });
          }
          pending = [];
        };
        for (const child of Array.from(nodes)) {
          if (++count > 10000) return fail('content is too large.');
          if (child instanceof HTMLElement && ['ul', 'ol'].includes(child.localName)) {
            flush();
            parts.push(parseList(child, level + 1, active));
          } else if (child instanceof HTMLElement && ['p', 'div'].includes(child.localName)) {
            flush();
            if (parts.length && parts[parts.length - 1].kind === 'inline') {
              parts.push({ kind: 'inline', children: ['\n'] });
            }
            visitItem(child.childNodes, level + 1, [...new Set([...active, ...styleRoles(child)])]);
          } else pending.push(child);
        }
        flush();
      };
      visitItem(item.childNodes, depth + 1, [...new Set([...styles, ...styleRoles(item)])]);
      items.push(parts);
    }
    if (!items.length) return fail('an empty list cannot be mapped.');
    return { kind: 'list', role: element.localName === 'ul' ? 'bulletList' : 'orderedList', items };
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
      } else if (child instanceof HTMLElement && child.localName === 'table') {
        flush(inherited);
        const groups: Extract<RichBlock, { kind: 'table' }>['groups'] = [];
        let valid = true;
        const cellContent = (cell: HTMLElement): RichInline[] => {
          const parts: RichInline[] = [];
          let pendingNodes: ChildNode[] = [];
          let previousList = false;
          const flushCell = () => {
            if (!pendingNodes.length) return;
            const holder = document.createElement('template');
            pendingNodes.forEach(item => holder.content.append(item.cloneNode(true)));
            const content = inline(holder.content.childNodes, depth + 1);
            if (previousList && content.length) parts.push('\n');
            parts.push(...content);
            if (content.length) previousList = false;
            pendingNodes = [];
          };
          for (const item of Array.from(cell.childNodes)) {
            if (item instanceof HTMLElement && ['ul', 'ol'].includes(item.localName)) {
              flushCell();
              if (parts.length) parts.push('\n');
              const list = parseList(item, depth + 1, []);
              list.items.forEach((entry, index) => {
                if (index) parts.push('\n');
                parts.push(...flattenRichListItem(entry));
              });
              previousList = true;
            } else if (item instanceof HTMLElement && ['p', 'div'].includes(item.localName)) {
              flushCell();
              if (parts.length) parts.push('\n');
              parts.push(...decorate(inline(item.childNodes, depth + 1), styleRoles(item)));
              previousList = false;
            } else pendingNodes.push(item);
          }
          flushCell();
          return decorate(parts, [...new Set([...inherited, ...styleRoles(cell)])]);
        };
        for (const section of Array.from(child.children)) {
          if (++count > 10000) return fail('content is too large.');
          if (section.localName === 'caption') {
            blocks.push({ kind: 'text', role: 'paragraph', children: cellContent(section as HTMLElement) });
            continue;
          }
          if (section.localName === 'colgroup') continue;
          if (!['thead', 'tbody', 'tfoot'].includes(section.localName)) return fail('unsupported table structure.');
          const rows: RichTableCell[][] = [];
          const rowElements = Array.from(section.children);
          for (const [index, row] of rowElements.entries()) {
            if (++count > 10000) return fail('content is too large.');
            if (row.localName !== 'tr') return fail('unsupported table row.');
            const cells: RichTableCell[] = [];
            for (const cell of Array.from(row.children)) {
              if (++count > 10000) return fail('content is too large.');
              if (!(cell instanceof HTMLElement) || !['th', 'td'].includes(cell.localName)) return fail('unsupported table cell.');
              const span = (name: 'rowspan' | 'colspan'): number => {
                const raw = cell.getAttribute(name);
                if (raw === null) return 1;
                if (!/^\s*\d+\s*$/.test(raw)) { valid = false; return 1; }
                const number = Number(raw);
                if (name === 'rowspan' && number === 0) return rowElements.length - index;
                if (!Number.isSafeInteger(number) || number < 1 || number > 100) { valid = false; return 1; }
                return number;
              };
              cells.push({ header: cell.localName === 'th', colspan: span('colspan'), rowspan: span('rowspan'),
                children: cellContent(cell) });
            }
            rows.push(cells);
          }
          if (rows.length) groups.push({ header: section.localName === 'thead', rows });
        }
        if (!groups.length) return fail('an empty table cannot be mapped.');
        if (!groups.some(group => group.header) && groups[0].rows.length > 1 &&
            groups[0].rows[0].every(cell => cell.header && cell.rowspan === 1)) {
          groups.unshift({ header: true, rows: [groups[0].rows.shift()!] });
        }
        if (groups.filter(group => group.header).length > 1 ||
            groups.some((group, index) => group.header && index !== 0)) valid = false;
        blocks.push({ kind: 'table', groups, valid });
      } else if (child instanceof HTMLElement && /^(p|h[1-6]|pre|blockquote|ul|ol)$/.test(child.localName)) {
        flush(inherited);
        const styles = [...new Set([...inherited, ...styleRoles(child)])];
        if (child.localName === 'ul' || child.localName === 'ol') {
          blocks.push(parseList(child, depth + 1, inherited));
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
  const hasBlocks = Array.from(template.content.querySelectorAll('p,div,section,h1,h2,h3,h4,h5,h6,pre,blockquote,ul,ol,table')).length > 0;
  if (!hasBlocks) return { inline: inline(template.content.childNodes) };
  walk(template.content.childNodes);
  flush([]);
  if (!blocks.length) fail('there is no mappable content.');
  return { blocks };
}
