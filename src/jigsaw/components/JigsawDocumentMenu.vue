<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, toRaw } from 'vue';
import { ComplexNode } from '../document/elements/complex-node';
import { JigsawEditor } from '../jigsaw';
import JigsawContextActions from './toolbar/JigsawContextActions.vue';

const props = defineProps<{ editor: JigsawEditor; locale: 'en' | 'nl' }>();
const emit = defineEmits<{ attributes: [node: ComplexNode] }>();
const popup = ref<HTMLElement | null>(null);
const target = shallowRef<ComplexNode | null>(null);
const position = ref({ left: 0, top: 0 });
const revision = ref(0);
const nodes = computed(() => target.value ? [target.value, target.value.parentNode].filter(
  (node): node is ComplexNode => node !== null,
) : []);
let savedRange: Range | null = null;
let savedFocus: HTMLElement | null = null;
const restoreSelection = () => {
  if (savedRange?.startContainer.isConnected && savedRange.endContainer.isConnected) {
    const element = savedRange.startContainer instanceof Element
      ? savedRange.startContainer : savedRange.startContainer.parentElement;
    element?.closest<HTMLElement>('[contenteditable="true"]')?.focus({ preventScroll: true });
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(savedRange);
  } else if (savedFocus?.isConnected) savedFocus.focus({ preventScroll: true });
};
const close = (restore = false) => {
  if (!target.value) return;
  target.value = null;
  if (restore) restoreSelection();
};
const open = async (node: ComplexNode, x: number, y: number, content: HTMLElement) => {
  const selection = document.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  savedRange = range && content.contains(range.startContainer) && content.contains(range.endContainer)
    ? range.cloneRange() : null;
  savedFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  target.value = toRaw(node);
  position.value = { left: x, top: y };
  await nextTick();
  if (!popup.value) return;
  const bounds = popup.value.getBoundingClientRect();
  position.value = { left: Math.max(4, Math.min(x, window.innerWidth - bounds.width - 4)),
    top: Math.max(4, Math.min(y, window.innerHeight - bounds.height - 4)) };
  popup.value.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus({ preventScroll: true });
};
const keydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    close(true);
    return;
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  const buttons = Array.from(popup.value?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
  if (!buttons.length) return;
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
    : event.key === 'ArrowDown' ? (index + 1) % buttons.length : (index - 1 + buttons.length) % buttons.length;
  event.preventDefault();
  buttons[next].focus();
};
const outside = (event: PointerEvent) => {
  if (target.value && !popup.value?.contains(event.target as Node | null)) close();
};
const focusout = () => {
  void nextTick(() => {
    if (target.value && !popup.value?.contains(document.activeElement)) close();
  });
};
const update = () => { revision.value++; };
onMounted(() => {
  document.addEventListener('pointerdown', outside);
  props.editor.on('changedDocument', update);
});
onUnmounted(() => {
  document.removeEventListener('pointerdown', outside);
  props.editor.off('changedDocument', update);
});
defineExpose({ open });
</script>
<template>
  <div v-if="target" ref="popup" class="document-menu" role="menu"
    :aria-label="locale === 'nl' ? 'Documentacties' : 'Document actions'"
    :style="{ left: `${position.left}px`, top: `${position.top}px` }"
    @keydown="keydown" @focusout="focusout">
    <section v-for="(node, index) in nodes" :key="node.uuid" role="group"
      :aria-label="`${index ? (locale === 'nl' ? 'Bovenliggend' : 'Parent') : 'Element'}: ${editor.nodeConfig.getNodePrettyName(node.name)}`">
      <strong>{{ index ? (locale === 'nl' ? 'Bovenliggend: ' : 'Parent: ') : '' }}{{ editor.nodeConfig.getNodePrettyName(node.name) }}</strong>
      <JigsawContextActions :editor="editor" :node="node" :revision="revision" :locale="locale" menu
        @before-action="restoreSelection" @attributes="emit('attributes', $event)" @done="close()" />
    </section>
  </div>
</template>
<style scoped>
.document-menu { position: fixed; z-index: 20; min-width: 190px; max-width: min(24rem, calc(100vw - 8px));
  max-height: min(60vh, 32rem); overflow: auto; padding: 4px; color: var(--foreground);
  border: 1px solid var(--border-subtle); border-radius: 6px; background: var(--background);
  box-shadow: 0 4px 12px rgb(0 0 0 / 30%); }
section + section { border-top: 1px solid var(--border-subtle); }
strong { display: block; padding: 5px 8px; overflow-wrap: anywhere; }
</style>
