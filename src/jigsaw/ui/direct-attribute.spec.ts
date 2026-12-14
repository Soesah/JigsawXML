import { directAttribute, DirectAttributeHandlers } from './direct-attribute';
import { AttributeField } from '../document/attribute-edit';
import { ComplexNode } from '../document/elements/complex-node';
import { SchemaType } from '../schema/definition/schema-definition';

function setup() {
  const owner = { uuid: 'owner' } as ComplexNode;
  const field: AttributeField = { name: 'count', namespaceURI: null, qualifiedName: 'count',
    required: true, editable: true, reason: null, type: SchemaType.Number, present: true, value: '12' };
  const handlers: DirectAttributeHandlers = {
    change: jest.fn(() => null), command: jest.fn(), focus: jest.fn(), error: jest.fn(),
  };
  const { control } = directAttribute(owner, field, 'Edit count', handlers, 'en');
  const input = control as HTMLInputElement;
  document.body.append(input);
  input.focus();
  return { input, handlers };
}

afterEach(() => document.body.replaceChildren());

it('keeps composition drafts local and commits once composition ends', () => {
  const { input, handlers } = setup();
  input.setSelectionRange(0, 2);
  input.dispatchEvent(new CompositionEvent('compositionstart'));
  input.value = '34';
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
  input.value = '-';
  input.dispatchEvent(new Event('input'));
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(handlers.error).toHaveBeenLastCalledWith('Must be an integer.');
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }));
  expect(handlers.command).not.toHaveBeenCalled();
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(input.value).toBe('12');
  expect(input.hasAttribute('aria-invalid')).toBe(false);
  input.value = '';
  input.dispatchEvent(new Event('input'));
  input.blur();
  expect(input.value).toBe('12');
  expect(handlers.error).toHaveBeenLastCalledWith('The invalid attribute value was not applied.');
});
