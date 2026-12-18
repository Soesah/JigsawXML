import { JigsawEditor } from '../jigsaw-editor';
import { isText } from '../document/elements/complex-node-base';
import { TranslationKey } from '../i18n';
import { node } from './control-dom';

interface DialogContent {
  dialog: HTMLDialogElement;
  body: HTMLElement;
}

interface FindDialogOptions {
  editor: JigsawEditor;
  createDialog: (key: TranslationKey) => DialogContent;
  label: (key: TranslationKey) => string;
  translatedNode: <K extends keyof HTMLElementTagNameMap>(
    tag: K, key: TranslationKey,
  ) => HTMLElementTagNameMap[K];
  button: (label: string, action: () => void) => HTMLButtonElement;
  localize: (element: Element, refresh: () => void) => void;
  rememberSelection: () => void;
}

export function openFindDialog({
  editor, createDialog, label, translatedNode, button, localize, rememberSelection,
}: FindDialogOptions): void {
  rememberSelection();
  const { dialog, body } = createDialog("findAndReplace");
  const form = node('form', undefined, 'jigsaw-dialog-form');
  const findLabel = node('label', label("findText"));
  localize(findLabel, () => { findLabel.firstChild!.textContent = label("findText"); });
  const find = node('input'); find.type = 'text'; findLabel.append(find);
  const replaceLabel = node('label', label("replaceWith"));
  localize(replaceLabel, () => { replaceLabel.firstChild!.textContent = label("replaceWith"); });
  const replacement = node('input'); replacement.type = 'text'; replaceLabel.append(replacement);
  const caseLabel = node('label', undefined, 'jigsaw-checkbox-label');
  const caseSensitive = node('input'); caseSensitive.type = 'checkbox';
  caseLabel.append(caseSensitive, translatedNode('span', "matchCase"));
  const status = node('p'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const preview = node('div', undefined, 'jigsaw-match-preview');
  let index = 0;
  const matches = () => editor.findText(find.value, { caseSensitive: caseSensitive.checked });
  const refresh = () => {
    const found = matches(); if (index >= found.length) index = 0;
    status.textContent = `${found.length} ${label("matches")}${found.length ? ` (${index + 1} / ${found.length})` : ''}`;
    preview.replaceChildren();
    const match = found[index];
    if (!match) return;
    const model = editor.document.root.getComplexNode(match.nodeId);
    const text = model?.childNodes[match.textIndex];
    if (!model || !text || !isText(text)) return;
    preview.append(node('small', model.getPath().map((part) => editor.nodeConfig.getNodePrettyName(part.name)).join(' / ')),
      node('br'), document.createTextNode(text.value.slice(Math.max(0, match.start - 40), match.start)),
      node('mark', text.value.slice(match.start, match.end)),
      document.createTextNode(text.value.slice(match.end, match.end + 40)));
  };
  find.addEventListener('input', () => { index = 0; refresh(); });
  caseSensitive.addEventListener('change', () => { index = 0; refresh(); });
  const next = button(label("findNext"), () => { const found = matches(); if (found.length) index = (index + 1) % found.length; refresh(); });
  localize(next, () => { next.textContent = label("findNext"); });
  next.className = 'jigsaw-primary';
  const replace = button(label("replace"), () => {
    const match = matches()[index]; if (match) editor.replaceText(match, replacement.value); index = 0; refresh();
  });
  localize(replace, () => { replace.textContent = label("replace"); });
  const all = button(label("replaceAll"), () => {
    editor.replaceAllText(find.value, replacement.value, { caseSensitive: caseSensitive.checked }); index = 0; refresh();
  });
  localize(all, () => { all.textContent = label("replaceAll"); });
  localize(status, refresh);
  form.addEventListener('submit', (event) => { event.preventDefault(); next.click(); });
  const buttons = node('div', undefined, 'jigsaw-dialog-buttons');
  buttons.append(next, replace, all);
  form.append(findLabel, replaceLabel, caseLabel, translatedNode('p', "searchIsLimitedToIndividualXMLTextNodes"),
    status, preview, buttons);
  body.append(form); refresh(); dialog.showModal(); find.focus();
}
