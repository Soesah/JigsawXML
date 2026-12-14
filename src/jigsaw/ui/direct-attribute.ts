import { AttributeField } from '../document/attribute-edit';
import { ComplexNode } from '../document/elements/complex-node';
import { EditorSelection } from '../jigsaw-editor';
import { SchemaType } from '../schema/definition/schema-definition';
import { valueControl } from './value-control';
import { readTextSelection, restoreTextSelection } from '../util/text-selection';

export interface DirectAttributeHandlers {
  change: (owner: ComplexNode, field: AttributeField, value: string,
    before: EditorSelection, after: EditorSelection) => string | null;
  command: (command: 'save' | 'undo' | 'redo') => void;
  focus: (owner: ComplexNode) => void;
  error: (message: string) => void;
}

export function directAttribute(owner: ComplexNode, field: AttributeField, label: string,
  handlers: DirectAttributeHandlers, locale: 'en' | 'nl', identity?: { source: string; occurrence: number }) {
  const choices = field.valueOptions?.restrictValues
    ? valueControl(field.valueOptions, field.value, field.type, locale) : null;
  const control = choices?.control ?? document.createElement('span');
  control.classList.add('jigsaw-direct-attribute');
  control.setAttribute('aria-label', label);
  control.dataset.jigsawAttributeOwner = owner.uuid;
  control.dataset.jigsawAttributeName = field.name;
  control.dataset.jigsawAttributeNamespace = field.namespaceURI ?? '';
  if (identity) {
    control.dataset.jigsawAttributeSource = identity.source;
    control.dataset.jigsawAttributeOccurrence = String(identity.occurrence);
  }
  if (!(control instanceof HTMLSelectElement)) {
    control.setAttribute('contenteditable', 'plaintext-only');
    control.setAttribute('role', 'textbox');
    control.setAttribute('aria-multiline', 'false');
    control.tabIndex = 0;
    control.textContent = field.value;
    if (field.type === SchemaType.Number) control.inputMode = 'numeric';
  }
  const value = () => control instanceof HTMLSelectElement ? control.value : control.textContent ?? '';
  const selection = (): EditorSelection => ({
    id: owner.uuid,
    attribute: { name: field.name, namespaceURI: field.namespaceURI,
      ...(control.dataset.jigsawAttributeSource ? { source: control.dataset.jigsawAttributeSource,
        occurrence: Number(control.dataset.jigsawAttributeOccurrence ?? 0) } : {}) },
    ...(control instanceof HTMLSelectElement ? { offset: 0 } : readTextSelection(control) ?? { offset: 0 }),
  });
  let composing = false;
  let before = selection();
  let accepted = field.value;
  const reset = () => {
    const selected = document.activeElement === control ? readTextSelection(control) : null;
    if (control instanceof HTMLSelectElement) control.value = accepted;
    else control.textContent = accepted;
    if (selected) restoreTextSelection(control, selected.offset, selected.selectionEnd);
    control.removeAttribute('aria-invalid');
    control.removeAttribute('title');
    choices?.refresh(accepted);
  };
  const commit = (): string | null => {
    control.removeAttribute('aria-invalid');
    control.removeAttribute('title');
    const text = value();
    const plain = control instanceof HTMLSelectElement || Array.from(control.childNodes).every(node =>
      node.nodeType === Node.TEXT_NODE || (node instanceof HTMLBRElement && !text));
    const error = /[\r\n]/.test(text)
      ? locale === 'nl' ? 'Regeleinden worden niet ondersteund.' : 'Line breaks are not supported.'
      : !plain ? locale === 'nl' ? 'Alleen platte tekst wordt ondersteund.' : 'Only plain text is supported.'
        : text === accepted ? null : handlers.change(owner, field, text, before, selection());
    if (error) {
      control.setAttribute('aria-invalid', 'true');
      control.title = error;
      handlers.error(error);
    } else { accepted = text; choices?.refresh(accepted); }
    return error;
  };
  control.addEventListener('focus', () => { before = selection(); handlers.focus(owner); });
  control.addEventListener('beforeinput', event => {
    event.stopPropagation();
    const input = event as InputEvent;
    if (composing || input.isComposing) return;
    if (['historyUndo', 'historyRedo'].includes(input.inputType)) {
      event.preventDefault();
      handlers.command(input.inputType === 'historyUndo' ? 'undo' : 'redo');
      return;
    }
    if (input.data && /[\r\n]/.test(input.data) ||
        ['insertParagraph', 'insertLineBreak'].includes(input.inputType)) {
      event.preventDefault();
      handlers.error(locale === 'nl' ? 'Regeleinden worden niet ondersteund.' : 'Line breaks are not supported.');
      return;
    }
    if (input.inputType.startsWith('format') || !readTextSelection(control)) {
      event.preventDefault();
      handlers.error(locale === 'nl' ? 'Selecteer alleen tekst binnen dit attribuut.'
        : 'Select only plain text within this attribute.');
      return;
    }
    if (!composing) before = selection();
  });
  control.addEventListener('compositionstart', event => { event.stopPropagation(); composing = true; before = selection(); });
  control.addEventListener('compositionend', event => { event.stopPropagation(); composing = false; commit(); });
  control.addEventListener('input', event => {
    event.stopPropagation();
    if (!composing && !(event as InputEvent).isComposing && !(control instanceof HTMLSelectElement)) commit();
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
    event.stopPropagation();
    event.preventDefault();
    const clipboard = (event as ClipboardEvent).clipboardData;
    if (composing) {
      handlers.error(locale === 'nl' ? 'Rond eerst de tekstinvoer af.' : 'Finish composing text before pasting.');
      return;
    }
    if (!clipboard || !Array.from(clipboard.types).includes('text/plain')) {
      handlers.error(locale === 'nl' ? 'Alleen platte tekst wordt ondersteund.' : 'Only plain text is supported.');
      return;
    }
    if (/[\r\n]/.test(clipboard.getData('text/plain'))) {
      handlers.error(locale === 'nl' ? 'Plakken met regeleinden wordt niet ondersteund.' : 'Pasting line breaks is not supported.');
      return;
    }
    const selected = readTextSelection(control);
    if (!selected || control instanceof HTMLSelectElement) {
      handlers.error(locale === 'nl' ? 'Selecteer alleen tekst binnen dit attribuut.' : 'Select only text within this attribute.');
      return;
    }
    const text = clipboard.getData('text/plain');
    before = selection();
    control.textContent = value().slice(0, selected.offset) + text + value().slice(selected.selectionEnd ?? selected.offset);
    restoreTextSelection(control, selected.offset + text.length);
    commit();
  });
  control.addEventListener('drop', event => {
    event.stopPropagation();
    event.preventDefault();
    handlers.error(locale === 'nl' ? 'Slepen naar dit veld wordt niet ondersteund.' : 'Dropping text into this field is not supported.');
  });
  return { control, extra: choices?.extra };
}
