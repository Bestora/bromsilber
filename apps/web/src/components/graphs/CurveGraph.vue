<!--
  Characteristic curves: log exposure against density, with stops from mid grey as a second reading of the same axis.
  `v-model` turns a list of [log H, density] pairs into draggable control points (emulsion lab).
-->
<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmCurves } from '@bromsilber/engine/contracts'
import './graphs.css'
import GraphReadout from './GraphReadout.vue'
import PlotSurface from './PlotSurface.vue'
import { paint } from './color.ts'
import { curveDomains, labelSide, movePoint, seriesFromCurves, stopTicks, summarize } from './curve.ts'
import { linePath, smoothPath, spread, valueAt } from './paths.ts'
import { clamp, formatNumber, linearScale, LOG2, stopsFrom, ticks } from './scale.ts'
import { useWidth } from './useWidth.ts'
import type { CurveSeries, PlotHandle, ReadoutItem, XyPoints } from './types.ts'

const props = withDefaults(defineProps<{
  /** From `darkroom.curves` or `engine.curves(film)`; or give `series`. */
  curves?: FilmCurves
  series?: CurveSeries[]
  /** A second film or setting, drawn faintly. */
  compare?: FilmCurves | CurveSeries[]
  compareLabel?: string
  /** Control points [log H, density], strictly increasing in log H. */
  modelValue?: XyPoints
  pointsLabel?: string
  /** Points only move up and down. */
  lockX?: boolean
  /** log10 lux·s of mid grey; default from `curves`. */
  midLogH?: number
  /** Second axis in stops from mid grey (needs mid grey). */
  stops?: boolean
  xDomain?: [number, number]
  yDomain?: [number, number]
  /** Height in px; default follows the width. */
  height?: number
  /** Name of the graph for screen readers. */
  label?: string
}>(), { stops: true })

const emit = defineEmits<{
  'update:modelValue': [points: XyPoints]
  /** While a point is being dragged. */
  preview: [points: XyPoints]
  /** The gesture ended: the right moment for one undo step. */
  commit: [points: XyPoints]
}>()

const { t, locale } = useI18n()
const clip = useId()
const root = ref<HTMLElement | null>(null)
const width = useWidth(root)
const num = (v: number, digits: number, sign = false) => formatNumber(v, locale.value, digits, { sign })

const channelName = (channel: string) => t(`graphs.channel.${channel}`)
const lines = computed<CurveSeries[]>(() => props.series ?? (props.curves ? seriesFromCurves(props.curves, channelName) : []))
const faint = computed<CurveSeries[]>(() =>
  Array.isArray(props.compare) ? props.compare : props.compare ? seriesFromCurves(props.compare, channelName) : [])
const mid = computed(() => props.midLogH ?? props.curves?.midLogH)
const points = computed(() => props.modelValue ?? [])
const empty = computed(() => !lines.value.some(l => l.points.length) && !points.value.length)

/* ---------------------------------------------------------------- scales. Domains hold still while a point is dragged. */
const frozen = ref<ReturnType<typeof curveDomains>>()
const domains = computed(() => {
  const auto = frozen.value ?? curveDomains([...lines.value, ...faint.value].map(l => l.points).concat([points.value]), points.value.length > 0, mid.value)
  const fallback = empty.value && mid.value !== undefined ? [mid.value - 2, mid.value + 1.5] as [number, number] : auto.x
  return { x: props.xDomain ?? fallback, y: props.yDomain ?? auto.y }
})

const showStops = computed(() => props.stops && mid.value !== undefined)
const side = computed(() => labelSide(lines.value.map(l => l.points)))
const labelWidth = computed(() => Math.max(0, ...lines.value.map(l => l.label.length)) * 6.6)
const vertical = computed(() => {
  const height = props.height ?? Math.round(clamp(width.value * 0.68, 208, 380))
  return { top: showStops.value ? 34 : 20, bottom: height - 34, height }
})
const y = computed(() => linearScale(domains.value.y, [vertical.value.bottom, vertical.value.top]))

/** Where a line is when it leaves the plot on the side of the labels. */
const endOf = (l: CurveSeries): [number, number] | undefined => {
  if (!l.points.length) return undefined
  const at = clamp(l.points[side.value === 'end' ? l.points.length - 1 : 0][0], ...domains.value.x)
  return [at, valueAt(l.points, at)]
}
/** Position alone names a line only if it ends clearly apart from the others; else each name gets a piece of its line. */
const keyed = computed(() => {
  const ends = lines.value.map(l => y.value(endOf(l)?.[1] ?? 0)).sort((a, b) => a - b)
  return lines.value.length > 1 && (side.value === 'start' || ends.some((v, i) => i > 0 && v - ends[i - 1] < 13))
})
const KEY = 18

const box = computed(() => {
  const room = lines.value.length > 1 && side.value === 'end' ? Math.min(90, labelWidth.value + 12 + (keyed.value ? KEY : 0)) : 10
  return { left: 24, right: width.value - Math.max(10, room), ...vertical.value }
})
const x = computed(() => linearScale(domains.value.x, [box.value.left, box.value.right]))

const xTicks = computed(() => ticks(...domains.value.x, Math.floor((box.value.right - box.value.left) / 40)))
const yTicks = computed(() => ticks(...domains.value.y, Math.floor((box.value.bottom - box.value.top) / 34)))
const stopMarks = computed(() =>
  showStops.value ? stopTicks(domains.value.x, mid.value!, Math.floor((box.value.right - box.value.left) / 34)) : [])

/* ---------------------------------------------------------------- line labels */
const labels = computed(() => {
  // One line needs no name at its end: the axis and the read-out say what it is.
  if (lines.value.length < 2) return []
  const at = side.value === 'end'
  const wanted = lines.value.map(l => {
    const end = endOf(l)
    return end ? clamp(y.value(end[1]), box.value.top, box.value.bottom) : box.value.bottom
  })
  // A falling curve has room under its dense end: the names stack below all lines there, in the order of the lines.
  const lowest = Math.max(...wanted)
  const rank = wanted.map((v, i) => wanted.filter((w, k) => w < v || (w === v && k < i)).length)
  const placed = spread(at ? wanted : rank.map(r => lowest + 16 + r * 13), 13, box.value.top + 4, box.value.bottom - 6)
  return lines.value.map((l, i) => {
    const end = endOf(l)
    const from = end ? x.value(end[0]) : box.value.right
    const start = at ? box.value.right + 8 : box.value.left + 6
    return {
      id: l.id, text: l.label, color: l.color, index: i, y: placed[i] + 4,
      x: start + (keyed.value ? KEY : 0),
      key: keyed.value ? `M${start + 1} ${placed[i]}h12` : '',
      leader: at && end && (Math.abs(placed[i] - wanted[i]) > 1 || box.value.right - from > 4) ? `M${from} ${wanted[i]}L${box.value.right + 6} ${placed[i]}` : '',
    }
  })
})

/* ---------------------------------------------------------------- cursor and read-out */
const cursor = ref<number | null>(null)
/** The control point last dragged or nudged: the read-out follows it until the plot is read elsewhere. */
const edited = ref<number | null>(null)
const readAt = computed(() => cursor.value ?? mid.value)

function setCursor(logH: number | null) {
  if (logH !== null) edited.value = null
  cursor.value = logH === null ? null : clamp(logH, ...domains.value.x)
}
function stepCursor(direction: number, big: boolean) {
  const from = cursor.value ?? mid.value ?? (domains.value.x[0] + domains.value.x[1]) / 2
  setCursor(from + direction * LOG2 * (big ? 1 : 1 / 3))
}

const within = (l: CurveSeries, v: number) => l.points.length > 0 && v >= l.points[0][0] - 1e-9 && v <= l.points[l.points.length - 1][0] + 1e-9

const readout = computed<ReadoutItem[]>(() => {
  const point = edited.value === null ? undefined : points.value[edited.value]
  if (point)
    return [
      { label: t('graphs.curve.point', { number: edited.value! + 1, count: points.value.length }), value: '' },
      showStops.value
        ? { label: t('graphs.stops'), value: num(stopsFrom(point[0], mid.value!), 1, true) }
        : { label: t('graphs.curve.exposureShort'), value: t('graphs.logUnit', { value: num(point[0], 2) }) },
      { label: t('graphs.density'), value: num(point[1], 2) },
    ]
  const at = readAt.value
  if (at === undefined || empty.value) return []
  const head: ReadoutItem = cursor.value === null
    ? { label: '', value: t('graphs.atMidGrey') }
    : showStops.value
      ? { label: t('graphs.stops'), value: num(stopsFrom(at, mid.value!), 1, true) }
      : { label: t('graphs.curve.exposureShort'), value: t('graphs.logUnit', { value: num(at, 2) }) }
  const values = lines.value.map((l, i) => {
    const other = faint.value.find(f => f.id === l.id)
    const own = within(l, at) ? num(valueAt(l.points, at), 2) : '–'
    return { label: l.label, color: l.color ?? 'ink', index: i, value: other && within(other, at) ? `${own} (${num(valueAt(other.points, at), 2)})` : own }
  })
  if (!lines.value.length && points.value.length) values.push({ label: props.pointsLabel ?? t('graphs.density'), color: 'ink', index: 0, value: num(valueAt(points.value, at), 2) })
  return [head, ...values]
})

const cursorInfo = computed(() => empty.value ? undefined : {
  x: box.value.left, y: box.value.top, width: box.value.right - box.value.left, height: box.value.bottom - box.value.top,
  label: t('graphs.curve.cursor'),
  min: Number(domains.value.x[0].toFixed(2)), max: Number(domains.value.x[1].toFixed(2)),
  now: Number((readAt.value ?? domains.value.x[0]).toFixed(2)),
  valueText: readout.value.map(r => `${r.label} ${r.value}`.trim()).join(', '),
})

/* ---------------------------------------------------------------- control points */
const pointText = (p: [number, number]) => t('graphs.curve.pointValue', { exposure: num(p[0], 2), density: num(p[1], 2) })
const handles = computed<PlotHandle[]>(() => points.value.map((p, i) => ({
  id: `p${i}`, x: x.value(p[0]), y: y.value(p[1]), axis: props.lockX ? 'y' : 'xy',
  label: t('graphs.curve.point', { number: i + 1, count: points.value.length }),
  valueText: pointText(p), min: domains.value.y[0], max: domains.value.y[1], now: p[1],
})))

let latest: XyPoints | undefined
function change(index: number, nx: number, ny: number, dragging: boolean) {
  latest = movePoint(points.value, index, nx, ny, domains.value, props.lockX)
  edited.value = index
  cursor.value = null
  emit('update:modelValue', latest)
  if (dragging) emit('preview', latest)
}
function grab() {
  frozen.value = domains.value
  latest = undefined
}
function drag(id: string, px: number, py: number) {
  change(Number(id.slice(1)), x.value.invert(px), y.value.invert(py), true)
}
function release() {
  frozen.value = undefined
  if (latest) emit('commit', latest)
}
function nudge(id: string, dx: number, dy: number) {
  const i = Number(id.slice(1))
  change(i, points.value[i][0] + dx * 0.05, points.value[i][1] + dy * 0.02, false)
  emit('commit', latest!)
}

/* ---------------------------------------------------------------- text for screen readers */
const description = computed(() => {
  if (empty.value) return t('graphs.curve.empty')
  const sentences = [t('graphs.curve.range', { from: num(domains.value.x[0], 2), to: num(domains.value.x[1], 2) })]
  for (const l of lines.value) {
    const s = summarize(l.points, mid.value)
    const name = l.id === 'visual' ? t('graphs.curve.blackAndWhite') : l.label
    sentences.push(t(s.rises ? 'graphs.curve.rises' : 'graphs.curve.falls', { name, min: num(s.min, 2), max: num(s.max, 2) }))
    if (s.mid !== undefined) sentences.push(t('graphs.curve.atMid', { value: num(s.mid, 2) }))
  }
  if (faint.value.length && props.compareLabel) sentences.push(t('graphs.compare', { name: props.compareLabel }))
  if (points.value.length) sentences.push(t('graphs.curve.points', { count: points.value.length }))
  return sentences.join(' ')
})
</script>

<template>
  <figure ref="root" class="g-graph" :aria-label="label ?? t('graphs.curve.title')">
    <figcaption class="g-sr">{{ description }}</figcaption>
    <GraphReadout :items="readout" aria-hidden="true" />
    <PlotSurface
      :width="width" :height="box.height" :cursor="cursorInfo" :handles="handles"
      @point="px => setCursor(px === null ? null : x.invert(px))" @step="stepCursor"
      @grab="grab" @drag="drag" @release="release" @nudge="nudge"
    >
      <clipPath :id="clip"><rect :x="box.left" :y="box.top - 6" :width="box.right - box.left" :height="box.bottom - box.top + 12" /></clipPath>
      <line v-for="v in xTicks" :key="`x${v}`" class="g-grid" :x1="x(v)" :x2="x(v)" :y1="box.top" :y2="box.bottom" />
      <line v-for="v in yTicks" :key="`y${v}`" class="g-grid" :x1="box.left" :x2="box.right" :y1="y(v)" :y2="y(v)" />
      <line class="g-axis" :x1="box.left" :x2="box.right" :y1="box.bottom" :y2="box.bottom" />
      <text v-for="v in empty ? [] : xTicks" :key="`tx${v}`" class="g-tick" :text-anchor="x(v) < box.left + 8 ? 'start' : 'middle'" :x="x(v)" :y="box.bottom + 15">{{ formatNumber(v, locale, 1, { trim: true }) }}</text>
      <text v-for="v in empty ? [] : yTicks" :key="`ty${v}`" class="g-tick" text-anchor="end" :x="box.left - 5" :y="y(v) + 4">{{ formatNumber(v, locale, 1, { trim: true }) }}</text>
      <text class="g-title" :x="box.right" :y="box.bottom + 30" text-anchor="end">{{ t('graphs.curve.exposure') }}</text>
      <text class="g-title" x="0" :y="11">{{ t('graphs.density') }}</text>

      <template v-if="showStops">
        <text class="g-title" :x="box.right" y="11" text-anchor="end">{{ t('graphs.curve.stopsAxis') }}</text>
        <template v-for="m in stopMarks" :key="m.stops">
          <line class="g-axis" :x1="x(m.logH)" :x2="x(m.logH)" :y1="box.top - 4" :y2="box.top" />
          <text class="g-tick" :x="x(m.logH)" :y="box.top - 8" text-anchor="middle">{{ num(m.stops, 0, true) }}</text>
        </template>
      </template>

      <template v-if="mid !== undefined && !empty && mid > domains.x[0] && mid < domains.x[1]">
        <line class="g-mark" :x1="x(mid)" :x2="x(mid)" :y1="box.top" :y2="box.bottom" />
        <text class="g-title g-halo" :x="x(mid) - 5" :y="box.top + 12" text-anchor="end">{{ t('graphs.midGrey') }}</text>
      </template>

      <g :clip-path="`url(#${clip})`">
        <path v-for="l in faint" :key="`c${l.id}`" class="g-faint" :d="linePath(l.points, x, y)" />
      </g>
      <g v-for="(l, i) in lines" :key="l.id" :class="paint(l.color, i).class" :style="paint(l.color, i).style">
        <path class="g-casing" :d="linePath(l.points, x, y)" :clip-path="`url(#${clip})`" />
        <path class="g-line" :d="linePath(l.points, x, y)" :clip-path="`url(#${clip})`" />
        <circle v-if="readAt !== undefined && within(l, readAt)" class="g-dot" r="3.5" :cx="x(readAt)" :cy="y(valueAt(l.points, readAt))" />
      </g>
      <line v-if="cursor !== null" class="g-cursor" :x1="x(cursor)" :x2="x(cursor)" :y1="box.top" :y2="box.bottom" />

      <template v-for="l in labels" :key="`l${l.id}`">
        <path v-if="l.leader" class="g-faint" :d="l.leader" />
        <g v-if="l.key" :class="paint(l.color, l.index).class" :style="paint(l.color, l.index).style">
          <path class="g-casing" :d="l.key" /><path class="g-line" :d="l.key" />
        </g>
        <text class="g-label g-halo" :x="l.x" :y="l.y">{{ l.text }}</text>
      </template>

      <g v-if="points.length" class="g-c-ink g-d0">
        <path class="g-line" :d="smoothPath(points, x, y)" />
        <rect v-for="(p, i) in points" :key="i" class="g-handle" width="10" height="10" rx="2.5" :x="x(p[0]) - 5" :y="y(p[1]) - 5" />
      </g>

      <text v-if="empty" class="g-empty" text-anchor="middle" :x="(box.left + box.right) / 2" :y="(box.top + box.bottom) / 2">{{ t('graphs.curve.emptyShort') }}</text>
    </PlotSurface>
    <p v-if="faint.length && compareLabel" class="note" aria-hidden="true">{{ t('graphs.compare', { name: compareLabel }) }}</p>
  </figure>
</template>

<style scoped>
figure { margin: 0; }
.note { margin: 0; font-size: 12px; color: var(--ink-soft); }
</style>
