<script setup lang="ts">
/**
 * The picture area of the Paper station: the sheet lying on the grey card at true proportions, between two rulers, with
 * what borderless printing throws away hanging over its edges. In "Save file" mode it shows its slot instead.
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ShareStage from '../share/ShareStage.vue'
import { UiButton, UiProgress } from '../ui/index.ts'
import { latestWins } from '../../engine/latest.ts'
import { formatNumber, formatPercent } from '../../i18n.ts'
import type { PreviewJob } from './jobs.ts'
import { fitStage, hasCut, sheetOf, ticks, type Sheet } from './geometry.ts'
import { layoutOptions } from './options.ts'
import { photoPicture, rollPictures, usesRoll, type Pictures } from './pictures.ts'
import { usePrintSource } from './source.ts'
import { conversion, medium, outOfGamut, page, pageStarts, refreshLibrary, setup, sheet, stages } from './station.ts'
import { run } from './worker.ts'

const RULER = 22

/** `inline`: the small preview inside the panel, used when no view mounts a stage in the picture area. */
const props = defineProps<{ inline?: boolean }>()
if (!props.inline) {
  stages.value++
  onBeforeUnmount(() => stages.value--)
}

const { t } = useI18n()
const hatch = `${useId()}-hatch`
const source = usePrintSource()

/* ------------------------------------------------------------------ pictures */

const pictures = shallowRef<Pictures>()
const composed = shallowRef<{ page: OffscreenCanvas; rotated: boolean }>()
const loadError = ref(false)
let wanted = 0

let retry: ReturnType<typeof setTimeout> | undefined

async function load(attempt = 0) {
  const turn = ++wanted
  clearTimeout(retry)
  loadError.value = false
  // The revision changes again when the file has been read.
  if (!usesRoll(setup) && source.photo.value?.loading) return
  try {
    const next = usesRoll(setup) ? await rollPictures(source.frames.value) : await photoPicture(source, 1400)
    if (turn !== wanted) return
    if (next) pictures.value = next
    // The engine drops a preview when a newer one is asked for; ask again, a few times.
    else if (attempt < 5) retry = setTimeout(load, 250, attempt + 1)
    else loadError.value = true
  } catch {
    if (turn === wanted) loadError.value = true
  }
}
// Never leave the previous photo lying on the sheet while the next one is on its way.
watch(() => source.photo.value?.id, () => {
  if (usesRoll(setup)) return
  pictures.value = undefined
  composed.value = undefined
}, { flush: 'sync' })
watch(
  // Thumbnails matter only when the roll is on the page: the app renews them after previews, which would go round in circles.
  [() => setup.mode, () => source.revision.value, () => (usesRoll(setup) ? source.frames.value.map((f) => f.thumbnailUrl).join() : '')],
  () => void (setup.mode === 'print' && load()),
  { immediate: true },
)
onBeforeUnmount(() => clearTimeout(retry))

/* ------------------------------------------------------------------ layout */

const film = computed(() => ({ name: source.filmName.value, format: source.format.value, firstNumber: pictures.value?.firstNumber ?? 1 }))

const planned = computed<{ pages: number[]; sheets: Sheet[] } | { problem: string } | undefined>(() => {
  const have = pictures.value
  if (!have?.sizes.length) return undefined
  try {
    const pages: number[] = []
    const sheets: Sheet[] = []
    for (let first: number | undefined = 0; first !== undefined && pages.length < 24;) {
      const next: Sheet = sheetOf(layoutOptions(setup, medium.value, have.sizes, film.value, first))
      pages.push(first)
      sheets.push(next)
      // A single picture has one page; "next" there only means that there are more photos.
      first = setup.layout === 'single' ? undefined : next.layout.next
    }
    return { pages, sheets }
  } catch (error) {
    return { problem: error instanceof Error ? error.message : String(error) }
  }
})

const current = computed(() => {
  const plan = planned.value
  if (!plan || !('sheets' in plan)) return undefined
  return plan.sheets[Math.min(page.value, plan.sheets.length - 1)]
})

watch(planned, (plan) => {
  pageStarts.value = plan && 'pages' in plan ? plan.pages : [0]
  if (page.value >= pageStarts.value.length) page.value = 0
}, { immediate: true })
watch(current, (next) => (sheet.value = next), { immediate: true })

/* ------------------------------------------------------------------ geometry on screen */

const easel = ref<HTMLElement>()
const size = ref({ width: 0, height: 0 })
let observer: ResizeObserver | undefined
watch(easel, (element) => {
  observer?.disconnect()
  if (!element) return
  observer = new ResizeObserver(([entry]) => (size.value = { width: entry!.contentRect.width, height: entry!.contentRect.height }))
  observer.observe(element)
})
onMounted(refreshLibrary)
onBeforeUnmount(() => observer?.disconnect())

const view = computed(() => {
  const s = current.value
  const { width, height } = size.value
  if (!s || !width || !height) return undefined
  const margin = Math.min(32, Math.max(10, Math.min(width, height) * 0.05))
  // Room for the printed area and the sheet: bordered paper is larger than its file.
  const all = union(s.printed, { x: 0, y: 0, width: s.layout.widthMm, height: s.layout.heightMm })
  const fit = fitStage(all, width, height, RULER, margin)
  const px = (mm: number) => mm * fit.pxPerMm
  const paper = { x: fit.x, y: fit.y, width: px(s.layout.widthMm), height: px(s.layout.heightMm) }
  const place = (r: { x: number; y: number; width: number; height: number }) =>
    ({ x: fit.x + px(r.x), y: fit.y + px(r.y), width: px(r.width), height: px(r.height) })
  return { ...fit, paper, printed: place(s.printed), all: place(all), allMm: all }
})

function union(a: Sheet['printed'], b: Sheet['printed']) {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y }
}

const box = (r: { x: number; y: number; width: number; height: number }) =>
  ({ left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` })

const rulers = computed(() => {
  const v = view.value
  if (!v) return undefined
  // A number that would be cut in half at the end of a ruler is left out.
  const x = ticks(-(v.x - RULER) / v.pxPerMm, (size.value.width - v.x) / v.pxPerMm, v.pxPerMm)
    .map((tick) => ({ ...tick, numbered: tick.level === 3 && v.x + tick.mm * v.pxPerMm < size.value.width - 20 }))
  const y = ticks(-(v.y - RULER) / v.pxPerMm, (size.value.height - v.y) / v.pxPerMm, v.pxPerMm)
    .map((tick) => ({ ...tick, numbered: tick.level === 3 && v.y + tick.mm * v.pxPerMm > RULER + 20 }))
  return { x, y }
})
const tickLength = { 1: 4, 2: 7, 3: 10 }

/** The strips the printer throws away, as an even-odd path: printed area minus paper. */
const offcut = computed(() => {
  const v = view.value
  if (!v || !current.value || !hasCut(current.value.cut)) return undefined
  const path = (r: { x: number; y: number; width: number; height: number }) => `M${r.x} ${r.y}h${r.width}v${r.height}h${-r.width}z`
  return path(v.printed) + path(v.paper)
})

const tags = computed(() => {
  const v = view.value
  const cut = current.value?.cut
  if (!v || !cut) return []
  const p = v.paper
  return ([
    ['top', cut.top, p.x + p.width / 2, p.y],
    ['bottom', cut.bottom, p.x + p.width / 2, p.y + p.height],
    ['left', cut.left, p.x, p.y + p.height / 2],
    ['right', cut.right, p.x + p.width, p.y + p.height / 2],
  ] as const).filter(([, mm]) => mm > 0).map(([side, mm, x, y]) => ({ side, text: `−${formatNumber(mm, 1)}`, x, y }))
})

/* ------------------------------------------------------------------ pixels */

const canvas = ref<HTMLCanvasElement>()
const rendering = ref(false)
const renderError = ref('')
// A dragged slider asks sixty times a second: one page is composed at a time and only the newest one waits.
const compose = latestWins((job: PreviewJob) => run('preview', job))
let asked = 0
let drawn = 0

const longPx = computed(() => {
  const v = view.value
  if (!v) return 0
  const ratio = Math.min(2, globalThis.devicePixelRatio || 1)
  // Steps of 100 px, so that dragging a window edge does not compose a hundred pages.
  return Math.min(1600, Math.max(200, Math.ceil((Math.max(v.printed.width, v.printed.height) * ratio) / 100) * 100))
})

async function render() {
  const s = current.value
  const have = pictures.value
  if (!s || !have || !longPx.value) return
  const turn = ++asked
  rendering.value = true
  try {
    const result = await compose({
      layout: s.layout,
      pictures: have.images,
      longPx: longPx.value,
      conversion: conversion.value,
      settings: { softProof: setup.softProof, gamut: setup.gamut, paperSim: setup.paperSim },
    })
    // Undefined: overtaken before it started. Anything newer than what lies there is worth showing.
    if (!result || turn < drawn || have !== pictures.value) return
    drawn = turn
    const { data, width, height } = result.image
    const page_ = new OffscreenCanvas(width, height)
    page_.getContext('2d')!.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0)
    composed.value = { page: page_, rotated: s.layout.rotated }
    outOfGamut.value = result.outOfGamut
    renderError.value = ''
  } catch (error) {
    if (turn === asked) renderError.value = (error as Error).message
  } finally {
    if (turn === asked) rendering.value = false
  }
}
watch([current, pictures, longPx, conversion, () => [setup.softProof, setup.gamut, setup.paperSim].join()], render, { immediate: true })

function draw() {
  const element = canvas.value
  const v = view.value
  const have = composed.value
  if (!element || !v || !have) return
  const ratio = Math.min(2, globalThis.devicePixelRatio || 1)
  const wide = Math.max(1, Math.round(v.all.width * ratio))
  const high = Math.max(1, Math.round(v.all.height * ratio))
  const context = element.getContext('2d')!
  // A new size allocates a new picture: only when it really changed, not for every step of a slider.
  if (element.width !== wide || element.height !== high) [element.width, element.height] = [wide, high]
  context.setTransform(ratio, 0, 0, ratio, -v.all.x * ratio, -v.all.y * ratio)
  context.clearRect(v.all.x, v.all.y, v.all.width, v.all.height)
  // Where the printer cannot reach, the paper stays paper.
  context.fillStyle = 'white'
  context.fillRect(v.paper.x, v.paper.y, v.paper.width, v.paper.height)
  const { x, y, width, height } = v.printed
  context.imageSmoothingQuality = 'high'
  if (have.rotated) {
    // The file lies a quarter turn from the print; turn it back.
    context.translate(x, y + height)
    context.rotate(-Math.PI / 2)
    context.drawImage(have.page, 0, 0, height, width)
  } else context.drawImage(have.page, x, y, width, height)
}
watch([composed, view, canvas], draw, { flush: 'post' })

/* ------------------------------------------------------------------ words */

const mm = (value: number) => formatNumber(value, 1)

const facts = computed(() => {
  const s = current.value
  if (!s) return undefined
  const m = s.layout.medium
  // The file may lie a quarter turn on the paper; write its pixels the way round the sheet is shown.
  const [pxw, pxh] = s.layout.rotated ? [m.pxHeight, m.pxWidth] : [m.pxWidth, m.pxHeight]
  return t('paper-station.stage.facts', { width: mm(s.layout.widthMm), height: mm(s.layout.heightMm), pxw, pxh, dpi: m.dpi })
})

const trimText = computed(() => {
  const s = current.value
  if (!s) return undefined
  if (hasCut(s.cut)) {
    const { left, right, top, bottom } = s.cut
    const pair = (a: number, b: number) => (Math.abs(a - b) < 0.1 ? mm(a) : `${mm(a)} / ${mm(b)}`)
    return t('paper-station.stage.cut', { sides: pair(left, right), ends: pair(top, bottom) })
  }
  return s.layout.medium.borderless ? undefined : t('paper-station.stage.margin')
})

const notes = computed(() => {
  const s = current.value
  if (!s) return []
  const out: string[] = []
  const worstLoss = Math.max(0, ...s.layout.pictures.map((p) => p.lost))
  const worstPpi = Math.min(...s.layout.pictures.map((p) => p.ppi))
  // Film frames crop by nature; say it only where the person chose to fill.
  if (worstLoss > 0.005 && setup.layout !== 'contact' && setup.border !== 'film') out.push(t('paper-station.stage.lost', { share: formatPercent(worstLoss) }))
  if (worstPpi < 180) out.push(t('paper-station.stage.soft', { ppi: Math.round(worstPpi) }))
  if (pictures.value?.undeveloped && usesRoll(setup)) out.push(t('paper-station.stage.undeveloped', pictures.value.undeveloped))
  if (setup.gamut && conversion.value.kind !== 'printer' && outOfGamut.value !== undefined) {
    out.push(outOfGamut.value < 0.0005 ? t('paper-station.stage.inGamut') : t('paper-station.stage.outOfGamut', { share: formatNumber(outOfGamut.value * 100, 1) }))
  }
  if (s.layout.warnings.some((w) => w.startsWith('no room for crop marks'))) out.push(t('paper-station.stage.noMarks'))
  // Someone who asked for true size has to hear that the frames are smaller than on the film.
  const reduced = s.layout.warnings.map((w) => /^contact sheet reduced to (\d+)/.exec(w)?.[1]).find(Boolean)
  if (reduced && setup.layout === 'contact' && setup.contactScale === 'actual') {
    out.push(t('paper-station.stage.reduced', { share: formatPercent(Number(reduced) / 100) }))
  }
  return out
})

const proofLabel = computed(() => (conversion.value.kind !== 'printer' && setup.softProof ? t('paper-station.stage.proofed') : undefined))
</script>

<template>
  <slot v-if="setup.mode === 'file' && $slots.default" />
  <ShareStage v-else-if="setup.mode === 'share'" />
  <div v-else class="stage" :class="{ inline }" data-testid="paper-stage">
    <div ref="easel" class="easel">
      <p v-if="!source.photo.value && !usesRoll(setup)" class="empty">{{ t('paper-station.stage.noPhoto') }}</p>
      <p v-else-if="loadError" class="empty" role="alert">{{ t('paper-station.stage.loadError') }}
        <UiButton icon="reset" @click="load()">{{ t('paper-station.retry') }}</UiButton>
      </p>
      <p v-else-if="pictures && !pictures.sizes.length" class="empty">{{ t('paper-station.stage.noFrames') }}</p>
      <p v-else-if="planned && 'problem' in planned" class="empty" role="alert">{{ t('paper-station.stage.noFit') }}</p>
      <div v-else-if="!composed" class="waiting">
        <p v-if="renderError" role="alert">{{ t('paper-station.stage.renderError') }}</p>
        <UiProgress v-else :value="-1" :label="t(source.photo.value?.loading && !usesRoll(setup) ? 'paper-station.stage.reading' : 'paper-station.stage.preparing')" />
      </div>

      <template v-if="view && current && composed">
        <canvas ref="canvas" class="print" :style="box(view.all)" role="img" :aria-label="t('paper-station.stage.preview', { facts: [facts, trimText].filter(Boolean).join('. ') })" />
        <svg class="overlay" :width="size.width" :height="size.height" aria-hidden="true">
          <defs>
            <pattern :id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect class="hatch-ground" width="6" height="6" />
              <line class="hatch-line" x1="0" y1="0" x2="0" y2="6" />
            </pattern>
          </defs>
          <path v-if="offcut" :d="offcut" :fill="`url(#${hatch})`" fill-rule="evenodd" />
          <rect v-if="offcut" class="trim" v-bind="view.paper" />
          <!-- Paper with margins: show how far the printer reaches. -->
          <rect v-if="!current.layout.medium.borderless" class="reach" v-bind="view.printed" />
        </svg>
        <div class="lift" :style="box(view.paper)" />
        <span v-for="tag in tags" :key="tag.side" class="tag" :class="tag.side" :style="{ left: `${tag.x}px`, top: `${tag.y}px` }" aria-hidden="true">{{ tag.text }}</span>

        <svg v-if="rulers" class="overlay" :width="size.width" :height="size.height" aria-hidden="true">
          <rect class="rule" x="0" y="0" :width="size.width" :height="RULER" />
          <rect class="rule" x="0" y="0" :width="RULER" :height="size.height" />
          <rect class="span" :x="view.paper.x" y="0" :width="view.paper.width" :height="RULER" />
          <rect class="span" x="0" :y="view.paper.y" :width="RULER" :height="view.paper.height" />
          <g v-for="tick in rulers.x" :key="`x${tick.mm}`" :transform="`translate(${view.x + tick.mm * view.pxPerMm} 0)`">
            <line class="tick" x1="0" :y1="RULER - tickLength[tick.level]" x2="0" :y2="RULER" />
            <text v-if="tick.numbered" class="number" x="3" y="10">{{ tick.mm }}</text>
          </g>
          <g v-for="tick in rulers.y" :key="`y${tick.mm}`" :transform="`translate(0 ${view.y + tick.mm * view.pxPerMm})`">
            <line class="tick" :x1="RULER - tickLength[tick.level]" y1="0" :x2="RULER" y2="0" />
            <text v-if="tick.numbered" class="number" transform="translate(10 -3) rotate(-90)">{{ tick.mm }}</text>
          </g>
          <rect class="rule" x="0" y="0" :width="RULER" :height="RULER" />
          <text class="number unit" :x="RULER / 2" y="14" text-anchor="middle">mm</text>
        </svg>
      </template>
      <span v-if="rendering && composed" class="busy" role="status">{{ t('paper-station.stage.updating') }}</span>
      <span v-else-if="proofLabel && composed" class="busy">{{ proofLabel }}</span>
    </div>

    <footer v-if="current" class="caption">
      <div class="words">
        <p class="facts">{{ facts }}</p>
        <p v-if="trimText" class="trim-text"><i v-if="hasCut(current.cut)" class="key" aria-hidden="true" />{{ trimText }}</p>
        <p v-for="note in notes" :key="note" class="note">{{ note }}</p>
      </div>
      <div v-if="pageStarts.length > 1" class="pages">
        <UiButton kind="quiet" icon="chevron-left" :aria-label="t('paper-station.stage.previousPage')" :disabled="page === 0" @click="page--" />
        <span aria-live="polite">{{ t('paper-station.stage.page', { page: page + 1, pages: pageStarts.length }) }}</span>
        <UiButton kind="quiet" icon="chevron-right" :aria-label="t('paper-station.stage.nextPage')" :disabled="page >= pageStarts.length - 1" @click="page++" />
      </div>
    </footer>
  </div>
</template>

<style scoped>
.stage {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  background: var(--card);
}
.inline {
  height: auto;
}
.inline .easel {
  flex: none;
  height: 300px;
}
.easel {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.print,
.overlay,
.lift,
.tag {
  position: absolute;
}
.print {
  max-width: none;
}
.overlay {
  inset: 0;
  pointer-events: none;
}
/* The sheet lies above what is cut away, and casts the only shadow on the table. */
.lift {
  pointer-events: none;
  box-shadow: var(--print-shadow);
}
.hatch-ground {
  fill: var(--card);
  fill-opacity: 0.62;
}
.hatch-line {
  stroke: var(--ink);
  stroke-width: 1.5;
  stroke-opacity: 0.75;
}
.trim {
  fill: none;
  stroke: var(--ink);
  stroke-width: 1;
  stroke-dasharray: 6 3;
}
.reach {
  fill: none;
  stroke: var(--groove);
  stroke-width: 1;
  stroke-dasharray: 2 3;
}
.tag {
  padding: 0 var(--s1);
  border-radius: var(--radius);
  background: var(--panel-raised);
  font-stretch: var(--condensed);
  font-size: var(--text-12);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 16px;
  white-space: nowrap;
  transform: translate(-50%, -50%);
  pointer-events: none;
}
.tag.left,
.tag.right {
  transform: translate(-50%, -50%) rotate(-90deg);
}
.rule {
  fill: var(--panel);
}
.span {
  fill: var(--panel-raised);
}
.tick {
  stroke: var(--ink);
  stroke-width: 1;
  shape-rendering: crispEdges;
}
.number {
  fill: var(--ink);
  font-size: 10px;
  font-stretch: var(--condensed);
  font-variant-numeric: tabular-nums;
}
.unit {
  font-weight: 700;
}
.empty,
.waiting {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--s3);
  margin: auto;
  padding: var(--s6);
  text-align: center;
}
.empty {
  max-width: 36ch;
  font-weight: 600;
}
.waiting > * {
  width: min(260px, 100%);
}
.busy {
  position: absolute;
  right: var(--s2);
  bottom: var(--s2);
  padding: 2px var(--s2);
  border-radius: var(--radius);
  background: var(--panel);
  font-size: var(--text-12);
}
.caption {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--s2) var(--s4);
  padding: var(--s2) var(--s4) var(--s3);
  font-size: var(--text-12);
  font-variant-numeric: tabular-nums;
}
.words {
  flex: 1 1 260px;
  min-width: 0;
}
.words p {
  overflow-wrap: anywhere;
  hyphens: auto;
}
.facts {
  font-weight: 700;
}
.key {
  display: inline-block;
  width: 12px;
  height: 10px;
  margin-right: var(--s1);
  border: 1px dashed var(--ink);
  background: repeating-linear-gradient(45deg, transparent 0 2px, var(--ink) 2px 3px);
}
.pages {
  display: flex;
  align-items: center;
  gap: var(--s1);
  font-weight: 600;
}
</style>
