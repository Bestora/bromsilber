/**
 * The test page: one sheet that shows how large a printer really prints, how much it cuts off each edge, and what it does
 * with greys, colours and single pixels. It is an ordinary page layout without pictures, drawn at the native resolution,
 * and it goes to the printer as it is, without profile or calibration.
 *
 * It carries numbers and units only, so it needs no language; the interface explains how to read it.
 */
import { composePage } from './compose.ts'
import { layoutPage, textUnits, type Colour, type Element, type PageLayout } from './layout.ts'
import type { Medium } from './printers.ts'
import type { OutputImage } from '@bromsilber/engine/types/image'

const BLACK: Colour = [0, 0, 0]
const WHITE: Colour = [255, 255, 255]

/** sRGB values of the patches: the six primaries and secondaries, then a light and a dark skin tone. */
export const TEST_COLOURS: Colour[] = [
  [255, 0, 0], [0, 255, 0], [0, 0, 255], [0, 255, 255], [255, 0, 255], [255, 255, 0], [196, 150, 127], [138, 92, 66],
]
/** Eleven steps from black to white, sRGB values. */
export const TEST_GREYS: number[] = Array.from({ length: 11 }, (_, i) => Math.round((255 * i) / 10))

/** Narrower than this, only the trim gauges and the grey ramp fit. */
const SMALL_MM = 30
const RULERS_MM = [100, 80, 60, 50, 40, 30, 20, 10]

interface Plan {
  /** Deepest step of the trim gauges, mm from the edge of the file. */
  depth: number
  /** Distance of the content from the edges, mm. */
  inset: number
  /** Lengths of the two rulers, mm; 0 where the paper is too small for them. */
  across: number
  down: number
}

function plan(medium: Medium): Plan {
  const { printWidthMm: width, printHeightMm: height } = medium
  const short = Math.min(width, height)
  const depth = Math.min(8, Math.max(3, Math.floor(short / 10)))
  const inset = depth + 5
  if (short < SMALL_MM) return { depth, inset, across: 0, down: 0 }
  const longest = (room: number) => RULERS_MM.find((mm) => mm <= room) ?? 0
  return { depth, inset, across: longest(width - 2 * inset), down: longest(height - 2 * inset) }
}

/** The lengths the two rulers of the page should measure on paper, mm. */
export function testRulers(medium: Medium): { across: number; down: number } {
  const { across, down } = plan(medium)
  return { across, down }
}

/**
 * What the trim gauges should show if the printer behaves like the model the layouts compensate for: the number reached on
 * each side, on average over left and right (`sides`) and top and bottom (`ends`). The gauges are enlarged together with
 * the page, so this is the cut on paper divided by the enlargement, not the cut on paper.
 */
export function expectedTrim(medium: Medium): { sides: number; ends: number } {
  const { printWidthMm: width, printHeightMm: height } = medium
  const orientation = width > height ? 'landscape' : 'portrait'
  const { trimmedMm: t, file } = layoutPage({ medium, orientation, pictures: [{ width, height }], border: { style: 'none' } })
  const enlargement = file.width / width
  return { sides: (t.left + t.right) / 2 / enlargement, ends: (t.top + t.bottom) / 2 / enlargement }
}

/**
 * `name`: the printer, printed above the fields together with the paper size. `screen` draws the fields of fine lines
 * as the flat grey the eye makes of them: a small picture cannot hold them.
 */
export function testPageLayout(medium: Medium, name: string, screen = false): PageLayout {
  const { printWidthMm: width, printHeightMm: height } = medium
  const { depth, inset, across, down } = plan(medium)
  const elements: Element[] = []

  const box = (x: number, y: number, w: number, h: number, colour: Colour = BLACK) => {
    elements.push({ type: 'rect', rect: { x, y, width: w, height: h }, colour })
  }
  const text = (value: string, x: number, y: number, size: number, align: 'left' | 'center' | 'right' = 'center', turn: 0 | 270 = 0) => {
    elements.push({ type: 'text', text: value, x, y, heightMm: size, colour: BLACK, align, turn })
  }
  /** One file pixel, in mm: everything that must be exact to the pixel is measured in it. */
  const px = width / medium.pxWidth
  const py = height / medium.pxHeight

  // A hairline on the very edge of the file: where it survives, nothing is cut.
  box(0, 0, width, 2 * py)
  box(0, height - 2 * py, width, 2 * py)
  box(0, 0, 2 * px, height)
  box(width - 2 * px, 0, 2 * px, height)

  // Trim gauges: bar k lies k mm inside the edge, its number further in. The first bar still on the print tells the cut.
  const short = Math.min(width, height)
  const pitch = Math.min(6, short < SMALL_MM ? short / (depth + 3) : (short - 2 * inset - 6) / depth)
  const length = pitch * 0.7
  const number = Math.min(1.8, pitch * 0.45)
  for (let k = 1; k <= depth; k++) {
    const x = width / 2 + (k - 1 - depth / 2) * pitch + (pitch - length) / 2
    const y = height / 2 + (k - 1 - depth / 2) * pitch + (pitch - length) / 2
    const inner = depth + 2
    box(x, k, length, 0.35)
    box(x, height - k - 0.35, length, 0.35)
    box(k, y, 0.35, length)
    box(width - k - 0.35, y, 0.35, length)
    text(String(k), x + length / 2, inner, number)
    text(String(k), x + length / 2, height - inner, number)
    text(String(k), inner, y + length / 2, number)
    text(String(k), width - inner, y + length / 2, number)
  }

  // Rulers from a common corner.
  /** A number that would run into the length written at the end of its ruler is left out. */
  const clear = (mm: number, ruler: number) => mm < ruler - (textUnits(`${ruler} MM`) * 1.8) / 6 - 3
  const left = inset
  const top = inset
  const tick = (mm: number) => (mm % 10 === 0 ? 2.6 : mm % 5 === 0 ? 1.8 : 1)
  const line = 0.2
  if (across) {
    box(left, top, across, line)
    for (let mm = 0; mm <= across; mm++) box(left + mm - line / 2, top, line, tick(mm))
    for (let mm = 10; clear(mm, across); mm += 10) text(String(mm), left + mm, top + 4, 1.6)
    text(`${across} MM`, left + across, top + 4, 1.8, 'right')
  }
  if (down) {
    box(left, top, line, down)
    for (let mm = 0; mm <= down; mm++) box(left, top + mm - line / 2, tick(mm), line)
    for (let mm = 10; clear(mm, down); mm += 10) text(String(mm), left + 4, top + mm, 1.6)
    text(`${down} MM`, left + 4, top + down, 1.8, 'left', 270)
  }

  // The test fields, stacked in the middle of what the rulers and gauges leave free.
  const small = short < SMALL_MM
  const area = small
    ? { x: inset * 0.75, y: inset, width: width - 1.5 * inset, height: height - 2 * inset }
    : { x: left + 7, y: top + 7, width: width - left - 7 - inset, height: height - top - 7 - inset }
  if (area.width < 5 || area.height < 3) return sheet(medium, elements)

  if (small) {
    const step = area.width / TEST_GREYS.length
    const high = Math.min(area.height / 3, 4)
    TEST_GREYS.forEach((v, i) => box(area.x + i * step, height / 2 - high / 2, step, high, [v, v, v]))
    return sheet(medium, elements)
  }

  // Heights in units of at most 5.5 mm, so large paper does not blow the fields up.
  const rows = { title: 1.4, greys: 3, ends: 2, colours: 2.6, lines: 3.4 }
  const gap = 0.5
  const units = Object.values(rows).reduce((a, b) => a + b, 0) + gap * 4
  const unit = Math.min(5.5, area.height / units)
  const wide = Math.min(area.width, 100)
  const x0 = area.x + (area.width - wide) / 2
  let y = area.y + (area.height - units * unit) / 2
  const next = (row: number) => {
    const at = y
    y += (row + gap) * unit
    return at
  }

  const titleY = next(rows.title)
  const paper = `${medium.widthMm} × ${medium.heightMm} MM`
  const band = rows.title * unit
  const size = (line: string, most: number) => Math.min(most, (6 * wide) / textUnits(line))
  // On narrow paper the name and the size get a line each instead of shrinking into each other.
  const whole = name ? `${name}  ${paper}` : paper
  if (!name || size(whole, 3) >= 2) text(whole, x0, titleY + band / 2, size(whole, Math.min(3, band * 0.6)), 'left')
  else {
    text(name, x0, titleY + band * 0.25, size(name, band * 0.4), 'left')
    text(paper, x0, titleY + band * 0.75, size(paper, band * 0.4), 'left')
  }

  const greysY = next(rows.greys)
  const step = wide / TEST_GREYS.length
  // The labels are dropped where they would run into each other.
  const labelled = step >= 4.5
  const patch = rows.greys * unit - (labelled ? 3 : 0)
  TEST_GREYS.forEach((v, i) => {
    box(x0 + i * step, greysY, step, patch, [v, v, v])
    if (labelled) text(String(i * 10), x0 + (i + 0.5) * step, greysY + patch + 1.6, 1.5)
  })

  // Shadows on black and highlights on white: do the faintest squares still stand out?
  const endsY = next(rows.ends)
  const high = rows.ends * unit
  const half = wide / 2
  box(x0, endsY, half, high)
  box(x0 + half, endsY, half, high, WHITE)
  box(x0 + half, endsY, half, py)
  box(x0 + half, endsY + high - py, half, py)
  box(x0 + wide - px, endsY, px, high)
  const cell = half / 4
  for (let i = 0; i < 4; i++) {
    const shadow = 8 * (i + 1)
    const light = 255 - 6 * (i + 1)
    const size = Math.min(cell * 0.6, high * 0.6)
    box(x0 + (i + 0.5) * cell - size / 2, endsY + (high - size) / 2, size, size, [shadow, shadow, shadow])
    box(x0 + half + (i + 0.5) * cell - size / 2, endsY + (high - size) / 2, size, size, [light, light, light])
  }

  const coloursY = next(rows.colours)
  const colour = wide / TEST_COLOURS.length
  TEST_COLOURS.forEach((c, i) => box(x0 + i * colour, coloursY, colour, rows.colours * unit, c))

  // Lines and gaps of exactly one and two file pixels, upright and lying.
  const linesY = next(rows.lines)
  const block = wide / 4
  const field = { width: block * 0.8, height: rows.lines * unit - 3 }
  ;([[1, 'across'], [1, 'down'], [2, 'across'], [2, 'down']] as const).forEach(([thick, way], i) => {
    const x = Math.round((x0 + i * block) / px)
    const at = Math.round(linesY / py)
    const columns = Math.floor(field.width / px)
    const count = Math.floor(field.height / py)
    if (screen) box(x * px, at * py, columns * px, count * py, [160, 160, 160])
    else if (way === 'across') for (let c = 0; c < columns; c += 2 * thick) box((x + c) * px, at * py, thick * px, count * py)
    else for (let r = 0; r < count; r += 2 * thick) box(x * px, (at + r) * py, columns * px, thick * py)
    text(block >= 8 ? `${thick} PX` : String(thick), x0 + i * block, linesY + field.height + 1.8, 1.5, 'left')
  })
  return sheet(medium, elements)
}

/** The page covers the file exactly: nothing is shrunk for the trim, which is what it is there to measure. */
function sheet(medium: Medium, elements: Element[]): PageLayout {
  const { printWidthMm: width, printHeightMm: height } = medium
  return {
    medium,
    orientation: width > height ? 'landscape' : 'portrait',
    widthMm: width,
    heightMm: height,
    file: { x: 0, y: 0, width, height },
    rotated: false,
    trimmedMm: { left: 0, right: 0, top: 0, bottom: 0 },
    background: WHITE,
    elements,
    pictures: [],
    warnings: [],
  }
}

/** 8 bit sRGB at the medium's pixel size, or smaller with `dpi` for the screen. */
export function renderTestPage(medium: Medium, name: string, dpi?: number): OutputImage {
  return composePage(testPageLayout(medium, name, dpi !== undefined && dpi < medium.dpi), [], { dpi })
}
