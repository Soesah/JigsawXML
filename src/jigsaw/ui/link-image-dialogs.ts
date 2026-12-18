import { AttributeField, attributeFields, attributeSignature, initialAttributeValue } from '../document/attribute-edit';
import { ComplexNode } from '../document/elements/complex-node';
import { JigsawEditor, EditorSelection } from '../jigsaw-editor';
import { Localization, TranslationKey } from '../i18n';
import { JigsawPickerItem, JigsawPickerKind } from '../picker';
import { attributePanelTargets, visibleAttributeFields } from './attribute-targets';
import { node } from './control-dom';
import { valueControl } from './value-control';

interface DialogContent {
  dialog: HTMLDialogElement;
  body: HTMLElement;
  close: () => void;
}

interface LinkImageDialogOptions {
  editor: JigsawEditor;
  eventTarget: HTMLElement;
  localization: Localization;
  createDialog: (key: TranslationKey) => DialogContent;
  label: (key: TranslationKey) => string;
  translatedNode: <K extends keyof HTMLElementTagNameMap>(
    tag: K, key: TranslationKey,
  ) => HTMLElementTagNameMap[K];
  button: (label: string, action: () => void) => HTMLButtonElement;
  localize: (element: Element, refresh: () => void) => void;
  rememberSelection: () => void;
  getSelection: () => EditorSelection | null;
  restoreSelection: () => boolean;
  supportsPickerSearch: (kind: JigsawPickerKind) => boolean;
  nextId: () => number;
  openAttributes: (target: ComplexNode, focus?: Pick<AttributeField, 'name' | 'namespaceURI'>,
    bypassSemantic?: boolean) => void;
}

export class LinkImageDialogs {
  constructor(private readonly options: LinkImageDialogOptions) {}

  openLink(target: ComplexNode | null): void {
    const { editor } = this.options;
    const options = this.options;
    if (target && editor.document.root.getComplexNode(target.uuid) !== target) {
      editor.emit('editError', 'This link is no longer available.');
      return;
    }
    const insertion = target ? null : editor.prepareLinkInsertion();
    if (!target && !insertion) {
      editor.emit('editError', 'Select plain text in a supported location to insert a link.');
      return;
    }
    const link = target ?? insertion?.link;
    const attribute = editor.nodeConfig.getLinkAttribute(link && { name: link.schema.name, namespaceURI: link.namespaceURI });
    const field = target && attributeFields(target, editor.nodeConfig).find(candidate =>
      candidate.name === attribute?.name && candidate.namespaceURI === attribute.namespaceURI);
    if (target && (!field || field.hidden)) {
      editor.emit('editError', 'The link destination is unavailable.');
      return;
    }
    options.rememberSelection();
    const selection = options.getSelection();
    const signature = target ? editor.linkSignature(target) : '';
    const { dialog, body, close } = options.createDialog(target ? 'editLink' : 'insertLink');
    const form = node('form', undefined, 'jigsaw-dialog-form jigsaw-picker-form');
    const urlLabel = node('label');
    const urlCaption = options.translatedNode('span', 'linkUrl');
    const url = node('input');
    url.type = 'text';
    url.value = field?.value ?? '';
    url.disabled = !!field && !field.editable;
    urlLabel.append(urlCaption, url);
    const textLabel = node('label');
    const textCaption = options.translatedNode('span', 'linkText');
    const text = node('input');
    text.type = 'text';
    text.value = target ? editor.textValue(target)
      : insertion!.source.value.slice(insertion!.start, insertion!.end);
    text.disabled = !!target && !editor.linkTextEditable(target);
    textLabel.append(textCaption, text);
    const notice = options.translatedNode('p', 'linkTextProtected');
    notice.hidden = !text.disabled;
    if (text.disabled) {
      notice.id = `jigsaw-link-notice-${options.nextId()}`;
      text.setAttribute('aria-describedby', notice.id);
    }
    const error = node('p');
    error.setAttribute('role', 'alert');
    const actions = node('div', undefined, 'jigsaw-dialog-buttons');
    const submit = options.button(options.label(target ? 'editLink' : 'insertLink'), () => {});
    submit.type = 'submit';
    submit.disabled = url.disabled;
    options.localize(submit, () => { submit.textContent = options.label(target ? 'editLink' : 'insertLink'); });
    const apply = (remove: boolean) => {
      dialog.close();
      const result = remove && target ? editor.removeLink(target, signature, selection)
        : target ? editor.editLink(target, url.value, text.value, signature, selection)
          : editor.insertLink(insertion!, url.value, text.value, selection);
      if (result) {
        error.textContent = result;
        editor.emit('editError', result);
        dialog.showModal();
        (url.disabled ? text : url).focus();
        return;
      }
      dialog.remove();
      options.restoreSelection();
    };
    form.addEventListener('submit', event => { event.preventDefault(); apply(false); });
    actions.append(submit);
    if (target) {
      const remove = options.button(options.label('removeLink'), () => apply(true));
      options.localize(remove, () => { remove.textContent = options.label('removeLink'); });
      actions.append(remove);
    }
    const cancel = options.button(options.label('close'), close);
    options.localize(cancel, () => { cancel.textContent = options.label('close'); });
    actions.append(cancel);
    const picker = this.picker('link', dialog, url);
    form.append(picker, urlLabel, textLabel, notice, error, actions);
    body.append(form);
    dialog.showModal();
    (picker.querySelector<HTMLInputElement>('input:not(:disabled)') ?? (url.disabled ? text : url)).focus();
  }

  openImage(target: ComplexNode | null, parent?: ComplexNode, name?: string): void {
    const { editor } = this.options;
    const options = this.options;
    if (target && editor.document.root.getComplexNode(target.uuid) !== target) {
      editor.emit('editError', 'This image is no longer available.');
      return;
    }
    const definition = parent && name && editor.document.schema.childElements(parent.schema).find(child => child.name === name);
    const insertion = target ? null : parent && editor.prepareImageInsertion(parent,
      definition ? { name: definition.name, namespaceURI: definition.namespaceURI } : undefined);
    if (!target && !insertion) {
      editor.emit('editError', 'An image is not allowed at this location.');
      return;
    }
    const image = target ?? insertion?.image;
    const attribute = editor.nodeConfig.getImageAttribute(image && { name: image.schema.name, namespaceURI: image.namespaceURI });
    const field = target && attributeFields(target, editor.nodeConfig).find(candidate =>
      candidate.name === attribute?.name && candidate.namespaceURI === attribute.namespaceURI);
    if (!attribute || (target && (!field || field.hidden))) {
      editor.emit('editError', 'The image source is unavailable.');
      return;
    }
    options.rememberSelection();
    const selection = options.getSelection();
    const signature = target ? attributeSignature(target) : '';
    const { dialog, body, close } = options.createDialog(target ? 'editImage' : 'insertImage');
    const form = node('form', undefined, 'jigsaw-dialog-form jigsaw-picker-form');
    const label = node('label');
    const source = node('input');
    source.type = 'text';
    source.value = field?.value ?? '';
    source.disabled = !!field && !field.editable;
    label.append(options.translatedNode('span', 'imageUrl'), source);
    const requiredFields = insertion ? attributeFields(insertion.image, editor.nodeConfig)
      .filter(item => item.required && item.editable &&
        (item.name !== attribute.name || item.namespaceURI !== attribute.namespaceURI)) : [];
    const requiredControls = requiredFields.map(item => {
      const wrapper = node('label');
      const caption = editor.nodeConfig.getAttributePrettyName(insertion!.image.name, insertion!.image.namespaceURI,
        item.name, item.namespaceURI, item.qualifiedName);
      const input = valueControl(item.valueOptions, initialAttributeValue(insertion!.image, item) ?? '',
        item.type, (key, values) => options.localization.text(key, values));
      wrapper.append(node('span', caption), input.control, input.extra);
      return { item, wrapper, control: input.control };
    });
    const error = node('p');
    error.setAttribute('role', 'alert');
    const actions = node('div', undefined, 'jigsaw-dialog-buttons');
    const submit = options.button(options.label(target ? 'editImage' : 'insertImage'), () => {});
    submit.type = 'submit';
    submit.disabled = source.disabled;
    options.localize(submit, () => { submit.textContent = options.label(target ? 'editImage' : 'insertImage'); });
    form.addEventListener('submit', event => {
      event.preventDefault();
      dialog.close();
      const values = target && attributeFields(target, editor.nodeConfig).filter(item => item.editable).map(item => ({
        name: item.name, namespaceURI: item.namespaceURI,
        present: item.name === attribute.name && item.namespaceURI === attribute.namespaceURI ? true : item.present,
        value: item.name === attribute.name && item.namespaceURI === attribute.namespaceURI ? source.value : item.value,
      }));
      const requiredValues = requiredControls.map(({ item, control }) => ({
        name: item.name, namespaceURI: item.namespaceURI, present: true,
        value: control instanceof HTMLInputElement && control.type === 'checkbox'
          ? String(control.checked) : control.value,
      }));
      const result = target ? editor.editAttributes(target, values!, signature, selection)
        : editor.insertImage(insertion!, source.value, selection, requiredValues);
      if (result) {
        error.textContent = result;
        editor.emit('editError', result);
        dialog.showModal();
        source.focus();
        return;
      }
      dialog.remove();
      options.restoreSelection();
    });
    const cancel = options.button(options.label('close'), close);
    options.localize(cancel, () => { cancel.textContent = options.label('close'); });
    if (target && attributePanelTargets(editor, target).some(owner => owner !== target ||
      !!editor.nodeConfig.getNodeValues(owner.name, owner.namespaceURI) ||
      visibleAttributeFields(editor, owner).some(item =>
        item.name !== attribute.name || item.namespaceURI !== attribute.namespaceURI))) {
      const other = options.button(options.label('attributes'), () => {
        dialog.close();
        dialog.remove();
        options.openAttributes(target, undefined, true);
      });
      options.localize(other, () => { other.textContent = options.label('attributes'); });
      actions.append(other);
    }
    actions.append(submit, cancel);
    const picker = this.picker('image', dialog, source);
    form.append(picker, label, ...requiredControls.map(item => item.wrapper), error, actions);
    body.append(form);
    dialog.showModal();
    (picker.querySelector<HTMLInputElement>('input:not(:disabled)') ?? source).focus();
  }

  private picker(kind: JigsawPickerKind, dialog: HTMLDialogElement, url: HTMLInputElement): HTMLElement {
    const options = this.options;
    const group = node('div', undefined, 'jigsaw-picker');
    if (!options.supportsPickerSearch(kind)) { group.hidden = true; return group; }
    const error = node('p');
    error.setAttribute('role', 'status');
    const results = node('div');
    let requestId = 0;
    dialog.addEventListener('close', () => { ++requestId; });
    const valid = (value: unknown): value is JigsawPickerItem => !!value && typeof value === 'object' &&
      typeof (value as JigsawPickerItem).url === 'string' && typeof (value as JigsawPickerItem).label === 'string';
    const request = <T>(name: string, detail: object, accept: (result: T) => void) => {
      const id = ++requestId;
      const original = url.value;
      let responding = true;
      let supplied = false;
      let response: T | PromiseLike<T>;
      const respondWith = (value: T | PromiseLike<T>) => {
        if (!responding || supplied) throw new Error('respondWith must be called once during picker event dispatch.');
        supplied = true;
        response = value;
      };
      options.eventTarget.dispatchEvent(new CustomEvent(name, {
        detail: { ...detail, respondWith }, bubbles: true, composed: true,
      }));
      responding = false;
      error.textContent = '';
      if (!supplied) { error.textContent = options.label('pickerUnavailable'); return; }
      void Promise.resolve(response!).then(value => {
        if (!dialog.isConnected || !dialog.open || requestId !== id || url.value !== original) return;
        accept(value);
      }, () => {
        if (dialog.isConnected && dialog.open && requestId === id) error.textContent = options.label('pickerFailed');
      });
    };
    const searchLabel = node('label');
    const query = node('input');
    query.type = 'search';
    query.disabled = url.disabled;
    query.addEventListener('input', () => { ++requestId; results.replaceChildren(); error.textContent = ''; });
    url.addEventListener('input', () => { ++requestId; results.replaceChildren(); error.textContent = ''; });
    searchLabel.append(options.translatedNode('span', 'searchPicker'), query);
    const search = options.button(options.label('searchPickerAction'), () => {
      results.replaceChildren();
      request<JigsawPickerItem[]>('jigsaw-picker-search', { kind, query: query.value }, values => {
        if (!Array.isArray(values) || !values.every(valid)) { error.textContent = options.label('pickerInvalid'); return; }
        results.replaceChildren();
        if (!values.length) error.textContent = options.label('pickerNoResults');
        for (const value of values) results.append(options.button(value.label, () => {
          ++requestId;
          url.value = value.url;
          results.replaceChildren();
          url.focus();
        }));
      });
    });
    search.disabled = url.disabled;
    query.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        search.click();
      }
    });
    options.localize(search, () => { search.textContent = options.label('searchPickerAction'); });
    group.append(searchLabel, search, results, error);
    return group;
  }
}
