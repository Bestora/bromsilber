<!-- Tones of the picture in stops below white, from the engine's 256 log bins, with clipping marks at both ends. -->
<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import './graphs.css'
import GraphReadout from './GraphReadout.vue'
import PlotSurface from './PlotSurface.vue'
import { ceilingOf, columns, HISTOGRAM_RANGE, MID_GREY_STOPS, shareBelow, visibleRange } from './histogram.ts'
import { clamp, formatNumber, linearScale, ticks } from './scale.ts'
import { useWidth } from './useWidth.ts'
import type { ReadoutItem } from './types.ts'

const props = withDefaults(defineProps<{
  /** `darkroom.histogram`: 256 bins of log2 light from `range[0]` to `range[1]` stops, 0 = white. */
  histogram?: { bins: ArrayLike<number>; clippedLow: number; clippedHigh: number }
  range?: [number, number]
  height?: number
  label?: string
}>(), { range: () => HISTOGRAM_RANGE, height: 112 })

const { t, locale } = useI18n()
const root = ref<HTMLElement | null>(null)
const width = useWidth(root)
const num = (v: number, digits: number) => formatNumber(v, locale.value, digits)
const percent = (share: number) => {
  if (share > 0 && share < 0.001) return t('graphs.histogram.tiny', { value: num(0.1, 1) })
  return t('graphs.histogram.percent', { value: num(share * 100, share > 0 && share < 0.1 ? 1 : 0) })
}

const empty = computed(() => !props.histogram || !Array.prototype.some.call(props.histogram.bins, (v: number) => v > 0))
const shown = computed<[number, number]>(() => empty.value ? [-10, 0] : visibleRange(props.histogram!.bins, props.range))
const box = computed(() => ({ left: 4, right: width.value - 4, top: 14, bottom: props.height - 18 }))
const x = computed(() => linearScale(shown.value, [box.value.left, box.value.right]))

const cols = computed(() => empty.value ? [] : columns(props.histogram!.bins, clamp(Math.floor((box.value.right - box.value.left) / 3), 40, 128), shown.value, props.range))
const area = computed(() => {
  if (!cols.value.length) return ''
  const ceiling = ceilingOf(cols.value)
  const top = (share: number) => box.value.bottom - Math.min(1, share / ceiling) * (box.value.bottom - box.value.top)
  const steps = cols.value.map(c => `L${x.value(c.from).toFixed(1)} ${top(c.share).toFixed(1)}H${x.value(c.to).toFixed(1)}`).join('')
  return `M${box.value.left} ${box.value.bottom}${steps}L${box.value.right} ${box.value.bottom}Z`
})
const xTicks = computed(() => ticks(...shown.value, Math.floor((box.value.right - box.value.left) / 40)).filter(Number.isInteger))

const low = computed(() => props.histogram?.clippedLow ?? 0)
const high = computed(() => props.histogram?.clippedHigh ?? 0)
/** Shares below a twentieth of a percent are noise, not clipping. */
const LIMIT = 0.0005

const cursor = ref<number | null>(null)
const setCursor = (stops: number | null) => { cursor.value = stops === null ? null : clamp(Math.round(stops), Math.ceil(shown.value[0] + 0.5), Math.floor(shown.value[1])) }
const nearStop = computed(() => cursor.value === null || empty.value ? 0 :
  shareBelow(props.histogram!.bins, cursor.value + 0.5, props.range) - shareBelow(props.histogram!.bins, cursor.value - 0.5, props.range))

const readout = computed<ReadoutItem[]>(() => {
  if (empty.value) return []
  if (cursor.value === null)
    return [
      { label: t('graphs.histogram.black'), value: percent(low.value) },
      { label: t('graphs.histogram.white'), value: percent(high.value) },
    ]
  return [
    { label: t('graphs.stops'), value: formatNumber(cursor.value, locale.value, 0, { sign: true }) },
    { label: t('graphs.histogram.share'), value: percent(nearStop.value) },
  ]
})

const cursorInfo = computed(() => empty.value ? undefined : {
  x: box.value.left, y: 0, width: box.value.right - box.value.left, height: box.value.bottom,
  label: t('graphs.histogram.cursor'), min: shown.value[0], max: shown.value[1], now: cursor.value ?? Math.round(MID_GREY_STOPS),
  valueText: readout.value.map(r => `${r.label} ${r.value}`).join(', '),
})

const description = computed(() => empty.value ? t('graphs.histogram.empty') : t('graphs.histogram.describe', {
  below: percent(shareBelow(props.histogram!.bins, MID_GREY_STOPS, props.range)),
  low: percent(low.value), high: percent(high.value),
}))
</script>

<template>
  <figure ref="root" class="g-graph" :aria-label="label ?? t('graphs.histogram.title')">
    <figcaption class="g-sr">{{ description }}</figcaption>
    <GraphReadout :items="readout" aria-hidden="true" />
    <PlotSurface
      :width="width" :height="height" :cursor="cursorInfo"
      @point="px => setCursor(px === null ? null : x.invert(px))"
      @step="(direction, big) => setCursor((cursor ?? -2) + direction * (big ? 3 : 1))"
    >
      <line v-for="v in xTicks" :key="v" class="g-grid" :x1="x(v)" :x2="x(v)" :y1="box.top" :y2="box.bottom" />
      <path class="tones" :d="area" />
      <line class="g-axis" :x1="box.left" :x2="box.right" :y1="box.bottom" :y2="box.bottom" />
      <text v-for="v in xTicks" :key="`t${v}`" class="g-tick" :text-anchor="x(v) > box.right - 8 ? 'end' : x(v) < box.left + 8 ? 'start' : 'middle'" :x="x(v)" :y="box.bottom + 14">{{ formatNumber(v, locale, 0) }}</text>
      <template v-if="!empty">
        <line class="g-mark" :x1="x(MID_GREY_STOPS)" :x2="x(MID_GREY_STOPS)" :y1="box.top" :y2="box.bottom" />
        <text class="g-title" text-anchor="middle" :x="x(MID_GREY_STOPS)" y="11">{{ t('graphs.midGrey') }}</text>
      </template>
      <!-- Clipping: a solid bar and a warning triangle at the end that loses detail; the words are in the read-out. -->
      <template v-if="low > LIMIT">
        <rect class="clip" :x="box.left - 4" :y="box.top" width="4" :height="box.bottom - box.top" />
        <path class="clip" :d="`M${box.left - 4} 11L${box.left + 1} 2L${box.left + 6} 11Z`" />
      </template>
      <template v-if="high > LIMIT">
        <rect class="clip" :x="box.right" :y="box.top" width="4" :height="box.bottom - box.top" />
        <path class="clip" :d="`M${box.right - 6} 11L${box.right - 1} 2L${box.right + 4} 11Z`" />
      </template>
      <rect v-if="cursor !== null" class="band" :x="x(clamp(cursor - 0.5, ...shown))" :width="x(clamp(cursor + 0.5, ...shown)) - x(clamp(cursor - 0.5, ...shown))" :y="box.top" :height="box.bottom - box.top" />
      <text v-if="empty" class="g-empty" text-anchor="middle" :x="width / 2" :y="(box.top + box.bottom) / 2 + 4">{{ t('graphs.histogram.emptyShort') }}</text>
    </PlotSurface>
    <p class="axis" aria-hidden="true">{{ t('graphs.histogram.axis') }}</p>
  </figure>
</template>

<style scoped>
figure { margin: 0; }
.tones { fill: var(--ink); opacity: 0.82; }
/* A solid red area would be the brightest thing in a dark room. */
:global(:root[data-theme='safelight'] .g-graph .tones) { opacity: 0.5; }
.clip { fill: var(--ink); }
.band { fill: none; stroke: var(--paper); stroke-width: 1.5; }
.axis { margin: 0; font-size: 12px; text-align: right; color: var(--ink-soft); }
</style>
