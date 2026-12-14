<script setup lang="ts">
defineProps<{ name: 'save' | 'undo' | 'redo' | 'insert' | 'remove' | 'settings' | 'info' | 'search' }>();
</script>
<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <path v-if="name === 'save'" d="M5 3h12l3 3v15H4V3zm3 0v6h8V3M8 21v-7h8v7" />
    <path v-else-if="name === 'undo'" d="M9 8 5 12l4 4M5 12h8c4 0 6 2 6 5" />
    <path v-else-if="name === 'redo'" d="m15 8 4 4-4 4m4-4h-8c-4 0-6 2-6 5" />
    <path v-else-if="name === 'insert'" d="M12 4v16M4 12h16" />
    <path v-else-if="name === 'remove'" d="M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13M10 11v5m4-5v5" />
    <template v-else-if="name === 'settings'">
      <path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4" />
      <circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" />
    </template>
    <path v-else-if="name === 'info'" d="M5 3h10l4 4v14H5zM15 3v4h4M8 11h8M8 14h8M8 17h5" />
    <template v-else><circle cx="10" cy="10" r="6" /><path d="m14 14 6 6M7 10h6" /></template>
  </svg>
</template>
