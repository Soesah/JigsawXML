<script lang="ts" setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useStore } from 'vuex';
import { JigsawState } from '../../store';

const store = useStore();
const state = computed<JigsawState>(() => store.state.jigsaw);
const editor = computed(() => state.value.editor);
const context = computed(() => state.value.context ?? editor.value?.document.root ?? null);
const revision = ref(0);
const selected = ref('');
const update = () => { revision.value++; };
const insertable = computed(() => {
  void revision.value;
  return editor.value && context.value ? editor.value.getInsertableNames(context.value) : [];
});
const canUndo = computed(() => { void revision.value; return editor.value?.canUndo ?? false; });
const canRedo = computed(() => { void revision.value; return editor.value?.canRedo ?? false; });
const canRemove = computed(() => { void revision.value; return context.value?.canBeRemoved() ?? false; });

onMounted(() => editor.value?.on('changedHistory', update));
onUnmounted(() => editor.value?.off('changedHistory', update));

const insert = () => {
  if (editor.value && context.value && selected.value) {
    editor.value.insertChild(context.value, selected.value);
    selected.value = '';
  }
};
</script>

<template>
  <nav class="toolbar" aria-label="Editor tools">
    <button type="button" @click="editor?.save()">Save</button>
    <button type="button" :disabled="!canUndo" @click="editor?.undo()">Undo</button>
    <button type="button" :disabled="!canRedo" @click="editor?.redo()">Redo</button>
    <label>
      Add to {{ context?.name }}
      <select v-model="selected" :disabled="insertable.length === 0">
        <option value="">Select an element</option>
        <option v-for="name in insertable" :key="name" :value="name">
          {{ editor?.nodeConfig.getNodePrettyName(name) ?? name }}
        </option>
      </select>
    </label>
    <button type="button" :disabled="!selected || !insertable.includes(selected)" @click="insert">Add</button>
    <button type="button" :disabled="!canRemove" @click="context && editor?.removeNode(context)">Remove selected</button>
  </nav>
</template>

<style scoped>
.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
  padding: 0.5rem;
  background: rgb(121, 156, 187);
}
</style>
