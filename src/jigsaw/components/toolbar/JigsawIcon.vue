<script setup lang="ts">
defineProps<{ name: 'save' | 'undo' | 'redo' | 'insert' | 'remove' | 'settings' | 'info' | 'search' | 'help' | 'about' | 'attributes' |
  'bold' | 'italic' | 'underline' | 'strikethrough' | 'code' | 'superscript' | 'subscript' | 'bulletList' | 'orderedList' }>();
</script>
<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <path v-if="name === 'save'" d="M5 3h12l3 3v15H4V3zm3 0v6h8V3M8 21v-7h8v7" />
    <path v-else-if="name === 'undo'" d="M9 8 5 12l4 4M5 12h8c4 0 6 2 6 5" />
    <path v-else-if="name === 'redo'" d="m15 8 4 4-4 4m4-4h-8c-4 0-6 2-6 5" />
    <path v-else-if="name === 'insert'" d="M12 4v16M4 12h16" />
    <path v-else-if="name === 'attributes'" d="M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4" />
    <path v-else-if="name === 'remove'" d="M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13M10 11v5m4-5v5" />
    <path v-else-if="name === 'bold'" d="M7 4h6a4 4 0 0 1 0 8H7zm0 8h7a4 4 0 0 1 0 8H7z" />
    <path v-else-if="name === 'italic'" d="M10 4h8M6 20h8M14 4l-4 16" />
    <path v-else-if="name === 'underline'" d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14" />
    <path v-else-if="name === 'strikethrough'" d="M5 12h14M16 7c-.8-2-2.4-3-4.5-3-2.5 0-4 1.3-4 3.2 0 1.3.8 2.2 2.4 2.8M8 17c.7 2 2.4 3 4.7 3 2.3 0 3.8-1.2 3.8-3 0-1.2-.8-2-2.3-2.6" />
    <path v-else-if="name === 'code'" d="m8 7-5 5 5 5m8-10 5 5-5 5m-2-12-4 14" />
    <path v-else-if="name === 'superscript'" d="m4 10 8 10M12 10 4 20m11-14c0-2 4-2 4 0 0 1-1 2-4 5h4" />
    <path v-else-if="name === 'subscript'" d="m4 4 8 10M12 4 4 14m3 4c0-2 4-2 4 0 0 1-1 2-4 5h4" />
    <path v-else-if="name === 'bulletList'" d="M9 6h11M9 12h11M9 18h11M4 6h.1M4 12h.1M4 18h.1" />
    <path v-else-if="name === 'orderedList'" d="M10 6h10M10 12h10M10 18h10M3 5l1-1v4m-1 0h2M3 11c0-1 2-1 2 0s-2 2-2 3h2m-2 2h2l-1 1c2 0 2 2-1 2" />
    <template v-else-if="name === 'settings'">
      <path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4" />
      <circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" />
    </template>
    <path v-else-if="name === 'info'" d="M5 3h10l4 4v14H5zM15 3v4h4M8 11h8M8 14h8M8 17h5" />
    <path v-else-if="name === 'help'" d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm-2.5-12a2.5 2.5 0 0 1 5 0c0 1.5-2.5 2-2.5 4m0 3h.01" />
    <path v-else-if="name === 'about'" d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-10v5m0-8h.01" />
    <template v-else><circle cx="10" cy="10" r="6" /><path d="m14 14 6 6M7 10h6" /></template>
  </svg>
</template>
