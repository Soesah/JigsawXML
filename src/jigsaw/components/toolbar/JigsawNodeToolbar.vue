<script lang="ts" setup>
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue';
import { useStore } from 'vuex';
import { JigsawState } from '../../store';
import JigsawContextActions from './JigsawContextActions.vue';
import { ComplexNode } from '../../document/elements/complex-node';

withDefaults(defineProps<{ locale?: 'en' | 'nl' }>(), { locale: 'en' });
const emit = defineEmits<{ attributes: [node: ComplexNode] }>();
const store = useStore();
const state = computed<JigsawState>(() => store.state.jigsaw);
const path = computed(() => state.value.context?.getPath() ?? state.value.editor?.getPath() ?? []);
const nodeToolbar = ref<HTMLElement | null>(null);
const revision = ref(0);
const update = () => { void nextTick(() => { revision.value++; }); };
const closeAll = () => nodeToolbar.value?.querySelectorAll('details').forEach((details) => { details.open = false; });
const closeOutside = (event: PointerEvent) => {
  if (!nodeToolbar.value?.contains(event.target as Node | null)) closeAll();
};
onMounted(() => {
  state.value.editor?.on('changedDocument', update);
  document.addEventListener('pointerdown', closeOutside);
});
onUnmounted(() => {
  state.value.editor?.off('changedDocument', update);
  document.removeEventListener('pointerdown', closeOutside);
});
const close = (event: Event) => {
  const details = (event.currentTarget as HTMLElement).closest('details');
  if (details) details.open = false;
};
const closeAndFocus = (event: Event) => {
  const details = event.currentTarget as HTMLDetailsElement;
  if (!details.open) return;
  details.open = false;
  details.querySelector('summary')?.focus();
};
const toggle = (event: Event) => {
  const current = event.currentTarget as HTMLDetailsElement;
  if (current.open) nodeToolbar.value?.querySelectorAll('details').forEach((details) => {
    if (details !== current) details.open = false;
  });
};
</script>
<template>
  <nav ref="nodeToolbar" class="node-toolbar" aria-label="Document context">
    <template v-for="(item, index) in path" :key="item.uuid">
      <span v-if="index" aria-hidden="true">/</span>
      <details class="node-menu" @mousedown.prevent
        @toggle="toggle"
        @focusout="!($event.currentTarget as HTMLElement).contains(($event as FocusEvent).relatedTarget as Node | null) && close($event)"
        @keydown.esc.stop.prevent="closeAndFocus($event)">
        <summary :aria-current="index === path.length - 1 ? 'location' : undefined">
        {{ state.editor?.nodeConfig.getNodePrettyName(item.name) ?? item.name }}
        </summary>
        <div class="node-popup">
          <JigsawContextActions v-if="state.editor" :editor="state.editor" :node="item" :revision="revision" :locale="locale"
            @attributes="emit('attributes', $event)" @done="closeAll" />
        </div>
      </details>
    </template>
  </nav>
</template>
<style scoped>
.node-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; padding: 4px 10px;
  border-top: 1px solid var(--border-subtle); background: var(--surface); color: var(--muted-text); }
.node-menu { position: relative; }
summary { color: inherit; border: 1px solid transparent; border-radius: 5px;
  padding: 4px 6px; cursor: pointer; list-style: none; }
summary::-webkit-details-marker { display: none; }
summary:hover { background: var(--hover); }
summary[aria-current] { color: var(--foreground); font-weight: 600; }
summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.node-popup { position: absolute; z-index: 10; bottom: 100%; inset-inline-start: 0; min-width: 190px;
  max-height: min(60vh, 32rem); overflow: auto; padding: 4px; color: var(--foreground);
  border: 1px solid var(--border-subtle); border-radius: 6px; background: var(--background);
  box-shadow: 0 4px 12px rgb(0 0 0 / 30%); }
</style>
