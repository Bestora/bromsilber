<script setup lang="ts">
/**
 * The film cut open: every layer to scale in µm, every crystal sampled from the film's populations. It is also the main control:
 * pull a layer's edge to make it thicker, pull its name to move it, tap it to change what is inside.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmIssue } from '@bromsilber/engine/contracts'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { formatNumber, formatPercent, formatUm } from '@/i18n.ts'
import UiIcon from '@/components/ui/UiIcon.vue'
import { drawSection, type SectionView } from './draw.ts'
import { THICKNESS } from './film.ts'
import { exposedShare, fitScale, layout, sampleGrains, samplePhotons, sensitivityOf, sliceDepthUm, type Band } from './section.ts'
import { layerName, makesPhrase } from './names.ts'
import { peakNm, relativeSensitivity, transmittedRgb, css, wavelengthRgb } from './spectra.ts'

const props = defineProps<{
  film: FilmStock
  view: SectionView
  /** Exposure of the picture in stops from mid grey. */
  stops: number
  selected?: number
  /** Problems per layer index; -1 holds those of the whole film. */
  issues: Map<number, FilmIssue[]>
}>()
const emit = defineEmits<{
  select: [target: number | 'halation' | 'base']
  thickness: [index: number, um: number, commit: boolean]
  move: [from: number, to: number]
}>()
const { t } = useI18n()

/* ------------------------------------------------------------------ size */

const root = useTemplateRef<HTMLElement>('root')
const plate = useTemplateRef<HTMLElement>('plate')
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const width = ref(600)
const height = ref(480)
/** The scale stands still while an edge is dragged, so the edge stays under the finger. */
const frozen = ref<number>()
// The long sentence about the slice needs this much room to stay on one line.
const narrow = computed(() => width.value < 470)

let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(() => {
    width.value = Math.max(160, Math.floor(plate.value!.clientWidth))
    // Leave room for the line under the drawing that says what slice this is.
    height.value = Math.max(340, Math.floor(root.value!.clientHeight) - 28)
  })
  observer.observe(plate.value!)
  observer.observe(root.value!)
  void document.fonts?.ready.then(requestPaint)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  themeObserver?.disconnect()
  cancelAnimationFrame(frame)
  cancelAnimationFrame(painting)
})

const pxPerUm = computed(() => frozen.value ?? fitScale(props.film, height.value))
const geometry = computed(() => layout(props.film, pxPerUm.value))
const widthUm = computed(() => width.value / pxPerUm.value)

/* ------------------------------------------------------------------ contents */

const limit = computed(() => (width.value < 500 ? 900 : 1600))
const depthUm = computed(() => sliceDepthUm(props.film, widthUm.value, limit.value))
const grains = computed(() => sampleGrains(props.film, widthUm.value, depthUm.value))
const sensitivity = computed(() => sensitivityOf(props.film))
const photonCount = computed(() => Math.round(Math.min(260, Math.max(14, 70 * 2 ** (props.stops / 2.5))) * Math.min(1, width.value / 620)))
const photons = computed(() => samplePhotons(props.film, photonCount.value, widthUm.value))
const shares = computed(() => exposedShare(props.film, grains.value, sensitivity.value, props.stops))

/* ------------------------------------------------------------------ painting */

const flight = shallowRef(1)
let frame = 0
let painting = 0
/** Read when the theme changes, not on every frame: asking for it forces the styles to be worked out. */
let paper = ''
let themeObserver: MutationObserver | undefined
const readPaper = () => (paper = canvas.value ? getComputedStyle(canvas.value).getPropertyValue('--paper').trim() : '')
/** Pointer events can come faster than frames: draw once per frame. */
function requestPaint() {
  if (painting) return
  painting = requestAnimationFrame(() => {
    painting = 0
    paint()
  })
}
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

function paint() {
  const el = canvas.value
  if (!el) return
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const w = width.value, h = Math.ceil(geometry.value.height)
  if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
    el.width = Math.round(w * dpr)
    el.height = Math.round(h * dpr)
  }
  const ctx = el.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  drawSection(ctx, {
    film: props.film,
    layout: geometry.value,
    width: w,
    grains: grains.value,
    photons: photons.value,
    sensitivity: sensitivity.value,
    stops: props.stops,
    view: props.view,
    selected: props.selected,
    flight: flight.value,
    paper: paper || '#f7f7f7',
  })
}

/** Light falls in once, when someone asks to see it, and then stays as a trace. */
function fire() {
  cancelAnimationFrame(frame)
  if (still() || frozen.value !== undefined) return void (flight.value = 1)
  const start = performance.now()
  const step = (now: number) => {
    flight.value = Math.min(1, (now - start) / 1100)
    paint()
    if (flight.value < 1) frame = requestAnimationFrame(step)
  }
  flight.value = 0
  frame = requestAnimationFrame(step)
}

// Only choosing the view lets the light fall in. While the exposure slider moves, the crystals answer at once.
watch(() => props.view, view => view === 'exposed' && fire())
watch(() => props.stops, () => {
  cancelAnimationFrame(frame)
  flight.value = 1
})
watch([geometry, grains, photons, sensitivity, () => props.view, () => props.stops, () => props.selected, width], requestPaint, { flush: 'post' })
onMounted(() => {
  readPaper()
  paint()
  if (props.view === 'exposed') fire()
  themeObserver = new MutationObserver(() => {
    readPaper()
    requestPaint()
  })
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
})

/* ------------------------------------------------------------------ labels */

const layerBands = computed(() => geometry.value.bands.filter(b => b.kind === 'emulsion'))
const antihalationBand = computed(() => geometry.value.bands.find(b => b.kind === 'undercoat' || b.kind === 'remjet'))
const baseBand = computed(() => geometry.value.bands.find(b => b.kind === 'base')!)

const LABEL = 46, SMALL = 28
/** Under a finger the names that can be tapped need a full target. */
const TAPPED = matchMedia('(pointer: coarse)').matches ? 44 : SMALL
interface Tag { key: string; top: number; size: number; band: Band }
/** Names in the gutter sit level with their layers and push each other down where layers are thinner than a name. */
const tags = computed<Tag[]>(() => {
  let below = 0
  return geometry.value.bands
    .filter(b => ['emulsion', 'supercoat', 'undercoat', 'base', 'remjet'].includes(b.kind))
    .map(band => {
      const size = band.kind === 'emulsion' || band.kind === 'base' ? LABEL : band.kind === 'supercoat' ? SMALL : TAPPED
      let top = band.y + band.h / 2 - size / 2
      top = Math.max(top, below)
      below = top + size
      return { key: band.layer === undefined ? band.kind : `${emulsion(band).id} ${emulsion(band).lane}`, top, size, band }
    })
})
const gutterHeight = computed(() => Math.max(geometry.value.height, ...tags.value.map(tag => tag.top + tag.size)))

const emulsion = (band: Band) => props.film.emulsions[band.layer!]
const swatch = (band: Band) => {
  const e = emulsion(band)
  return e.image.type === 'silver' ? 'var(--ink)' : css(transmittedRgb(e.image.density, 1.4))
}
/** The colours a layer catches, as a little spectrum from 380 to 730 nm. */
const spectrum = (band: Band) => {
  const s = relativeSensitivity(emulsion(band).sensitivity)
  return Array.from({ length: 24 }, (_, i) => {
    const at = Math.round((i / 23) * 70)
    return { color: css(wavelengthRgb(380 + at * 5)), share: s[at] }
  })
}
const describe = (band: Band) => {
  const e = emulsion(band)
  return t('lab.section.layerLabel', {
    name: layerName(e, t),
    um: formatUm(e.thicknessUm),
    nm: formatNumber(peakNm(e.sensitivity), 0),
    makes: makesPhrase(e, t),
    share: formatPercent(shares.value[band.layer!]),
  })
}

const scaleUm = computed(() => [10, 5, 2, 1].find(um => um * pxPerUm.value <= width.value * 0.3) ?? 1)
const crystalCount = computed(() => grains.value.length)

/* ------------------------------------------------------------------ edges: thickness */

let drag: { index: number; y: number; um: number; pointer: number } | undefined
const dragging = ref<number>()

function edgeDown(event: PointerEvent, index: number) {
  if (event.button !== 0) return
  event.preventDefault()
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  ;(event.currentTarget as HTMLElement).focus({ preventScroll: true, focusVisible: false } as FocusOptions)
  frozen.value = pxPerUm.value
  dragging.value = index
  drag = { index, y: event.clientY, um: props.film.emulsions[index].thicknessUm, pointer: event.pointerId }
}
const snapUm = (um: number) => Math.round(Math.min(THICKNESS.max, Math.max(THICKNESS.min, um)) * 10) / 10
function edgeMove(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.pointer) return
  emit('thickness', drag.index, snapUm(drag.um + (event.clientY - drag.y) / frozen.value!), false)
}
function edgeUp(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.pointer) return
  emit('thickness', drag.index, props.film.emulsions[drag.index].thicknessUm, true)
  drag = undefined
  dragging.value = undefined
  frozen.value = undefined
}
function edgeKey(event: KeyboardEvent, index: number) {
  const um = props.film.emulsions[index].thicknessUm
  const step = event.shiftKey ? 2 : 0.2
  const next = { ArrowDown: um + step, ArrowRight: um + step, ArrowUp: um - step, ArrowLeft: um - step, Home: THICKNESS.min, End: THICKNESS.max }[event.key]
  if (next === undefined) return
  event.preventDefault()
  emit('thickness', index, snapUm(next), true)
}

/* ------------------------------------------------------------------ names: order */

let carry: { index: number; y: number; pointer: number; moved: boolean } | undefined
const carried = ref<number>()
const offset = ref(0)
/** The click that ends a drag is not a tap on the name. */
let dropped = false

function tap(index: number) {
  if (dropped) dropped = false
  else emit('select', index)
}

function tagDown(event: PointerEvent, index: number) {
  dropped = false
  if (event.button !== 0 || (event.pointerType !== 'mouse' && !(event.target as HTMLElement).closest('.grip'))) return
  carry = { index, y: event.clientY, pointer: event.pointerId, moved: false }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}
function tagMove(event: PointerEvent) {
  if (!carry || event.pointerId !== carry.pointer) return
  const dy = event.clientY - carry.y
  if (!carry.moved && Math.abs(dy) < 6) return
  carry.moved = true
  carried.value = carry.index
  offset.value = dy
}
function tagUp(event: PointerEvent) {
  if (!carry || event.pointerId !== carry.pointer) return
  const { index, moved } = carry
  carry = undefined
  carried.value = undefined
  if (!moved) return
  dropped = true
  const bands = layerBands.value
  const centre = bands[index].y + bands[index].h / 2 + offset.value
  offset.value = 0
  const to = bands.filter((b, i) => i !== index && b.y + b.h / 2 < centre).length
  if (to !== index) emit('move', index, to)
}
async function tagKey(event: KeyboardEvent, index: number) {
  if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
  event.preventDefault()
  const to = Math.max(0, Math.min(props.film.emulsions.length - 1, index + (event.key === 'ArrowUp' ? -1 : 1)))
  emit('move', index, to)
  // Focus travels with the layer, so that the next press moves the same one.
  await nextTick()
  root.value?.querySelector<HTMLElement>(`[data-layer="${to}"]`)?.focus()
}

const problem = (index: number) => props.issues.get(index)
</script>

<template>
  <div ref="root" class="section">
    <div class="stack" :style="{ minHeight: `${gutterHeight}px` }">
      <ol class="gutter" role="list" :aria-label="t('lab.section.layers')">
        <li
          v-for="tag in tags"
          :key="tag.key"
          class="tag"
          :class="[tag.band.kind, { selected: tag.band.layer !== undefined && selected === tag.band.layer, carried: tag.band.layer !== undefined && carried === tag.band.layer }]"
          :style="{ top: `${tag.top}px`, height: `${tag.size}px`, transform: carried === tag.band.layer && carried !== undefined ? `translateY(${offset}px)` : undefined }"
        >
          <button
            v-if="tag.band.kind === 'emulsion'"
            type="button"
            class="name"
            :data-layer="tag.band.layer"
            :aria-pressed="selected === tag.band.layer"
            :aria-label="describe(tag.band)"
            :title="t('lab.section.dragName')"
            @click="tap(tag.band.layer!)"
            @pointerdown="tagDown($event, tag.band.layer!)"
            @pointermove="tagMove"
            @pointerup="tagUp"
            @pointercancel="tagUp"
            @keydown="tagKey($event, tag.band.layer!)"
          >
            <span class="grip" aria-hidden="true" />
            <span class="text">
              <span class="title">
                <UiIcon v-if="problem(tag.band.layer!)" name="warning" />
                {{ layerName(emulsion(tag.band), t) }}
              </span>
              <span class="meta">
                <span class="spectrum" aria-hidden="true"><i v-for="(s, i) in spectrum(tag.band)" :key="i" :style="{ background: s.color, opacity: s.share }" /></span>
                <i class="dye" :style="{ background: swatch(tag.band) }" aria-hidden="true" />
                <span v-if="view === 'exposed'" :title="t('lab.section.caught', { share: formatPercent(shares[tag.band.layer!]) })">{{ formatPercent(shares[tag.band.layer!]) }}</span>
                <span v-else>{{ formatUm(emulsion(tag.band).thicknessUm) }}</span>
              </span>
            </span>
          </button>
          <button v-else-if="tag.band.kind === 'base'" type="button" class="quiet two" @click="emit('select', 'base')">
            <span>{{ t('lab.section.base', { um: formatUm(film.base.thicknessUm) }) }}</span>
            <span class="meta">{{ film.halation.layer === 'dyed-base' ? t('lab.section.dyedBase') : t('lab.section.shortened') }}</span>
          </button>
          <button v-else-if="tag.band.kind === 'undercoat' || tag.band.kind === 'remjet'" type="button" class="quiet" @click="emit('select', 'halation')">
            {{ t(`lab.section.${tag.band.kind}`) }}
          </button>
          <span v-else class="quiet">{{ t('lab.section.supercoat') }}</span>
        </li>
      </ol>

      <div ref="plate" class="plate">
        <canvas ref="canvas" :style="{ height: `${Math.ceil(geometry.height)}px` }" role="img" :aria-label="t(`lab.section.picture.${view}`)" />

        <!-- pointer targets on the drawing itself; keyboard users have the names beside it -->
        <div
          v-for="band in layerBands"
          :key="`hit-${band.layer}`"
          class="hit"
          :class="{ selected: selected === band.layer }"
          :style="{ top: `${band.y}px`, height: `${band.h}px` }"
          aria-hidden="true"
          @click="emit('select', band.layer!)"
        />
        <div v-if="antihalationBand" class="hit" :style="{ top: `${antihalationBand.y}px`, height: `${antihalationBand.h}px` }" aria-hidden="true" @click="emit('select', 'halation')" />
        <div class="hit" :style="{ top: `${baseBand.y}px`, height: `${baseBand.h}px` }" aria-hidden="true" @click="emit('select', 'base')" />

        <div
          v-for="band in layerBands"
          :key="`edge-${band.layer}`"
          class="edge"
          :class="{ active: dragging === band.layer }"
          :style="{ top: `${band.y + band.h}px` }"
        >
          <div
            class="pull"
            role="slider"
            tabindex="0"
            aria-orientation="vertical"
            :aria-label="t('lab.section.thickness', { name: layerName(emulsion(band), t) })"
            :aria-valuemin="THICKNESS.min"
            :aria-valuemax="THICKNESS.max"
            :aria-valuenow="emulsion(band).thicknessUm"
            :aria-valuetext="formatUm(emulsion(band).thicknessUm)"
            @pointerdown="edgeDown($event, band.layer!)"
            @pointermove="edgeMove"
            @pointerup="edgeUp"
            @pointercancel="edgeUp"
            @keydown="edgeKey($event, band.layer!)"
          >
            <span class="knob"><span v-if="dragging === band.layer">{{ formatUm(emulsion(band).thicknessUm) }}</span></span>
          </div>
        </div>

        <button
          v-for="band in layerBands.filter(b => problem(b.layer!))"
          :key="`problem-${band.layer}`"
          type="button"
          class="problem"
          :style="{ top: `${band.y + 2}px` }"
          @click="emit('select', band.layer!)"
        >
          <UiIcon name="warning" />
          <span>{{ problem(band.layer!)![0].message }}</span>
        </button>

        <span v-if="view === 'exposed'" class="source" aria-hidden="true">{{ t('lab.section.light') }}</span>
        <span class="scale" :class="{ light: view === 'developed' }" aria-hidden="true">
          <i :style="{ width: `${scaleUm * pxPerUm}px` }" />{{ formatUm(scaleUm) }}
        </span>
      </div>
    </div>
    <p class="note">
      {{ t(narrow ? 'lab.section.sliceShort' : 'lab.section.slice', { depth: formatUm(depthUm), width: formatUm(Math.round(widthUm)), count: formatNumber(crystalCount, 0) }) }}
    </p>
  </div>
</template>

<style scoped>
.section {
  --gutter: 176px;
  display: flex;
  flex-direction: column;
  min-height: 0;
  container-type: inline-size;
}
.stack {
  display: grid;
  grid-template-columns: var(--gutter) minmax(0, 1fr);
  align-items: start;
}
.gutter {
  position: relative;
  height: 100%;
}
.tag {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  padding-right: var(--s2);
}
/* A hairline from the name to its layer. */
.tag::after {
  content: '';
  position: absolute;
  right: 0;
  top: 50%;
  width: var(--s2);
  height: 1px;
  background: var(--groove);
}
.tag.carried {
  z-index: 3;
}
.name,
.quiet {
  display: flex;
  align-items: center;
  width: 100%;
  height: 100%;
  min-width: 0;
  padding: 0 var(--s2) 0 0;
  border: 0;
  border-radius: var(--radius);
  background: transparent;
  text-align: left;
}
.name:hover,
button.quiet:hover {
  background: var(--panel-raised);
}
.name[aria-pressed='true'] {
  background: var(--ink);
  color: var(--ink-inverse);
}
.grip {
  flex: none;
  align-self: stretch;
  width: 16px;
  background: radial-gradient(circle, currentColor 1px, transparent 1.5px) center / 5px 6px;
  background-clip: content-box;
  padding: 12px 3px;
  cursor: grab;
  touch-action: none;
  opacity: 0.55;
}
.text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 2px;
}
.title {
  display: flex;
  align-items: center;
  gap: var(--s1);
  font-stretch: var(--condensed);
  font-weight: 700;
  line-height: 1.15;
  overflow-wrap: anywhere;
  hyphens: auto;
}
.title :deep(svg) {
  flex: none;
  width: 14px;
  height: 14px;
}
.meta {
  display: flex;
  align-items: center;
  gap: var(--s1);
  font-size: var(--text-12);
  font-stretch: var(--condensed);
  font-variant-numeric: tabular-nums;
}
.spectrum {
  display: flex;
  width: 48px;
  height: 8px;
  background: #000;
}
.spectrum i {
  flex: 1;
}
.dye {
  width: 8px;
  height: 8px;
  outline: 1px solid currentColor;
}
.quiet {
  /* Full ink: this small text also lies on the grey card, where the soft ink is too faint to read. */
  padding-left: 16px;
  font-size: var(--text-12);
  font-stretch: var(--condensed);
  line-height: 1.15;
  overflow-wrap: anywhere;
  hyphens: auto;
}
.quiet.two {
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
}

.plate {
  position: relative;
  min-width: 0;
}
canvas {
  width: 100%;
}
.hit {
  position: absolute;
  left: 0;
  right: 0;
  cursor: pointer;
}
.hit.selected {
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.85), inset 0 0 0 2px rgb(0 0 0 / 0.85);
  pointer-events: none;
}
.edge {
  position: absolute;
  left: 0;
  right: 0;
  height: 0;
  z-index: 2;
  pointer-events: none;
}
.pull {
  position: absolute;
  right: 0;
  top: -14px;
  width: 100%;
  height: 28px;
  display: flex;
  justify-content: flex-end;
  align-items: center;
  cursor: ns-resize;
  touch-action: none;
  pointer-events: auto;
}
.pull::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 13px;
  height: 2px;
  background: transparent;
}
.pull:hover::before,
.pull:focus-visible::before,
.active .pull::before {
  background: var(--paper);
  box-shadow: 0 1px 0 #000;
}
.knob {
  position: relative;
  display: grid;
  place-items: center;
  min-width: 28px;
  height: 10px;
  margin-right: var(--s2);
  border: 1px solid #000;
  border-radius: 2.5px;
  background: var(--paper);
  color: #000;
  font-size: var(--text-12);
  font-variant-numeric: tabular-nums;
}
.knob::before {
  content: '';
  width: 14px;
  height: 2px;
  border-block: 1px solid #000;
}
.active .knob {
  height: 20px;
  padding: 0 var(--s2);
}
.active .knob::before {
  display: none;
}

.problem {
  position: absolute;
  left: var(--s2);
  z-index: 1;
  display: flex;
  align-items: flex-start;
  gap: var(--s2);
  max-width: min(46ch, calc(100% - var(--s4)));
  padding: var(--s1) var(--s2);
  border: 0;
  border-radius: var(--radius);
  background: var(--panel-raised);
  font-size: var(--text-12);
  text-align: left;
}
.problem svg {
  flex: none;
  width: 16px;
  height: 16px;
}
.problem span {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}

.source,
.scale {
  position: absolute;
  color: #fff;
  font-size: var(--text-12);
  font-stretch: var(--condensed);
  pointer-events: none;
  text-shadow: 0 0 4px #000;
}
.source {
  left: var(--s2);
  top: var(--s2);
}
.scale {
  right: var(--s2);
  bottom: var(--s4);
  display: flex;
  align-items: center;
  gap: var(--s2);
}
.scale i {
  display: block;
  height: 6px;
  border: solid currentColor;
  border-width: 0 1px 1px;
}
.scale.light {
  color: #000;
  text-shadow: none;
}
.note {
  margin-top: var(--s2);
  padding-left: var(--gutter);
  max-width: none;
  font-size: var(--text-12);
  font-stretch: var(--condensed);
}

@container (max-width: 480px) {
  .stack,
  .note {
    --gutter: 112px;
  }
  .spectrum {
    width: 30px;
  }
  .title {
    font-size: var(--text-12);
  }
  .grip {
    width: 12px;
  }
  .quiet {
    padding-left: 12px;
  }
  .pull {
    width: 56px;
  }
}
@media (pointer: coarse) {
  .pull {
    width: 72px;
    top: -22px;
    height: 44px;
  }
  .pull::before {
    top: 21px;
  }
}
</style>
