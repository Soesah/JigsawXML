<script setup lang="ts">
import { computed, toRaw } from 'vue';
import { ComplexNode } from '../../document/elements/complex-node';
import { JigsawEditor } from '../../jigsaw';

const props = defineProps<{
  editor: JigsawEditor;
  node: ComplexNode;
  revision: number;
  locale: 'en' | 'nl';
  menu?: boolean;
}>();
const emit = defineEmits<{ done: []; beforeAction: []; attributes: [node: ComplexNode] }>();
const names = computed(() => {
  void props.revision;
  return props.editor.getInsertableNames(props.node);
});
const removable = computed(() => {
  void props.revision;
  return props.node.canBeRemoved();
});
const insert = (name: string) => {
  emit('beforeAction');
  if (!props.editor.insertChild(props.node, name)) {
    props.editor.emit('editError', props.locale === 'nl'
      ? 'Toevoegen is niet meer toegestaan in deze context.' : 'Insertion is no longer allowed in this context.');
  }
  emit('done');
};
const remove = () => {
  emit('beforeAction');
  if (!props.editor.removeNode(props.node)) {
    props.editor.emit('editError', props.locale === 'nl'
      ? 'Verwijderen is niet meer toegestaan in deze context.' : 'Deletion is no longer allowed in this context.');
  }
  emit('done');
};
const attributes = () => {
  emit('beforeAction');
  if (props.editor.document.root.getComplexNode(props.node.uuid) !== toRaw(props.node)) {
    props.editor.emit('editError', props.locale === 'nl'
      ? 'Dit element is niet meer beschikbaar.' : 'This element is no longer available.');
  } else {
    emit('attributes', props.node);
  }
  emit('done');
};
</script>
<template>
  <div class="context-actions">
    <button type="button" :role="menu ? 'menuitem' : undefined" @mousedown.prevent @click="attributes">
      {{ locale === 'nl' ? 'Attributen' : 'Attributes' }}
    </button>
    <button v-for="name in names" :key="name" type="button" :role="menu ? 'menuitem' : undefined" @mousedown.prevent @click="insert(name)">
      {{ locale === 'nl' ? 'Voeg toe:' : 'Add:' }} {{ editor.nodeConfig.getNodePrettyName(name) }}
    </button>
    <button v-if="removable" type="button" :role="menu ? 'menuitem' : undefined" class="remove" @mousedown.prevent @click="remove">
      {{ locale === 'nl' ? 'Verwijder' : 'Delete' }} {{ editor.nodeConfig.getNodePrettyName(node.name) }}
    </button>
  </div>
</template>
<style scoped>
.context-actions { display: grid; }
button { font: inherit; border: 0; border-radius: 5px; background: transparent; color: inherit;
  padding: 6px 8px; text-align: start; cursor: pointer; }
button:hover { background: var(--hover); }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.remove { color: var(--error); }
</style>
