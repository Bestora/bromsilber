<script setup lang="ts">
/**
 * The film's characteristic curve in the range photographs use, with something to compare it with: in "expose" the tones of the
 * scene as a hill under the curve, in "develop" the curve of the standard development.
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmCurves } from '@bromsilber/engine/contracts'
import CurveGraph from '../../graphs/CurveGraph.vue'
import { seriesFromCurves } from '../../graphs/curve.ts'
import type { CurveSeries } from '../../graphs/types.ts'
import { clipHill, clipLine, toneHill } from './tones.ts'

const props = defineProps<{
  curves?: FilmCurves
  standard?: FilmCurves
  tones?: number[]
  /** Stops the film gets on top of the camera's reading: moves the hill. */
  shift?: number
  /** Names the standard curve. */
  compareLabel?: string
}>()
const { t } = useI18n()

/** ±8 stops around mid grey, a little more than any film in this app can hold apart. */
const HALF = 8 * Math.log10(2)

const window = computed<[number, number] | undefined>(() => (props.curves ? [props.curves.midLogH - HALF, props.curves.midLogH + HALF] : undefined))
const lines = (curves: FilmCurves): CurveSeries[] =>
  seriesFromCurves(curves, channel => t(`graphs.channel.${channel}`)).map(line => ({ ...line, points: clipLine(line.points, ...window.value!) }))

const series = computed(() => (props.curves ? lines(props.curves) : []))
const compare = computed<CurveSeries[] | undefined>(() => {
  if (!props.curves || !window.value) return undefined
  if (props.tones) {
    const top = Math.max(1, ...series.value.flatMap(line => line.points.map(p => p[1])))
    const hill = toneHill(props.tones, props.curves.midLogH, props.shift ?? 0, top * 0.62)
    return [{ id: 'scene', label: '', points: clipHill(hill, ...window.value) }]
  }
  return props.standard ? lines(props.standard) : undefined
})
</script>

<template>
  <div class="tone-curve" :class="{ hill: tones }">
    <CurveGraph
      :series="series"
      :compare="compare"
      :compare-label="tones ? undefined : compareLabel"
      :mid-log-h="curves?.midLogH"
      :x-domain="window"
      :label="t('develop.curve.label')"
    />
  </div>
</template>

<style scoped>
.tone-curve {
  min-width: 0;
  /* the graph keeps its place while the curves are on their way */
  min-height: 228px;
}
/* The scene is a shape, not a line: fill it. Dense enough for 3:1 against the panel. */
.hill :deep(.g-graph .g-faint) {
  fill: var(--ink);
  fill-opacity: 0.55;
  opacity: 1;
  stroke: none;
}
</style>
