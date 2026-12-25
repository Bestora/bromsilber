/**
 * View geometry of the photo viewer. Three coordinate systems:
 *  - image: full-resolution pixels of the upright, cropped negative (the engine's `frameWidth × frameHeight`)
 *  - screen: CSS pixels relative to the top left of the stage
 *  - film: µm on the negative = image · umPerPixel
 * `zoom` is device pixels per image pixel, so zoom 1 is "100 %" on every display.
 */
import { frameGeometry } from '@bromsilber/engine/source/geometry'
import type { FrameSettings } from '@bromsilber/engine/types/recipe'

export interface Point { x: number; y: number }
export interface Box { x: number; y: number; width: number; height: number }

export interface Frame {
  width: number
  height: number
  /** µm on the film per image pixel. */
  umPerPixel: number
}

export interface Stage {
  /** CSS pixels. */
  width: number
  height: number
  dpr: number
}

export interface View {
  zoom: number
  /** Image point in the middle of the stage. */
  cx: number
  cy: number
}

/** Free grey around the picture at "fit", CSS px. */
export const FIT_MARGIN = 16
/** At the closest zoom the shorter side of the stage shows this much film. */
export const MIN_VIEW_UM = 4
/** Longest side of a bitmap asked from the engine. */
export const MAX_RENDER_SIDE = 4096
/** Up to here the zoom is a percentage and the picture is pixels; the microscope never starts below. */
export const MICRO_ZOOM = 4
/** The microscope field opens when the crystals that make up the grain are this wide on screen, CSS px … */
export const CRYSTAL_CSS_PX = 2
/** … and covers the stage once the zoom has grown by this factor from there. */
export const MICRO_OPEN = 2
/** Crystals are drawn from this share of the opening zoom on, so that they are there when the field opens. */
export const MICRO_PREFETCH = 0.7

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * The negative the viewer shows. `width` and `height` are those `FilmSession.load` returns: the upright, uncropped picture, so the
 * orientation has already been applied and only the recipe's turns, crop and format remain.
 */
export function frameOf(width: number, height: number, settings: FrameSettings): Frame {
  const { frameWidth, frameHeight, umPerPixel } = frameGeometry({ width, height, orientation: 1 }, settings)
  return { width: frameWidth, height: frameHeight, umPerPixel }
}

export function fitZoom(frame: Frame, stage: Stage, margin = FIT_MARGIN): number {
  const w = Math.max(1, stage.width - 2 * margin)
  const h = Math.max(1, stage.height - 2 * margin)
  return Math.min(w / frame.width, h / frame.height) * stage.dpr
}

export function maxZoom(frame: Frame, stage: Stage): number {
  const shortDevice = Math.max(1, Math.min(stage.width, stage.height) * stage.dpr)
  return Math.max(fitZoom(frame, stage), shortDevice * frame.umPerPixel / MIN_VIEW_UM)
}

/** Keeps the zoom between "fit" and the closest microscope view and never lets the picture leave the stage. */
export function clampView(view: View, frame: Frame, stage: Stage): View {
  const zoom = clamp(view.zoom, fitZoom(frame, stage), maxZoom(frame, stage))
  const axis = (c: number, size: number, css: number) => {
    const half = css * stage.dpr / (2 * zoom)
    return 2 * half >= size ? size / 2 : clamp(c, half, size - half)
  }
  return { zoom, cx: axis(view.cx, frame.width, stage.width), cy: axis(view.cy, frame.height, stage.height) }
}

export const fitView = (frame: Frame, stage: Stage): View => ({ zoom: fitZoom(frame, stage), cx: frame.width / 2, cy: frame.height / 2 })

export const isFit = (view: View, frame: Frame, stage: Stage): boolean => view.zoom <= fitZoom(frame, stage) * 1.001

/** CSS pixels per image pixel. */
export const cssPerImage = (view: View, stage: Stage): number => view.zoom / stage.dpr

export function toScreen(view: View, stage: Stage, p: Point): Point {
  const s = cssPerImage(view, stage)
  return { x: (p.x - view.cx) * s + stage.width / 2, y: (p.y - view.cy) * s + stage.height / 2 }
}

export function toImage(view: View, stage: Stage, p: Point): Point {
  const s = cssPerImage(view, stage)
  return { x: (p.x - stage.width / 2) / s + view.cx, y: (p.y - stage.height / 2) / s + view.cy }
}

/** Zoom by `factor`, keeping the image point under `anchor` (screen) where it is. */
export function zoomAt(view: View, frame: Frame, stage: Stage, factor: number, anchor: Point): View {
  const p = toImage(view, stage, anchor)
  const zoom = clamp(view.zoom * factor, fitZoom(frame, stage), maxZoom(frame, stage))
  const s = zoom / stage.dpr
  return clampView({ zoom, cx: p.x - (anchor.x - stage.width / 2) / s, cy: p.y - (anchor.y - stage.height / 2) / s }, frame, stage)
}

/** Move the picture by (dx, dy) screen pixels, as a dragging finger does. */
export function panBy(view: View, frame: Frame, stage: Stage, dx: number, dy: number): View {
  const s = cssPerImage(view, stage)
  return clampView({ zoom: view.zoom, cx: view.cx - dx / s, cy: view.cy - dy / s }, frame, stage)
}

/** Screen rectangle of an image rectangle. */
export function screenBox(view: View, stage: Stage, box: Box): Box {
  const s = cssPerImage(view, stage)
  const { x, y } = toScreen(view, stage, box)
  return { x, y, width: box.width * s, height: box.height * s }
}

/**
 * Part of the frame on the stage (image px), grown by `margin` (share of its size) and clipped to the frame. Whole pixels unless
 * `exact`: under the microscope one image pixel is bigger than the whole view.
 */
export function visibleBox(view: View, frame: Frame, stage: Stage, margin = 0, exact = false): Box {
  const a = toImage(view, stage, { x: 0, y: 0 })
  const b = toImage(view, stage, { x: stage.width, y: stage.height })
  const mx = (b.x - a.x) * margin
  const my = (b.y - a.y) * margin
  const [down, up] = exact ? [(v: number) => v, (v: number) => v] : [Math.floor, Math.ceil]
  const least = exact ? 1e-6 : 1
  const x0 = clamp(down(a.x - mx), 0, frame.width - least)
  const y0 = clamp(down(a.y - my), 0, frame.height - least)
  const x1 = clamp(up(b.x + mx), x0 + least, frame.width)
  const y1 = clamp(up(b.y + my), y0 + least, frame.height)
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** The part of a screen rectangle that is on the stage. */
export function onStage(box: Box, stage: Stage): Box {
  const x = clamp(box.x, 0, stage.width)
  const y = clamp(box.y, 0, stage.height)
  return { x, y, width: clamp(box.x + box.width, x, stage.width) - x, height: clamp(box.y + box.height, y, stage.height) - y }
}

/** Film area on the stage, µm². */
export function visibleAreaUm2(view: View, frame: Frame, stage: Stage): number {
  const box = visibleBox(view, frame, stage, 0, true)
  return box.width * box.height * frame.umPerPixel ** 2
}

/** True if `outer` covers `inner`, give or take `tolerance` image pixels. */
export const covers = (outer: Box, inner: Box, tolerance = 0.5): boolean =>
  outer.x <= inner.x + tolerance && outer.y <= inner.y + tolerance && outer.x + outer.width >= inner.x + inner.width - tolerance && outer.y + outer.height >= inner.y + inner.height - tolerance

/* ------------------------------------------------------------------ requests to the engine */

export interface PreviewRequest {
  /** Image pixels covered by the result. */
  box: Box
  /** The same as a share of the frame, as `engine.preview` wants it. */
  rect: Box
  maxWidth: number
  maxHeight: number
}

export const normalise = (box: Box, frame: Frame): Box => ({ x: box.x / frame.width, y: box.y / frame.height, width: box.width / frame.width, height: box.height / frame.height })

/** Result size for `box` at `scale` device px per image px: never more than one output pixel per negative pixel. */
function outputSize(box: Box, scale: number): { maxWidth: number; maxHeight: number } {
  const s = Math.min(scale, 1, MAX_RENDER_SIDE / Math.max(box.width, box.height))
  return { maxWidth: Math.max(1, Math.round(box.width * s)), maxHeight: Math.max(1, Math.round(box.height * s)) }
}

/** The whole frame at the size it has when fitted, times `quality` (less while dragging a slider). */
export function baseRequest(frame: Frame, stage: Stage, quality = 1): PreviewRequest {
  const box = { x: 0, y: 0, width: frame.width, height: frame.height }
  return { box, rect: normalise(box, frame), ...outputSize(box, fitZoom(frame, stage, 0) * quality) }
}

/** The visible part at screen resolution, or undefined when the base picture is already sharp enough. */
export function detailRequest(view: View, frame: Frame, stage: Stage, baseWidth: number, quality = 1, margin = 0.1): PreviewRequest | undefined {
  const basePerImage = baseWidth / frame.width
  if (Math.min(view.zoom, 1) <= basePerImage * 1.1) return undefined
  const box = visibleBox(view, frame, stage, margin)
  return { box, rect: normalise(box, frame), ...outputSize(box, view.zoom * quality) }
}

/** Is a bitmap of `box`, `pixelWidth` wide, still good enough for the current view? */
export function sharpEnough(view: View, frame: Frame, stage: Stage, box: Box, pixelWidth: number): boolean {
  return covers(box, visibleBox(view, frame, stage)) && pixelWidth / box.width >= Math.min(view.zoom, 1) * 0.85
}

/* ------------------------------------------------------------------ microscope */

export const microThreshold = (frame: Frame, stage: Stage, crystalUm: number): number =>
  Math.max(MICRO_ZOOM, CRYSTAL_CSS_PX * stage.dpr * frame.umPerPixel / Math.max(crystalUm, 0.05))

/**
 * How far the microscope field has opened: 0 below the threshold, 1 from threshold × MICRO_OPEN. Picture and crystals are never
 * mixed, because the undeveloped film is close to a negative of the picture and the two would cancel into grey.
 */
export function microReveal(zoom: number, threshold: number): number {
  const t = clamp(Math.log(zoom / threshold) / Math.log(MICRO_OPEN), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Radius of the round field in the middle of the stage, CSS px; at 1 it reaches beyond the corners. */
export const fieldRadius = (reveal: number, stage: Stage): number => reveal * (Math.hypot(stage.width, stage.height) / 2 + 4)

export interface MicroRequest {
  /** Image pixels covered by the result. */
  box: Box
  centerXUm: number
  centerYUm: number
  widthUm: number
  outputWidth: number
  outputHeight: number
}

export function microRequest(view: View, frame: Frame, stage: Stage, margin = 0.15): MicroRequest {
  const box = visibleBox(view, frame, stage, margin, true)
  const scale = Math.min(view.zoom, MAX_RENDER_SIDE / Math.max(box.width, box.height))
  return {
    box,
    centerXUm: (box.x + box.width / 2) * frame.umPerPixel,
    centerYUm: (box.y + box.height / 2) * frame.umPerPixel,
    widthUm: box.width * frame.umPerPixel,
    outputWidth: Math.max(1, Math.round(box.width * scale)),
    outputHeight: Math.max(1, Math.round(box.height * scale)),
  }
}

/** Does a crystal picture of `box` still cover the view and resolve it? Zooming in asks again, so that crystals stay crisp. */
export function microSharp(view: View, frame: Frame, stage: Stage, box: Box, pixelWidth: number): boolean {
  const wanted = Math.min(view.zoom * 0.75, 0.9 * MAX_RENDER_SIDE / Math.max(box.width, box.height))
  return covers(box, visibleBox(view, frame, stage, 0, true), 1e-6) && pixelWidth / box.width >= wanted * 0.999
}

/** Zoom at which a crystal of this size is `cssPx` wide on screen, inside the fully opened microscope field. */
export function grainZoom(frame: Frame, stage: Stage, medianUm: number, cssPx = 28): number {
  const wanted = cssPx * stage.dpr * frame.umPerPixel / Math.max(medianUm, 0.05)
  const open = microThreshold(frame, stage, medianUm) * MICRO_OPEN
  return clamp(wanted, open, Math.max(maxZoom(frame, stage), open))
}

/* ------------------------------------------------------------------ scale bar */

export interface ScaleBar {
  /** Length on the film. */
  um: number
  /** Length on screen, CSS px. */
  px: number
}

/** The longest 1-2-5 length on the film that is at most `maxPx` on screen. */
export function scaleBar(view: View, frame: Frame, stage: Stage, maxPx = 120): ScaleBar {
  const umPerCss = frame.umPerPixel / cssPerImage(view, stage)
  const limit = maxPx * umPerCss
  const power = 10 ** Math.floor(Math.log10(limit))
  const step = [5, 2, 1].find(m => m * power <= limit * (1 + 1e-9)) ?? 1
  const um = step * power
  return { um, px: um / umPerCss }
}

/** Width of film that is in view, µm: what the zoom says beyond 400 %, where percentages stop meaning anything. */
export const viewWidthUm = (view: View, frame: Frame, stage: Stage): number => visibleBox(view, frame, stage, 0, true).width * frame.umPerPixel

/** "15 %", "100 %", "400 %". */
export function formatZoom(zoom: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', ...(zoom < 10 ? { maximumFractionDigits: 0 } : { maximumSignificantDigits: 2 }) }).format(zoom)
}

/** Frame aspect ratio and the visible part, for the small "where am I on the negative" mark. */
export function locator(view: View, frame: Frame, stage: Stage, longSidePx = 44): { width: number; height: number; box: Box } {
  const k = longSidePx / Math.max(frame.width, frame.height)
  const v = visibleBox(view, frame, stage)
  const width = frame.width * k
  const height = frame.height * k
  const w = Math.max(3, v.width * k)
  const h = Math.max(3, v.height * k)
  return { width, height, box: { x: clamp((v.x + v.width / 2) * k - w / 2, 0, width - w), y: clamp((v.y + v.height / 2) * k - h / 2, 0, height - h), width: w, height: h } }
}
