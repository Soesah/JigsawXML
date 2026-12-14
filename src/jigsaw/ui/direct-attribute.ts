import { AttributeField } from '../document/attribute-edit';
import { ComplexNode } from '../document/elements/complex-node';
import { EditorSelection } from '../jigsaw-editor';
import { SchemaType } from '../schema/definition/schema-definition';
import { valueControl } from './value-control';

export interface DirectAttributeHandlers {
  change: (owner: ComplexNode, field: AttributeField, value: string,
    before: EditorSelection, after: EditorSelection) => string | null;
  command: (command: 'save' | 'undo' | 'redo') => void;
  focus: (owner: ComplexNode) => void;
  error: (message: string) => void;
}

export function directAttribute(owner: ComplexNode, field: AttributeField, label: string,
  handlers: DirectAttributeHandlers, locale: 'en' | 'nl') {
  const { control, extra, refresh } = valueControl(field.valueOptions, field.value, field.type, locale);
  control.classList.add('jigsaw-direct-attribute');
  control.setAttribute('aria-label', label);
  control.dataset.jigsawAttributeOwner = owner.uuid;
  control.dataset.jigsawAttributeName = field.name;
  control.dataset.jigsawAttributeNamespace = field.namespaceURI ?? '';
  if (control instanceof HTMLInputElement) {
    control.size = Math.max(1, Math.min(32, field.value.length + 1));
    if (field.type === SchemaType.Number) control.inputMode = 'numeric';
  }
  const selection = (): EditorSelection => ({
    id: owner.uuid,
    attribute: { name: field.name, namespaceURI: field.namespaceURI },
    offset: control instanceof HTMLInputElement ? control.selectionStart ?? 0 : 0,
    ...(control instanceof HTMLInputElement && control.selectionEnd !== control.selectionStart
      ? { selectionEnd: control.selectionEnd ?? 0 } : {}),
  });
  let composing = false;
  let before = selection();
  let accepted = field.value;
  const reset = () => {
    control.value = field.value;
    control.removeAttribute('aria-invalid');
    control.removeAttribute('title');
    refresh(field.value);
  };
  const commit = (): string | null => {
    control.removeAttribute('aria-invalid');
    control.removeAttribute('title');
    if (control.value === accepted) { refresh(accepted); return null; }
    const error = handlers.change(owner, field, control.value, before, selection());
    if (error) {
      control.setAttribute('aria-invalid', 'true');
      control.title = error;
      handlers.error(error);
    } else { accepted = control.value; refresh(accepted); }
    return error;
  };
  control.addEventListener('focus', () => { before = selection(); handlers.focus(owner); });
  control.addEventListener('beforeinput', event => {
    event.stopPropagation();
    const input = event as InputEvent;
    if (input.data && /[\r\n]/.test(input.data)) {
      event.preventDefault();
      handlers.error(locale === 'nl' ? 'Regeleinden worden niet ondersteund.' : 'Line breaks are not supported.');
      return;
    }
    if (!composing) before = selection();
  });
  control.addEventListener('compositionstart', event => { event.stopPropagation(); composing = true; before = selection(); });
  control.addEventListener('compositionend', event => { event.stopPropagation(); composing = false; commit(); });
  control.addEventListener('input', event => {
    event.stopPropagation();
    if (!composing && !(event as InputEvent).isComposing && control instanceof HTMLInputElement) commit();
  });
  control.addEventListener('change', event => {
    event.stopPropagation();
    if (!composing && control instanceof HTMLSelectElement) commit();
  });
  control.addEventListener('click', event => event.stopPropagation());
  control.addEventListener('keydown', event => {
    event.stopPropagation();
    const key = event as KeyboardEvent;
    if (key.isComposing || key.keyCode === 229 || composing) return;
    if ((key.ctrlKey || key.metaKey) && !key.altKey &&
        ['z', 'y', 'enter'].includes(key.key.toLowerCase())) {
      event.preventDefault();
      event.stopPropagation();
      if (key.key === 'Enter') { if (!commit()) handlers.command('save'); }
      else handlers.command(key.key.toLowerCase() === 'y' || key.shiftKey ? 'redo' : 'undo');
    } else if (key.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      reset();
    } else if (key.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      if (!commit()) control.blur();
    }
  });
  control.addEventListener('blur', () => {
    if (control.isConnected && control.getAttribute('aria-invalid') === 'true') {
      reset();
      handlers.error(locale === 'nl' ? 'De ongeldige attribuutwaarde is niet toegepast.' : 'The invalid attribute value was not applied.');
    }
  });
  control.addEventListener('paste', event => {
    const clipboard = (event as ClipboardEvent).clipboardData;
    if (!clipboard || /[\r\n]/.test(clipboard.getData('text/plain'))) {
      event.preventDefault();
      handlers.error(locale === 'nl' ? 'Plakken met regeleinden wordt niet ondersteund.' : 'Pasting line breaks is not supported.');
    }
  });
  control.addEventListener('drop', event => {
    event.preventDefault();
    handlers.error(locale === 'nl' ? 'Slepen naar dit veld wordt niet ondersteund.' : 'Dropping text into this field is not supported.');
  });
  return { control, extra };
}
