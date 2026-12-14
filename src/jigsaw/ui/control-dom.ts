export function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

export function button(label: string, action: () => void, preserveSelection = false, icon?: string): HTMLButtonElement {
  const element = node('button', label);
  element.type = 'button';
  element.title = label;
  if (icon) {
    element.setAttribute('aria-label', label);
    element.replaceChildren(createIcon(icon));
    if (icon === 'save') element.append(document.createTextNode(` ${label}`));
  }
  if (preserveSelection) element.addEventListener('mousedown', (event) => event.preventDefault());
  element.addEventListener('click', action);
  return element;
}

function createIcon(name: string): SVGSVGElement {
  const paths: Record<string, string> = {
    save: 'M5 3h12l3 3v15H4V3zm3 0v6h8V3M8 21v-7h8v7',
    undo: 'M9 8 5 12l4 4M5 12h8c4 0 6 2 6 5',
    redo: 'm15 8 4 4-4 4m4-4h-8c-4 0-6 2-6 5',
    attributes: 'M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4',
    search: 'M16 16l4 4M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z',
    bold: 'M7 4h6a4 4 0 0 1 0 8H7zm0 8h7a4 4 0 0 1 0 8H7z',
    italic: 'M10 4h8M6 20h8M14 4l-4 16',
    underline: 'M7 4v7a5 5 0 0 0 10 0V4M5 20h14',
    strikethrough: 'M5 12h14M16 7c-.8-2-2.4-3-4.5-3-2.5 0-4 1.3-4 3.2 0 1.3.8 2.2 2.4 2.8M8 17c.7 2 2.4 3 4.7 3 2.3 0 3.8-1.2 3.8-3 0-1.2-.8-2-2.3-2.6',
    code: 'm8 7-5 5 5 5m8-10 5 5-5 5m-2-12-4 14',
    superscript: 'm4 10 8 10M12 10 4 20m11-14c0-2 4-2 4 0 0 1-1 2-4 5h4',
    subscript: 'm4 4 8 10M12 4 4 14m3 4c0-2 4-2 4 0 0 1-1 2-4 5h4',
    bulletList: 'M9 6h11M9 12h11M9 18h11M4 6h.1M4 12h.1M4 18h.1',
    orderedList: 'M10 6h10M10 12h10M10 18h10M3 5l1-1v4m-1 0h2M3 11c0-1 2-1 2 0s-2 2-2 3h2m-2 2h2l-1 1c2 0 2 2-1 2',
  };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}

export function positionMenu(menu: HTMLDetailsElement): void {
  const actions = menu.querySelector<HTMLElement>('.jigsaw-menu-actions');
  if (!actions) return;
  actions.style.insetInlineStart = '0px';
  const bounds = actions.getBoundingClientRect();
  const offset = Math.min(0, window.innerWidth - 8 - bounds.right);
  const adjusted = Math.max(offset, 8 - bounds.left);
  actions.style.insetInlineStart = `${getComputedStyle(menu).direction === 'rtl' ? -adjusted : adjusted}px`;
}
