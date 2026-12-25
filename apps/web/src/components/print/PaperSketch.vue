<script setup lang="ts">
/** The paper of a printer, drawn at one scale for all of them, so that sizes can be compared with what one holds. */
import { computed } from 'vue'
import type { Sheet } from './quick.ts'

const props = withDefaults(defineProps<{ sheets: Sheet[]; ribbon?: boolean; scale?: number }>(), { scale: 0.36 })

/* `scale`: screen pixels per millimetre of paper. Drawings that are compared with each other share one. */
const GAP = 7
/** An ink ribbon: two rolls, and between them the yellow, magenta and cyan panels as three greys. */
const CASSETTE = { widthMm: 30, heightMm: 66 }

const drawing = computed(() => {
  let x = 0
  const sheets = props.sheets.map((sheet) => {
    const at = x
    x += sheet.widthMm + GAP
    return { ...sheet, x: at }
  })
  const cassette = props.ribbon ? x : undefined
  const width = props.ribbon ? x + CASSETTE.widthMm : x - GAP
  const height = Math.max(...props.sheets.map((s) => s.heightMm), props.ribbon ? CASSETTE.heightMm : 0)
  return { sheets, cassette, width, height }
})
</script>

<template>
  <svg class="sketch" :viewBox="`0 0 ${drawing.width} ${drawing.height}`" :width="drawing.width * scale" :height="drawing.height * scale" aria-hidden="true">
    <g v-for="(s, i) in drawing.sheets" :key="i" :transform="`translate(${s.x} ${drawing.height - s.heightMm})`">
      <rect :class="s.kind === 'card' ? 'card' : 'sheet'" :width="s.widthMm" :height="s.heightMm" />
      <template v-if="s.tearMm">
        <line class="cut" x1="0" :x2="s.widthMm" :y1="s.tearMm" :y2="s.tearMm" />
        <line class="cut" x1="0" :x2="s.widthMm" :y1="s.heightMm - s.tearMm" :y2="s.heightMm - s.tearMm" />
      </template>
      <rect v-if="s.kind === 'square'" class="cut" x="7" y="7" :width="s.widthMm - 14" :height="s.widthMm - 14" />
    </g>
    <g v-if="drawing.cassette !== undefined" :transform="`translate(${drawing.cassette} ${drawing.height - CASSETTE.heightMm})`">
      <rect v-for="(panel, i) in ['yellow', 'magenta', 'cyan']" :key="panel" :class="panel" x="3" :y="12 + i * 14" :width="CASSETTE.widthMm - 6" height="14" />
      <rect class="band" x="3" y="12" :width="CASSETTE.widthMm - 6" height="42" />
      <rect class="roll" x="0" y="0" :width="CASSETTE.widthMm" height="13" rx="6" />
      <rect class="roll" x="0" :y="CASSETTE.heightMm - 13" :width="CASSETTE.widthMm" height="13" rx="6" />
    </g>
  </svg>
</template>

<style scoped>
.sketch {
  display: block;
  flex: none;
  overflow: visible;
}
/* Paper is the one thing here that lies on the table, so it alone casts a shadow. */
.sheet {
  fill: var(--paper);
  filter: drop-shadow(0 1px 1px rgb(0 0 0 / 0.4));
}
:global([data-theme='safelight'] .sketch .sheet) {
  filter: none;
}
.card {
  fill: var(--groove);
  stroke: var(--ink);
  stroke-width: 1px;
  vector-effect: non-scaling-stroke;
}
.cut {
  fill: none;
  stroke: var(--ink);
  stroke-width: 1px;
  stroke-dasharray: 3 2;
  vector-effect: non-scaling-stroke;
}
[data-theme='safelight'] .cut {
  stroke: black;
}
.yellow {
  fill: var(--paper);
}
.magenta {
  fill: var(--groove);
}
.cyan {
  fill: var(--card);
}
.band {
  fill: none;
  stroke: var(--ink);
  stroke-width: 1px;
  vector-effect: non-scaling-stroke;
}
.roll {
  fill: var(--ink);
}
</style>
