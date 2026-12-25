<script setup lang="ts">
/** A screw-in filter seen from the front: knurled black mount, glass in its measured colour, one reflection. */
defineProps<{ color?: string }>()
</script>

<template>
  <svg class="filter-glass" viewBox="0 0 48 48" width="48" height="48" aria-hidden="true" focusable="false">
    <template v-if="color">
      <circle class="mount" cx="24" cy="24" r="23" />
      <circle class="knurl" cx="24" cy="24" r="21.5" />
      <circle cx="24" cy="24" r="17.5" :fill="color" />
      <path class="shine" d="M13 20.5a11.5 11.5 0 0 1 9-8.8" />
    </template>
    <circle v-else class="empty" cx="24" cy="24" r="21.5" />
  </svg>
</template>

<style scoped>
.mount {
  fill: #0d0d0d;
}
.knurl {
  fill: none;
  stroke: #6a6a6a;
  stroke-width: 2;
  stroke-dasharray: 1 1.6;
}
/* The reflection is a property of glass, not of the interface: white in both themes. */
.shine {
  fill: none;
  stroke: #ffffff;
  stroke-width: 2;
  stroke-linecap: round;
  opacity: 0.55;
}
.empty {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-dasharray: 3 3;
}
:global([data-theme='safelight'] .filter-glass) {
  filter: brightness(0.6);
}
</style>
