import { editableTargets, installEditableNavigation } from './editable-navigation';
import { readTextSelection, restoreTextSelection } from '../util/text-selection';

function setup() {
  const content = document.createElement('div');
  content.innerHTML = `<p data-editor-node-id="p" contenteditable="true" tabindex="0">ab<strong data-editor-node-id="b" contenteditable="true">cd</strong></p>
    <span contenteditable="false"><span data-jigsaw-attribute-owner="p" contenteditable="plaintext-only" tabindex="0">123</span></span>
    <span data-jigsaw-edit-attribute="locked" role="button">locked</span>
    <span aria-hidden="true"><span data-jigsaw-attribute-owner="p" contenteditable="plaintext-only">hidden</span></span>
    <p data-editor-node-id="next" contenteditable="true" tabindex="0">last</p>
    <p hidden data-editor-node-id="hidden" contenteditable="true">hidden</p>`;
  document.body.append(content);
  for (const element of content.querySelectorAll<HTMLElement>('*')) {
    const rects = [new DOMRect(0, 0, 100, 20)];
    element.getClientRects = () => Object.assign(rects, { item: (index: number) => rects[index] ?? null });
    element.scrollIntoView = jest.fn();
  }
  installEditableNavigation(content);
  return { content, first: content.querySelector<HTMLElement>('p')!,
    inline: content.querySelector<HTMLElement>('strong')!,
    attribute: content.querySelector<HTMLElement>('[data-jigsaw-attribute-owner]')!,
    next: content.querySelector<HTMLElement>('[data-editor-node-id=next]')! };
}

function key(element: HTMLElement, key: string, extra: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra });
  element.dispatchEvent(event);
  return event.defaultPrevented;
}

it('collects visible editing roots without duplicating inline descendants', () => {
  const { content, first, attribute, next } = setup();
  expect(editableTargets(content)).toEqual([first, attribute, next]);
  content.remove();
});

it('crosses text and attribute boundaries while leaving in-field and modified arrows native', () => {
  const { content, first, inline, attribute, next } = setup();
  first.focus();
  restoreTextSelection(first, 2);
  expect(key(inline, 'ArrowRight')).toBe(false);
  expect(key(inline, 'ArrowRight', { shiftKey: true })).toBe(false);
  restoreTextSelection(first, 4);
  expect(key(inline, 'ArrowRight', { ctrlKey: true })).toBe(false);
  expect(key(inline, 'ArrowRight')).toBe(true);
  expect(document.activeElement).toBe(attribute);
  expect(readTextSelection(attribute)?.offset).toBe(0);
  expect(key(attribute, 'ArrowLeft')).toBe(true);
  expect(document.activeElement).toBe(first);
  expect(readTextSelection(first)?.offset).toBe(4);
  restoreTextSelection(attribute, 3);
  attribute.focus();
  restoreTextSelection(attribute, 3);
  expect(key(attribute, 'ArrowRight')).toBe(true);
  expect(document.activeElement).toBe(next);
  expect(readTextSelection(next)?.offset).toBe(0);
  content.remove();
});

it('does not navigate during composition or a non-collapsed selection', () => {
  const { content, first } = setup();
  first.focus();
  restoreTextSelection(first, 4);
  first.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
  expect(key(first, 'ArrowRight')).toBe(false);
  first.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
  expect(key(first, 'ArrowRight', { isComposing: true })).toBe(false);
  restoreTextSelection(first, 0, 4);
  expect(key(first, 'ArrowRight')).toBe(false);
  content.remove();
});
