<!-- The characteristic curve as a signature on a film card: no axes, a tick at mid grey. -->
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmCurves } from '@bromsilber/engine/contracts'
import './graphs.css'
import { paint } from './color.ts'
import { curveDomains, seriesFromCurves } from './curve.ts'
import { linePath } from './paths.ts'
import { formatNumber, linearScale } from './scale.ts'
import type { CurveSeries } from './types.ts'

const props = withDefaults(defineProps<{
  curves?: FilmCurves
  series?: CurveSeries[]
  midLogH?: number
  width?: number
  height?: number
  /** Replaces the generated description; pass '' when the card already says what it shows. */
  label?: string
}>(), { width: 72, height: 32, label: undefined })

const { t, locale } = useI18n()
const lines = computed(() => props.series ?? (props.curves ? seriesFromCurves(props.curves, c => t(`graphs.channel.${c}`)) : []))
const mid = computed(() => props.midLogH ?? props.curves?.midLogH)
const domains = computed(() => curveDomains(lines.value.map(l => l.points)))
const x = computed(() => linearScale(domains.value.x, [2, props.width - 2]))
// Without axes the empty space under base plus fog would only shrink the curve, but zero stays at the bottom.
const y = computed(() => linearScale([0, Math.max(1, ...lines.value.flatMap(l => l.points.map(p => p[1])))], [props.height - 2, 3]))

const text = computed(() => {
  if (props.label !== undefined) return props.label
  const gamma = props.curves?.gamma
  if (!lines.value.length || !gamma?.length) return t('graphs.curve.title')
  return t('graphs.spark', { gamma: formatNumber(gamma.reduce((a, b) => a + b, 0) / gamma.length, locale.value, 2) })
})
</script>

<template>
  <svg
    class="g-graph spark" :width="width" :height="height" :viewBox="`0 0 ${width} ${height}`"
    :role="text ? 'img' : undefined" :aria-label="text || undefined" :aria-hidden="text ? undefined : true" focusable="false"
  >
    <line class="g-axis" x1="0" :x2="width" :y1="height - 0.5" :y2="height - 0.5" />
    <line v-if="mid !== undefined && lines.length" class="g-axis" :x1="x(mid)" :x2="x(mid)" :y1="height - 6" :y2="height" />
    <g v-for="(l, i) in lines" :key="l.id" :class="paint(l.color, i).class" :style="paint(l.color, i).style">
      <path class="g-casing" :d="linePath(l.points, x, y)" />
      <path class="g-line" :d="linePath(l.points, x, y)" />
    </g>
  </svg>
</template>

<style scoped>
.spark { display: block; }
.spark .g-casing { stroke-width: 3; }
.spark .g-line { stroke-width: 1.5; }
</style>
