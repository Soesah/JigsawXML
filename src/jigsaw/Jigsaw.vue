<script lang="ts" setup>
import { markRaw, onUnmounted, ref } from 'vue';
import { useStore } from 'vuex';
import { Mutations } from './store';
import { JigsawEditor } from './jigsaw';
import JigsawToolbar from '@/jigsaw/components/toolbar/JigsawToolbar.vue';
import EditableContent from '@/jigsaw/components/EditableContent.vue';
import JigsawNodeToolbar from '@/jigsaw/components/toolbar/JigsawNodeToolbar.vue';
import { EditorEvent } from './core/event-emitter';

const { xml, stylesheet, schema, config } = defineProps({
  xml: {
    type: String,
    required: true,
  },
  stylesheet: {
    type: String,
    required: true,
  },
  schema: {
    type: String,
    required: true,
  },
  config: {
    type: String,
    required: true,
  },
});
const emit = defineEmits<{ save: [xml: string] }>();

const ready = ref(false);
const error = ref<string | null>(null);
const editError = ref<string | null>(null);

const editor = markRaw(new JigsawEditor(
  xml as string,
  stylesheet as string,
  schema as string,
  config as string,
));

const store = useStore();

store.commit(`jigsaw/${[Mutations.SetEditor]}`, editor);

editor.on('changedSelection', (selection: EditorEvent) => {
  store.commit(`jigsaw/${[Mutations.SetSelection]}`, selection.data);
});
editor.on('changedFocus', (evt: EditorEvent) => {
  store.commit(`jigsaw/${[Mutations.SetContext]}`, evt.data);
});
editor.on('editError', (evt: EditorEvent) => {
  editError.value = evt.data == null ? null : String(evt.data);
});
editor.on('save', (evt: EditorEvent) => {
  emit('save', evt.data as string);
});

let mounted = true;
editor.ready.then(() => {
  if (mounted) ready.value = true;
}).catch((reason: unknown) => {
  console.error('Jigsaw initialization failed', reason);
  if (mounted) error.value = reason instanceof Error ? reason.message : String(reason);
});
onUnmounted(() => {
  mounted = false;
  if (store.state.jigsaw.editor === editor) {
    store.commit(`jigsaw/${Mutations.SetEditor}`, null);
    store.commit(`jigsaw/${Mutations.SetSelection}`, null);
    store.commit(`jigsaw/${Mutations.SetContext}`, null);
  }
});
</script>
<template>
  <div class="editor" v-if="ready">
    <JigsawToolbar></JigsawToolbar>
    <div v-if="editError" role="alert">{{ editError }}</div>
    <EditableContent></EditableContent>
    <JigsawNodeToolbar></JigsawNodeToolbar>
  </div>
  <div v-else-if="error" role="alert">Editor initialization failed: {{ error }}</div>
</template>
