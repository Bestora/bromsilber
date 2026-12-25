<script setup lang="ts">
/**
 * The picture and everything around looking at it. Knows nothing about stores: `PhotoViewer` feeds it from them,
 * the playground from a stand-in.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { PreviewView } from '@bromsilber/engine/contracts'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { formatUm } from '../../i18n.ts'
import UiButton from '../ui/UiButton.vue'
import { ALL_LANES, coveringDiameter, medianDiameter, type Lanes } from './crystals.ts'
import { fitZoom, grainZoom, microReveal, microThreshold, visibleAreaUm2, type Frame, type Point } from './geometry.ts'
import { attachGestures } from './gestures.ts'
import type { KeyCommand } from './keys.ts'
import GrainTour from './GrainTour.vue'
import SplitLine from './SplitLine.vue'
import type { OverlayApi, ViewerEngine, ViewerPhoto } from './types.ts'
import { useCompare } from './useCompare.ts'
import { useDrawing } from './useDrawing.ts'
import { useFirstDevelopment } from './useFirstDevelopment.ts'
import { useGrainTour } from './useGrainTour.ts'
import { hasMicroscope, useLayers } from './useLayers.ts'
import { useReadout } from './useReadout.ts'
import { useSchedule } from './useSchedule.ts'
import { useScreenGeometry } from './useScreenGeometry.ts'
import { useViewerKeys } from './useViewerKeys.ts'
import { useViewport } from './useViewport.ts'
import ViewerBar from './ViewerBar.vue'
import ViewerCorners from './ViewerCorners.vue'
import ViewerStatus from './ViewerStatus.vue'

const props = defineProps<{
  photo?: ViewerPhoto
  /** The negative: size in pixels and µm per pixel. Undefined until the file is read. */
  geometry?: Frame
  /** Changes when crop, turns or format change. */
  frameKey?: string
  film?: FilmStock
  seed: number
  /** Counts up whenever film, recipe, paper or scanner changed and the engine has been told. */
  revision: number
  engine: ViewerEngine
  displayP3?: boolean
  engineError?: string
}>()
const emit = defineEmits<{ retry: []; step: [by: -1 | 1]; roll: [] }>()
defineSlots<{ overlay?(api: OverlayApi): unknown }>()
const { t, locale } = useI18n()

const stageEl = ref<HTMLElement>()
const canvas = ref<HTMLCanvasElement>()

/** A file that is read and can be rendered. */
const readable = computed(() => ['ready', 'queued', 'developing'].includes(props.photo?.status ?? ''))
const frame = computed(() => (props.photo ? props.geometry : undefined))
const viewport = useViewport(stageEl, () => frame.value)
const { stage, view, fitted } = viewport
const ready = computed(() => Boolean(frame.value && stage.value.width > 1))
/** Phones: tools move into the menu. */
const narrow = computed(() => stage.value.width > 0 && stage.value.width < 600)
/** Little room for what floats on the picture, also with a phone held sideways: small controls, at the bottom. */
const compact = computed(() => narrow.value || (stage.value.height > 0 && stage.value.height < 460))

/* ------------------------------------------------------------------ what to look at */

const mode = ref<PreviewView>('final')
const show = ref<'crystals' | 'clouds'>('crystals')
const lanes = ref<Lanes>([...ALL_LANES])
const histogramOn = ref(false)
const dragging = ref(false)
const compare = useCompare()
const { holding, split, splitAt, hint, hold } = compare
/** The crystal size one sees, of all layers: switching one off must not move the point where the microscope starts. */
const crystalUm = computed(() => props.film && coveringDiameter(props.film))

const layers = useLayers(() => ({
  engine: props.engine,
  frame: readable.value ? frame.value : undefined,
  stage: stage.value,
  view: view.value,
  mode: mode.value,
  micro: { show: show.value, lanes: lanes.value, seed: props.seed },
  crystalUm: crystalUm.value,
  settling: schedule.settling.value,
  compare: holding.value || split.value,
  histogram: histogramOn.value,
}), () => drawing.requestDraw())

const hasPicture = computed(() => layers.base.value !== undefined)
const reveal = computed(() => {
  if (!frame.value || crystalUm.value === undefined || !hasMicroscope(mode.value)) return 0
  return microReveal(view.value.zoom, microThreshold(frame.value, stage.value, crystalUm.value))
})

const tour = useGrainTour({
  viewport,
  frame: () => frame.value,
  crystalUm: () => crystalUm.value,
  medianUm: () => props.film && medianDiameter(props.film),
  rendering: () => layers.busy.value,
  prepare() {
    mode.value = 'final'
    show.value = 'crystals'
    lanes.value = [...ALL_LANES]
    split.value = false
    histogramOn.value = false
  },
})

/* Another photo starts clean. Declared before the schedule, so that nothing is asked for on behalf of the old one. */
watch(() => props.photo?.id, () => {
  tour.close()
  layers.clear()
  holding.value = false
  mode.value = 'final'
  lanes.value = [...ALL_LANES]
  viewport.reset()
})
watch(() => props.film?.id, () => (lanes.value = [...ALL_LANES]))
watch(mode, () => {
  layers.contentChanged()
  // The captions describe the finished picture and its film.
  if (mode.value !== 'final') tour.stop()
})
watch([show, lanes, () => props.seed], layers.microChanged)
watch(() => props.frameKey, layers.frameChanged)

const schedule = useSchedule(layers.plan, [view, stage, () => frame.value?.width, () => frame.value?.height, () => frame.value?.umPerPixel, () => props.photo?.id], {
  content: () => props.revision,
  onContent: layers.contentChanged,
  now: [mode, show, lanes, () => props.seed, readable, () => holding.value || split.value, histogramOn],
})

const { frameOnScreen, pictureOnScreen, overlay, zoomText, scale, where } = useScreenGeometry({ frame, stage, view, ready, narrow, compact })

const drawing = useDrawing({
  canvas,
  stage: () => stage.value,
  view: () => view.value,
  displayP3: () => props.displayP3,
  changes: [reveal, holding, split, splitAt],
  picture: () => ({
    base: layers.base.value,
    detail: layers.detail.value,
    micro: layers.micro.value,
    reveal: reveal.value,
    original: layers.original.value,
    compare: holding.value ? 'full' : split.value && pictureOnScreen.value ? pictureOnScreen.value.x + splitAt.value * pictureOnScreen.value.width : undefined,
  }),
})

const developing = useFirstDevelopment(() => mode.value === 'final' && layers.base.value, () => props.photo)

const readout = useReadout({
  film: () => props.film,
  lanes: () => lanes.value,
  area: () => (ready.value ? visibleAreaUm2(view.value, frame.value!, stage.value) : 0),
  density: () => layers.micro.value.at(-1)?.density,
  zoomText: () => zoomText.value,
  microscope: () => reveal.value > 0.35,
})

/* ------------------------------------------------------------------ actions */

function zoomCommand(to: 'fit' | 'actual' | 'four' | 'grain' | 'tour', at?: Point) {
  const f = frame.value
  if (!f) return
  if (to === 'tour') return void tour.start()
  tour.close()
  if (to === 'fit') viewport.fit()
  else if (to === 'grain') void viewport.zoomTo(grainZoom(f, stage.value, readout.median.value ?? 0.7), at)
  else void viewport.zoomTo(to === 'actual' ? 1 : 4, at)
}

function toggleZoom(at?: Point) {
  const f = frame.value
  if (!f) return
  // A small file may already be at 100 % when fitted: then go closer.
  if (fitted.value) void viewport.zoomTo(Math.max(1, fitZoom(f, stage.value) * 2.5), at)
  else viewport.fit()
}

watch(() => reveal.value === 1, there => there && tour.retire())

/** The first caption says what it shows; once zoomed out again, the last one would not be true. */
watch(() => reveal.value < 0.5, out => out && tour.step.value === 2 && tour.close())

function leaveTour(toFit: boolean) {
  tour.stop()
  if (toFit) viewport.fit()
}

/** Offered once, on the untouched fitted picture. The template also leaves it out where another station draws its tools. */
const offerTour = computed(() => tour.offered.value && !tour.active.value && Boolean(props.film) && hasPicture.value && fitted.value && mode.value === 'final'
  && !split.value && !holding.value && !developing.value && !problem.value)

function escape(): boolean {
  if (!tour.active.value) return false
  tour.stop()
  return true
}

const PAN_PX = 64
const commands: Record<KeyCommand, () => void> = {
  in: () => viewport.zoomBy(1.5),
  out: () => viewport.zoomBy(1 / 1.5),
  fit: () => viewport.fit(),
  toggle: () => toggleZoom(),
  grain: () => zoomCommand('grain'),
  compare: () => hold(true),
  split: () => (split.value = !split.value),
  histogram: () => (histogramOn.value = !histogramOn.value),
  left: () => viewport.pan(PAN_PX, 0),
  right: () => viewport.pan(-PAN_PX, 0),
  up: () => viewport.pan(0, PAN_PX),
  down: () => viewport.pan(0, -PAN_PX),
  previousFrame: () => emit('step', -1),
  nextFrame: () => emit('step', 1),
}
/** Whatever the person does, by key or by button, takes over from the guided zoom. */
function run(command: KeyCommand) {
  tour.interrupt()
  commands[command]()
}
const { onKey, onKeyUp } = useViewerKeys({ stage: () => stageEl.value, fitted: () => fitted.value, commands, interrupt: tour.interrupt, escape, releaseCompare: () => hold(false) })

const label = computed(() => (props.photo ? t('viewer.label', { frame: props.photo.frame }) : t('viewer.labelEmpty')))
const frameLength = computed(() => (frame.value ? (void locale.value, formatUm(Math.max(frame.value.width, frame.value.height) * frame.value.umPerPixel)) : ''))

const problem = computed(() => props.engineError ?? layers.error.value)
function retry() {
  emit('retry')
  layers.retry()
}

let detach: (() => void) | undefined
onMounted(() => {
  detach = attachGestures(stageEl.value!, {
    pan: viewport.pan,
    zoom: viewport.zoomBy,
    toggle: toggleZoom,
    dragging: on => (dragging.value = on),
    touch() {
      tour.interrupt()
      return viewport.stop()
    },
    release: viewport.glide,
  })
  schedule.now()
})
onBeforeUnmount(() => detach?.())

const boxStyle = (b: { x: number; y: number; width: number; height: number }) => ({ left: `${b.x}px`, top: `${b.y}px`, width: `${b.width}px`, height: `${b.height}px` })

defineExpose({ zoom: zoomCommand, view })
</script>

<template>
  <div class="viewer">
    <div
      ref="stageEl" class="stage" :class="{ movable: !fitted, dragging }" tabindex="0" role="application" :aria-label="label" aria-describedby="viewer-keys"
      @keydown="onKey" @keyup="onKeyUp" @blur="hold(false)"
    >
      <div v-if="developing && frameOnScreen" class="paper" :style="boxStyle(frameOnScreen)" />
      <img
        v-if="photo?.thumbnailUrl && !hasPicture" class="waiting" :class="{ loose: !frameOnScreen }" :style="frameOnScreen ? boxStyle(frameOnScreen) : undefined"
        :src="photo.thumbnailUrl" alt="" draggable="false"
      />
      <canvas :key="displayP3 ? 'p3' : 'srgb'" ref="canvas" :class="{ developing }" @animationend="developing = false" />

      <div v-if="$slots.overlay && overlay && hasPicture" class="overlay">
        <slot name="overlay" :to-screen="overlay.toScreen" :to-image="overlay.toImage" :scale="overlay.scale" />
      </div>

      <SplitLine v-if="split && hasPicture && !holding && pictureOnScreen" v-model="splitAt" :area="pictureOnScreen" :loaded="Boolean(layers.original.value)" />
      <span v-if="holding && hasPicture && layers.original.value" class="chip">{{ t('viewer.compare.without') }}</span>

      <!-- The guided zoom has the picture to itself. -->
      <ViewerCorners
        v-if="photo && !tour.active.value" v-model:mode="mode" v-model:show="show" v-model:lanes="lanes" :compact="compact" :reveal="reveal"
        :film="hasPicture ? film : undefined" :count="readout.count.value" :median-um="readout.median.value" :drawing="layers.drawingCrystals.value"
        :where="hasPicture ? where : undefined" :histogram-on="hasPicture && histogramOn" :histogram="layers.histogram.value" @fit="viewport.fit()"
      />

      <ViewerStatus :photo="photo" :problem="problem" :has-picture="hasPicture" :busy="layers.busy.value" @roll="emit('roll')" @retry="retry" />

      <div v-if="offerTour && !$slots.overlay" class="offer" data-viewer-own>
        <UiButton kind="primary" @click="tour.start()">{{ t('viewer.tour.button') }}</UiButton>
      </div>
      <GrainTour
        v-if="tour.step.value !== undefined" :step="tour.step.value" :automatic="tour.automatic.value" :length="frameLength" :drawing="layers.drawingCrystals.value"
        @close="leaveTour(false)" @next="tour.next()" @back="leaveTour(true)"
      />
    </div>

    <ViewerBar
      :disabled="!ready || !photo" :narrow="narrow" :zoom-text="zoomText" :scale="scale" :mode="mode" :split="split" :histogram="histogramOn"
      :holding="holding" :hint="hint" :can-grain="Boolean(film) && hasMicroscope(mode)"
      @zoom="zoomCommand" @mode="mode = $event" @split="run('split')" @histogram="run('histogram')" @hold="tour.interrupt(); hold($event, true)"
    />

    <p id="viewer-keys" class="visually-hidden">{{ t('viewer.keys') }}</p>
    <p class="visually-hidden" aria-live="polite">{{ readout.announcement.value }}</p>
  </div>
</template>

<style scoped>
.viewer {
  container: viewer / inline-size;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  width: 100%;
  height: 100%;
  background: var(--card);
}
.stage {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
/* Drawn on top of the picture, which would cover an inset outline. */
.stage:focus-visible {
  outline: none;
  box-shadow: none;
}
.stage:focus-visible::after {
  content: '';
  position: absolute;
  inset: 0;
  border: 2px solid var(--focus);
  box-shadow: inset 0 0 0 2px var(--focus-ring);
  pointer-events: none;
}
.stage.movable {
  cursor: grab;
}
.stage.dragging.movable {
  cursor: grabbing;
}
canvas,
.paper,
.waiting,
.overlay {
  position: absolute;
}
canvas {
  inset: 0;
  width: 100%;
  height: 100%;
  max-width: none;
}
.paper {
  background: var(--paper);
}
.waiting {
  max-width: none;
  object-fit: cover;
  pointer-events: none;
}
.waiting.loose {
  inset: var(--s4);
  width: calc(100% - 2 * var(--s4));
  height: calc(100% - 2 * var(--s4));
  object-fit: contain;
}
.overlay {
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}
/* Paper in the developer: white sheet, shadows first, highlights last. */
canvas.developing {
  animation: come-up 1.2s linear both;
}
@keyframes come-up {
  0% { opacity: 0; filter: saturate(0.2) brightness(9); }
  18% { opacity: 0.55; filter: saturate(0.3) brightness(6); }
  50% { opacity: 1; filter: saturate(0.55) brightness(2.6); }
  100% { opacity: 1; filter: saturate(1) brightness(1); }
}
.chip {
  position: absolute;
  left: 50%;
  bottom: var(--s3);
  transform: translateX(-50%);
  padding: var(--s1) var(--s3);
  border-radius: var(--radius);
  background: var(--panel-raised);
  font-stretch: var(--condensed);
  font-weight: 600;
  white-space: nowrap;
}
.offer {
  position: absolute;
  left: 50%;
  bottom: var(--s3);
  transform: translateX(-50%);
  width: max-content;
  max-width: calc(100% - 2 * var(--s3));
  cursor: auto;
}
@media (prefers-reduced-motion: reduce) {
  canvas.developing {
    animation: none;
  }
}
</style>
