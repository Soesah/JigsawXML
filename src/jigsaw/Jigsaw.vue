<script lang="ts" setup>
import { markRaw, onMounted, onUnmounted, ref } from 'vue';
import { useStore } from 'vuex';
import { Mutations } from './store';
import { JigsawEditor } from './jigsaw';
import JigsawToolbar from '@/jigsaw/components/toolbar/JigsawToolbar.vue';
import EditableContent from '@/jigsaw/components/EditableContent.vue';
import JigsawNodeToolbar from '@/jigsaw/components/toolbar/JigsawNodeToolbar.vue';
import { EditorEvent } from './core/event-emitter';
import JigsawAttributeDialog from './components/JigsawAttributeDialog.vue';
import JigsawDocumentMenu from './components/JigsawDocumentMenu.vue';
import { ComplexNode } from './document/elements/complex-node';
import { AttributeField } from './document/attribute-edit';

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
  saveStatus: {
    type: String as () => 'saving' | 'saved' | 'error' | null,
    default: null,
  },
  projectUrl: {
    type: String,
    default: '',
  },
});
const emit = defineEmits<{ save: [xml: string] }>();

const ready = ref(false);
const error = ref<string | null>(null);
const editError = ref<string | null>(null);
const theme = ref<'system' | 'light' | 'dark'>('system');
const spellcheck = ref(true);
const showWordCount = ref(false);
const locale = ref<'en' | 'nl'>('en');
const contentRevision = ref(0);
const documentLanguage = ref('');
const attributeDialog = ref<InstanceType<typeof JigsawAttributeDialog> | null>(null);
const documentMenu = ref<InstanceType<typeof JigsawDocumentMenu> | null>(null);
const content = ref<HTMLElement | null>(null);
const openAttributes = (node: ComplexNode) => { void attributeDialog.value?.open(node); };
const openAttribute = (node: ComplexNode, field: AttributeField) => { void attributeDialog.value?.open(node, field); };
const contextNode = (node: Node | null): ComplexNode | null => {
  const element = node instanceof Element ? node : node?.parentElement;
  const mapped = element?.closest('[data-editor-node-id]');
  const id = mapped?.getAttribute('data-editor-node-id');
  return mapped && content.value?.contains(mapped) && id ? editor.document.root.getComplexNode(id) : null;
};
const openPointerMenu = (event: MouseEvent) => {
  const node = contextNode(event.target instanceof Node ? event.target : null);
  if (!node || !content.value) return;
  event.preventDefault();
  void documentMenu.value?.open(node, event.clientX, event.clientY, content.value);
};
const preserveContextSelection = (event: MouseEvent) => {
  if (event.button === 2 && contextNode(event.target instanceof Node ? event.target : null)) event.preventDefault();
};
const openKeyboardMenu = (event: KeyboardEvent) => {
  if (!(event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) || !content.value) return;
  const selection = document.getSelection();
  const point = selection?.anchorNode && content.value.contains(selection.anchorNode) ? selection.anchorNode
    : event.target instanceof Node ? event.target : null;
  const node = contextNode(point);
  if (!node) return;
  event.preventDefault();
  event.stopPropagation();
  const element = point instanceof Element ? point : point?.parentElement;
  const bounds = element?.getBoundingClientRect();
  if (bounds) void documentMenu.value?.open(node, bounds.left, bounds.bottom, content.value);
};
const dark = ref(false);
let colorPreference: MediaQueryList | null = null;
const updateColor = () => { dark.value = colorPreference?.matches ?? false; };
const handleShortcut = (event: KeyboardEvent) => {
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.isComposing && event.key === 'Enter' &&
      !(event.currentTarget as HTMLElement).querySelector('dialog[open]')) {
    event.preventDefault();
    event.stopPropagation();
    editor.save();
  }
};
onMounted(() => {
  colorPreference = window.matchMedia?.('(prefers-color-scheme: dark)') ?? null;
  updateColor();
  colorPreference?.addEventListener('change', updateColor);
});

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
editor.on('changedDocument', () => {
  documentLanguage.value = editor.document.root.attributes.find((attribute) =>
    attribute.namespaceURI === 'http://www.w3.org/XML/1998/namespace' && attribute.name.split(':').pop() === 'lang',
  )?.value ?? '';
});

let mounted = true;
editor.ready.then(() => {
  if (mounted) {
    documentLanguage.value = editor.document.root.attributes.find((attribute) =>
      attribute.namespaceURI === 'http://www.w3.org/XML/1998/namespace' && attribute.name.split(':').pop() === 'lang',
    )?.value ?? '';
    ready.value = true;
  }
}).catch((reason: unknown) => {
  console.error('Jigsaw initialization failed', reason);
  if (mounted) error.value = reason instanceof Error ? reason.message : String(reason);
});
onUnmounted(() => {
  mounted = false;
  colorPreference?.removeEventListener('change', updateColor);
  if (store.state.jigsaw.editor === editor) {
    store.commit(`jigsaw/${Mutations.SetEditor}`, null);
    store.commit(`jigsaw/${Mutations.SetSelection}`, null);
    store.commit(`jigsaw/${Mutations.SetContext}`, null);
  }
});
</script>
<template>
  <div class="jigsaw-shell" :data-color-scheme="theme === 'system' ? (dark ? 'dark' : 'light') : theme"
    v-if="ready" @keydown.capture="handleShortcut">
    <JigsawToolbar v-model:theme="theme" v-model:spellcheck="spellcheck" v-model:locale="locale"
      v-model:show-word-count="showWordCount" :save-status="saveStatus" :project-url="projectUrl"
      :content-revision="contentRevision" @attributes="openAttributes" />
    <div v-if="editError" class="jigsaw-error" role="alert">{{ editError }}</div>
    <div ref="content" class="jigsaw-content" :spellcheck="spellcheck" :lang="documentLanguage || undefined"
      @input.capture="contentRevision++" @contextmenu="openPointerMenu" @mousedown.capture="preserveContextSelection"
      @keydown.capture="openKeyboardMenu">
      <EditableContent :locale="locale" @edit-attribute="openAttribute" />
    </div>
    <JigsawNodeToolbar :locale="locale" @attributes="openAttributes" />
    <JigsawAttributeDialog ref="attributeDialog" :editor="editor" :locale="locale" />
    <JigsawDocumentMenu ref="documentMenu" :editor="editor" :locale="locale" @attributes="openAttributes" />
  </div>
  <div v-else-if="error" role="alert">Editor initialization failed: {{ error }}</div>
</template>

<style scoped>
.jigsaw-shell {
  --foreground: #24292f; --background: #fff; --surface: #f6f8fa; --border: #b8c2cc;
  --border-subtle: #d5dce3; --input-border: #8c959f; --hover: #e6ebf0;
  --selected: #dcefd0; --selected-border: #6fae45; --accent: #2f6b12;
  --confirm: #3b7718; --confirm-hover: #306011; --input-background: #fff8be;
  --input-foreground: #24292f; --muted-text: #57606a; --error: #b42318;
  color-scheme: light; color: var(--foreground); background: var(--background);
  border: 1px solid var(--border); border-radius: 8px; overflow: hidden;
  font: 400 14px/1.5 system-ui, sans-serif;
}
.jigsaw-shell[data-color-scheme="dark"] {
  --foreground: #e6edf3; --background: #0d1117; --surface: #161b22;
  --border: #6e7681; --border-subtle: #484f58; --input-border: #8b949e;
  --hover: #30363d; --selected: #1f3d17; --selected-border: #5fae3a;
  --accent: #7fd24f; --muted-text: #b1bac4; --error: #ffaba8;
  color-scheme: dark;
}
.jigsaw-content { min-height: 220px; padding: 16px; overflow-wrap: anywhere; }
.jigsaw-content :deep(> :first-child) { margin-top: 0; }
.jigsaw-content :deep(img) { max-width: 100%; }
.jigsaw-error { padding: 8px 16px; color: var(--error); }
</style>
