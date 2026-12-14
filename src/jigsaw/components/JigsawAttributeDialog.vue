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
const open = async (node: ComplexNode) => {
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
        <legend>{{ field.qualifiedName }}<span v-if="field.required"> ({{ locale === 'nl' ? 'verplicht' : 'required' }})</span></legend>
        <p v-if="field.namespaceURI" class="hint">{{ field.namespaceURI }}</p>
        <label v-if="!field.required && field.editable && !field.initiallyPresent" class="presence">
          <input v-model="field.present" type="checkbox">
          {{ locale === 'nl' ? 'Aanwezig' : 'Present' }}
        </label>
        <label>
          <span>{{ field.type === SchemaType.Number ? (locale === 'nl' ? 'Geheel getal' : 'Integer') : (locale === 'nl' ? 'Waarde' : 'Value') }}</span>
          <textarea v-model="field.value" rows="2" :disabled="!field.editable || !field.present" />
        </label>
        <p v-if="field.reason" class="hint">{{ field.reason }}</p>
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
dialog { min-width: min(420px, calc(100vw - 2rem)); max-width: min(36rem, calc(100vw - 2rem));
  max-height: calc(100vh - 2rem); box-sizing: border-box; border: 1px solid var(--border);
  border-radius: 8px; padding: 20px; color: var(--foreground); background: var(--background); }
dialog::backdrop { background: #0007; }
.header { display: flex; align-items: center; justify-content: space-between; gap: 12px;
  border-bottom: 1px solid var(--border-subtle); padding-bottom: 10px; }
.header h3 { margin: 0; }
button, textarea, input { font: inherit; }
button { border: 1px solid var(--border); border-radius: 5px; background: transparent; color: inherit; padding: 6px 12px; cursor: pointer; }
.header button { border-color: transparent; font-size: 22px; line-height: 1; }
button:hover { background: var(--hover); }
button:focus-visible, textarea:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.hint { color: var(--muted-text); font-size: .9em; overflow-wrap: anywhere; }
form { display: grid; gap: 10px; }
fieldset { min-width: 0; border: 1px solid var(--border-subtle); border-radius: 5px; }
legend { font-weight: 600; overflow-wrap: anywhere; }
label:not(.presence) { display: grid; gap: 4px; }
.presence { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
textarea { width: 100%; box-sizing: border-box; resize: vertical; padding: 6px; border: 1px solid var(--input-border);
  border-radius: 5px; color: var(--input-foreground); background: var(--input-background); color-scheme: light; }
textarea:disabled { opacity: .7; }
[role="alert"] { color: var(--error); }
.buttons { display: flex; justify-content: flex-end; gap: 8px; }
.primary { color: white; background: var(--confirm); border-color: var(--confirm); }
</style>
