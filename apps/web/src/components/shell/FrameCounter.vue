<script setup lang="ts">
/** The phone's way to the strip: one frame of it with the number of the open picture, like a camera's frame counter. */
import { computed } from 'vue'
import type { FilmKind } from '@bromsilber/engine/types/film'
import { FILM, SEGMENT_MM, SEGMENT_PATH, stripColours } from './filmStrip.ts'

const props = defineProps<{ frame: number; kind?: FilmKind }>()
const colours = computed(() => stripColours(props.kind))
</script>

<template>
  <svg class="counter" :viewBox="`0 0 ${SEGMENT_MM} ${FILM.width}`" aria-hidden="true" focusable="false" :style="{ '--strip-base': colours.base, '--strip-print': colours.print }">
    <path :d="SEGMENT_PATH" fill-rule="evenodd" />
    <text :x="SEGMENT_MM / 2" y="23.5" text-anchor="middle">{{ frame }}</text>
  </svg>
</template>

<style scoped>
.counter {
  display: block;
  width: 39px;
  height: 36px;
}
path {
  fill: var(--strip-base);
}
text {
  fill: var(--strip-print);
  font-size: 17px;
  font-weight: 700;
  font-stretch: var(--condensed);
  font-variant-numeric: tabular-nums;
}
/* The safelight stays the only light. */
[data-theme='safelight'] .counter {
  --strip-base: var(--groove) !important;
  --strip-print: var(--ink) !important;
}
</style>
