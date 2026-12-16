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

function preservesWhitespace(element: HTMLElement): boolean {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    const match = /(?:^|;)\s*white-space\s*:\s*([^;]+)/i.exec(current.getAttribute('style') ?? '');
    if (match) return !/^(?:normal|nowrap)$/i.test(match[1].replace(/\s*!important\s*$/i, '').trim());
  }
  return false;
}

/** Parse in an inert template: clipboard HTML is never inserted into the document. */
export function parseRichPaste(html: string): RichPaste {
  if (html.length > 1_000_000) throw new RichPasteError('Rich paste: content is too large.');
  const template = document.createElement('template');
  template.innerHTML = html;
  let count = 0;
  const fail = (message: string): never => { throw new RichPasteError(`Rich paste: ${message}`); };
  // Only interpret simple span class rules, never install clipboard stylesheets.
  const classStyles = new Map<string, Map<string, { value: string; order: number }>>();
  let styleOrder = 0;
  for (const style of Array.from(template.content.querySelectorAll('style'))) {
    const text = (style.textContent ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    if (text.replace(/([^{}]+)\{([^{}]*)\}/g, '').trim()) continue;
    for (const rule of rules) {
      const selector = /^\s*span\.([a-z_][\w-]*)\s*$/i.exec(rule[1]);
      if (!selector) continue;
      const declarations = classStyles.get(selector[1]) ?? new Map<string, { value: string; order: number }>();
      for (const declaration of rule[2].split(';')) {
        const match = /^\s*(font-weight|font-style|text-decoration(?:-line)?|vertical-align)\s*:\s*([\w -]+)\s*$/i.exec(declaration);
        if (match) declarations.set(match[1].toLowerCase(), { value: match[2].trim(), order: styleOrder++ });
      }
      classStyles.set(selector[1], declarations);
    }
  }
  for (const element of Array.from(template.content.querySelectorAll('span[class]'))) {
    const declarations = new Map<string, { value: string; order: number }>();
    for (const name of Array.from(element.classList)) {
      for (const [property, declaration] of classStyles.get(name) ?? []) {
        if (!declarations.has(property) || declarations.get(property)!.order < declaration.order) {
          declarations.set(property, declaration);
        }
      }
    }
    const existing = element.getAttribute('style') ?? '';
    const prefix = [...declarations].filter(([property]) =>
      !existing.split(';').some(part => part.split(':', 1)[0].trim().toLowerCase() === property))
      .map(([property, declaration]) => `${property}:${declaration.value};`).join('');
    if (prefix) element.setAttribute('style', prefix + existing);
  }
  const normalizeWordLists = (parent: ParentNode, depth = 0): void => {
    if (depth > 32) return fail('content is nested too deeply.');
    let active: { id: string; base: number; lists: HTMLElement[]; roles: string[] } | undefined;
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === Node.COMMENT_NODE ||
          (child.nodeType === Node.TEXT_NODE && !/[^ \t\r\n]/.test(child.textContent ?? ''))) continue;
      if (!(child instanceof HTMLElement)) { active = undefined; continue; }
      const listStyle = child.localName === 'p'
        ? /(?:^|;)\s*mso-list\s*:\s*([^;]+)/i.exec(child.getAttribute('style') ?? '') : null;
      if (!listStyle || listStyle[1].trim().toLowerCase() === 'none') {
        active = undefined;
        if (!clipboardMetadataTags.has(child.localName)) normalizeWordLists(child, depth + 1);
        continue;
      }
      const info = /^\s*(l\d+)\s+level(\d+)\s+(lfo\d+)\s*$/i.exec(listStyle[1]);
      if (!info) return fail('the Word list metadata is unsupported.');
      const level = Number(info[2]);
      if (level < 1 || level > 32) return fail('the Word list level is unsupported.');
      const marker = Array.from(child.querySelectorAll('span')).find(span =>
        /(?:^|;)\s*mso-list\s*:\s*ignore\s*(?:;|$)/i.test(span.getAttribute('style') ?? ''));
      const markerText = marker?.textContent?.trim() ?? '';
      const role = /^[\u2022\u00b7\u25cf\u25cb\u25aa\u25a0o-]$/i.test(markerText) ? 'ul'
        : /^(?:\d+|[a-z])[.)]$/i.test(markerText) ? 'ol' : null;
      if (!marker || !role) return fail('the Word list marker is unsupported.');
      const id = `${info[1].toLowerCase()}:${info[3].toLowerCase()}`;
      if (!active || active.id !== id || level < active.base) active = { id, base: level, lists: [], roles: [] };
      const index = level - active.base;
      if (index < 0 || index > active.lists.length) return fail('the Word list levels are inconsistent.');
      active.lists.length = index + 1;
      active.roles.length = index + 1;
      if (!active.lists[index] || active.roles[index] !== role) {
        const list = document.createElement(role);
        if (index === 0) parent.insertBefore(list, child);
        else {
          const previous = active.lists[index - 1]?.lastElementChild;
          if (!previous) return fail('the Word list has no parent item.');
          previous.append(list);
        }
        active.lists[index] = list;
        active.roles[index] = role;
      }
      marker.remove();
      const item = document.createElement('li');
      const styles = (child.getAttribute('style') ?? '').split(';').filter(declaration =>
        /^\s*(?:font-weight|font-style|text-decoration(?:-line)?|vertical-align|white-space)\s*:\s*[\w -]+(?:!important)?\s*$/i.test(declaration));
      if (styles.length) item.setAttribute('style', styles.join(';'));
      while (child.firstChild) item.append(child.firstChild);
      active.lists[index].append(item);
      child.remove();
    }
  };
  normalizeWordLists(template.content);
  for (const span of Array.from(template.content.querySelectorAll('li > span.Apple-tab-span'))) {
    let previous = span.previousSibling;
    while (previous && (previous.nodeType === Node.COMMENT_NODE ||
        (previous.nodeType === Node.TEXT_NODE && !/[^ \t\r\n]/.test(previous.textContent ?? '')))) previous = previous.previousSibling;
    if (!previous && /^\t[ \t]*$/.test(span.textContent ?? '')) span.remove();
  }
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
  const blockInline = (nodes: NodeListOf<ChildNode>, depth = 0, preserve = false): RichInline[] => {
    const holder = document.createElement('template');
    Array.from(nodes).forEach(node => holder.content.append(node.cloneNode(true)));
    const parent = nodes[0]?.parentElement;
    if (preserve || (parent && preservesWhitespace(parent))) return inline(holder.content.childNodes, depth);
    const trim = (node: Node, first: boolean): boolean => {
      if (node.nodeType === Node.COMMENT_NODE) return false;
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent ?? '';
        node.textContent = first ? text.replace(/^[ \t]*\r?\n[ \t\r\n]*/, '')
          : text.replace(/[ \t]*\r?\n[ \t\r\n]*$/, '');
        return !!node.textContent;
      }
      if (node instanceof HTMLElement && (node.localName === 'br' || preservesWhitespace(node))) return true;
      if (!(node instanceof HTMLElement) && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return true;
      const children = Array.from(node.childNodes);
      if (!first) children.reverse();
      for (const child of children) if (trim(child, first)) return true;
      return false;
    };
    trim(holder.content, true);
    trim(holder.content, false);
    return inline(holder.content.childNodes, depth);
  };
  const parseList = (element: HTMLElement, depth: number, inherited: InlineRole[]): RichList => {
    if (depth > 32) return fail('content is nested too deeply.');
    const styles = [...new Set([...inherited, ...styleRoles(element)])];
    const items: RichList['items'] = [];
    for (const item of Array.from(element.childNodes)) {
      if (++count > 10000) return fail('content is too large.');
      if (item.nodeType === Node.COMMENT_NODE || (item.nodeType === Node.TEXT_NODE &&
          !/[^ \t\r\n]/.test(item.textContent ?? ''))) continue;
      if (item instanceof HTMLElement && ['ul', 'ol'].includes(item.localName) && items.length) {
        items[items.length - 1].push(parseList(item, depth + 1, styles));
        continue;
      }
      if (!(item instanceof HTMLElement) || item.localName !== 'li') return fail('lists must contain list items.');
      const parts: RichList['items'][number] = [];
      const visitItem = (nodes: NodeListOf<ChildNode>, level: number, active: InlineRole[], preserve = false): void => {
        if (level > 32) return fail('content is nested too deeply.');
        let pending: ChildNode[] = [];
        const flush = () => {
          if (pending.some(node => node.nodeType !== Node.COMMENT_NODE &&
              (node.nodeType !== Node.TEXT_NODE || /[^ \t\r\n]/.test(node.textContent ?? '')))) {
            const holder = document.createElement('template');
            pending.forEach(node => holder.content.append(node.cloneNode(true)));
            parts.push({ kind: 'inline', children: decorate(blockInline(holder.content.childNodes, level, preserve), active) });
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
            visitItem(child.childNodes, level + 1, [...new Set([...active, ...styleRoles(child)])],
              preserve || preservesWhitespace(child));
          } else pending.push(child);
        }
        flush();
      };
      visitItem(item.childNodes, depth + 1, [...new Set([...styles, ...styleRoles(item)])], preservesWhitespace(item));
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
      } else if (child instanceof HTMLElement && (child.localName === 'div' || child.localName === 'section' ||
          (inlineTags[child.localName] && child.querySelector('p,div,section,h1,h2,h3,h4,h5,h6,pre,blockquote,ul,ol,table')))) {
        flush(inherited);
        const tagRole = inlineTags[child.localName];
        const normalBold = tagRole === 'bold' && /(?:^|;)\s*font-weight\s*:\s*(?:normal|[1-5]00)\s*(?:;|$)/i.test(child.getAttribute('style') ?? '');
        walk(child.childNodes, depth + 1, [...new Set([...inherited, ...styleRoles(child), ...(tagRole && !normalBold ? [tagRole] : [])])]);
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
            const content = blockInline(holder.content.childNodes, depth + 1, preservesWhitespace(cell));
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
              parts.push(...decorate(blockInline(item.childNodes, depth + 1, preservesWhitespace(cell)), styleRoles(item)));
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
          blocks.push({ kind: 'text', role, children: decorate(
            role === 'codeBlock' ? inline(code?.childNodes ?? child.childNodes) : blockInline(child.childNodes), styles) });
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
