/**
 * Calibration chart pages for any paper of the printer database. Positions are millimetres on the print area; values are the sRGB numbers that
 * are sent to the printer (with all printer "enhancements" switched off, exactly as later prints are sent).
 */
import type { Vec3 } from '@bromsilber/engine/types/common'
import type { OutputImage } from '@bromsilber/engine/types/image'
import type { Medium } from '../printers.ts'
import { markerCode, MARKER_MODULES, MAX_PAGES } from './markers.ts'

/** What a chart needs to know about the paper. A `Medium` is one. `overscanMm`: nothing important is placed where borderless printing cuts. */
export type ChartMedia = Pick<Medium, 'printWidthMm' | 'printHeightMm' | 'pxWidth' | 'pxHeight' | 'dpi'> & Partial<Pick<Medium, 'overscanMm'>>

export type PatchRole = 'white' | 'black' | 'grey' | 'ramp' | 'fill'

export interface ChartPatch {
  /** Top left corner and side length on the print area, mm. */
  x: number
  y: number
  size: number
  /** 0..255, sent to the printer. */
  rgb: Vec3
  role: PatchRole
}

export interface ChartMarker {
  /** 0..3 = top left, top right, bottom right, bottom left. */
  corner: number
  x: number
  y: number
  size: number
}

export interface ChartPage {
  markers: ChartMarker[]
  patches: ChartPatch[]
}

export interface Chart {
  schema: 'calibration-chart/1'
  /** The print area, as in `Medium`. */
  printWidthMm: number
  printHeightMm: number
  pxWidth: number
  pxHeight: number
  dpi: number
  pages: ChartPage[]
}

export interface ChartOptions {
  /** More pages give more patches, which mostly matters on 2×3 and 3 inch paper. 1..4. */
  pages?: number
  /** Extra margin inside the overscan, mm. */
  marginMm?: number
  /** Smallest patch side, mm. Raise it for a scanner or camera with little resolution. */
  patchMm?: number
}

interface Cell {
  x: number
  y: number
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Deterministic, so the same media always gives the same chart and a reading can be repeated later. */
function shuffle<T>(items: T[]): T[] {
  let state = 0x2545f491
  for (let i = items.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    const j = Math.floor((state / 2 ** 32) * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

/** Greedy farthest-point choice: every new item is the one farthest from all chosen before. */
function spread<T>(candidates: T[], count: number, distance: (a: T, b: T) => number, seeds: T[] = []): T[] {
  const nearest = candidates.map(c => seeds.reduce((d, s) => Math.min(d, distance(c, s)), Infinity))
  const chosen: T[] = []
  while (chosen.length < count && chosen.length < candidates.length) {
    let best = 0
    for (let i = 1; i < candidates.length; i++) if (nearest[i] > nearest[best]) best = i
    const pick = candidates[best]
    chosen.push(pick)
    nearest[best] = -1
    for (let i = 0; i < candidates.length; i++) if (nearest[i] > 0) nearest[i] = Math.min(nearest[i], distance(candidates[i], pick))
  }
  return chosen
}

const positive = (v: number) => Number.isFinite(v) && v > 0
const pixels = (v: number) => Number.isInteger(v) && v > 0

/** Below this a page has too few colours left beside its white and black patches to be worth printing. */
const MIN_CELLS = 48

const distance2 = (a: Vec3, b: Vec3) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2

/** The colours of all pages together, apart from the repeated white and black patches. */
function colourSet(count: number): { rgb: Vec3; role: PatchRole }[] {
  const out: { rgb: Vec3; role: PatchRole }[] = []
  const used = new Set<string>(['255,255,255', '0,0,0'])
  const push = (rgb: Vec3, role: PatchRole) => {
    const key = rgb.join()
    if (used.has(key) || out.length >= count) return
    used.add(key)
    out.push({ rgb, role })
  }
  const hues: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 1, 1], [1, 0, 1], [1, 1, 0]]
  for (const h of hues) push([h[0] * 255, h[1] * 255, h[2] * 255], 'ramp')
  const greys = count >= 300 ? 31 : count >= 150 ? 15 : 7
  for (let i = 1; i <= greys; i++) {
    const v = Math.round((255 * i) / (greys + 1))
    push([v, v, v], 'grey')
  }
  // Ramps from paper to each primary and secondary (dot gain of single inks) and on to black (ink limit).
  const steps = count >= 600 ? 7 : count >= 300 ? 5 : count >= 150 ? 3 : 1
  for (const h of hues) {
    for (let i = 1; i <= steps; i++) {
      const t = i / (steps + 1)
      push(h.map(c => Math.round(255 * (c ? 1 : 1 - t))) as Vec3, 'ramp')
      push(h.map(c => Math.round(255 * (c ? t : 0))) as Vec3, 'ramp')
    }
  }
  const lattice: Vec3[] = []
  const level = (i: number) => Math.round((255 * i) / 16)
  for (let r = 0; r <= 16; r++) for (let g = 0; g <= 16; g++) for (let b = 0; b <= 16; b++) lattice.push([level(r), level(g), level(b)])
  const seeds: Vec3[] = [[255, 255, 255], [0, 0, 0], ...out.map(p => p.rgb)]
  for (const rgb of spread(lattice, count - out.length, distance2, seeds)) push(rgb, 'fill')
  return out
}

export function createChart(media: ChartMedia, options: ChartOptions = {}): Chart {
  const pages = options.pages ?? 1
  if (!Number.isInteger(pages) || pages < 1 || pages > MAX_PAGES) throw new Error(`a chart has 1 to ${MAX_PAGES} pages`)
  const { marginMm = 0, patchMm = 5 } = options
  if (![media.printWidthMm, media.printHeightMm, media.dpi].every(positive) || ![media.pxWidth, media.pxHeight].every(pixels)) {
    throw new Error('calibration chart: the paper size or resolution is not valid')
  }
  if (!(marginMm === 0 || positive(marginMm))) throw new Error('calibration chart: the margin must be 0 mm or more')
  if (!positive(patchMm)) throw new Error('calibration chart: the patch size must be a positive number of millimetres')
  const cut = media.overscanMm ?? { left: 0, right: 0, top: 0, bottom: 0 }
  const margin = 1 + marginMm
  const left = cut.left + margin, top = cut.top + margin
  const width = media.printWidthMm - left - cut.right - margin
  const height = media.printHeightMm - top - cut.bottom - margin
  const short = Math.min(width, height)
  if (short < 40) throw new Error('this paper is too small for a calibration chart (at least 40 mm are needed inside the margins)')

  const module = clamp(short / 60, 0.9, 2.2)
  // About 480 patches per page; never so small that a phone-sized scan or photo cannot read them.
  const wanted = Math.max(patchMm, clamp(Math.sqrt((width * height) / 480), 5, clamp(short / 27, 9, 12)))
  const columns = Math.floor(width / wanted), rows = Math.floor(height / wanted)
  const size = Math.min(width / columns, height / rows)
  const x0 = left + (width - columns * size) / 2, y0 = top + (height - rows * size) / 2
  // Corner block of whole patch cells that holds a marker with at least one module of white around it.
  const block = Math.ceil(((MARKER_MODULES + 2) * module) / size)
  const inset = (block * size - MARKER_MODULES * module) / 2

  const cells: Cell[] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      if ((c < block || c >= columns - block) && (r < block || r >= rows - block)) continue
      cells.push({ x: x0 + c * size, y: y0 + r * size })
    }
  }
  if (cells.length < MIN_CELLS) {
    throw new Error('calibration chart: too few patches of this size fit on the paper; use a smaller patch size or margin')
  }
  const markerSize = MARKER_MODULES * module
  const right = x0 + columns * size - inset - markerSize, bottom = y0 + rows * size - inset - markerSize
  const markers: ChartMarker[] = [
    { corner: 0, x: x0 + inset, y: y0 + inset, size: markerSize },
    { corner: 1, x: right, y: y0 + inset, size: markerSize },
    { corner: 2, x: right, y: bottom, size: markerSize },
    { corner: 3, x: x0 + inset, y: bottom, size: markerSize },
  ]

  // Repeated white and black patches, evenly over the page: they measure the lighting and reveal glare.
  const apart = (a: Cell, b: Cell) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2
  const whites = spread(cells, Math.max(12, Math.round(cells.length * 0.06)), apart)
  const rest = cells.filter(c => !whites.includes(c))
  // The first black goes to the middle of the page, where a reflection of the lamp or window is most likely.
  const middle = { x: x0 + ((columns - 1) * size) / 2, y: y0 + ((rows - 1) * size) / 2 }
  const centre = rest.reduce((best, c) => (apart(c, middle) < apart(best, middle) ? c : best))
  const others = rest.filter(c => c !== centre)
  const blacks = [centre, ...spread(others, Math.max(5, Math.round(cells.length * 0.03)), apart, [centre])]
  const free = rest.filter(c => !blacks.includes(c))
  const colours = shuffle(colourSet(free.length * pages))

  return {
    schema: 'calibration-chart/1',
    printWidthMm: media.printWidthMm,
    printHeightMm: media.printHeightMm,
    pxWidth: media.pxWidth,
    pxHeight: media.pxHeight,
    dpi: media.dpi,
    pages: Array.from({ length: pages }, (_, page) => ({
      markers,
      patches: [
        ...whites.map(c => ({ ...c, size, rgb: [255, 255, 255] as Vec3, role: 'white' as const })),
        ...blacks.map(c => ({ ...c, size, rgb: [0, 0, 0] as Vec3, role: 'black' as const })),
        ...free.flatMap((c, i) => {
          const colour = colours[page * free.length + i]
          return colour ? [{ ...c, size, ...colour }] : []
        }),
      ],
    })),
  }
}

/** The page as 8 bit sRGB pixels at the printer's native size. Send it unscaled. */
export function renderChartPage(chart: Chart, page = 0): OutputImage {
  if (!chart.pages[page]) throw new Error(`calibration chart: there is no page ${page + 1}, the chart has ${chart.pages.length}`)
  const { pxWidth: width, pxHeight: height } = chart
  const sx = width / chart.printWidthMm, sy = height / chart.printHeightMm
  const data = new Uint8ClampedArray(width * height * 3).fill(255)
  const fill = (x: number, y: number, size: number, rgb: Vec3) => {
    const x1 = Math.min(width, Math.round((x + size) * sx)), y1 = Math.min(height, Math.round((y + size) * sy))
    for (let py = Math.round(y * sy); py < y1; py++) {
      for (let px = Math.round(x * sx); px < x1; px++) data.set(rgb, (py * width + px) * 3)
    }
  }
  const { markers, patches } = chart.pages[page]
  for (const p of patches) fill(p.x, p.y, p.size, p.rgb)
  for (const m of markers) {
    const module = m.size / MARKER_MODULES
    const code = markerCode(page, m.corner)
    fill(m.x, m.y, m.size, [0, 0, 0])
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        if (!((code >> (r * 4 + c)) & 1)) fill(m.x + (c + 1) * module, m.y + (r + 1) * module, module, [255, 255, 255])
      }
    }
  }
  return { width, height, channels: 3, data, colorSpace: 'srgb' }
}
