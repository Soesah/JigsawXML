import { AttributeField } from '../document/attribute-edit';
import { ComplexNode } from '../document/elements/complex-node';
import { EditorSelection } from '../jigsaw-editor';
import { SchemaType } from '../schema/definition/schema-definition';
import { matchingChoice } from '../node-config/node-configuration';
import { readTextSelection, restoreTextSelection } from '../util/text-selection';
import { Localization, TranslationKey } from '../i18n';

export interface DirectAttributeHandlers {
  change: (owner: ComplexNode, field: AttributeField, value: string,
    before: EditorSelection, after: EditorSelection) => string | null;
  command: (command: 'save' | 'undo' | 'redo') => void;
  focus: (owner: ComplexNode) => void;
  error: (message: string) => void;
  choices: (owner: ComplexNode, field: AttributeField, anchor: HTMLButtonElement,
    choose: (value: string) => void) => void;
  translate?: (key: TranslationKey, values?: Record<string, string>) => string;
}

let nextNoticeId = 0;

export function directAttribute(owner: ComplexNode, field: AttributeField, label: string,
  handlers: DirectAttributeHandlers, locale: 'en' | 'nl' | (() => 'en' | 'nl'),
  identity?: { source: string; occurrence: number }) {
  const language = () => typeof locale === 'function' ? locale() : locale;
  const fallback = new Localization();
  const text = (key: TranslationKey, values: Record<string, string> = {}) => {
    if (handlers.translate) return handlers.translate(key, values);
    fallback.locale = language();
    return fallback.text(key, values);
  };
  const options = field.valueOptions?.restrictValues ? field.valueOptions : null;
  const control = options ? document.createElement('button') : document.createElement('span');
  control.classList.add('jigsaw-direct-attribute');
  control.setAttribute('aria-label', label);
  control.dataset.jigsawAttributeOwner = owner.uuid;
  control.dataset.jigsawAttributeName = field.name;
  control.dataset.jigsawAttributeNamespace = field.namespaceURI ?? '';
  if (identity) {
    control.dataset.jigsawAttributeSource = identity.source;
    control.dataset.jigsawAttributeOccurrence = String(identity.occurrence);
  }
  const selection = (): EditorSelection => ({
    id: owner.uuid,
    attribute: { name: field.name, namespaceURI: field.namespaceURI,
      ...(control.dataset.jigsawAttributeSource ? { source: control.dataset.jigsawAttributeSource,
        occurrence: Number(control.dataset.jigsawAttributeOccurrence ?? 0) } : {}) },
    ...(control instanceof HTMLButtonElement ? { offset: 0 } : readTextSelection(control) ?? { offset: 0 }),
  });
  if (control instanceof HTMLButtonElement && options) {
    control.type = 'button';
    control.setAttribute('aria-haspopup', 'menu');
    control.setAttribute('aria-expanded', 'false');
    const selected = matchingChoice(options, field.value, field.type);
    const displayed = document.createElement('span');
    displayed.id = `jigsaw-direct-choice-value-${++nextNoticeId}`;
    displayed.textContent = selected < 0
      ? text("currentValue", { value: field.value })
      : options.values[selected].name;
    control.append(displayed);
    control.setAttribute('aria-describedby', displayed.id);
    let extra: HTMLElement | undefined;
    if (selected < 0) {
      extra = document.createElement('small');
      extra.id = `jigsaw-direct-choice-notice-${++nextNoticeId}`;
      extra.setAttribute('role', 'status');
      extra.textContent = text("unlistedValueNotice");
      control.setAttribute('aria-describedby', `${displayed.id} ${extra.id}`);
    }
    control.addEventListener('focus', () => handlers.focus(owner));
    const open = () => handlers.choices(owner, field, control, value => {
      if (value === field.value) { control.focus({ preventScroll: true }); return; }
      const position = selection();
      const error = handlers.change(owner, field, value, position, position);
      if (error) { handlers.error(error); control.focus({ preventScroll: true }); }
    });
    control.addEventListener('pointerdown', event => {
      if (control.getAttribute('aria-expanded') === 'true') event.preventDefault();
    });
    control.addEventListener('click', event => { event.stopPropagation(); open(); });
    control.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.isComposing || event.keyCode === 229) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && ['z', 'y', 'enter'].includes(event.key.toLowerCase())) {
        event.preventDefault();
        handlers.command(event.key === 'Enter' ? 'save' : event.key.toLowerCase() === 'y' || event.shiftKey ? 'redo' : 'undo');
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        open();
      }
    });
    const relocalize = () => {
      if (selected < 0) displayed.textContent = text("currentValue", { value: field.value });
      if (extra) extra.textContent = text("unlistedValueNotice");
    };
    return { control, extra, relocalize };
  }
  if (!(control instanceof HTMLButtonElement)) {
    control.setAttribute('contenteditable', 'plaintext-only');
    control.setAttribute('role', 'textbox');
    control.setAttribute('aria-multiline', 'false');
    control.tabIndex = 0;
    control.textContent = field.value;
    if (field.type === SchemaType.Number) control.inputMode = 'numeric';
  }
  const value = () => control.textContent ?? '';
  let composing = false;
  let before = selection();
  let accepted = field.value;
  const reset = () => {
    const selected = document.activeElement === control ? readTextSelection(control) : null;
    control.textContent = accepted;
    if (selected) restoreTextSelection(control, selected.offset, selected.selectionEnd);
    control.removeAttribute('aria-invalid');
    control.removeAttribute('title');
  };
  const commit = (): string | null => {
    control.removeAttribute('aria-invalid');
    control.removeAttribute('title');
    const currentValue = value();
    const plain = Array.from(control.childNodes).every(node =>
      node.nodeType === Node.TEXT_NODE || (node instanceof HTMLBRElement && !currentValue));
    const error = /[\r\n]/.test(currentValue)
      ? text("lineBreaksAreNotSupported")
      : !plain ? text("onlyPlainTextIsSupported")
        : currentValue === accepted ? null : handlers.change(owner, field, currentValue, before, selection());
    if (error) {
      control.setAttribute('aria-invalid', 'true');
      control.title = error;
      handlers.error(error);
    } else { accepted = currentValue; }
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
      handlers.error(text("lineBreaksAreNotSupported"));
      return;
    }
    if (input.inputType.startsWith('format') || !readTextSelection(control)) {
      event.preventDefault();
      handlers.error(text("selectOnlyPlainTextWithinThisAttribute"));
      return;
    }
    if (!composing) before = selection();
  });
  control.addEventListener('compositionstart', event => { event.stopPropagation(); composing = true; before = selection(); });
  control.addEventListener('compositionend', event => { event.stopPropagation(); composing = false; commit(); });
  control.addEventListener('input', event => {
    event.stopPropagation();
    if (!composing && !(event as InputEvent).isComposing) commit();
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
      handlers.error(text("theInvalidAttributeValueWasNotApplied"));
    }
  });
  control.addEventListener('paste', event => {
    event.stopPropagation();
    event.preventDefault();
    const clipboard = (event as ClipboardEvent).clipboardData;
    if (composing) {
      handlers.error(text("finishComposingTextBeforePasting"));
      return;
    }
    if (!clipboard || !Array.from(clipboard.types).includes('text/plain')) {
      handlers.error(text("onlyPlainTextIsSupported"));
      return;
    }
    if (/[\r\n]/.test(clipboard.getData('text/plain'))) {
      handlers.error(text("pastingLineBreaksIsNotSupported"));
      return;
    }
    const selected = readTextSelection(control);
    if (!selected) {
      handlers.error(text("selectOnlyTextWithinThisAttribute"));
      return;
    }
    const pastedText = clipboard.getData('text/plain');
    before = selection();
    control.textContent = value().slice(0, selected.offset) + pastedText + value().slice(selected.selectionEnd ?? selected.offset);
    restoreTextSelection(control, selected.offset + pastedText.length);
    commit();
  });
  control.addEventListener('drop', event => {
    event.stopPropagation();
    event.preventDefault();
    handlers.error(text("droppingTextIntoThisFieldIsNotSupported"));
  });
  return { control, relocalize: () => {} };
}
