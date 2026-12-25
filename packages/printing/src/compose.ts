/**
 * Renders a page layout into the pixels of the print file. Everything is mixed in linear light and
 * produced row by row, so memory stays at a few rows per picture however large the sheet is.
 * The page keeps the colour space of the pictures; converting to a printer profile happens afterwards.
 */
import { decodeTransfer, encodeTransfer, SPACES } from '@bromsilber/engine/color/spaces'
import { apply3, mul3 } from '@bromsilber/engine/math/linalg'
import type { Vec3 } from '@bromsilber/engine/types/common'
import type { OutputImage, OutputSpace } from '@bromsilber/engine/types/image'
import { TEXT_ADVANCE, textUnits, type Colour, type Element, type PageLayout, type Rect, type Turn } from './layout.ts'
import type { Medium, Surface } from './printers.ts'

export interface SharpenOptions {
  /** Strength of the unsharp mask; default depends on the paper surface. */
  amount?: number
  /** Default: 1.2 × the diagonal of the print, at least 250 mm (reading distance). */
  viewingDistanceMm?: number
}

export interface ComposeOptions {
  /** Default: the native resolution of the medium. */
  dpi?: number
  bitDepth?: 8 | 16
  channels?: 3 | 4
  /** Filter for enlarging; shrinking always averages areas. Mitchell is softer and rings less. */
  enlarge?: 'lanczos' | 'mitchell'
  /** Output sharpening of the pictures (not of borders and text). Off by default. */
  sharpen?: boolean | SharpenOptions
}

export interface Strip {
  /** Row of the page at which this strip starts. */
  y: number
  image: OutputImage
}

// ---------------------------------------------------------------------------------------- colour

type Curve = (v: number) => number

/** Decorative colours are given in sRGB; this is the same colour as linear light of the page's space. */
function linearColour(colour: Colour, space: OutputSpace): Vec3 {
  const linear = colour.map((v) => decodeTransfer(SPACES.srgb.trc, v / 255)) as Vec3
  return space === 'srgb' ? linear : apply3(mul3(SPACES[space].fromXyzD50, SPACES.srgb.toXyzD50), linear)
}

// ---------------------------------------------------------------------------------------- geometry

export function pageSize(medium: Medium, dpi = medium.dpi): { width: number; height: number } {
  if (dpi === medium.dpi) return { width: medium.pxWidth, height: medium.pxHeight }
  const width = Math.round((medium.printWidthMm / 25.4) * dpi)
  const height = Math.round((medium.printHeightMm / 25.4) * dpi)
  if (!(Number.isFinite(dpi) && width >= 1 && height >= 1)) throw new Error(`cannot render at ${dpi} dpi`)
  return { width, height }
}

/** Pixel coordinates of the file: edges of pixels are whole numbers. */
interface Box { x0: number; y0: number; x1: number; y1: number }

interface Mapping {
  width: number
  height: number
  pxPerMm: number
  /** The file is turned a quarter clockwise against the print. */
  rotated: boolean
  point(x: number, y: number): [number, number]
  box(r: Rect): Box
}

function mapping(layout: PageLayout, width: number, height: number): Mapping {
  const f = layout.file
  const point = (x: number, y: number): [number, number] => layout.rotated
    ? [((f.y + f.height - y) / f.height) * width, ((x - f.x) / f.width) * height]
    : [((x - f.x) / f.width) * width, ((y - f.y) / f.height) * height]
  return {
    width,
    height,
    pxPerMm: width / (layout.rotated ? f.height : f.width),
    rotated: layout.rotated,
    point,
    box(r) {
      const a = point(r.x, r.y)
      const b = point(r.x + r.width, r.y + r.height)
      return { x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) }
    },
  }
}

/** Whole pixels, at least one wide, so hairlines never vanish. */
function snap(b: Box): Box {
  const x0 = Math.round(b.x0)
  const y0 = Math.round(b.y0)
  return { x0, y0, x1: Math.max(x0 + 1, Math.round(b.x1)), y1: Math.max(y0 + 1, Math.round(b.y1)) }
}

// ---------------------------------------------------------------------------------------- resampling

/** For every destination pixel: `count` source indices and weights. */
interface Taps { count: number; index: Int32Array; weight: Float32Array }

const sinc = (x: number) => x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)
const KERNELS = {
  lanczos: { radius: 3, at: (x: number) => Math.abs(x) < 3 ? sinc(x) * sinc(x / 3) : 0 },
  mitchell: {
    radius: 2,
    at: (x: number) => {
      const a = Math.abs(x)
      if (a < 1) return (7 * a * a * a - 12 * a * a + 16 / 3) / 6
      return a < 2 ? ((-7 / 3) * a * a * a + 12 * a * a - 20 * a + 32 / 3) / 6 : 0
    },
  },
}

/** Destination pixels [from, to) of a picture that starts at `origin` and is `length` pixels long. */
function taps(from: number, to: number, origin: number, length: number, sources: number, enlarge: keyof typeof KERNELS): Taps {
  const step = sources / length
  const kernel = KERNELS[enlarge]
  const shrinking = step > 0.999
  const count = shrinking ? Math.ceil(step) + 1 : 2 * kernel.radius
  const index = new Int32Array((to - from) * count)
  const weight = new Float32Array((to - from) * count)
  for (let i = 0; i < to - from; i++) {
    const a = (from + i - origin) * step
    const centre = a + step / 2 - 0.5
    const start = shrinking ? Math.floor(a) : Math.floor(centre) - kernel.radius + 1
    let sum = 0
    for (let k = 0; k < count; k++) {
      const j = start + k
      // Shrinking: the share of source pixel j inside the footprint of the destination pixel (area average).
      const w = shrinking ? Math.max(0, Math.min(a + step, j + 1) - Math.max(a, j)) : kernel.at(centre - j)
      index[i * count + k] = Math.min(sources - 1, Math.max(0, j))
      weight[i * count + k] = w
      sum += w
    }
    for (let k = 0; k < count; k++) weight[i * count + k]! /= sum
  }
  return { count, index, weight }
}

/** Linear RGB of one row of the page. Rows must be asked for from top to bottom. */
type Rows = (y: number) => Float32Array

// The inner loops are plain functions of typed arrays: inside closures V8 runs them several times slower.

/** One source row, filtered to the destination columns. `samples` are linear light already. */
function filterAcross(out: Float32Array, samples: Float32Array, start: number, step: number, taps: Taps): void {
  const { count, index, weight } = taps
  for (let i = 0, k = 0; i < out.length; i += 3) {
    let r = 0
    let g = 0
    let b = 0
    for (const end = k + count; k < end; k++) {
      const w = weight[k]!
      const at = start + index[k]! * step
      r += w * samples[at]!
      g += w * samples[at + 1]!
      b += w * samples[at + 2]!
    }
    out[i] = r
    out[i + 1] = g
    out[i + 2] = b
  }
}

function accumulate(out: Float32Array, line: Float32Array, weight: number): void {
  for (let i = 0; i < out.length; i++) out[i] = out[i]! + weight * line[i]!
}

/** Reads one row of a turned picture as linear light, through a table because it runs for every source pixel. */
function decodeRow(out: Float32Array, data: Uint8ClampedArray | Uint16Array, table: Float32Array, start: number, step: number): void {
  for (let i = 0, at = start; i < out.length; i += 3, at += step) {
    out[i] = table[data[at]!]!
    out[i + 1] = table[data[at + 1]!]!
    out[i + 2] = table[data[at + 2]!]!
  }
}

function decodeFloatRow(out: Float32Array, data: Float32Array, decode: Curve, start: number, step: number): void {
  for (let i = 0, at = start; i < out.length; i += 3, at += step) {
    for (let c = 0; c < 3; c++) out[i + c] = decode(data[at + c]!)
  }
}

function resampled(image: OutputImage, decode: Curve, turn: Turn, clip: Box, full: Box, enlarge: keyof typeof KERNELS): Rows {
  const { width: w, height: h, channels: ch } = image
  // The turned picture read in place: offset of its first sample and steps to the next column and row.
  const [base, dc, dr] = turn === 0 ? [0, ch, w * ch]
    : turn === 90 ? [(h - 1) * w * ch, -w * ch, ch]
    : turn === 180 ? [(h * w - 1) * ch, -ch, -w * ch]
    : [(w - 1) * ch, w * ch, -ch]
  const columns = turn % 180 === 0 ? w : h
  const rows = turn % 180 === 0 ? h : w
  const across = taps(clip.x0, clip.x1, full.x0, full.x1 - full.x0, columns, enlarge)
  const down = taps(clip.y0, clip.y1, full.y0, full.y1 - full.y0, rows, enlarge)

  const n = clip.x1 - clip.x0
  const data = image.data
  const max = data instanceof Uint16Array ? 65535 : 255
  const table = new Float32Array(data instanceof Float32Array ? 0 : max + 1)
  for (let i = 0; i < table.length; i++) table[i] = decode(i / max)
  const source = new Float32Array(columns * 3)
  const cache = new Map<number, Float32Array>()
  const free: Float32Array[] = []
  const horizontal = (row: number): Float32Array => {
    let line = cache.get(row)
    if (line) return line
    line = free.pop() ?? new Float32Array(n * 3)
    if (data instanceof Float32Array) decodeFloatRow(source, data, decode, base + row * dr, dc)
    else decodeRow(source, data, table, base + row * dr, dc)
    filterAcross(line, source, 0, 3, across)
    cache.set(row, line)
    return line
  }

  const out = new Float32Array(n * 3)
  return (y) => {
    const first = (y - clip.y0) * down.count
    // Source rows only move downwards: whatever lies above this footprint is never needed again.
    for (const [row, line] of cache) {
      if (row >= down.index[first]!) continue
      free.push(line)
      cache.delete(row)
    }
    out.fill(0)
    for (let k = first; k < first + down.count; k++) {
      const weight = down.weight[k]!
      if (weight !== 0) accumulate(out, horizontal(down.index[k]!), weight)
    }
    return out
  }
}

// ---------------------------------------------------------------------------------------- sharpening

const SURFACE_AMOUNT: Record<Surface, number> = { glossy: 0.35, luster: 0.45, matte: 0.6, 'fine-art': 0.7 }

/** Unsharp mask that suits the paper (ink spreads on matte stock) and the distance the print is seen from. */
export function sharpening(medium: Medium, dpi = medium.dpi, options: SharpenOptions = {}): { amount: number; sigmaPx: number } {
  const distance = options.viewingDistanceMm ?? Math.max(250, 1.2 * Math.hypot(medium.printWidthMm, medium.printHeightMm))
  const amount = options.amount ?? SURFACE_AMOUNT[medium.surface]
  if (!(Number.isFinite(distance) && Number.isFinite(amount) && amount >= 0)) throw new Error('sharpening needs a distance and an amount of zero or more')
  // About three quarters of an arc minute: detail at the limit of what the eye resolves from there.
  return { amount, sigmaPx: Math.max(0.5, ((distance * 0.00022) / 25.4) * dpi) }
}

/** Lightness of a row as roughly perceived (square root of luminance). */
function lightness(out: Float32Array, rgb: Float32Array): void {
  for (let i = 0; i < out.length; i++) out[i] = Math.sqrt(Math.max(0, 0.25 * rgb[i * 3]! + 0.67 * rgb[i * 3 + 1]! + 0.08 * rgb[i * 3 + 2]!))
}

/** Blur along a row; the edge pixels repeat. */
function blurAcross(out: Float32Array, row: Float32Array, weights: Float32Array): void {
  const radius = (weights.length - 1) / 2
  const last = row.length - 1
  const edge = (i: number) => {
    let sum = 0
    for (let k = -radius; k <= radius; k++) sum += weights[k + radius]! * row[Math.min(last, Math.max(0, i + k))]!
    return sum
  }
  for (let i = 0; i < row.length; i++) {
    if (i < radius || i > last - radius) {
      out[i] = edge(i)
      continue
    }
    let sum = 0
    for (let k = 0, at = i - radius; k < weights.length; k++, at++) sum += weights[k]! * row[at]!
    out[i] = sum
  }
}

function unsharp(out: Float32Array, rgb: Float32Array, light: Float32Array, blur: Float32Array, amount: number): void {
  for (let i = 0; i < light.length; i++) {
    const l = light[i]!
    // The limit keeps halos at hard edges gentle.
    const boosted = Math.max(0, l + amount * Math.min(0.08, Math.max(-0.08, l - blur[i]!)))
    const delta = boosted * boosted - l * l
    for (let c = 0; c < 3; c++) out[i * 3 + c] = rgb[i * 3 + c]! + delta
  }
}

/** Unsharp mask on perceptual lightness only, so no coloured fringes appear. */
function sharpened(source: Rows, width: number, y0: number, y1: number, amount: number, sigma: number): Rows {
  const radius = Math.ceil(2.5 * sigma)
  const gauss = Array.from({ length: 2 * radius + 1 }, (_, i) => Math.exp(-((i - radius) ** 2) / (2 * sigma * sigma)))
  const total = gauss.reduce((a, b) => a + b)
  const weights = Float32Array.from(gauss, (g) => g / total)

  const cache = new Map<number, { rgb: Float32Array; light: Float32Array; soft: Float32Array }>()
  const line = (y: number) => {
    let entry = cache.get(y)
    if (entry) return entry
    const rgb = source(y).slice()
    const light = new Float32Array(width)
    const soft = new Float32Array(width)
    lightness(light, rgb)
    blurAcross(soft, light, weights)
    entry = { rgb, light, soft }
    cache.set(y, entry)
    return entry
  }

  const out = new Float32Array(width * 3)
  const blur = new Float32Array(width)
  return (y) => {
    for (const row of cache.keys()) if (row < y - radius) cache.delete(row)
    blur.fill(0)
    // Ascending order keeps the source's promise of top-to-bottom reads; edges repeat.
    for (let k = -radius; k <= radius; k++) {
      accumulate(blur, line(Math.min(y1 - 1, Math.max(y0, y + k))).soft, weights[k + radius]!)
    }
    const { rgb, light } = line(y)
    unsharp(out, rgb, light, blur, amount)
    return out
  }
}

// ---------------------------------------------------------------------------------------- stroke font

/**
 * Capitals, digits and punctuation on a grid 4 wide and 6 high, as polylines of "xy" points. Enough for
 * edge print and titles, identical in browsers, workers and Node because no system font is involved.
 */
const GLYPHS: Record<string, string> = {
  '0': '103041453616050110', '1': '112026 1636', '2': '01103041420646', '3': '0110304142334445361605 1333', '4': '36300444',
  '5': '400003334445361605', '6': '3010010516364544331304', '7': '004016', '8': '103041423313020110 1304051636454433',
  '9': '4233130201103041453616', A: '060110304146 0343', B: '0006 003041423303 3344453606', C: '4130100105163645',
  D: '00204244260600', E: '40000646 0333', F: '400006 0333', G: '41301001051636454323', H: '0006 4046 0343', I: '1030 2026 1636',
  J: '4045361605', K: '0006 4004 1346', L: '000646', M: '0600234046', N: '06004640', O: '103041453616050110', P: '06003041423303',
  Q: '103041453616050110 2446', R: '06003041423303 2346', S: '413010010213334445361605', T: '0040 2026', U: '000516364540',
  V: '002640', W: '0016233640', X: '0046 4006', Y: '002340 2326', Z: '00400646', '-': '1333', '.': '2626', ',': '2516',
  ':': '2222 2525', '/': '0640', "'": '2021', '(': '30111536', ')': '10313516', '+': '1333 2224', '#': '1016 3036 0242 0444',
  '·': '2323', '>': '113315', '<': '311335', '=': '0242 0444', _: '0646', '!': '2024 2626', '?': '011030414223 2424 2626',
  '%': '0640 0010110100 3545463635', '×': '1234 3214', '°': '1030321210', '&': '46111020311304152644', '"': '1011 3031',
  '*': '2125 0244 0442', ';': '2222 2516', '[': '30101636', ']': '10303616',
}
/** Typographic punctuation, as keyboards and phones insert it, drawn like its plain form. */
const PLAIN: Record<string, string> = { '\u2013': '-', '\u2014': '-', '\u2018': "'", '\u2019': "'", '\u201c': '"', '\u201d': '"', '\u201e': '"' }

/** Line segments of a text in grid units, x from the start of the line, y from its middle. */
function strokes(text: string): { segments: number[][]; width: number } {
  const segments: number[][] = []
  let x = 0
  // NFD splits umlauts into letter and dots; other accents are dropped.
  for (const char of text.toUpperCase().normalize('NFD')) {
    if (char >= '\u0300' && char <= '\u036f') {
      if (char === '\u0308') for (const dx of [1, 3]) segments.push([x - TEXT_ADVANCE + dx, -4.3, x - TEXT_ADVANCE + dx, -4.3])
      continue
    }
    for (const poly of GLYPHS[PLAIN[char] ?? char]?.split(' ') ?? []) {
      for (let i = 0; i + 3 < poly.length; i += 2) {
        segments.push([x + Number(poly[i]), Number(poly[i + 1]) - 3, x + Number(poly[i + 2]), Number(poly[i + 3]) - 3])
      }
    }
    x += TEXT_ADVANCE
  }
  return { segments, width: textUnits(text) }
}

// ---------------------------------------------------------------------------------------- painting

/** Paints its part of row `y` over `line` (linear RGB, the whole width of the page). */
type Painter = { y0: number; y1: number; paint(y: number, line: Float32Array): void }

function fillSpan(line: Float32Array, from: number, to: number, [r, g, b]: Vec3): void {
  for (let i = from * 3; i < to * 3; i += 3) {
    line[i] = r
    line[i + 1] = g
    line[i + 2] = b
  }
}

function blend(line: Float32Array, x: number, colour: Vec3, alpha: number): void {
  for (let c = 0; c < 3; c++) line[x * 3 + c]! += alpha * (colour[c]! - line[x * 3 + c]!)
}

/** Smooth noise in -1..1, the same for the same place and seed. */
function noise(x: number, y: number, seed: number): number {
  const hash = (i: number, j: number) => {
    let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 1442695041)
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1
  }
  const i = Math.floor(x)
  const j = Math.floor(y)
  const s = (t: number) => t * t * (3 - 2 * t)
  const fx = s(x - i)
  const fy = s(y - j)
  const top = hash(i, j) + fx * (hash(i + 1, j) - hash(i, j))
  const bottom = hash(i, j + 1) + fx * (hash(i + 1, j + 1) - hash(i, j + 1))
  return top + fy * (bottom - top)
}

function rectPainter(element: Extract<Element, { type: 'rect' }>, map: Mapping, space: OutputSpace): Painter {
  const colour = linearColour(element.colour, space)
  const rough = (element.roughMm ?? 0) * map.pxPerMm
  const radius = (element.radiusMm ?? 0) * map.pxPerMm
  if (!rough && !radius) {
    const b = snap(map.box(element.rect))
    const x0 = Math.max(0, b.x0)
    const x1 = Math.min(map.width, b.x1)
    return {
      y0: b.y0,
      y1: b.y1,
      paint: (_, line) => fillSpan(line, x0, x1, colour),
    }
  }
  const b = map.box(element.rect)
  const cx = (b.x0 + b.x1) / 2
  const cy = (b.y0 + b.y1) / 2
  const hx = (b.x1 - b.x0) / 2 - radius
  const hy = (b.y1 - b.y0) / 2 - radius
  const x0 = Math.max(0, Math.floor(b.x0 - rough))
  const x1 = Math.min(map.width, Math.ceil(b.x1 + rough))
  const seed = element.seed ?? 0
  // Irregularities of about 2 mm with finer teeth, measured on paper so they look the same at any resolution.
  const coarse = 1 / (2 * map.pxPerMm)
  return {
    y0: Math.floor(b.y0 - rough),
    y1: Math.ceil(b.y1 + rough),
    paint(y, line) {
      for (let x = x0; x < x1; x++) {
        const dx = Math.abs(x + 0.5 - cx) - hx
        const dy = Math.abs(y + 0.5 - cy) - hy
        let distance = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius
        if (rough && distance > -2 * rough) {
          distance += rough * (0.7 * noise(x * coarse, y * coarse, seed) + 0.3 * noise(x * coarse * 5, y * coarse * 5, seed + 1))
        }
        if (distance < 0.5) blend(line, x, colour, Math.min(1, 0.5 - distance))
      }
    },
  }
}

function textPainter(element: Extract<Element, { type: 'text' }>, map: Mapping, space: OutputSpace): Painter {
  const colour = linearColour(element.colour, space)
  const unit = element.heightMm / 6
  const { segments, width } = strokes(element.text)
  const shift = element.align === 'left' ? 0 : element.align === 'right' ? -width : -width / 2
  const [cos, sin] = element.turn === 0 ? [1, 0] : element.turn === 90 ? [0, 1] : element.turn === 180 ? [-1, 0] : [0, -1]
  const point = (x: number, y: number) =>
    map.point(element.x + ((x + shift) * cos - y * sin) * unit, element.y + ((x + shift) * sin + y * cos) * unit)
  const half = Math.max(0.5, 0.065 * element.heightMm * map.pxPerMm)
  const lines = segments.map(([ax, ay, bx, by]) => {
    const [x0, y0] = point(ax!, ay!)
    const [x1, y1] = point(bx!, by!)
    return { x0, y0, dx: x1 - x0, dy: y1 - y0, top: Math.min(y0, y1) - half - 1, bottom: Math.max(y0, y1) + half + 1 }
  })
  const coverage = new Float32Array(map.width)
  return {
    y0: Math.floor(Math.min(...lines.map((l) => l.top))),
    y1: Math.ceil(Math.max(...lines.map((l) => l.bottom))),
    paint(y, line) {
      let from = map.width
      let to = 0
      for (const l of lines) {
        if (y + 0.5 < l.top || y + 0.5 > l.bottom) continue
        const x0 = Math.max(0, Math.floor(Math.min(l.x0, l.x0 + l.dx) - half - 1))
        const x1 = Math.min(map.width, Math.ceil(Math.max(l.x0, l.x0 + l.dx) + half + 1))
        const squared = l.dx * l.dx + l.dy * l.dy
        for (let x = x0; x < x1; x++) {
          const px = x + 0.5 - l.x0
          const py = y + 0.5 - l.y0
          const t = squared ? Math.min(1, Math.max(0, (px * l.dx + py * l.dy) / squared)) : 0
          const alpha = Math.min(1, half + 0.5 - Math.hypot(px - t * l.dx, py - t * l.dy))
          // Strokes of one text merge by maximum, so joints do not get darker than the strokes.
          if (alpha > coverage[x]!) coverage[x] = alpha
        }
        from = Math.min(from, x0)
        to = Math.max(to, x1)
      }
      for (let x = from; x < to; x++) {
        if (coverage[x]! > 0) blend(line, x, colour, coverage[x]!)
        coverage[x] = 0
      }
    },
  }
}

function picturePainter(
  element: Extract<Element, { type: 'picture' }>, image: OutputImage, decode: Curve, map: Mapping, options: ComposeOptions, medium: Medium,
): Painter {
  const clip = snap(map.box(element.clip))
  clip.x0 = Math.max(0, clip.x0)
  clip.y0 = Math.max(0, clip.y0)
  clip.x1 = Math.min(map.width, clip.x1)
  clip.y1 = Math.min(map.height, clip.y1)
  if (clip.x1 <= clip.x0 || clip.y1 <= clip.y0) return { y0: 0, y1: 0, paint: () => {} }
  const turn = ((element.turn + (map.rotated ? 90 : 0)) % 360) as Turn
  let rows = resampled(image, decode, turn, clip, snap(map.box(element.full)), options.enlarge ?? 'lanczos')
  if (options.sharpen) {
    const { amount, sigmaPx } = sharpening(medium, map.pxPerMm * 25.4, options.sharpen === true ? {} : options.sharpen)
    rows = sharpened(rows, clip.x1 - clip.x0, clip.y0, clip.y1, amount, sigmaPx)
  }
  return { y0: clip.y0, y1: clip.y1, paint: (y, line) => line.set(rows(y), clip.x0 * 3) }
}

// ---------------------------------------------------------------------------------------- page

function encodeRow(out: Uint8ClampedArray | Uint16Array, offset: number, channels: number, line: Float32Array, table: Uint16Array, max: number): void {
  for (let i = 0, at = offset; i < line.length; i += 3, at += channels) {
    for (let c = 0; c < 3; c++) {
      const v = line[i + c]!
      out[at + c] = table[v <= 0 ? 0 : v >= 1 ? 65535 : (Math.sqrt(v) * 65535 + 0.5) | 0]!
    }
    if (channels === 4) out[at + 3] = max
  }
}

function renderer(layout: PageLayout, pictures: readonly OutputImage[], options: ComposeOptions) {
  const used = layout.elements.flatMap((e) => e.type === 'picture' ? [e.picture] : [])
  const space = pictures[used[0] ?? 0]?.colorSpace ?? 'srgb'
  for (const i of used) {
    const image = pictures[i]
    if (!image) throw new Error(`the layout places picture ${i + 1} but only ${pictures.length} were given`)
    // A short buffer would otherwise print as a black area without a word.
    const whole = Number.isInteger(image.width) && Number.isInteger(image.height) && image.width > 0 && image.height > 0
    if (!whole || image.data.length < image.width * image.height * image.channels) {
      throw new Error(`picture ${i + 1} is incomplete: ${image.data.length} samples for ${image.width} x ${image.height} pixels`)
    }
    if (image.colorSpace !== space) throw new Error('all pictures on one page must be in the same colour space')
  }
  if (space === 'xyz-d50') throw new Error('cannot compose in xyz-d50: convert the pictures to an RGB space first')
  const { trc } = SPACES[space]
  const decode: Curve = (v) => decodeTransfer(trc, v)

  const { width, height } = pageSize(layout.medium, options.dpi)
  const map = mapping(layout, width, height)
  const painters = layout.elements.map((e) =>
    e.type === 'rect' ? rectPainter(e, map, space)
      : e.type === 'text' ? textPainter(e, map, space)
      : picturePainter(e, pictures[e.picture]!, decode, map, options, layout.medium))

  const bits = options.bitDepth ?? 8
  const channels = options.channels ?? 3
  const max = bits === 8 ? 255 : 65535
  // The table is indexed with the square root of the light: it is then fine enough in the shadows for 16 bit.
  const encode = new Uint16Array(65536)
  for (let i = 0; i < encode.length; i++) encode[i] = Math.round(encodeTransfer(trc, (i / 65535) ** 2) * max)
  const background = linearColour(layout.background, space)
  const line = new Float32Array(width * 3)

  return {
    width,
    height,
    channels,
    space,
    allocate: (rows: number) => bits === 8 ? new Uint8ClampedArray(width * rows * channels) : new Uint16Array(width * rows * channels),
    row(y: number, out: Uint8ClampedArray | Uint16Array, offset: number): void {
      fillSpan(line, 0, width, background)
      for (const p of painters) if (y >= p.y0 && y < p.y1) p.paint(y, line)
      encodeRow(out, offset, channels, line, encode, max)
    },
  }
}

/** The page in pieces of at most `rows` rows, for writing large files without holding them in memory. */
export function* composeStrips(layout: PageLayout, pictures: readonly OutputImage[], options: ComposeOptions = {}, rows = 256): Generator<Strip> {
  // Zero rows would never reach the end of the page.
  if (!(Number.isInteger(rows) && rows >= 1)) throw new Error('a strip needs at least one row')
  const r = renderer(layout, pictures, options)
  for (let y = 0; y < r.height; y += rows) {
    const height = Math.min(rows, r.height - y)
    const data = r.allocate(height)
    for (let i = 0; i < height; i++) r.row(y + i, data, i * r.width * r.channels)
    yield { y, image: { width: r.width, height, channels: r.channels, data, colorSpace: r.space } }
  }
}

export function composePage(layout: PageLayout, pictures: readonly OutputImage[], options: ComposeOptions = {}): OutputImage {
  const r = renderer(layout, pictures, options)
  const data = r.allocate(r.height)
  for (let y = 0; y < r.height; y++) r.row(y, data, y * r.width * r.channels)
  return { width: r.width, height: r.height, channels: r.channels, data, colorSpace: r.space }
}
