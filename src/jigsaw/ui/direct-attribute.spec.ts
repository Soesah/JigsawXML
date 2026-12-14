import { directAttribute, DirectAttributeHandlers } from './direct-attribute';
import { AttributeField } from '../document/attribute-edit';
import { ComplexNode } from '../document/elements/complex-node';
import { SchemaType } from '../schema/definition/schema-definition';
import { restoreTextSelection } from '../util/text-selection';

function setup() {
  const owner = { uuid: 'owner' } as ComplexNode;
  const field: AttributeField = { name: 'count', namespaceURI: null, qualifiedName: 'count', hidden: false, readOnly: false,
    required: true, editable: true, reason: null, type: SchemaType.Number, present: true, value: '12' };
  const handlers: DirectAttributeHandlers = {
    change: jest.fn(() => null), command: jest.fn(), focus: jest.fn(), error: jest.fn(), choices: jest.fn(),
  };
  const { control } = directAttribute(owner, field, 'Edit count', handlers, 'en');
  const input = control;
  document.body.append(input);
  input.focus();
  return { input, handlers };
}

afterEach(() => document.body.replaceChildren());

it('keeps composition drafts local and commits once composition ends', () => {
  const { input, handlers } = setup();
  restoreTextSelection(input, 0, 2);
  input.dispatchEvent(new CompositionEvent('compositionstart'));
  input.textContent = '34';
  restoreTextSelection(input, 2);
  input.dispatchEvent(new InputEvent('input', { isComposing: true }));
  const key = new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, isComposing: true, cancelable: true });
  input.dispatchEvent(key);
  expect(key.defaultPrevented).toBe(false);
  expect(handlers.change).not.toHaveBeenCalled();
  input.dispatchEvent(new CompositionEvent('compositionend'));
  input.dispatchEvent(new InputEvent('input'));
  expect(handlers.change).toHaveBeenCalledTimes(1);
  expect(handlers.change).toHaveBeenCalledWith(expect.anything(), expect.anything(), '34',
    expect.objectContaining({ offset: 0, selectionEnd: 2 }), expect.objectContaining({ offset: 2 }));
  expect(handlers.command).not.toHaveBeenCalled();
});

it('rejects invalid drafts, blocks shortcut save, and restores the source on Escape or blur', () => {
  const { input, handlers } = setup();
  jest.mocked(handlers.change).mockReturnValue('Must be an integer.');
  input.textContent = '-';
  input.dispatchEvent(new Event('input'));
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(handlers.error).toHaveBeenLastCalledWith('Must be an integer.');
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }));
  expect(handlers.command).not.toHaveBeenCalled();
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(input.textContent).toBe('12');
  expect(input.hasAttribute('aria-invalid')).toBe(false);
  input.textContent = '';
  input.dispatchEvent(new Event('input'));
  input.blur();
  expect(input.textContent).toBe('12');
  expect(handlers.error).toHaveBeenLastCalledWith('The invalid attribute value was not applied.');
});

it('pastes only plain text into the selected attribute range and rejects multiline input or markup', () => {
  const { input, handlers } = setup();
  restoreTextSelection(input, 0, 2);
  const paste = (text: string) => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { types: ['text/plain', 'text/html'], getData: (type: string) =>
      type === 'text/plain' ? text : '<b>unsafe formatting</b>' } });
    input.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  };
  paste('345');
  expect(input.textContent).toBe('345');
  expect(input.children.length).toBe(0);
  expect(handlers.change).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), '345',
    expect.objectContaining({ offset: 0, selectionEnd: 2 }), expect.objectContaining({ offset: 3 }));
  jest.mocked(handlers.change).mockClear();
  paste('a\nb');
  expect(input.textContent).toBe('345');
  expect(handlers.change).not.toHaveBeenCalled();
  input.innerHTML = '<b>67</b>';
  input.dispatchEvent(new Event('input'));
  expect(handlers.change).not.toHaveBeenCalled();
  expect(input.getAttribute('aria-invalid')).toBe('true');
  input.blur();
  expect(input.textContent).toBe('345');
});

it('prevents line breaks and routes native history without editing surrounding document text', () => {
  const { input, handlers } = setup();
  restoreTextSelection(input, 1);
  for (const inputType of ['insertParagraph', 'insertLineBreak', 'formatBold', 'historyUndo', 'historyRedo']) {
    const event = new InputEvent('beforeinput', { inputType, cancelable: true });
    input.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  }
  expect(handlers.command).toHaveBeenNthCalledWith(1, 'undo');
  expect(handlers.command).toHaveBeenNthCalledWith(2, 'redo');
  document.getSelection()!.selectAllChildren(document.body);
  const outside = new InputEvent('beforeinput', { inputType: 'deleteContentBackward', cancelable: true });
  input.dispatchEvent(outside);
  expect(outside.defaultPrevented).toBe(true);
  expect(input.textContent).toBe('12');
  expect(handlers.change).not.toHaveBeenCalled();
});
