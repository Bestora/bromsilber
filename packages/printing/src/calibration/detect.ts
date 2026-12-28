/**
 * Reads a printed chart out of a scan or photo. Result: the colour of every patch relative to the paper white, with the lighting
 * divided out, and a plain explanation when the picture is not good enough.
 */
import type { Mat3, Vec3 } from '@bromsilber/engine/types/common'
import { type ChartCapture, decoding, toGray } from './capture.ts'
import type { Chart, ChartPatch } from './chart.ts'
import { adaptToD50, mulVec, SRGB_TO_XYZ, xyzToLab } from './color.ts'
import { findMarkers, type FoundMarker } from './find-markers.ts'
import { homography, type Point, project } from './geometry.ts'
import { NormalEquations } from './linear.ts'
import { MARKER_MODULES } from './markers.ts'

export type ChartProblem = 'not-found' | 'cut-off' | 'mismatch' | 'too-small' | 'blurred' | 'clipped' | 'glare'

const ADVICE: Record<ChartProblem, string> = {
  'not-found': 'Show the whole page with all four corner squares, lit evenly, without fingers or objects on it.',
  'cut-off': 'Move back or reposition the page so that the complete chart is inside the picture.',
  mismatch: 'Check that the chart chosen here is the one you printed, printed unscaled; lay the page flat and use a normal or long lens.',
  'too-small': 'Fill more of the frame with the page, or scan at 300 dpi or more.',
  blurred: 'Focus on the page, hold still or use a tripod, and clean the scanner glass.',
  clipped: 'Expose less: the bare paper must stay below clipping. For scanners switch off automatic exposure and enhancement.',
  glare: 'Reflections or shadows lie on the page. Use light from about 45 degrees on both sides, or use the flatbed scanner.',
}

export class ChartError extends Error {
  readonly problem: ChartProblem

  constructor(problem: ChartProblem, detail: string) {
    super(`${detail} ${ADVICE[problem]}`)
    this.name = 'ChartError'
    this.problem = problem
  }
}

export interface ChartReading {
  page: number
  /** Order of `chart.pages[page].patches`. XYZ D50, relative colorimetric: paper white = D50 with Y = 1. */
  xyz: Vec3[]
  /** Page millimetres → capture pixels. */
  homography: number[]
  /** RMS deviation of the white patches after the lighting correction, percent. */
  unevenness: number
  /** Ratio of darkest to brightest lighting on the page, 1 = perfectly even. */
  falloff: number
  /** L*a*b* of the bare paper against the grey card, only if one was marked. */
  paperLab?: Vec3
  warnings: string[]
}

export interface DetectOptions {
  /** Area of an 18 % grey card next to the page, in capture pixels. */
  greyCard?: { x: number; y: number; width: number; height: number }
}

interface Measured {
  rgb: Vec3
  /** Share of samples at the clipping limit. */
  clipped: number
  /** Standard deviation of the samples relative to their mean. */
  noise: number
}

type Sampler = (x: number, y: number) => { rgb: Vec3; clipped: boolean }

function sampler(capture: ChartCapture): Sampler {
  const { width, height, channels, data } = capture
  const { scale, linear } = decoding(capture)
  return (x, y) => {
    const fx = Math.min(width - 1.001, Math.max(0, x - 0.5)), fy = Math.min(height - 1.001, Math.max(0, y - 0.5))
    const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy
    const corners = [iy * width + ix, iy * width + ix + 1, (iy + 1) * width + ix, (iy + 1) * width + ix + 1]
    const weights = [(1 - tx) * (1 - ty), tx * (1 - ty), (1 - tx) * ty, tx * ty]
    const rgb: Vec3 = [0, 0, 0]
    let clipped = false
    for (let k = 0; k < 4; k++) {
      for (let c = 0; c < 3; c++) {
        const v = data[corners[k] * channels + c] * scale
        if (v >= 0.997) clipped = true
        rgb[c] += weights[k] * linear(v)
      }
    }
    return { rgb, clipped }
  }
}

/** Mean without the outer tenth on each side: dust, specks and printing defects drop out. */
function trimmedMean(values: number[]): number {
  values.sort((a, b) => a - b)
  const cut = Math.floor(values.length / 10)
  let sum = 0
  for (let i = cut; i < values.length - cut; i++) sum += values[i]
  return sum / (values.length - 2 * cut)
}

/** `count`² samples over the rectangle with the given corner and side lengths, mapped into the picture. */
function measure(read: Sampler, map: (x: number, y: number) => Point, x: number, y: number, w: number, h: number, count: number): Measured {
  const channels: number[][] = [[], [], []]
  let clipped = 0
  for (let j = 0; j < count; j++) {
    for (let i = 0; i < count; i++) {
      const p = map(x + ((i + 0.5) / count) * w, y + ((j + 0.5) / count) * h)
      const s = read(p.x, p.y)
      for (let c = 0; c < 3; c++) channels[c].push(s.rgb[c])
      if (s.clipped) clipped++
    }
  }
  const rgb = channels.map(trimmedMean) as Vec3
  const green = channels[1]
  const variance = green.reduce((s, v) => s + (v - rgb[1]) ** 2, 0) / green.length
  return { rgb, clipped: clipped / (count * count), noise: Math.sqrt(variance) / Math.max(0.02, rgb[1]) }
}

/** Smooth surface through the logarithm of the white patches: what the bare paper would look like at any position. */
function lightField(patches: ChartPatch[], values: Vec3[], usable: boolean[], chart: Chart): (x: number, y: number) => Vec3 {
  const whites = patches.map((p, i) => ({ p, v: values[i], usable: usable[i] })).filter(w => w.p.role === 'white' && w.usable)
  const terms = whites.length >= 20 ? 10 : 6
  const basis = (x: number, y: number) => {
    const u = (2 * x) / chart.printWidthMm - 1, v = (2 * y) / chart.printHeightMm - 1
    return [1, u, v, u * u, u * v, v * v, u * u * u, u * u * v, u * v * v, v * v * v].slice(0, terms)
  }
  const system = new NormalEquations(terms, 3)
  const all = Array.from({ length: terms }, (_, i) => i)
  for (const { p, v } of whites) system.add(all, basis(p.x + p.size / 2, p.y + p.size / 2), v.map(c => Math.log(Math.max(1e-4, c))))
  // A faint pull to flatness keeps the surface tame beyond the outermost white patches.
  for (const i of all.slice(1)) system.add([i], [1], [0, 0, 0], 1e-4)
  const coefficients = system.solve()
  return (x, y) => {
    const b = basis(x, y)
    return coefficients.map(c => Math.exp(b.reduce((s, t, i) => s + t * c[i], 0))) as Vec3
  }
}

function chooseMarkers(found: FoundMarker[], pages: number, warnings: string[]): FoundMarker[] {
  const onPage = (p: number) => found.filter(m => m.page === p)
  if (found.length && !found.some(m => m.page < pages)) {
    throw new ChartError('mismatch', `The picture shows page ${found[0].page + 1}, but the chosen chart has only ${pages}.`)
  }
  let page = 0
  for (let p = 1; p < pages; p++) if (onPage(p).length > onPage(page).length) page = p
  const markers = onPage(page)
  if (markers.length === 0) throw new ChartError('not-found', 'No calibration chart was found.')
  if (markers.length < 3) throw new ChartError('not-found', `Only ${markers.length} of the 4 corner markers were found.`)
  if (markers.length === 3) warnings.push('One corner marker was not readable; check that nothing covers it.')
  return markers
}

/** A decoder that stopped half way or a greyscale file would otherwise be read as noise and reported as "no chart". */
function checkCapture({ width, height, channels, data }: ChartCapture): void {
  const sized = Number.isInteger(width) && Number.isInteger(height) && width >= 0 && height >= 0
  if (!sized || (channels !== 3 && channels !== 4) || data.length !== width * height * channels) {
    throw new Error(`calibration: the picture is incomplete or not RGB (${width}×${height}, ${channels} channels, ${data.length} values)`)
  }
}

export function detectChart(capture: ChartCapture, chart: Chart, options: DetectOptions = {}): ChartReading {
  checkCapture(capture)
  const warnings: string[] = []
  const gray = toGray(capture)
  const markers = chooseMarkers(findMarkers(gray), chart.pages.length, warnings)
  const page = markers[0].page
  const { markers: layout, patches } = chart.pages[page]

  const onPage: Point[] = [], inImage: Point[] = []
  for (const m of markers) {
    const { x, y, size } = layout[m.corner]
    onPage.push({ x, y }, { x: x + size, y }, { x: x + size, y: y + size }, { x, y: y + size })
    inImage.push(...m.points)
  }
  const h = homography(onPage, inImage)
  const map = (x: number, y: number) => project(h, x, y)

  const centre = map(chart.printWidthMm / 2, chart.printHeightMm / 2), next = map(chart.printWidthMm / 2 + 1, chart.printHeightMm / 2)
  const pxPerMm = Math.hypot(next.x - centre.x, next.y - centre.y)
  const rms = Math.sqrt(onPage.reduce((s, p, i) => {
    const q = map(p.x, p.y)
    return s + (q.x - inImage[i].x) ** 2 + (q.y - inImage[i].y) ** 2
  }, 0) / onPage.length)
  const module = (layout[0].size / MARKER_MODULES) * pxPerMm
  if (rms > Math.max(1.5, 0.35 * module)) throw new ChartError('mismatch', 'The corner markers do not fit the geometry of this chart.')
  if (rms > Math.max(1, 0.15 * module)) warnings.push('The page looks slightly bent or the lens distorts; lay the page flat.')

  const outside = patches.some(p => [[p.x, p.y], [p.x + p.size, p.y], [p.x, p.y + p.size], [p.x + p.size, p.y + p.size]].some(([x, y]) => {
    const q = map(x, y)
    return q.x < 0 || q.y < 0 || q.x > capture.width || q.y > capture.height
  }))
  if (outside) throw new ChartError('cut-off', 'Part of the chart is outside the picture.')

  const patchPx = patches[0].size * pxPerMm
  if (patchPx < 9) throw new ChartError('too-small', `A patch is only ${patchPx.toFixed(0)} pixels wide.`)
  const edge = Math.max(...markers.map(m => m.edgeWidth))
  // Only the middle half of a patch is read, so a blur of a fifth of a patch starts to mix neighbours in.
  if (edge > Math.max(3, 0.22 * patchPx)) throw new ChartError('blurred', 'The picture is not sharp enough.')

  const read = sampler(capture)
  const count = Math.min(25, Math.max(5, Math.round(patchPx / 2)))
  const measured = patches.map(p => measure(read, map, p.x + p.size / 4, p.y + p.size / 4, p.size / 2, p.size / 2, count))
  // A clipped value is lower than the truth: a few are left out of the lighting, more make the picture useless.
  const usable = measured.map(m => m.clipped <= 0.05)
  const lost = usable.filter(u => !u).length
  const allWhites = usable.filter((_, i) => patches[i].role === 'white')
  if (allWhites.filter(u => !u).length > allWhites.length / 10 || lost > measured.length / 20) {
    throw new ChartError('clipped', 'The white paper or some patches are clipped.')
  }
  if (lost) warnings.push('Small parts of the page are clipped; expose a little less for a better result.')
  const whites = measured.filter((_, i) => patches[i].role === 'white' && usable[i])
  const whiteLevel = whites.reduce((s, m) => s + m.rgb[1], 0) / whites.length
  if (whiteLevel < 0.2) warnings.push('The picture is dark; more light or a longer exposure reduces the noise.')

  const raw = measured.map(m => m.rgb)
  const lumas = (role: ChartPatch['role']) => raw.filter((_, i) => patches[i].role === role).map(v => v[1]).sort((a, b) => a - b)
  const darkest = lumas('black'), brightest = lumas('white')
  // A chart with the same corners but another patch layout would otherwise be read as nonsense.
  if (darkest[darkest.length >> 1] * 2 > brightest[brightest.length >> 1]) {
    throw new ChartError('mismatch', 'The black and white patches are not where this chart has them.')
  }
  // Charts of one and of several pages share their corners, whites and blacks; only the colours in between tell them apart.
  if (follows(patches, raw) < 0.5) throw new ChartError('mismatch', 'The colours are not where this chart has them.')
  if (darkest[darkest.length >> 1] < 0.0005) warnings.push('The black patches are pure black in the file: shadows are cut off, switch off enhancements.')
  const light = lightField(patches, raw, usable, chart)
  const at = patches.map(p => light(p.x + p.size / 2, p.y + p.size / 2))
  const relative = raw.map((v, i) => v.map((c, k) => c / at[i][k]) as Vec3)

  const deviations = relative.flatMap((v, i) => (patches[i].role === 'white' && usable[i] ? [v[1] - 1] : []))
  const unevenness = 100 * Math.sqrt(deviations.reduce((s, d) => s + d * d, 0) / deviations.length)
  const blacks = relative.filter((_, i) => patches[i].role === 'black').map(v => v[1]).sort((a, b) => a - b)
  const blackSpread = blacks[blacks.length - 1] - blacks[0]
  if (unevenness > 10 || blackSpread > 0.05) throw new ChartError('glare', 'Patches of the same colour measure very differently across the page.')
  // No ink makes paper brighter than it is, so a patch that beats the white has a reflection on it.
  if (relative.some(v => v[1] > 1.12)) throw new ChartError('glare', 'Some patches are brighter than the bare paper.')
  if (unevenness > 3 || blackSpread > 0.012 + 0.5 * blacks[blacks.length >> 1]) {
    warnings.push('The light on the page is patchy; reflections reduce the accuracy.')
  }
  const levels = at.map(v => v[1])
  const falloff = Math.min(...levels) / Math.max(...levels)
  if (falloff < 0.6) warnings.push('One side of the page gets much less light than the other.')
  const noise = measured.map(m => m.noise).sort((a, b) => a - b)[measured.length >> 1]
  if (noise > 0.08) warnings.push('The picture is noisy; use a lower ISO setting and more light.')

  const toXyz = capture.toXyz ?? SRGB_TO_XYZ
  const whiteRgb = [0, 1, 2].map(k => whites.reduce((s, m) => s + m.rgb[k], 0) / whites.length) as Vec3
  const whiteXyz = mulVec(toXyz, whiteRgb)
  const xyz = relative.map(v => adaptToD50(mulVec(toXyz, [v[0] * whiteRgb[0], v[1] * whiteRgb[1], v[2] * whiteRgb[2]]), whiteXyz))

  return {
    page,
    xyz,
    homography: h,
    unevenness,
    falloff,
    paperLab: options.greyCard && paperAgainstGrey(capture, read, options.greyCard, map, light, chart, toXyz),
    warnings,
  }
}

/** Correlation between how light the colour patches were sent and how light they read: near 1 for this chart, near 0 for another. */
function follows(patches: ChartPatch[], raw: Vec3[]): number {
  const pairs = patches.flatMap((p, i) => (p.role === 'white' || p.role === 'black'
    ? []
    : [[0.25 * p.rgb[0] + 0.65 * p.rgb[1] + 0.1 * p.rgb[2], Math.sqrt(Math.max(0, 0.25 * raw[i][0] + 0.65 * raw[i][1] + 0.1 * raw[i][2]))]]))
  const mean = [0, 1].map(k => pairs.reduce((s, v) => s + v[k], 0) / pairs.length)
  let xy = 0, xx = 0, yy = 0
  for (const [x, y] of pairs) {
    xy += (x - mean[0]) * (y - mean[1])
    xx += (x - mean[0]) ** 2
    yy += (y - mean[1]) ** 2
  }
  return xy / Math.sqrt(xx * yy)
}

/** Absolute paper colour: the bare paper (as lit where the card lies) against an 18 % grey card. */
function paperAgainstGrey(
  capture: ChartCapture,
  read: Sampler,
  card: NonNullable<DetectOptions['greyCard']>,
  map: (x: number, y: number) => Point,
  light: (x: number, y: number) => Vec3,
  chart: Chart,
  toXyz: Mat3,
): Vec3 {
  const { x, y, width, height } = card
  if (!(width >= 2 && height >= 2 && x >= 0 && y >= 0 && x + width <= capture.width && y + height <= capture.height)) {
    throw new Error('grey card: the marked area must lie inside the picture and be at least 2 pixels wide and high')
  }
  const measured = measure(read, (u, v) => ({ x: u, y: v }), x, y, width, height, 40)
  if (measured.clipped > 0.05) throw new ChartError('clipped', 'The grey card is clipped.')
  const grey = measured.rgb
  if (!(grey[1] > 0.001)) throw new Error('grey card: the marked area is black, mark the card itself')
  // Nearest page position of the card: the lighting surface must not be extrapolated far.
  const target = { x: card.x + card.width / 2, y: card.y + card.height / 2 }
  let best = { x: 0, y: 0 }, distance = Infinity
  for (let i = 0; i <= 10; i++) {
    for (let j = 0; j <= 10; j++) {
      const p = { x: (i / 10) * chart.printWidthMm, y: (j / 10) * chart.printHeightMm }
      const q = map(p.x, p.y)
      const d = Math.hypot(q.x - target.x, q.y - target.y)
      if (d < distance) { distance = d; best = p }
    }
  }
  const greyXyz = mulVec(toXyz, grey)
  const paper = adaptToD50(mulVec(toXyz, light(best.x, best.y)), greyXyz)
  return xyzToLab([paper[0] * 0.18, paper[1] * 0.18, paper[2] * 0.18])
}
