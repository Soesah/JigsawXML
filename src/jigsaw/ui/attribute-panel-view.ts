import { AttributeField, attributeFields, attributeSignature, initialAttributeValue } from '../document/attribute-edit';
import { ComplexNode } from '../document/elements/complex-node';
import { isText } from '../document/elements/complex-node-base';
import { EditorSelection, JigsawEditor } from '../jigsaw-editor';
import { Localization, TranslationKey } from '../i18n';
import { matchingChoice } from '../node-config/node-configuration';
import { SchemaType } from '../schema/definition/schema-definition';
import { attributeSectionLabel, visibleAttributeFields, attributePanelTargets } from './attribute-targets';
import { createIcon, helpToggle, node, verticalGroup } from './control-dom';
import { valueControl } from './value-control';

interface AttributeSectionState {
  owner: ComplexNode;
  section: HTMLElement;
  signature: string;
  reconcile?: (owner: ComplexNode) => boolean;
}

interface AttributePanelOptions {
  editor: JigsawEditor;
  localization: Localization;
  label: (key: TranslationKey) => string;
  localize: (element: Element, refresh: () => void) => void;
  activeElement: () => Element | null;
  getSelection: () => EditorSelection | null;
  nextId: () => number;
}

export class AttributePanelView {
  private readonly sections = new Map<string, AttributeSectionState>();
  private showMore = false;
  private panel: HTMLElement | null = null;
  private readonly localized: { set: (element: Element, refresh: () => void) => void };

  constructor(private readonly options: AttributePanelOptions) {
    this.localized = { set: (element, refresh) => options.localize(element, refresh) };
  }

  private get editor(): JigsawEditor { return this.options.editor; }
  private get localization(): Localization { return this.options.localization; }
  private get label(): (key: TranslationKey) => string { return this.options.label; }
  private get activeElement(): Element | null { return this.options.activeElement(); }
  private get savedSelection(): EditorSelection | null { return this.options.getSelection(); }

  reset(): void {
    this.sections.clear();
    this.showMore = false;
    this.panel = null;
  }

  toggleMore(panel: HTMLElement): void {
    this.panel = panel;
    this.showMore = !this.showMore;
    this.refreshMore();
  }

  render(body: HTMLElement, target: ComplexNode,
    focus: Pick<AttributeField, 'name' | 'namespaceURI'> | undefined, panel: HTMLElement):
    HTMLInputElement | HTMLSelectElement | null {
    this.panel = panel;
    const sections: HTMLElement[] = [];
    let focusInput: HTMLInputElement | HTMLSelectElement | null = null;
    for (const owner of attributePanelTargets(this.editor, target).filter(owner => !this.editor.isLinkNode(owner))) {
      let state = this.sections.get(owner.uuid);
      if (state && !state.reconcile?.(owner)) {
        if (state.section.querySelector('[aria-invalid="true"]')) {
          this.editor.emit('editError', 'This element or its attributes have changed. Reopen the panel.');
        }
        this.sections.delete(owner.uuid);
        state = undefined;
      }
      if (!state) {
        const section = node('section', undefined, 'jigsaw-attribute-section');
        const name = attributeSectionLabel(this.editor, owner);
        section.setAttribute('role', 'group');
        section.setAttribute('aria-label', name);
        const { content } = verticalGroup(section, name);
        state = { owner, section, signature: attributeSignature(owner) };
        this.sections.set(owner.uuid, state);
        const input = this.renderAttributeSection(content, owner, state, owner === target ? focus : undefined);
        if (input) focusInput = input;
      }
      sections.push(state.section);
    }
    if (!sections.length) sections.push(node('p', this.label("noAttributesAvailable")));
    if (body.childNodes.length !== sections.length ||
        sections.some((section, index) => body.childNodes[index] !== section)) body.replaceChildren(...sections);
    this.refreshMore();
    return focusInput;
  }

  private refreshMore(): void {
    const panel = this.panel;
    const button = panel?.querySelector<HTMLButtonElement>('.jigsaw-attribute-more-toggle');
    if (!panel || !button) return;
    const groups = Array.from(panel.querySelectorAll<HTMLElement>('.jigsaw-attribute-extra-fields'));
    button.hidden = !groups.some(group => group.childElementCount > 0);
    button.setAttribute('aria-expanded', String(this.showMore));
    for (const group of groups) group.hidden = !this.showMore || !group.childElementCount;
    const sections = Array.from(panel.querySelectorAll<HTMLElement>('.jigsaw-attribute-section'));
    for (const section of sections) {
      const main = section.querySelector<HTMLElement>('.jigsaw-attribute-fields:not(.jigsaw-attribute-extra-fields)');
      const extra = section.querySelector<HTMLElement>('.jigsaw-attribute-extra-fields');
      section.hidden = !section.querySelector('[data-attribute-node-value]') && !main?.childElementCount &&
        !(this.showMore && extra?.childElementCount);
    }
    const grouped = sections.filter(section => !section.hidden).length > 1;
    for (const section of sections) {
      section.classList.toggle('jigsaw-vertical-group', grouped);
      section.querySelector<HTMLElement>(':scope > .jigsaw-vertical-label')!.hidden = !grouped;
    }
  }

  private renderAttributeSection(body: HTMLElement, target: ComplexNode,
    state: AttributeSectionState, focus?: Pick<AttributeField, 'name' | 'namespaceURI'>): HTMLInputElement | HTMLSelectElement | null {
    const fields = visibleAttributeFields(this.editor, target).sort((left, right) => {
      const index = (field: AttributeField) => this.editor.nodeConfig.getAttributeOrder(
        target.name, target.namespaceURI, field.name, field.namespaceURI);
      const a = index(left);
      const b = index(right);
      if (a === undefined) return b === undefined ? 0 : 1;
      return b === undefined ? -1 : a - b;
    });
    if (!fields.length) body.append(node('p', this.label("noAttributesAvailable")));
    const form = node('form');
    const mainFields = node('div', undefined, 'jigsaw-attribute-fields');
    const moreFields = node('div', undefined, 'jigsaw-attribute-fields jigsaw-attribute-extra-fields');
    const error = node('p');
    error.setAttribute('role', 'alert');
    const errors = new Map<string, string>();
    const baselines = new Map<string, { present: boolean; value: string }>();
    const synchronize = new Map<string, (field: AttributeField) => void>();
    let synchronizeNodeValue: (() => void) | undefined;
    const conflicts = new Set<string>();
    let editing: string | null = null;
    const controls = new Map<AttributeField, Array<HTMLInputElement | HTMLSelectElement>>();
    const update = (source: HTMLInputElement | HTMLSelectElement, changed: AttributeField) => {
      const start = source instanceof HTMLInputElement && source.type === 'text' ? source.selectionStart : null;
      const end = source instanceof HTMLInputElement && source.type === 'text' ? source.selectionEnd : null;
      const key = `${changed.namespaceURI ?? ''}\0${changed.name}`;
      if (conflicts.has(key)) {
        const message = 'This element or its attributes have changed. Reopen the panel.';
        errors.set(key, message);
        source.setAttribute('aria-invalid', 'true');
        error.textContent = [...errors.values()].join(' ');
        return message;
      }
      const values = attributeFields(target, this.editor.nodeConfig).filter((field) => field.editable).map((field) => {
        const value = field.name === changed.name && field.namespaceURI === changed.namespaceURI ? changed : field;
        return { name: value.name, namespaceURI: value.namespaceURI, present: value.present, value: value.value };
      });
      if (!values.some((value) => value.name === changed.name && value.namespaceURI === changed.namespaceURI)) {
        values.push({ name: changed.name, namespaceURI: changed.namespaceURI, present: changed.present, value: changed.value });
      }
      editing = key;
      let result: string | null;
      try {
        result = this.editor.editAttributes(target, values, state.signature, this.savedSelection);
      } finally {
        editing = null;
      }
      if (result) { errors.set(key, result); source.setAttribute('aria-invalid', 'true'); }
      else {
        state.signature = attributeSignature(target);
        errors.delete(key);
        controls.get(changed)?.forEach((control) => control.removeAttribute('aria-invalid'));
        place(changed);
        this.refreshMore();
      }
      error.textContent = [...errors.values()].join(' ');
      if (source.isConnected && !source.disabled) {
        source.focus({ preventScroll: true });
        if (source instanceof HTMLInputElement && start !== null && end !== null) source.setSelectionRange(start, end);
      }
      return result;
    };
    let focusInput: HTMLInputElement | HTMLSelectElement | null = null;
    const nodeOptions = this.editor.nodeConfig.getNodeValues(target.name, target.namespaceURI);
    if (nodeOptions) {
      const label = node('label');
      label.dataset.attributeNodeValue = '';
      label.append(node('span', this.label("value")));
      const { control, extra, refresh, setValue, relocalize } = valueControl(nodeOptions, this.editor.textValue(target),
        target.schema.valueType, this.localization.text.bind(this.localization));
      this.localized.set(extra, relocalize);
      control.disabled = target.childNodes.length > 1 || target.childNodes.some(child => !isText(child));
      control.addEventListener(control instanceof HTMLSelectElement ? 'change' : 'input', () => {
        const result = this.editor.setNodeValue(target, control.value, this.savedSelection);
        error.textContent = result ?? '';
        control.setAttribute('aria-invalid', String(!!result));
        if (!result) refresh(control.value);
        control.focus({ preventScroll: true });
      });
      synchronizeNodeValue = () => {
        if (control.getAttribute('aria-invalid') !== 'true') setValue(this.editor.textValue(target));
      };
      label.append(control);
      form.append(label, extra);
    }
    form.append(mainFields, moreFields);
    const entries = new Map<string, { element: HTMLElement; order: number }>();
    const place = (field: AttributeField) => {
      const key = `${field.namespaceURI ?? ''}\0${field.name}`;
      const entry = entries.get(key)!;
      const configured = this.editor.nodeConfig.getAttributeOrder(
        target.name, target.namespaceURI, field.name, field.namespaceURI) !== undefined;
      const destination = configured || field.present ? mainFields : moreFields;
      if (entry.element.parentElement !== destination) {
        const active = this.activeElement;
        const restore = active instanceof HTMLElement && entry.element.contains(active) ? active : null;
        const selection = restore instanceof HTMLInputElement && restore.type === 'text' ?
          [restore.selectionStart, restore.selectionEnd] as const : null;
        if (restore && destination === moreFields) {
          this.showMore = true;
          moreFields.hidden = false;
          state.section.hidden = false;
        }
        const following = Array.from(destination.children).find(child => {
          const other = [...entries.values()].find(item => item.element === child);
          return other && other.order > entry.order;
        });
        destination.insertBefore(entry.element, following ?? null);
        restore?.focus({ preventScroll: true });
        if (restore instanceof HTMLInputElement && selection?.[0] != null && selection[1] != null) {
          restore.setSelectionRange(selection[0], selection[1]);
        }
      }
    };
    for (const field of fields) {
      const label = node('label');
      const prettyName = this.editor.nodeConfig.getAttributePrettyName(target.name, target.namespaceURI,
        field.name, field.namespaceURI, field.qualifiedName);
      label.append(node('span', prettyName));
      const { control: input, extra, refresh, setValue, relocalize } = valueControl(field.valueOptions, field.value, field.type,
        this.localization.text.bind(this.localization));
      this.localized.set(extra, relocalize);
      const booleanInput = input instanceof HTMLInputElement && input.type === 'checkbox' ? input : null;
      const fieldKey = `${field.namespaceURI ?? ''}\0${field.name}`;
      baselines.set(fieldKey, { present: field.present, value: field.value });
      let presence: HTMLInputElement | undefined;
      let describePresence = () => {};
      const allowedBoolean = (value: string) => !field.valueOptions?.restrictValues ||
        matchingChoice(field.valueOptions, value, SchemaType.Boolean) >= 0;
      const updateDisabled = () => {
        input.disabled = !field.editable || (!field.present && !field.required) ||
          (!!booleanInput && !allowedBoolean(booleanInput.checked ? 'false' : 'true')) ||
          (!!(input instanceof HTMLInputElement && input.type === 'text') && /[\r\n]/.test(field.value));
      };
      refresh(field.value, field.present);
      controls.set(field, [input]);
      updateDisabled();
      input.required = field.required && !booleanInput;
      input.addEventListener(input instanceof HTMLSelectElement || booleanInput ? 'change' : 'input', () => {
        const previous = field.value;
        field.value = booleanInput ? String(booleanInput.checked) : input.value;
        if (field.required) field.present = true;
        const result = update(input, field);
        if (result && booleanInput) field.value = previous;
        refresh(field.value, field.present);
        updateDisabled();
      });
      if (input instanceof HTMLInputElement) input.addEventListener('keydown', (event) => {
        if (input.type !== 'text' || field.type !== SchemaType.Number ||
            input.disabled || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
            (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') ||
            input.getAttribute('aria-invalid') === 'true' || !/^[ \t\r\n]*[+-]?\d+[ \t\r\n]*$/.test(input.value)) return;
        event.preventDefault();
        const previous = field.value;
        field.value = (BigInt(input.value.trim()) + (event.key === 'ArrowUp' ? 1n : -1n)).toString();
        input.value = field.value;
        if (update(input, field)) {
          field.value = previous;
          input.value = previous;
          input.removeAttribute('aria-invalid');
        } else {
          refresh(field.value, field.present);
        }
      });
      input.addEventListener('beforeinput', (event) => {
        const data = (event as InputEvent).data;
        if (data && /[\r\n]/.test(data)) {
          event.preventDefault(); error.textContent = this.label("lineBreaksAreNotSupported");
        }
      });
      input.addEventListener('paste', (event) => {
        const clipboard = (event as ClipboardEvent).clipboardData;
        if (!clipboard || /[\r\n]/.test(clipboard.getData('text/plain'))) {
          event.preventDefault(); error.textContent = this.label("pastingLineBreaksIsNotSupported");
        }
      });
      input.addEventListener('drop', (event) => {
        event.preventDefault(); error.textContent = this.label("droppingTextIntoThisFieldIsNotSupported");
      });
      const help = this.editor.nodeConfig.getAttributeHelp(target.name, target.namespaceURI, field.name, field.namespaceURI);
      const wrapper = node('div', undefined, 'jigsaw-attribute-field');
      const heading = node('div', undefined, 'jigsaw-attribute-field-heading');
      const actions = node('div', undefined, 'jigsaw-attribute-field-actions');
      input.id = `jigsaw-attribute-input-${this.options.nextId()}`;
      label.htmlFor = input.id;
      if (booleanInput) { label.classList.add('jigsaw-attribute-boolean'); label.prepend(input); }
      heading.append(label);
      const configurationReadOnly = field.reason === 'This attribute is read-only in the editor configuration.';
      if (configurationReadOnly) {
        const indicator = node('span', undefined, 'jigsaw-attribute-readonly');
        indicator.tabIndex = 0;
        indicator.setAttribute('role', 'img');
        const describe = () => {
          const description = this.label("attributeReadOnlyNotice");
          indicator.title = description;
          indicator.setAttribute('aria-label', description);
        };
        this.localized.set(indicator, describe);
        describe();
        indicator.append(createIcon('lock'));
        actions.append(indicator);
      }
      if (!field.required && field.editable) {
        const checkbox = node('input');
        presence = checkbox;
        checkbox.className = 'jigsaw-attribute-presence';
        controls.get(field)!.push(checkbox);
        checkbox.type = 'checkbox';
        checkbox.checked = field.present;
        describePresence = () => {
          checkbox.setAttribute('aria-label', this.localization.text("presenceOfName", { name: prettyName }));
          const description = field.present ? this.label("setInTheDocument") :
            this.label("notSetInTheDocument");
          checkbox.title = description;
          checkbox.setAttribute('aria-description', description);
        };
        this.localized.set(checkbox, describePresence);
        describePresence();
        checkbox.addEventListener('change', () => {
          const previousPresent = field.present;
          const previousValue = field.value;
          field.present = checkbox.checked;
          if (field.present) field.value = initialAttributeValue(target, field) ?? field.value;
          if (update(checkbox, field)) {
            field.present = previousPresent;
            field.value = previousValue;
            checkbox.checked = previousPresent;
          }
          describePresence();
          if (!booleanInput) input.value = field.value;
          refresh(field.value, field.present);
          updateDisabled();
        });
        actions.append(checkbox);
      }
      let helpContent: HTMLElement | undefined;
      if (help) {
        const helpLabel = () => this.localization.text("helpForName", { name: prettyName });
        const { toggle, content } = helpToggle(helpLabel(), help);
        this.localized.set(toggle, () => {
          toggle.title = helpLabel();
          toggle.setAttribute('aria-label', toggle.title);
        });
        actions.append(toggle);
        helpContent = content;
      }
      if (actions.childElementCount) {
        heading.dataset.actions = String(actions.childElementCount);
        heading.append(actions);
      }
      wrapper.append(heading);
      if (!booleanInput) wrapper.append(input);
      if (helpContent) wrapper.append(helpContent);
      const entry = node('div', undefined, 'jigsaw-attribute-entry');
      entry.append(wrapper, extra);
      if (field.namespaceURI) entry.append(node('small', field.namespaceURI));
      if (field.reason && !configurationReadOnly) entry.append(node('small', field.reason));
      if (field.editable && input instanceof HTMLInputElement && input.type === 'text' && /[\r\n]/.test(field.value)) {
        entry.append(node('small', this.label("attributeLineBreakNotice")));
      }
      entries.set(fieldKey, { element: entry, order: entries.size });
      place(field);
      synchronize.set(fieldKey, (current) => {
        const baseline = baselines.get(fieldKey)!;
        const changed = baseline.present !== current.present || baseline.value !== current.value;
        if (input.getAttribute('aria-invalid') === 'true' && editing !== fieldKey) {
          if (changed) conflicts.add(fieldKey);
          else conflicts.delete(fieldKey);
        } else {
          conflicts.delete(fieldKey);
          field.value = current.value;
          field.present = current.present;
          if (editing !== fieldKey && changed) setValue(field.value, field.present);
          if (presence) { presence.checked = field.present; describePresence(); }
          updateDisabled();
          baselines.set(fieldKey, { present: current.present, value: current.value });
        }
        place(field);
      });
      if (focus?.name === field.name && focus.namespaceURI === field.namespaceURI) {
        if (entry.parentElement === moreFields) this.showMore = true;
        focusInput = input;
      }
    }
    state.reconcile = (owner) => {
      const current = visibleAttributeFields(this.editor, owner);
      if (current.length !== fields.length || current.some(field => !synchronize.has(`${field.namespaceURI ?? ''}\0${field.name}`))) {
        return false;
      }
      target = owner;
      state.owner = owner;
      for (const field of current) synchronize.get(`${field.namespaceURI ?? ''}\0${field.name}`)!(field);
      synchronizeNodeValue?.();
      state.signature = attributeSignature(owner);
      return true;
    };
    form.append(error);
    form.addEventListener('submit', (event) => event.preventDefault());
    body.append(form);
    return focusInput;
  }


}
