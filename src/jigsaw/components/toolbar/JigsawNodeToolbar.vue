<script lang="ts" setup>
import { computed } from 'vue';
import { useStore } from 'vuex';
import { JigsawState, Mutations } from '../../store';

const store = useStore();
const state = computed<JigsawState>(() => store.state.jigsaw);
const path = computed(() => state.value.context?.getPath() ?? state.value.editor?.getPath() ?? []);
</script>
<template>
  <nav class="node-toolbar" aria-label="Document context">
    <template v-for="(item, index) in path" :key="item.uuid">
      <span v-if="index" aria-hidden="true">/</span>
      <button type="button" :aria-current="index === path.length - 1 ? 'location' : undefined"
        @click="store.commit(`jigsaw/${Mutations.SetContext}`, item)">
        {{ state.editor?.nodeConfig.getNodePrettyName(item.name) ?? item.name }}
      </button>
    </template>
  </nav>
</template>
<style scoped>
.node-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; padding: 4px 10px;
  border-top: 1px solid var(--border-subtle); background: var(--surface); color: var(--muted-text); }
button { font: inherit; color: inherit; border: 1px solid transparent; border-radius: 5px;
  background: transparent; padding: 4px 6px; cursor: pointer; }
button:hover { background: var(--hover); }
button[aria-current] { color: var(--foreground); font-weight: 600; }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
