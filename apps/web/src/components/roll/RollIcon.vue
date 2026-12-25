<script setup lang="ts">
/** The few signs only the light table needs, drawn like the ones in `UiIcon`: 20 px grid, 1.5 px lines. */
const PATHS = {
  folder: 'M2.5 5h5l2 2.5h8V16h-15z',
  copy: 'M7 7h10v10.5H7zM7 13H3V2.5h10V7',
  paste: 'M6.5 4H4v13.5h12V4h-2.5M7 2.5h6V6H7zM7 10h6M7 13.5h4',
  duplicate: 'M2.5 2.5h11v11h-11zM6.5 13.5v4h11v-11h-4M8 5.5v5M5.5 8h5',
  select: 'M3 3h14v14H3zM6.5 10.5l2.5 2.5 4.5-5.5',
  strips: 'M2 4h16v5H2zM2 12h16v5H2zM7 4v5M13 4v5M7 12v5M13 12v5',
  prints: 'M2.5 3.5h9v6h-9zM14 3.5h3.5v6H14zM2.5 12h4v4.5h-4zM9 12h8.5v4.5H9z',
}
defineProps<{ name: keyof typeof PATHS }>()
</script>

<template>
  <svg class="icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path :d="PATHS[name]" /></svg>
</template>

<style scoped>
.icon {
  width: 20px;
  height: 20px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: square;
}
</style>
