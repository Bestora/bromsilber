/**
 * The bitmaps on screen and when to ask the engine for new ones. Every bitmap remembers which part of the frame it shows, so an
 * old one simply stays in its place, scaled, until a better one arrives.
 */
import { onScopeDispose, ref, shallowRef } from 'vue'
import type { PreviewView } from '@bromsilber/engine/contracts'
import {
  baseRequest, detailRequest, fitZoom, MAX_RENDER_SIDE, MICRO_PREFETCH, microReveal, microRequest, microSharp, microThreshold, sharpEnough, type Box, type Frame, type Stage, type View,
} from './geometry.ts'
import type { Lanes } from './crystals.ts'
import { createRenderQueue } from './renderQueue.ts'
import type { ViewerEngine } from './types.ts'

export interface Layer {
  bitmap: ImageBitmap
  /** Image pixels. */
  box: Box
  /** Rises with every change of the content; newer pictures are drawn on top. */
  stamp: number
  /** Below 1 when the engine delivered less than asked for, as it does while a slider moves. */
  quality: number
}

export interface MicroLayer extends Layer {
  /** Crystals per µm² as the engine counted them. */
  density: number
}

export interface RenderInput {
  engine: ViewerEngine
  /** Undefined while there is nothing to render. */
  frame?: Frame
  stage: Stage
  view: View
  mode: PreviewView
  micro: { show: 'crystals' | 'clouds'; lanes: Lanes; seed: number }
  /** Crystal size of the loaded film that the eye sees, µm: decides where the microscope starts. Undefined without a film. */
  crystalUm?: number
  /** The recipe changed a moment ago: a slider may still be moving. */
  settling: boolean
  compare: boolean
  histogram: boolean
}

export interface Histogram { bins: number[]; clippedLow: number; clippedHigh: number }

/** Crystal microscope only exists for the finished picture and the negative: the other views are fields, not film. */
export const hasMicroscope = (mode: PreviewView): boolean => mode === 'final' || mode === 'negative'

type Slot = 'base' | 'detail' | 'micro' | 'original' | 'histogram'
const MICRO_KEEP = 3

export function useLayers(input: () => RenderInput, onPicture: () => void) {
  const base = shallowRef<Layer>()
  const detail = shallowRef<Layer>()
  const micro = shallowRef<MicroLayer[]>([])
  const original = shallowRef<Layer>()
  const histogram = shallowRef<Histogram>()
  const busy = ref(false)
  const drawingCrystals = ref(false)
  const error = ref<string>()

  let stamp = 1
  let microStamp = 1
  let frameStamp = 1
  /** Content that has already been asked for a second time because it came back small. */
  const sharpened = new Set<string>()
  /** The engine's histogram is that of its last preview: it describes the whole frame only right after the base picture. */
  let lastPreview: 'base' | 'detail' | undefined

  const queue = createRenderQueue<Slot>({
    order: ['base', 'detail', 'micro', 'original', 'histogram'],
    onBusy: value => {
      busy.value = value
      if (!value) drawingCrystals.value = false
    },
    onError: reason => {
      error.value = reason instanceof Error ? reason.message : String(reason)
    },
  })

  const close = (...layers: (Layer | undefined)[]) => layers.forEach(layer => layer?.bitmap.close())

  function replace(target: typeof base, next: Layer) {
    close(target.value)
    target.value = next
    error.value = undefined
    onPicture()
  }

  function preview(slot: 'base' | 'detail', request: ReturnType<typeof baseRequest>) {
    const { engine, mode } = input()
    const born = stamp
    const { maxWidth, maxHeight, rect, box } = request
    queue.request(slot, {
      key: [born, box.x, box.y, box.width, box.height, maxWidth, maxHeight].join(':'),
      run: () => engine.preview({ rect, maxWidth, maxHeight, view: mode, grain: 'auto' }),
      discard: result => result.bitmap.close(),
      apply: result => {
        lastPreview = slot
        replace(slot === 'base' ? base : detail, { bitmap: result.bitmap, box, stamp: born, quality: Math.min(1, result.bitmap.width / maxWidth) })
        if (slot === 'base' && input().histogram) requestHistogram()
      },
    })
  }

  function requestHistogram() {
    const { engine } = input()
    queue.request('histogram', { key: String(base.value?.stamp), run: () => engine.histogram(), apply: result => (histogram.value = result) })
  }

  function requestMicro(frame: Frame, stage: Stage, view: View) {
    const { engine, micro: settings } = input()
    const born = microStamp
    const request = microRequest(view, frame, stage)
    const { box, outputWidth, outputHeight, centerXUm, centerYUm, widthUm } = request
    queue.request('micro', {
      key: [born, centerXUm.toFixed(3), centerYUm.toFixed(3), widthUm.toFixed(3), outputWidth, outputHeight].join(':'),
      run: () => {
        drawingCrystals.value = true
        return engine.microscope({ centerXUm, centerYUm, widthUm, outputWidth, outputHeight, seed: settings.seed, show: settings.show, lanes: [...settings.lanes] })
      },
      discard: result => result.bitmap.close(),
      apply: result => {
        const areaUm2 = widthUm * widthUm * (outputHeight / outputWidth)
        const next: MicroLayer = { bitmap: result.bitmap, box, stamp: born, quality: 1, density: result.stats.crystals / areaUm2 }
        // Keep a few wider pictures of the same film around: they fill the edges while zooming out.
        const older = micro.value.filter(layer => layer.stamp === born && layer.box.width > box.width * 1.2).slice(-(MICRO_KEEP - 1))
        close(...micro.value.filter(layer => !older.includes(layer)))
        micro.value = [...older, next]
        drawingCrystals.value = false
        error.value = undefined
        onPicture()
      },
    })
  }

  /** A picture that came back small (rendered while dragging) is asked for once more when things are quiet. */
  function isSmall(slot: 'base' | 'detail', layer: Layer): boolean {
    const id = `${slot}:${stamp}`
    if (layer.quality >= 0.9 || input().settling || sharpened.has(id)) return false
    sharpened.add(id)
    queue.invalidate(slot)
    return true
  }

  /** Ask for whatever the current view is missing. Cheap to call often: identical requests are dropped. */
  function plan() {
    const { engine, frame, stage, view, mode, crystalUm, settling, compare, histogram: wantsHistogram } = input()
    if (!frame || stage.width < 2 || stage.height < 2) return
    const zoomed = view.zoom > fitZoom(frame, stage) * 1.01
    const threshold = crystalUm !== undefined && hasMicroscope(mode) ? microThreshold(frame, stage, crystalUm) : Infinity
    const reveal = microReveal(view.zoom, threshold)
    // The histogram only reads what was just rendered, so it goes first: nothing can get between it and its picture.
    queue.prioritise(reveal > 0 ? ['histogram', 'micro', 'detail', 'base', 'original'] : zoomed ? ['histogram', 'detail', 'base', 'original', 'micro'] : ['histogram', 'base', 'detail', 'original', 'micro'])

    const wanted = baseRequest(frame, stage)
    const have = base.value
    const resized = have !== undefined && have.quality >= 0.9 && (have.bitmap.width < wanted.maxWidth * 0.9 || have.bitmap.width > wanted.maxWidth * 2.2)
    if (!have || have.stamp !== stamp || resized || isSmall('base', have)) preview('base', wanted)

    if (reveal < 1) {
      const request = detailRequest(view, frame, stage, wanted.maxWidth)
      const d = detail.value
      if (request && (!d || d.stamp !== stamp || !sharpEnough(view, frame, stage, d.box, d.bitmap.width / d.quality) || isSmall('detail', d))) preview('detail', request)
    }

    if (view.zoom >= threshold * MICRO_PREFETCH && !settling) {
      const fresh = micro.value.some(layer => layer.stamp === microStamp && microSharp(view, frame, stage, layer.box, layer.bitmap.width))
      if (!fresh) requestMicro(frame, stage, view)
    }

    if (compare && original.value?.stamp !== frameStamp) {
      const born = frameStamp
      const side = Math.min(MAX_RENDER_SIDE, Math.max(frame.width, frame.height))
      const k = side / Math.max(frame.width, frame.height)
      queue.request('original', {
        key: String(born),
        run: () => engine.original(Math.round(frame.width * k), Math.round(frame.height * k)),
        discard: bitmap => bitmap.close(),
        apply: bitmap => replace(original, { bitmap, box: { x: 0, y: 0, width: frame.width, height: frame.height }, stamp: born, quality: 1 }),
      })
    }

    if (wantsHistogram && base.value && !histogram.value) {
      if (lastPreview === 'base') requestHistogram()
      else {
        queue.invalidate('base')
        preview('base', wanted)
      }
    }
  }

  /** Another photo (or none): drop every picture. */
  function clear() {
    queue.reset()
    close(base.value, detail.value, original.value, ...micro.value)
    base.value = detail.value = original.value = undefined
    micro.value = []
    histogram.value = undefined
    lastPreview = undefined
    sharpened.clear()
    error.value = undefined
    drawingCrystals.value = false
    stamp++
    microStamp++
    frameStamp++
    onPicture()
  }

  onScopeDispose(clear)

  return {
    base, detail, micro, original, histogram, busy, drawingCrystals, error,
    plan,
    clear,
    /** Recipe, film or view changed: everything rendered is out of date, but stays on screen until replaced. */
    contentChanged: () => void (stamp++, microStamp++, sharpened.clear(), (error.value = undefined)),
    microChanged: () => void microStamp++,
    /** Crop, turns or format changed: the picture without film is out of date as well. */
    frameChanged: () => void frameStamp++,
    retry() {
      error.value = undefined
      queue.invalidate()
      plan()
    },
  }
}
