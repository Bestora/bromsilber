<!--
  Spectral sensitivity or dye density from 380 to 730 nm, the visible spectrum as a strip on the axis.
  `v-model` makes one curve editable: move, widen and raise it (`edit="shape"`), or drag it point by point (`edit="points"`).
  Both keep the form of the curve where it is not touched.
-->
<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import './graphs.css'
import GraphReadout from './GraphReadout.vue'
import PlotSurface from './PlotSurface.vue'
import { paint } from './color.ts'
import { linePath, spread, valueAt } from './paths.ts'
import { clamp, formatNumber, linearScale, LOG2, ticks } from './scale.ts'
import { brushCurve, handleWavelengths, NM_MAX, NM_MIN, shapeOf, spectrumDomain, transformCurve, wavelengthRgb, type SpectrumUnit } from './spectrum.ts'
import { useWidth } from './useWidth.ts'
import type { LayerColor, PlotHandle, ReadoutItem, SpectrumSeries, XyPoints } from './types.ts'

const props = withDefaults(defineProps<{
  series?: SpectrumSeries[]
  /** `log`: log10 sensitivity, `density`: spectral density. */
  unit?: SpectrumUnit
  /** The editable curve [nm, value]. */
  modelValue?: XyPoints
  editLabel?: string
  editColor?: LayerColor
  edit?: 'shape' | 'points'
  yDomain?: [number, number]
  height?: number
  label?: string
}>(), { series: () => [], unit: 'density', edit: 'shape', editColor: 'ink' })

const emit = defineEmits<{
  'update:modelValue': [points: XyPoints]
  preview: [points: XyPoints]
  commit: [points: XyPoints]
}>()

const { t, locale } = useI18n()
const clip = useId()
const root = ref<HTMLElement | null>(null)
const width = useWidth(root)
const num = (v: number, digits: number) => formatNumber(v, locale.value, digits)

const lines = computed<SpectrumSeries[]>(() => [
  ...props.series,
  ...(props.modelValue ? [{ id: 'edit', label: props.editLabel ?? t('graphs.spectrum.edited'), color: props.editColor, points: props.modelValue }] : []),
])
const empty = computed(() => !lines.value.some(l => l.points.length))

const frozen = ref<[number, number]>()
const domain = computed(() => props.yDomain ?? frozen.value ?? spectrumDomain(lines.value.map(l => l.points), props.unit))

const box = computed(() => {
  const height = props.height ?? Math.round(clamp(width.value * 0.58, 184, 320))
  return { left: 26, right: width.value - 8, top: 22, bottom: height - 30, height }
})
const x = computed(() => linearScale([NM_MIN, NM_MAX], [box.value.left, box.value.right]))
const y = computed(() => linearScale(domain.value, [box.value.bottom, box.value.top]))
const clampedY = (v: number) => y.value(clamp(v, ...domain.value))

const xTicks = computed(() => ticks(NM_MIN, NM_MAX, width.value < 280 ? 4 : 7).filter(v => v < NM_MAX - 20))
const yTicks = computed(() => ticks(...domain.value, Math.floor((box.value.bottom - box.value.top) / 30)))

/** The strip: one patch per 10 nm, the colours of the wavelengths themselves. */
const patches = computed(() => Array.from({ length: 35 }, (_, i) => {
  const nm = NM_MIN + i * 10
  return { nm, x: x.value(nm), width: x.value(nm + 10) - x.value(nm) + 0.5, fill: `rgb(${wavelengthRgb(nm + 5).join(' ')})` }
}))
const regions = [{ nm: 450, key: 'blue' }, { nm: 540, key: 'green' }, { nm: 650, key: 'red' }]

/* ---------------------------------------------------------------- labels at the peaks */
const peaks = computed(() => lines.value.filter(l => l.points.length).map(l => ({ line: l, shape: shapeOf(l.points, props.unit) })))
const labels = computed(() => {
  const half = Math.max(0, ...peaks.value.map(p => p.line.label.length)) * 3.3 + 3
  const placed = spread(peaks.value.map(p => x.value(p.shape.peakNm)), half * 2, box.value.left + half, box.value.right - half)
  return peaks.value.map((p, i) => {
    // Keep clear of the drag handle on the peak of the edited curve.
    const lift = p.line.id === 'edit' ? 13 : 7
    return { id: p.line.id, text: p.line.label, x: placed[i], y: Math.max(box.value.top + 1, clampedY(p.shape.peak) - lift) }
  })
})

/* ---------------------------------------------------------------- read-out */
const cursor = ref<number | null>(null)
const setCursor = (nm: number | null) => { cursor.value = nm === null ? null : Math.round(clamp(nm, NM_MIN, NM_MAX) / 5) * 5 }

const inside = (l: SpectrumSeries, nm: number) => l.points.length > 0 && nm >= l.points[0][0] - 2 && nm <= l.points[l.points.length - 1][0] + 2
/** Peak of the edited curve when the gesture began: a log sensitivity only means something as a change. */
const startPeak = ref<number>()
const stopsText = (from: number, to: number) =>
  t('graphs.spectrum.stopsChange', { value: formatNumber((to - from) / LOG2, locale.value, 1, { sign: true }) })

const readout = computed<ReadoutItem[]>(() => {
  const at = cursor.value
  if (at === null) {
    if (props.modelValue?.length) {
      const s = shapeOf(props.modelValue, props.unit)
      const items = [
        { label: t('graphs.spectrum.peak'), value: t('graphs.spectrum.nm', { value: num(s.peakNm, 0) }) },
        { label: t('graphs.spectrum.width'), value: t('graphs.spectrum.nm', { value: num(s.halfRightNm - s.halfLeftNm, 0) }) },
      ]
      if (props.unit === 'density') items.push({ label: t('graphs.spectrum.height'), value: num(s.peak, 2) })
      else if (startPeak.value !== undefined) items.push({ label: t('graphs.spectrum.speed'), value: stopsText(startPeak.value, s.peak) })
      return items
    }
    return peaks.value.map((p, i) => ({ label: p.line.label, color: p.line.color ?? 'ink', index: i, value: t('graphs.spectrum.nm', { value: num(p.shape.peakNm, 0) }) }))
  }
  return [
    { label: t('graphs.spectrum.wavelength'), value: t('graphs.spectrum.nm', { value: num(at, 0) }) },
    ...lines.value.map((l, i) => ({ label: l.label, color: l.color ?? 'ink', index: i, value: inside(l, at) ? num(valueAt(l.points, at), 2) : '–' })),
  ]
})

const cursorInfo = computed(() => empty.value ? undefined : {
  x: box.value.left, y: box.value.top, width: box.value.right - box.value.left, height: box.value.bottom - box.value.top,
  label: t('graphs.spectrum.cursor'), min: NM_MIN, max: NM_MAX, now: cursor.value ?? 555,
  valueText: readout.value.map(r => `${r.label} ${r.value}`).join(', '),
})

/* ---------------------------------------------------------------- editing */
const reach = computed(() => {
  const nm = handleWavelengths(props.modelValue ?? [], box.value.right - box.value.left)
  return nm.length > 1 ? nm[1] - nm[0] : 40
})
/** Handle positions of a drag stay where they were grabbed, even if the curve's points change underneath. */
const heldWavelengths = ref<number[]>()

const handles = computed<PlotHandle[]>(() => {
  const curve = props.modelValue
  if (!curve?.length) return []
  const name = props.editLabel ?? t('graphs.spectrum.edited')
  const [low, high] = domain.value
  if (props.edit === 'points') {
    const nms = heldWavelengths.value ?? handleWavelengths(curve, box.value.right - box.value.left)
    return nms.map(nm => {
      const value = valueAt(curve, nm)
      return {
        id: `nm${nm}`, x: x.value(nm), y: clampedY(value), axis: 'y',
        label: t('graphs.spectrum.pointAt', { name, nm: num(nm, 0) }), valueText: num(value, 2), min: low, max: high, now: Number(value.toFixed(2)),
      }
    })
  }
  const s = shapeOf(curve, props.unit)
  const side = (id: 'left' | 'right', nm: number): PlotHandle => ({
    id, x: x.value(nm), y: clampedY(valueAt(curve, nm)), axis: 'x',
    label: t(`graphs.spectrum.${id}`, { name }), valueText: t('graphs.spectrum.nm', { value: num(nm, 0) }), min: NM_MIN, max: NM_MAX, now: Math.round(nm),
  })
  return [
    {
      id: 'peak', x: x.value(s.peakNm), y: clampedY(s.peak), axis: 'xy', label: t('graphs.spectrum.centre', { name }),
      valueText: t(props.unit === 'log' ? 'graphs.spectrum.peakLog' : 'graphs.spectrum.peakValue', { nm: num(s.peakNm, 0), value: num(s.peak, 2) }), min: NM_MIN, max: NM_MAX, now: Math.round(s.peakNm),
    },
    side('left', s.halfLeftNm),
    side('right', s.halfRightNm),
  ]
})

let start: XyPoints | undefined
let latest: XyPoints | undefined

/** Change the curve as it was at the start of the gesture, so that resampling never accumulates. */
function reshape(from: XyPoints, id: string, nm: number, value: number): XyPoints {
  if (id.startsWith('nm')) return brushCurve(from, Number(id.slice(2)), value, reach.value, domain.value)
  const s = shapeOf(from, props.unit)
  if (id === 'peak') return transformCurve(from, { shiftNm: Math.round(nm - s.peakNm), peak: clamp(value, ...domain.value) }, props.unit)
  const half = (id === 'left' ? s.halfLeftNm : s.halfRightNm) - s.peakNm
  const wanted = id === 'left' ? Math.min(-5, nm - s.peakNm) : Math.max(5, nm - s.peakNm)
  return Math.abs(half) < 1 ? from : transformCurve(from, { widthScale: wanted / half }, props.unit)
}

function send(points: XyPoints, dragging: boolean) {
  latest = points
  emit('update:modelValue', points)
  if (dragging) emit('preview', points)
}
function grab() {
  start = props.modelValue
  latest = undefined
  cursor.value = null
  startPeak.value = start?.length ? shapeOf(start, props.unit).peak : undefined
  frozen.value = domain.value
  if (props.edit === 'points') heldWavelengths.value = handleWavelengths(start ?? [], box.value.right - box.value.left)
}
function drag(id: string, px: number, py: number) {
  if (!start) return
  send(reshape(start, id, x.value.invert(px), y.value.invert(py)), true)
  // A single point being drawn is read where it is.
  if (id.startsWith('nm')) cursor.value = Number(id.slice(2))
}
function release() {
  frozen.value = undefined
  heldWavelengths.value = undefined
  if (latest) emit('commit', latest)
}
function nudge(id: string, dx: number, dy: number) {
  const curve = props.modelValue!
  let next: XyPoints
  if (id.startsWith('nm')) next = reshape(curve, id, 0, valueAt(curve, Number(id.slice(2))) + (dy || dx) * 0.05)
  else {
    const s = shapeOf(curve, props.unit)
    startPeak.value ??= s.peak
    const at = (nm: number) => clamp(nm, NM_MIN, NM_MAX)
    if (id === 'peak') next = reshape(curve, id, at(s.peakNm + dx * 5), s.peak + dy * 0.05)
    else next = reshape(curve, id, at((id === 'left' ? s.halfLeftNm : s.halfRightNm) + (dx || dy) * 5), 0)
  }
  cursor.value = id.startsWith('nm') ? Number(id.slice(2)) : null
  send(next, false)
  emit('commit', next)
}

/* ---------------------------------------------------------------- text */
const axisTitle = computed(() => t(props.unit === 'log' ? 'graphs.spectrum.sensitivity' : 'graphs.density'))
const description = computed(() => {
  if (empty.value) return t('graphs.spectrum.empty')
  return peaks.value.map(p => t('graphs.spectrum.describe', {
    name: p.line.label, peak: num(p.shape.peakNm, 0), from: num(p.shape.halfLeftNm, 0), to: num(p.shape.halfRightNm, 0), value: num(p.shape.peak, 2),
  })).join(' ')
})
</script>

<template>
  <figure ref="root" class="g-graph" :aria-label="label ?? t(unit === 'log' ? 'graphs.spectrum.titleSensitivity' : 'graphs.spectrum.titleDensity')">
    <figcaption class="g-sr">{{ description }}</figcaption>
    <GraphReadout :items="readout" aria-hidden="true" />
    <PlotSurface
      :width="width" :height="box.height" :cursor="cursorInfo" :handles="handles"
      @point="px => setCursor(px === null ? null : x.invert(px))"
      @step="(direction, big) => setCursor((cursor ?? 555) + direction * (big ? 50 : 5))"
      @grab="grab" @drag="drag" @release="release" @nudge="nudge"
    >
      <clipPath :id="clip"><rect :x="box.left" :y="box.top - 6" :width="box.right - box.left" :height="box.bottom - box.top + 8" /></clipPath>
      <line v-for="v in yTicks" :key="`y${v}`" class="g-grid" :x1="box.left" :x2="box.right" :y1="y(v)" :y2="y(v)" />
      <line v-for="v in xTicks" :key="`x${v}`" class="g-grid" :x1="x(v)" :x2="x(v)" :y1="box.top" :y2="box.bottom" />
      <text v-for="v in empty ? [] : yTicks" :key="`ty${v}`" class="g-tick" text-anchor="end" :x="box.left - 5" :y="y(v) + 4">{{ formatNumber(v, locale, 1, { trim: true }) }}</text>
      <text class="g-title" x="0" y="10">{{ axisTitle }}</text>

      <g class="strip">
        <rect v-for="p in patches" :key="p.nm" :x="p.x" :width="p.width" :y="box.bottom + 2" height="8" :fill="p.fill" />
      </g>
      <g class="names">
        <line class="g-axis" :x1="box.left" :x2="box.right" :y1="box.bottom + 2" :y2="box.bottom + 2" />
        <text v-for="r in regions" :key="r.key" class="g-tick g-halo" text-anchor="middle" :x="x(r.nm)" :y="box.bottom - 3">{{ t(`graphs.channel.${r.key}`) }}</text>
      </g>
      <text v-for="v in xTicks" :key="`tx${v}`" class="g-tick" text-anchor="middle" :x="x(v)" :y="box.bottom + 24">{{ v }}</text>
      <text class="g-title" text-anchor="end" :x="box.right" :y="box.bottom + 24">nm</text>

      <g v-for="(l, i) in lines" :key="l.id" :class="paint(l.color, i).class" :style="paint(l.color, i).style">
        <path class="g-casing" :d="linePath(l.points, x, y)" :clip-path="`url(#${clip})`" />
        <path class="g-line" :d="linePath(l.points, x, y)" :clip-path="`url(#${clip})`" />
        <circle v-if="cursor !== null && inside(l, cursor) && valueAt(l.points, cursor) >= domain[0]" class="g-dot" r="3.5" :cx="x(cursor)" :cy="clampedY(valueAt(l.points, cursor))" />
      </g>
      <line v-if="cursor !== null" class="g-cursor" :x1="x(cursor)" :x2="x(cursor)" :y1="box.top" :y2="box.bottom" />

      <text v-for="l in labels" :key="l.id" class="g-label g-halo" text-anchor="middle" :x="l.x" :y="l.y">{{ l.text }}</text>

      <template v-if="modelValue">
        <rect
          v-for="h in handles" :key="h.id" class="g-handle" width="10" height="10" :rx="h.id === 'peak' || edit === 'points' ? 5 : 2.5"
          :x="h.x - 5" :y="h.y - 5"
        />
      </template>
      <text v-if="empty" class="g-empty" text-anchor="middle" :x="(box.left + box.right) / 2" :y="(box.top + box.bottom) / 2">{{ t('graphs.spectrum.emptyShort') }}</text>
    </PlotSurface>
  </figure>
</template>

<style scoped>
figure { margin: 0; }
/* Under the safelight no blue or green light leaves the interface: names stand in for the colours. */
.names { display: none; }
:global(:root[data-theme='safelight'] .g-graph .strip) { display: none; }
:global(:root[data-theme='safelight'] .g-graph .names) { display: inline; }
</style>
