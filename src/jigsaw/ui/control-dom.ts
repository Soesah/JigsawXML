export function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

export function verticalGroup(group: HTMLElement, label: string) {
  const caption = node('span', undefined, 'jigsaw-vertical-label');
  caption.setAttribute('aria-hidden', 'true');
  caption.title = label;
  caption.append(node('span', label));
  const content = node('div', undefined, 'jigsaw-vertical-content');
  content.append(...group.childNodes);
  group.classList.add('jigsaw-vertical-group');
  group.append(caption, content);
  return { caption, content };
}

export function button(label: string, action: () => void, preserveSelection = false, icon?: string,
  showLabel = false): HTMLButtonElement {
  const element = node('button', label);
  element.type = 'button';
  element.title = label;
  if (icon) {
    element.setAttribute('aria-label', label);
    element.replaceChildren(createIcon(icon));
    if (showLabel) element.append(node('span', label));
  }
  if (preserveSelection) element.addEventListener('mousedown', (event) => event.preventDefault());
  element.addEventListener('click', action);
  return element;
}

export function submenu(label: string, menuItem = false, icon?: string) {
  const container = node('div', undefined, 'jigsaw-submenu');
  const panel = node('div', undefined, 'jigsaw-submenu-panel');
  panel.hidden = true;
  panel.setAttribute('role', menuItem ? 'menu' : 'group');
  panel.setAttribute('aria-label', label);
  const trigger = button(label, () => open(true), true, icon, !!icon);
  trigger.className = 'jigsaw-submenu-trigger';
  trigger.setAttribute('aria-label', label);
  trigger.setAttribute('aria-haspopup', menuItem ? 'menu' : 'true');
  trigger.setAttribute('aria-expanded', 'false');
  if (menuItem) trigger.setAttribute('role', 'menuitem');
  const close = (focus = false) => {
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (focus) trigger.focus();
  };
  const reposition = () => {
    if (panel.hidden) return;
    const anchor = trigger.getBoundingClientRect();
    const bounds = panel.getBoundingClientRect();
    const rtl = getComputedStyle(trigger).direction === 'rtl';
    const preferred = rtl ? anchor.left - bounds.width : anchor.right;
    const alternate = rtl ? anchor.right : anchor.left - bounds.width;
    const left = preferred < 4 || preferred + bounds.width > window.innerWidth - 4 ? alternate : preferred;
    panel.style.left = `${Math.max(4, Math.min(left, window.innerWidth - bounds.width - 4))}px`;
    panel.style.top = `${Math.max(4, Math.min(anchor.top, window.innerHeight - bounds.height - 4))}px`;
  };
  const open = (focus = false) => {
    if (trigger.disabled) return;
    container.parentElement?.querySelectorAll<HTMLElement>('.jigsaw-submenu-panel').forEach(other => {
      if (other !== panel) {
        other.hidden = true;
        other.parentElement?.querySelector('.jigsaw-submenu-trigger')?.setAttribute('aria-expanded', 'false');
      }
    });
    panel.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    reposition();
    if (focus) (panel.querySelector<HTMLElement>('[role="gridcell"][tabindex="0"]') ??
      panel.querySelector<HTMLElement>('button:not(:disabled):not(.jigsaw-help-toggle)') ??
      panel.querySelector<HTMLElement>('button:not(:disabled)'))?.focus();
  };
  trigger.addEventListener('pointerenter', () => open());
  trigger.addEventListener('keydown', event => {
    const openKey = getComputedStyle(trigger).direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    if (event.key === openKey) { event.preventDefault(); event.stopPropagation(); open(true); }
  });
  panel.addEventListener('keydown', event => {
    const closeKey = getComputedStyle(trigger).direction === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    if (event.key === 'Escape' || (menuItem && event.key === closeKey)) {
      event.preventDefault(); event.stopPropagation(); close(true);
    } else if (menuItem && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      const controls = Array.from(panel.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
        .filter(control => !control.closest('[hidden]'));
      if (!controls.length) return;
      const root = panel.getRootNode();
      const active = root instanceof ShadowRoot ? root.activeElement : document.activeElement;
      const index = controls.indexOf(active as HTMLButtonElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? controls.length - 1
        : event.key === 'ArrowDown' ? (index + 1) % controls.length : (index - 1 + controls.length) % controls.length;
      event.preventDefault(); event.stopPropagation(); controls[next].focus();
    }
  });
  container.append(trigger, panel);
  return { container, trigger, panel, close, reposition };
}

let nextHelpId = 0;

export function helpToggle(label: string, text: string, menu = false, onToggle?: () => void) {
  const content = node('div', text, 'jigsaw-inline-help');
  content.id = `jigsaw-inline-help-${++nextHelpId}`;
  content.hidden = true;
  content.setAttribute('role', 'status');
  const toggle = button(label, () => {
    content.hidden = !content.hidden;
    toggle.setAttribute('aria-expanded', String(!content.hidden));
    if (content.hidden) toggle.removeAttribute('aria-describedby');
    else toggle.setAttribute('aria-describedby', content.id);
    onToggle?.();
  }, true, 'help', menu);
  toggle.className = 'jigsaw-help-toggle';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', content.id);
  if (menu) toggle.setAttribute('role', 'menuitem');
  return { toggle, content };
}

export function menuActionHelp(control: HTMLButtonElement, menu = false, onToggle?: () => void) {
  const row = node('div', undefined, 'jigsaw-menu-action-help');
  const { toggle, content } = helpToggle('', '', false, onToggle);
  if (menu) toggle.setAttribute('role', 'menuitem');
  row.append(control, toggle, content);
  const update = (label: string, reason: string | null) => {
    toggle.title = label;
    toggle.setAttribute('aria-label', label);
    toggle.hidden = !reason;
    content.textContent = reason ?? '';
    if (!reason) {
      content.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      toggle.removeAttribute('aria-describedby');
    }
    if (reason) control.setAttribute('aria-description', reason);
    else control.removeAttribute('aria-description');
  };
  update('', null);
  return { row, toggle, content, update };
}

export function createIcon(name: string): SVGSVGElement {
  const paths: Record<string, string> = {
    save: 'M5 3h12l3 3v15H4V3zm3 0v6h8V3M8 21v-7h8v7',
    undo: 'M9 8 5 12l4 4M5 12h8c4 0 6 2 6 5',
    redo: 'm15 8 4 4-4 4m4-4h-8c-4 0-6 2-6 5',
    attributes: 'M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4',
    more: 'M5 12h.01M12 12h.01M19 12h.01',
    add: 'M12 5v14M5 12h14',
    delete: 'M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13M10 10v7m4-7v7',
    table: 'M4 4h16v16H4zM4 9h16M4 14h16M10 4v16M15 4v16',
    addRowBefore: 'M4 12h16M4 17h16M4 21h16M12 2v7M9 5l3-3 3 3',
    addRowAfter: 'M4 3h16M4 7h16M4 12h16M12 15v7m-3-3 3 3 3-3',
    deleteRow: 'M4 5h16M4 10h16M4 14h16M4 19h16M9 10l6 4m0-4-6 4',
    addColumnBefore: 'M12 4v16M17 4v16M21 4v16M2 12h7M5 9l-3 3 3 3',
    addColumnAfter: 'M3 4v16M7 4v16M12 4v16m3-8h7m-3-3 3 3-3 3',
    deleteColumn: 'M5 4v16M10 4v16M14 4v16M19 4v16M10 9l4 6m0-6-4 6',
    indentSection: 'M4 5h16M10 9h10M10 15h10M4 19h16M4 10l3 2-3 2',
    outdentSection: 'M4 5h16M10 9h10M10 15h10M4 19h16M7 10l-3 2 3 2',
    moveUp: 'M12 19V5M7 10l5-5 5 5M4 20h16',
    moveDown: 'M12 5v14m-5-5 5 5 5-5M4 4h16',
    search: 'm14 14 6 6M7 10h6',
    settings: 'M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4',
    viewport: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
    viewportExit: 'M4 9h5V4m6 0v5h5m0 6h-5v5M9 20v-5H4',
    help: 'M9.5 9a2.5 2.5 0 0 1 5 0c0 1.5-2.5 2-2.5 4m0 3h.01',
    lock: 'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3',
    info: 'M5 3h10l4 4v14H5zM15 3v4h4M8 11h8M8 14h8M8 17h5',
    about: 'M12 11v5m0-8h.01',
    close: 'M6 6l12 12M18 6 6 18',
    bold: 'M7 4h6a4 4 0 0 1 0 8H7zm0 8h7a4 4 0 0 1 0 8H7z',
    italic: 'M10 4h8M6 20h8M14 4l-4 16',
    underline: 'M7 4v7a5 5 0 0 0 10 0V4M5 20h14',
    link: 'M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-2 2M14 11a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l2-2',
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
  if (name === 'bulletList') path.setAttribute('stroke-width', '2.5');
  for (const [cx, cy, r] of (name === 'settings' ? [[12, 12, 6], [12, 12, 2]]
    : name === 'help' || name === 'about' ? [[12, 12, 9]]
      : name === 'search' ? [[10, 10, 6]] : [])) {
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('cx', String(cx)); circle.setAttribute('cy', String(cy)); circle.setAttribute('r', String(r));
    svg.append(circle);
  }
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
