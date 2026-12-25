<!-- One emulsion layer of `GrainGraph`. -->
<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { CrystalPopulation } from '@bromsilber/engine/types/film'
import GraphReadout from './GraphReadout.vue'
import PlotSurface from './PlotSurface.vue'
import { areaShare, crystalOutline, distribution, numberDensity, outlineSize } from './grain.ts'
import { areaPath, linePath, spread } from './paths.ts'
import { clamp, formatNumber, linearScale, ticks } from './scale.ts'
import type { ReadoutItem } from './types.ts'

const props = defineProps<{ populations: CrystalPopulation[]; limit: number; width: number; title?: string }>()

const { t, locale } = useI18n()
const num = (v: number, digits: number) => formatNumber(v, locale.value, digits)

const box = computed(() => {
  const height = Math.round(clamp(props.width * 0.42, 132, 200))
  return { left: 8, right: props.width - 8, top: 30, bottom: height - 30, height }
})
const x = computed(() => linearScale([0, props.limit], [box.value.left, box.value.right]))

/** Film area covered per µm of diameter: number of crystals times the area of each. Only the shape is drawn. */
const curves = computed(() => props.populations.map(p => distribution(p, props.limit).map(([d, n]): [number, number] => [d, n * (Math.PI / 4) * d * d])))
const top = computed(() => Math.max(1e-6, ...curves.value.flatMap(c => c.map(q => q[1]))))
const y = computed(() => linearScale([0, top.value], [box.value.bottom, box.value.top]))
const xTicks = computed(() => ticks(0, props.limit, Math.floor((box.value.right - box.value.left) / 44)))

const labels = computed(() => {
  const at = curves.value.map(c => c.reduce((a, b) => (b[1] > a[1] ? b : a)))
  const half = Math.max(0, ...props.populations.map(p => p.label.length)) * 3.3 + 3
  const placed = spread(at.map(p => x.value(p[0])), half * 2, box.value.left + half, box.value.right - half)
  return props.populations.map((p, i) => ({ text: p.label, x: placed[i], y: Math.max(box.value.top - 4, y.value(at[i][1]) - 6) }))
})

/* ---------------------------------------------------------------- specimens: one median crystal each, smallest first */
const SPECIMEN_GAP = 16
const specimens = computed(() => {
  const list = props.populations.map((p, i) => ({ p, outline: crystalOutline(p.habit, p.diameterUm, i + 1) })).sort((a, b) => a.p.diameterUm - b.p.diameterUm)
  const sizes = list.map(s => outlineSize(s.outline))
  const axisScale = (box.value.right - box.value.left) / props.limit
  const room = box.value.right - box.value.left - SPECIMEN_GAP * (list.length - 1)
  // The scale of the axis if the crystals fit side by side; else smaller, and the scale bar says so.
  const scale = Math.min(axisScale, room / sizes.reduce((s, z) => s + Math.max(z.width, 52 / axisScale), 0), 96 / Math.max(...sizes.map(z => z.height)))
  const tallest = Math.max(...sizes.map(z => z.height)) * scale
  const thickest = Math.max(...list.map(s => (s.p.diameterUm / s.p.aspectRatio) * scale))
  let left = box.value.left
  const items = list.map((s, i) => {
    const size = sizes[i]
    const slot = Math.max(size.width * scale, 52)
    const cx = left + slot / 2
    left += slot + SPECIMEN_GAP
    const cy = 8 + tallest / 2
    const d = s.outline.map(([px, py], k) => `${k ? 'L' : 'M'}${(cx + (px - size.minX - size.width / 2) * scale).toFixed(2)} ${(cy + (py - size.minY - size.height / 2) * scale).toFixed(2)}`).join('') + 'Z'
    const thickness = Math.max(1.5, (s.p.diameterUm / s.p.aspectRatio) * scale)
    return { d, cx, thickness, side: { x: cx - (size.width * scale) / 2, width: size.width * scale }, label: s.p.label, diameter: s.p.diameterUm }
  })
  const sideTop = 8 + tallest + 8
  const textTop = sideTop + thickest + 16
  return { items, scale, sideTop, textTop, height: textTop + 14 + 24 }
})

/* ---------------------------------------------------------------- read-out */
const cursor = ref<number | null>(null)
const setCursor = (d: number | null) => { cursor.value = d === null ? null : Math.round(clamp(d, 0.05, props.limit) * 100) / 100 }

const habit = computed(() => {
  const [first] = props.populations
  return first && props.populations.every(p => p.habit === first.habit) ? t(`graphs.grain.habit.${first.habit}`) : ''
})
const readout = computed<ReadoutItem[]>(() => {
  const d = cursor.value
  if (d === null)
    return props.populations.map(p => ({ label: p.label, value: t('graphs.grain.perArea', { value: num(p.coveragePerUm2, 1) }) }))
  return [
    { label: t('graphs.grain.diameter'), value: t('graphs.grain.um', { value: num(d, 2) }) },
    // Crystals within ±0.05 µm of the cursor.
    ...props.populations.map(p => ({ label: p.label, value: t('graphs.grain.perArea', { value: num(numberDensity(p, d) * 0.1, 2) }) })),
  ]
})
const cursorInfo = computed(() => ({
  x: box.value.left, y: box.value.top, width: box.value.right - box.value.left, height: box.value.bottom - box.value.top,
  label: t('graphs.grain.cursor'), min: 0, max: props.limit, now: cursor.value ?? props.populations[0]?.diameterUm ?? 0,
  valueText: readout.value.map(r => `${r.label} ${r.value}`).join(', '),
}))
const covered = computed(() => props.populations.reduce((s, p) => s + areaShare(p), 0))
</script>

<template>
  <div class="layer">
    <p v-if="title" class="name" aria-hidden="true">{{ title }}</p>
    <GraphReadout :items="readout" aria-hidden="true" />
    <PlotSurface
      :width="width" :height="box.height" :cursor="cursorInfo"
      @point="px => setCursor(px === null ? null : x.invert(px))"
      @step="(direction, big) => setCursor((cursor ?? populations[0].diameterUm) + direction * (big ? 0.25 : 0.05))"
    >
      <text class="g-title" x="0" y="11">{{ t('graphs.grain.covers') }}</text>
      <line class="g-axis" :x1="box.left" :x2="box.right" :y1="box.bottom" :y2="box.bottom" />
      <template v-for="v in xTicks" :key="`x${v}`">
        <line class="g-axis" :x1="x(v)" :x2="x(v)" :y1="box.bottom" :y2="box.bottom + 4" />
        <text class="g-tick" :text-anchor="x(v) > box.right - 12 ? 'end' : 'middle'" :x="x(v)" :y="box.bottom + 15">{{ formatNumber(v, locale, 2, { trim: true }) }}</text>
      </template>
      <text class="g-title" text-anchor="end" :x="box.right" :y="box.bottom + 29">{{ t('graphs.grain.axis') }}</text>
      <g v-for="(c, i) in curves" :key="i" class="g-c-ink" :class="`g-d${i}`">
        <path class="fill" :d="areaPath(c, x, y, box.bottom)" />
        <path class="g-line" :d="linePath(c, x, y)" />
      </g>
      <line v-if="cursor !== null" class="g-cursor" :x1="x(cursor)" :x2="x(cursor)" :y1="box.top" :y2="box.bottom" />
      <text v-for="(l, i) in labels" :key="i" class="g-label g-halo" text-anchor="middle" :x="l.x" :y="l.y">{{ l.text }}</text>
    </PlotSurface>

    <svg :width="width" :height="specimens.height" :viewBox="`0 0 ${width} ${specimens.height}`" aria-hidden="true">
      <g v-for="(s, i) in specimens.items" :key="i">
        <path class="crystal" :d="s.d" />
        <rect class="crystal" :x="s.side.x" :width="s.side.width" :y="specimens.sideTop" :height="s.thickness" />
        <text class="g-label" text-anchor="middle" :x="s.cx" :y="specimens.textTop">{{ t('graphs.grain.um', { value: num(s.diameter, 2) }) }}</text>
        <text class="g-tick" text-anchor="middle" :x="s.cx" :y="specimens.textTop + 14">{{ s.label }}</text>
      </g>
      <!-- Scale bar: 1 µm, or half of it when a whole one would not fit. -->
      <g :transform="`translate(${box.right - (specimens.scale > 90 ? 0.5 : 1) * specimens.scale} ${specimens.height - 8})`">
        <path class="bar" :d="`M0 -4V4M0 0H${(specimens.scale > 90 ? 0.5 : 1) * specimens.scale}M${(specimens.scale > 90 ? 0.5 : 1) * specimens.scale} -4V4`" />
        <text class="g-tick" text-anchor="end" x="-6" y="4">{{ t('graphs.grain.um', { value: specimens.scale > 90 ? num(0.5, 1) : num(1, 0) }) }}</text>
      </g>
      <text v-if="habit" class="g-tick" x="0" :y="specimens.height - 4">{{ habit }}</text>
    </svg>
    <p class="covered" aria-hidden="true">{{ t('graphs.grain.covered', { value: num(covered, 1) }) }}</p>
  </div>
</template>

<style scoped>
.layer { display: grid; gap: 4px; }
.name { margin: 0; font-size: 14px; font-weight: 700; font-stretch: 100%; }
svg { display: block; overflow: visible; }
.fill { fill: var(--ink); opacity: 0.1; }
.crystal { fill: var(--panel-raised); stroke: var(--ink); stroke-width: 1.25; stroke-linejoin: round; }
.bar { fill: none; stroke: var(--ink); stroke-width: 1.5; }
.covered { margin: 0; font-size: 12px; color: var(--ink-soft); }
</style>
