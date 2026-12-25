<script setup lang="ts">
/**
 * A strip of developed 135 or roll film, drawn to the proportions of the real thing: eight perforations per 38 mm frame pitch,
 * the maker's name above, the frame numbers ("12", "12A") below. The holes show the light table through them.
 */
import { computed } from 'vue'

const props = defineProps<{
  width: number
  height: number
  margin: number
  gap: number
  /** Where the frames lie. */
  frames: { x: number; width: number }[]
  /** Printed under each frame. */
  numbers: string[]
  edgeText: string
  perforated: boolean
  /** Perforations per frame pitch: 8 for full frames, 4 for half frames. */
  perfs?: number
}>()

/** Height left for print between the edge of the film and the perforations. */
const PRINT = 14

const hole = computed(() => {
  const pitch = ((props.frames[0]?.width ?? 0) + props.gap) / (props.perfs ?? 8)
  return { pitch, width: pitch * (1.98 / 4.75), height: Math.min(pitch * (2.8 / 4.75), props.margin - PRINT - 3) }
})

/** All holes in one path: a full roll on screen stays a few dozen elements. */
const holes = computed(() => {
  if (!props.perforated) return ''
  const { pitch, width, height } = hole.value
  if (pitch < 4) return ''
  const r = Math.min(width, height) * 0.25
  const inner = width - 2 * r
  const side = height - 2 * r
  const rows = [props.margin - 3 - height, props.height - props.margin + 3]
  let d = ''
  for (let x = (pitch - width) / 2; x + width < props.width; x += pitch)
    for (const y of rows)
      d += `M${(x + r).toFixed(1)} ${y}h${inner}q${r} 0 ${r} ${r}v${side}q0 ${r} ${-r} ${r}h${-inner}q${-r} 0 ${-r} ${-r}v${-side}q0 ${-r} ${r} ${-r}z`
  return d
})

/** The film's name at the start and then every third frame, as long as it has room to be read. */
const names = computed(() => props.frames.filter((_, i) => i % 3 === 0 && (i === 0 || props.frames[i + 1])).map(f => f.x))
</script>

<template>
  <svg class="base" :width="width" :height="height" :viewBox="`0 0 ${width} ${height}`" aria-hidden="true" focusable="false">
    <rect class="film" :width="width" :height="height" />
    <path class="holes" :d="holes" />
    <text v-for="x in names" :key="x" class="print" :x="x" y="11.5">{{ edgeText }}</text>
    <template v-for="(frame, i) in frames" :key="i">
      <text class="print number" :x="frame.x + frame.width / 2" :y="height - 3" text-anchor="middle">{{ numbers[i] }}</text>
      <text v-if="numbers[i] && frame.width > 90 && i < frames.length - 1" class="print half" :x="frame.x + frame.width + gap / 2" :y="height - 3" text-anchor="middle">{{ numbers[i] }}A</text>
    </template>
  </svg>
</template>

<style scoped>
.base {
  display: block;
  max-width: none;
}
.film {
  fill: var(--strip);
}
.holes {
  fill: var(--paper);
}
.print {
  fill: var(--paper);
  font-family: var(--font);
  font-size: var(--text-12);
  font-stretch: var(--condensed);
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.number {
  font-variant-numeric: tabular-nums;
}
.half {
  font-weight: 500;
  opacity: 0.6;
}
</style>
