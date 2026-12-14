<script setup lang="ts">
import { nextTick, ref } from 'vue';
import { ComplexNode } from '../document/elements/complex-node';
import { AttributeField, attributeFields, attributeSignature } from '../document/attribute-edit';
import { SchemaType } from '../schema/definition/schema-definition';
import { EditorSelection, JigsawEditor } from '../jigsaw';

const props = defineProps<{ editor: JigsawEditor; locale: 'en' | 'nl' }>();
const dialog = ref<HTMLDialogElement | null>(null);
const target = ref<ComplexNode | null>(null);
const fields = ref<AttributeField[]>([]);
const error = ref('');
let original = '';
let savedSelection: EditorSelection | null = null;
let savedRange: Range | null = null;

const restoreSelection = () => {
  if (!savedRange || !savedRange.startContainer.isConnected || !savedRange.endContainer.isConnected) return;
  const element = savedRange.startContainer instanceof Element
    ? savedRange.startContainer : savedRange.startContainer.parentElement;
  const editable = element?.closest<HTMLElement>('[contenteditable="true"]');
  editable?.focus({ preventScroll: true });
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(savedRange);
};
const open = async (node: ComplexNode, focus?: Pick<AttributeField, 'name' | 'namespaceURI'>) => {
  savedSelection = props.editor.captureSelection();
  const selection = document.getSelection();
  savedRange = savedSelection && selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
  target.value = node;
  fields.value = attributeFields(node).map((field) =>
    field.required && field.editable && !field.present ? { ...field, present: true } : field);
  original = attributeSignature(node);
  error.value = '';
  await nextTick();
  dialog.value?.showModal();
  if (focus) {
    const input = Array.from(dialog.value?.querySelectorAll<HTMLInputElement>('input[data-attribute-name]') ?? [])
      .find((candidate) => candidate.dataset.attributeName === focus.name &&
        (candidate.dataset.attributeNamespace || null) === focus.namespaceURI);
    input?.focus();
    input?.select();
  }
};
const close = (restore = true) => {
  dialog.value?.close();
  if (restore) restoreSelection();
};
const save = () => {
  if (!target.value) return;
  const result = props.editor.editAttributes(target.value, fields.value.filter((field) => field.editable)
    .map(({ name, namespaceURI, present, value }) => ({ name, namespaceURI, present, value })),
  original, savedSelection);
  if (result) {
    error.value = result;
    return;
  }
  close();
};
const hasLineBreak = (field: AttributeField) => /[\r\n]/.test(field.value);
const label = (field: AttributeField) => target.value
  ? props.editor.nodeConfig.getAttributePrettyName(target.value.name, target.value.namespaceURI,
    field.name, field.namespaceURI, field.qualifiedName) : field.qualifiedName;
const setValue = (field: AttributeField, event: Event) => {
  field.value = (event.target as HTMLInputElement).value;
  error.value = '';
};
const paste = (event: ClipboardEvent) => {
  if (!event.clipboardData || /[\r\n]/.test(event.clipboardData.getData('text/plain'))) {
    event.preventDefault();
    error.value = props.locale === 'nl' ? 'Plakken met regeleinden wordt niet ondersteund.' : 'Pasting line breaks is not supported.';
  }
};
const beforeInput = (event: InputEvent) => {
  if (event.data && /[\r\n]/.test(event.data)) {
    event.preventDefault();
    error.value = props.locale === 'nl' ? 'Regeleinden worden niet ondersteund.' : 'Line breaks are not supported.';
  }
};
const drop = () => {
  error.value = props.locale === 'nl' ? 'Slepen naar dit veld wordt niet ondersteund.' : 'Dropping text into this field is not supported.';
};
defineExpose({ open });
</script>
<template>
  <dialog ref="dialog" :aria-label="locale === 'nl' ? 'Attributen' : 'Attributes'" @cancel.prevent="close()">
    <div class="header">
      <h3>{{ locale === 'nl' ? 'Attributen' : 'Attributes' }}: {{ target && editor.nodeConfig.getNodePrettyName(target.name) }}</h3>
      <button type="button" :aria-label="locale === 'nl' ? 'Sluiten' : 'Close'" @click="close()">×</button>
    </div>
    <p class="hint">{{ locale === 'nl'
      ? 'Alleen tekenreeksen en gehele getallen worden gecontroleerd; volledige XSD-validatie is niet beschikbaar.'
      : 'Only string and integer values are checked; full XSD validation is not available.' }}</p>
    <p v-if="!fields.length">{{ locale === 'nl' ? 'Geen attributen beschikbaar.' : 'No attributes available.' }}</p>
    <form v-else @submit.prevent="save">
      <fieldset v-for="field in fields" :key="`${field.namespaceURI ?? ''}|${field.name}`">
        <legend class="visually-hidden">{{ label(field) }}</legend>
        <label class="attribute-label">
          <span>{{ label(field) }}<small v-if="label(field) !== field.qualifiedName"> ({{ field.qualifiedName }})</small><small v-if="field.required"> ({{ locale === 'nl' ? 'verplicht' : 'required' }})</small><small v-if="field.type === SchemaType.Number"> · {{ locale === 'nl' ? 'geheel getal' : 'integer' }}</small></span>
          <input type="text" :inputmode="field.type === SchemaType.Number ? 'numeric' : 'text'"
            :data-attribute-name="field.name" :data-attribute-namespace="field.namespaceURI ?? ''"
            :value="hasLineBreak(field) ? field.value.replace(/\r/g, '\\r').replace(/\n/g, '\\n') : field.value"
            :disabled="!field.editable || !field.present || hasLineBreak(field)" :aria-required="field.required"
            @input="setValue(field, $event)" @paste="paste" @beforeinput="beforeInput" @drop.prevent="drop">
        </label>
        <label v-if="!field.required && field.editable && !field.initiallyPresent" class="presence">
          <input v-model="field.present" type="checkbox">
          {{ locale === 'nl' ? 'Aanwezig' : 'Present' }}
        </label>
        <p v-if="field.namespaceURI" class="hint">{{ field.namespaceURI }}</p>
        <p v-if="field.reason" class="hint">{{ field.reason }}</p>
        <p v-if="field.editable && hasLineBreak(field)" class="hint">{{ locale === 'nl'
          ? 'Waarden met regeleinden kunnen hier niet worden bewerkt.'
          : 'Values containing line breaks cannot be edited here.' }}</p>
      </fieldset>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="buttons">
        <button type="button" @click="close()">{{ locale === 'nl' ? 'Annuleren' : 'Cancel' }}</button>
        <button type="submit" class="primary">{{ locale === 'nl' ? 'Toepassen' : 'Apply' }}</button>
      </div>
    </form>
  </dialog>
</template>
<style scoped>
dialog { min-width: min(420px, calc(100vw - 2rem)); max-width: min(28rem, calc(100vw - 2rem));
  max-height: calc(100vh - 2rem); box-sizing: border-box; border: 1px solid var(--border);
  border-radius: 8px; padding: 20px; color: var(--foreground); background: var(--background); }
dialog::backdrop { background: #0007; }
.header { display: flex; align-items: center; justify-content: space-between; gap: 12px;
  border-bottom: 1px solid var(--border-subtle); padding-bottom: 10px; }
.header h3 { margin: 0; }
button, input { font: inherit; }
button { border: 1px solid var(--border); border-radius: 5px; background: transparent; color: inherit; padding: 6px 12px; cursor: pointer; }
.header button { border-color: transparent; font-size: 22px; line-height: 1; }
button:hover { background: var(--hover); }
button:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.hint { color: var(--muted-text); font-size: .9em; overflow-wrap: anywhere; }
form { display: grid; gap: 10px; }
fieldset { min-width: 0; margin: 0; padding: 0; border: 0; display: grid; gap: 4px; }
fieldset p { margin: 0; }
.visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.attribute-label { display: grid; gap: 4px; }
.attribute-label span { overflow-wrap: anywhere; }
.attribute-label small { color: var(--muted-text); }
.presence { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
input[type="text"] { width: 100%; box-sizing: border-box; padding: 8px; border: 1px solid var(--input-border);
  border-radius: 5px; color: var(--input-foreground); background: var(--input-background); color-scheme: light; }
input[type="text"]:disabled { opacity: .7; }
[role="alert"] { color: var(--error); }
.buttons { display: flex; justify-content: flex-end; gap: 8px; }
.primary { color: white; background: var(--confirm); border-color: var(--confirm); }
</style>
