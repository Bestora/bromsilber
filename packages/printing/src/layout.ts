/**
 * Page layout: pure geometry, no pixels. Coordinates are millimetres on the finished print as one looks
 * at it, origin top left. The result is a drawing list that compose.ts turns into pixels.
 */
import { FORMAT_MM, type FilmFormat } from '@bromsilber/engine/types/recipe'
import { printOrigin, type Medium, type Sides } from './printers.ts'

export interface Rect { x: number; y: number; width: number; height: number }
/** sRGB, 0..255. */
export type Colour = [number, number, number]
/** Clockwise, degrees. */
export type Turn = 0 | 90 | 180 | 270

export type Element =
  /** `roughMm` makes the outline irregular, like the edge of a hand-filed negative carrier. */
  | { type: 'rect'; rect: Rect; colour: Colour; radiusMm?: number; roughMm?: number; seed?: number }
  /** `full` is where the whole (turned) picture would lie, `clip` the part of the page it may paint. */
  | { type: 'picture'; picture: number; clip: Rect; full: Rect; turn: Turn }
  /** (x, y) is on the middle line of the text; `align` says which end of the line sits there. */
  | { type: 'text'; text: string; x: number; y: number; heightMm: number; colour: Colour; align: 'left' | 'center' | 'right'; turn: Turn }

export interface PlacedPicture {
  picture: number
  /** Where it is visible on the print. */
  window: Rect
  turn: Turn
  /** How much of the picture is lost on each side, in mm at print size, sides as seen on the print. */
  cut: Sides
  /** Share of the picture area that is lost, 0..1. */
  lost: number
  /** Source pixels per inch of print: below about 200 the print looks soft. */
  ppi: number
}

export interface PageLayout {
  medium: Medium
  orientation: 'portrait' | 'landscape'
  /** Size of the finished print. */
  widthMm: number
  heightMm: number
  /** The area the file covers on that print. Larger than the print where borderless printing trims. */
  file: Rect
  /** The file has to be turned a quarter clockwise relative to the print. */
  rotated: boolean
  /** How far the file reaches beyond the paper on each side; this part is thrown away by the printer. */
  trimmedMm: Sides
  background: Colour
  elements: Element[]
  pictures: PlacedPicture[]
  /** Index of the first picture that did not fit, if any: pass it as `first` for the next page. */
  next?: number
  warnings: string[]
}

export interface PictureSize { width: number; height: number }

export type Border =
  | { style: 'none' }
  /** The same white margin on all sides (exactly equal when the picture fills the rest). */
  | { style: 'white'; mm: number }
  /** Instant-film proportions: room to write below. */
  | { style: 'wide-bottom'; mm: number; bottomMm?: number }
  /** Generous margin as behind a window mount, the picture slightly above the middle. `ratio` of the short side. */
  | { style: 'passepartout'; ratio?: number }

/** A black line around the picture. `carrier` imitates printing with a filed-out negative carrier. */
export type Edge = { style: 'keyline' | 'carrier'; mm?: number; seed?: number }

export interface FilmLook {
  format: FilmFormat
  /** Edge print, e.g. the film name. */
  name?: string
  /** Frame number of `pictures[0]`; the others count on from it. */
  firstNumber?: number
  /** Show the whole width of 35 mm film with its perforation. */
  sprockets?: boolean
  baseColour?: Colour
  holeColour?: Colour
  printColour?: Colour
}

interface CommonOptions {
  medium: Medium
  pictures: readonly PictureSize[]
  /** Index of the first picture to place. */
  first?: number
  orientation?: 'auto' | 'portrait' | 'landscape'
  /** `compensate` shrinks the layout inside the file so that borderless overscan does not cut it. */
  overscan?: 'compensate' | 'none'
  background?: Colour
}

export interface SingleOptions extends CommonOptions {
  layout?: 'single'
  /** `fit` shows the whole picture, `fill` covers the space inside the border and crops. */
  fit?: 'fit' | 'fill'
  border?: Border
  edge?: Edge
  /** Print the picture as a full negative with its film rebate. */
  film?: FilmLook
}

export interface GridOptions extends CommonOptions {
  layout: 'grid'
  /** Size of one small print after cutting. */
  cell: { widthMm: number; heightMm: number }
  gapMm?: number
  cropMarks?: boolean
  fit?: 'fit' | 'fill'
  border?: Border
  edge?: Edge
  /** Fill the sheet with copies. Default when there is only one picture. */
  repeat?: boolean
}

export interface ContactOptions extends CommonOptions {
  layout: 'contact'
  film: FilmLook
  /** `roll`: the whole roll on one sheet, reduced if necessary. `actual`: true size, as many as fit. */
  scale?: 'roll' | 'actual'
  marginMm?: number
  title?: string
}

export type LayoutOptions = SingleOptions | GridOptions | ContactOptions

const WHITE: Colour = [255, 255, 255]
const BLACK: Colour = [0, 0, 0]
/** Unexposed film base prints almost black; the open perforation prints fully black, so it stays visible. */
const FILM_BASE: Colour = [26, 24, 23]
const EDGE_PRINT: Colour = [228, 146, 58]

// ---------------------------------------------------------------------------------------- text

/** The stroke font of compose.ts is 6 units high; a glyph is 4 wide and the next starts 5.6 further on. */
export const TEXT_ADVANCE = 5.6

/** Width of a line of text in those units. Accents take no room; `ß` becomes two capitals. */
export function textUnits(text: string): number {
  const glyphs = [...text.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')].length
  return Math.max(0, glyphs * TEXT_ADVANCE - (TEXT_ADVANCE - 4))
}

/** `heightMm`, or less if the text would otherwise be wider than `roomMm`. */
const fitText = (text: string, heightMm: number, roomMm: number): number => Math.min(heightMm, (6 * roomMm) / textUnits(text))

// ---------------------------------------------------------------------------------------- rectangles

const rect = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height })
const inset = (r: Rect, s: Sides): Rect => rect(r.x + s.left, r.y + s.top, r.width - s.left - s.right, r.height - s.top - s.bottom)
const grow = (r: Rect, mm: number): Rect => rect(r.x - mm, r.y - mm, r.width + 2 * mm, r.height + 2 * mm)
const allSides = (mm: number): Sides => ({ left: mm, right: mm, top: mm, bottom: mm })

function intersect(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  return rect(x, y, Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x), Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y))
}

/** Extends the sides of `window` that lie on an edge of `box` out to that edge of `to`, so cutting errors show no white. */
function bleed(window: Rect, box: Rect, to: Rect): Rect {
  const on = (a: number, b: number) => Math.abs(a - b) < 0.01
  const x0 = on(window.x, box.x) ? Math.min(window.x, to.x) : window.x
  const y0 = on(window.y, box.y) ? Math.min(window.y, to.y) : window.y
  const x1 = on(window.x + window.width, box.x + box.width) ? Math.max(window.x + window.width, to.x + to.width) : window.x + window.width
  const y1 = on(window.y + window.height, box.y + box.height) ? Math.max(window.y + window.height, to.y + to.height) : window.y + window.height
  return rect(x0, y0, x1 - x0, y1 - y0)
}

// ---------------------------------------------------------------------------------------- the sheet

interface Page {
  orientation: 'portrait' | 'landscape'
  sheet: Rect
  /** Part of the sheet the printer can reach. */
  printable: Rect
  file: Rect
  rotated: boolean
  trimmedMm: Sides
}

function page(medium: Medium, orientation: 'portrait' | 'landscape', overscan: 'compensate' | 'none'): Page {
  // Borderless media: what is left in the hand is the printed area (tear-off ends are gone).
  const width = medium.borderless ? medium.printWidthMm : medium.widthMm
  const height = medium.borderless ? medium.printHeightMm : medium.heightMm
  // Borderless media are their own sheet, so the printed area starts at its corner.
  const origin = medium.borderless ? { xMm: 0, yMm: 0 } : printOrigin(medium)
  let printable = rect(origin.xMm, origin.yMm, medium.printWidthMm, medium.printHeightMm)
  let file = printable

  if (medium.borderless && overscan === 'compensate') {
    // Model of borderless printing: the file is enlarged, keeping its shape, until it covers paper plus overscan.
    const o = medium.overscanMm
    const enlargement = Math.max((width + o.left + o.right) / width, (height + o.top + o.bottom) / height)
    file = rect(
      (width + o.right - o.left - width * enlargement) / 2, (height + o.bottom - o.top - height * enlargement) / 2,
      width * enlargement, height * enlargement,
    )
  }
  const rotated = (orientation === 'landscape') !== (width > height)
  let sheet = rect(0, 0, width, height)
  if (rotated) {
    const turned = (r: Rect) => rect(r.y, width - r.x - r.width, r.height, r.width)
    file = turned(file)
    printable = turned(printable)
    sheet = rect(0, 0, height, width)
  }
  const trimmedMm = {
    left: Math.max(0, -file.x), right: Math.max(0, file.x + file.width - sheet.width),
    top: Math.max(0, -file.y), bottom: Math.max(0, file.y + file.height - sheet.height),
  }
  return { orientation, sheet, printable, file, rotated, trimmedMm }
}

// ---------------------------------------------------------------------------------------- pictures

/** Appends a picture to the drawing list and records what of it can be seen. */
function addPicture(
  out: { elements: Element[]; pictures: PlacedPicture[] }, size: PictureSize, picture: number, turn: Turn,
  window: Rect, full: Rect, clip: Rect, sheet: Rect,
): void {
  const seen = intersect(window, sheet)
  const quarter = turn % 180 !== 0
  out.elements.push({ type: 'picture', picture, clip, full, turn })
  out.pictures.push({
    picture,
    window: seen,
    turn,
    cut: {
      left: Math.max(0, seen.x - full.x), right: Math.max(0, full.x + full.width - seen.x - seen.width),
      top: Math.max(0, seen.y - full.y), bottom: Math.max(0, full.y + full.height - seen.y - seen.height),
    },
    lost: Math.max(0, 1 - (seen.width * seen.height) / (full.width * full.height)),
    ppi: (quarter ? size.height : size.width) / (full.width / 25.4),
  })
}

/** Scales a picture into `area`: `window` is what shows, `full` the whole picture. `align` places the leftover (0..1). */
function place(area: Rect, size: PictureSize, fit: 'fit' | 'fill', align: { x: number; y: number }): { window: Rect; full: Rect } {
  const scales = [area.width / size.width, area.height / size.height]
  // Shapes within half a percent of each other are filled: a hairline of white looks like a mistake.
  const fill = fit === 'fill' || Math.abs(scales[0]! / scales[1]! - 1) < 0.005
  const scale = fill ? Math.max(...scales) : Math.min(...scales)
  const width = size.width * scale
  const height = size.height * scale
  const full = rect(area.x + (area.width - width) * (fill ? 0.5 : align.x), area.y + (area.height - height) * (fill ? 0.5 : align.y), width, height)
  return { window: fill ? area : full, full }
}

function borderMargins(border: Border, box: Rect): { margins: Sides; align: { x: number; y: number } } {
  const centred = { x: 0.5, y: 0.5 }
  switch (border.style) {
    case 'none':
      return { margins: allSides(0), align: centred }
    case 'white':
      return { margins: allSides(border.mm), align: centred }
    case 'wide-bottom':
      return { margins: { ...allSides(border.mm), bottom: border.bottomMm ?? 3.5 * border.mm }, align: { x: 0.5, y: 0 } }
    case 'passepartout': {
      const side = (border.ratio ?? 0.12) * Math.min(box.width, box.height)
      // Optical centre: a window in the geometric middle looks as if it had slipped down.
      return { margins: { ...allSides(side), bottom: 1.2 * side }, align: { x: 0.5, y: 0.45 } }
    }
  }
}

function edgeWidth(edge: Edge | undefined, area: Rect): number {
  if (!edge) return 0
  if (edge.mm !== undefined) return edge.mm
  return edge.style === 'keyline' ? 0.35 : Math.min(2.5, Math.max(0.6, 0.012 * Math.min(area.width, area.height)))
}

/** One print inside `box` (the sheet, or one cell of a grid): border, black edge, picture. */
function addFramed(
  out: { elements: Element[]; pictures: PlacedPicture[] }, options: { border?: Border; edge?: Edge; fit?: 'fit' | 'fill' },
  size: PictureSize, picture: number, turn: Turn, box: Rect, printable: Rect, bleedTo: Rect, sheet: Rect,
): void {
  const { margins, align } = borderMargins(options.border ?? { style: 'none' }, box)
  const area = intersect(inset(box, margins), printable)
  const line = edgeWidth(options.edge, area)
  const space = inset(area, allSides(line))
  if (space.width <= 0 || space.height <= 0) throw new Error('the border leaves no room for the picture')
  const turned = turn % 180 === 0 ? size : { width: size.height, height: size.width }
  const { window, full } = place(space, turned, options.fit ?? 'fit', align)
  if (options.edge) {
    const rough = options.edge.style === 'carrier' ? 0.3 * line : undefined
    out.elements.push({ type: 'rect', rect: grow(window, line), colour: BLACK, roughMm: rough, seed: (options.edge.seed ?? 1) + picture })
  }
  addPicture(out, size, picture, turn, window, full, bleed(window, box, bleedTo), sheet)
}

// ---------------------------------------------------------------------------------------- film

export interface FilmStrip {
  /** Width of the film, and the frame along and across it. */
  film: number
  along: number
  across: number
  gap: number
  perStrip: number
  roll: number
  perforated: boolean
}

export function filmStrip(format: FilmFormat): FilmStrip {
  const [long, short] = FORMAT_MM[format]
  const small = (along: number, across: number, gap: number, perStrip: number, roll: number): FilmStrip =>
    ({ film: 35, along, across, gap, perStrip, roll, perforated: true })
  const roll = (along: number, perStrip: number, frames: number): FilmStrip =>
    ({ film: 61.5, along, across: 56, gap: 4, perStrip, roll: frames, perforated: false })
  switch (format) {
    case '35mm': return small(long, short, 2, 6, 36)
    case 'half-frame': return small(short, long, 1, 12, 72)
    case '645': return roll(short, 4, 16)
    case '6x6': return roll(56, 3, 12)
    case '6x7': return roll(long, 3, 10)
    case '6x9': return roll(long, 2, 8)
    case '4x5': return { film: 101.6, along: long, across: short, gap: 6, perStrip: 2, roll: 4, perforated: false }
    default: return { film: short * 1.12, along: long, across: short, gap: 0.06 * long, perStrip: format === '8x10' ? 1 : 4, roll: format === '8x10' ? 1 : 12, perforated: false }
  }
}

interface StripPlacement {
  /** Top left corner on the sheet, mm on the sheet per mm of film, and whether the film runs downwards. */
  x: number
  y: number
  scale: number
  vertical: boolean
  /** Film shown across and before the first / after the last frame, in film mm. */
  width: number
  lead: number
}

const stripLength = (s: FilmStrip, frames: number, lead: number): number => frames * s.along + (frames - 1) * s.gap + 2 * lead

/** Film base, perforation, edge print and the frames of one piece of film. */
function addStrip(
  out: { elements: Element[]; pictures: PlacedPicture[] }, strip: FilmStrip, look: FilmLook, at: StripPlacement,
  frames: { picture: number; size: PictureSize }[], firstNumber: number, sheet: Rect,
): void {
  const { scale: k, width } = at
  const length = stripLength(strip, frames.length, at.lead)
  // Film coordinates: u along the strip, v across it. A vertical strip is the horizontal one turned clockwise.
  const toSheet = (u: number, v: number, du = 0, dv = 0): Rect => at.vertical
    ? rect(at.x + (width - v - dv) * k, at.y + u * k, dv * k, du * k)
    : rect(at.x + u * k, at.y + v * k, du * k, dv * k)
  const turn: Turn = at.vertical ? 90 : 0

  out.elements.push({ type: 'rect', rect: toSheet(0, 0, length, width), colour: look.baseColour ?? FILM_BASE })
  const margin = (width - strip.across) / 2
  const holes = strip.perforated && width >= strip.film - 0.01
  if (holes) {
    // ISO 1007 KS perforation: 1.98 × 2.79 mm every 4.75 mm, 2.01 mm in from the edge of the film.
    const count = Math.floor((length - 1.98) / 4.75) + 1
    const start = (length - (count - 1) * 4.75 - 1.98) / 2
    for (let i = 0; i < count; i++) {
      for (const v of [2.01, width - 2.01 - 2.79]) {
        out.elements.push({ type: 'rect', rect: toSheet(start + i * 4.75, v, 1.98, 2.79), colour: look.holeColour ?? BLACK, radiusMm: 0.5 * k })
      }
    }
  }
  // Edge print goes outside the perforation where there is one, else in the middle of the rebate.
  const band = holes ? 2 : margin
  const textMm = Math.min(1.6, band * 0.68)
  const print = (u: number, v: number, text: string, heightMm = textMm) => {
    const p = toSheet(u, v)
    out.elements.push({ type: 'text', text, x: p.x, y: p.y, heightMm: heightMm * k, colour: look.printColour ?? EDGE_PRINT, align: 'center', turn })
  }
  frames.forEach(({ picture, size }, i) => {
    const u = at.lead + i * (strip.along + strip.gap)
    const window = toSheet(u, margin, strip.along, strip.across)
    // Pictures lie on the film with their long side along the frame's long side, as the camera took them.
    // A square picture or frame has no long side, so nothing to turn.
    const pictureTurn: Turn = Math.sign(size.width - size.height) * Math.sign(window.width - window.height) < 0 ? 90 : 0
    const turned = pictureTurn === 0 ? size : { width: size.height, height: size.width }
    const { full } = place(window, turned, 'fill', { x: 0.5, y: 0.5 })
    addPicture(out, size, picture, pictureTurn, window, full, window, sheet)
    const number = firstNumber + i
    print(u + strip.along * 0.5, width - band / 2, String(number))
    if (strip.along >= 30) print(u + strip.along * 0.93, width - band / 2, `> ${number}A`)
    // A long name of a home-made emulsion must not run past its frame.
    if (look.name && (frames.length === 1 || i % 2 === 0)) print(u + strip.along * 0.5, band / 2, look.name, fitText(look.name, textMm, strip.along))
  })
}

// ---------------------------------------------------------------------------------------- layouts

type Drawing = { elements: Element[]; pictures: PlacedPicture[] }
type Candidate = Drawing & { score: number; next?: number; warnings: string[] }

function single(options: SingleOptions, p: Page): Candidate {
  const index = options.first ?? 0
  const size = options.pictures[index]
  if (!size) throw new Error('there is no picture to lay out')
  const out: Candidate = { elements: [], pictures: [], score: 0, warnings: [], next: index + 1 < options.pictures.length ? index + 1 : undefined }
  const bleedTo = options.medium.borderless ? p.file : p.sheet

  if (options.film) {
    const look = options.film
    const strip = filmStrip(look.format)
    const sprockets = look.sprockets === true && strip.perforated
    // Without the perforation only a narrow rebate remains around the 35 mm frame.
    const width = strip.perforated && !sprockets ? strip.across + 3.6 : strip.film
    const lead = sprockets ? 2.5 : strip.perforated ? 1.8 : 3
    const length = stripLength(strip, 1, lead)
    const vertical = (size.height > size.width) === (strip.along > strip.across)
    const film = vertical ? { width, height: length } : { width: length, height: width }
    const { margins, align } = borderMargins(options.border ?? { style: 'white', mm: 5 }, p.sheet)
    const area = intersect(inset(p.sheet, margins), p.printable)
    const { full } = place(area, film, 'fit', align)
    const scale = full.width / film.width
    addStrip(out, strip, look, { x: full.x, y: full.y, scale, vertical, width, lead }, [{ picture: index, size }], (look.firstNumber ?? 1) + index, p.sheet)
    out.score = scale
  } else {
    addFramed(out, options, size, index, 0, p.sheet, p.printable, bleedTo, p.sheet)
    const placed = out.pictures[0]!
    out.score = options.fit === 'fill' ? 1 - placed.lost : placed.window.width * placed.window.height
  }
  return out
}

function grid(options: GridOptions, p: Page): Candidate {
  const { pictures, cell, gapMm: gap = 3, cropMarks = true } = options
  const first = options.first ?? 0
  if (!pictures[first]) throw new Error('there is no picture to lay out')
  const markGap = 1
  const markLength = 3
  // Marks must lie where the printer can draw them, so their room is taken from the printable area.
  let area = inset(p.printable, allSides(cropMarks ? markGap + markLength : 0))

  // Try the cell both ways round, first with room for crop marks, then without.
  const count = (area: Rect, w: number, h: number) =>
    ({ w, h, cols: Math.floor((area.width + gap) / (w + gap) + 1e-6), rows: Math.floor((area.height + gap) / (h + gap) + 1e-6) })
  const best = (area: Rect) => [count(area, cell.widthMm, cell.heightMm), count(area, cell.heightMm, cell.widthMm)]
    .sort((a, b) => b.cols * b.rows - a.cols * a.rows)[0]!
  let fits = best(area)
  let marks = cropMarks
  const warnings: string[] = []
  const unmarked = best(p.printable)
  if (unmarked.cols * unmarked.rows > fits.cols * fits.rows) {
    area = p.printable
    fits = unmarked
    if (marks) warnings.push('no room for crop marks without losing a print')
    marks = false
  }
  const { w, h, cols, rows } = fits
  if (cols < 1 || rows < 1) throw new Error(`a ${cell.widthMm} x ${cell.heightMm} mm print does not fit on ${options.medium.name}`)

  const repeat = options.repeat ?? pictures.length === 1
  const places = repeat ? cols * rows : Math.min(cols * rows, pictures.length - first)
  const usedCols = Math.min(cols, places)
  const usedRows = Math.ceil(places / cols)
  const block = rect(0, 0, usedCols * (w + gap) - gap, usedRows * (h + gap) - gap)
  block.x = area.x + (area.width - block.width) / 2
  block.y = area.y + (area.height - block.height) / 2

  const out: Candidate = { elements: [], pictures: [], score: cols * rows, warnings }
  if (!repeat && first + places < pictures.length) out.next = first + places
  for (let i = 0; i < places; i++) {
    const index = repeat ? (first + i) % pictures.length : first + i
    const size = pictures[index]!
    const box = rect(block.x + (i % cols) * (w + gap), block.y + Math.floor(i / cols) * (h + gap), w, h)
    // Small prints are cut apart anyway, so a picture may lie on its side to use its cell.
    const turn: Turn = w !== h && size.width !== size.height && (size.width > size.height) !== (w > h) ? 90 : 0
    addFramed(out, options, size, index, turn, box, p.printable, grow(box, Math.min(1, gap / 2)), p.sheet)
  }
  if (marks) {
    const line = 0.15
    const cuts = (origin: number, n: number, length: number) =>
      [...new Set(Array.from({ length: n }, (_, i) => [origin + i * (length + gap), origin + i * (length + gap) + length]).flat())]
    const mark = (x: number, y: number, width: number, height: number) => out.elements.push({ type: 'rect', rect: rect(x, y, width, height), colour: BLACK })
    for (const x of cuts(block.x, usedCols, w)) {
      mark(x - line / 2, block.y - markGap - markLength, line, markLength)
      mark(x - line / 2, block.y + block.height + markGap, line, markLength)
    }
    for (const y of cuts(block.y, usedRows, h)) {
      mark(block.x - markGap - markLength, y - line / 2, markLength, line)
      mark(block.x + block.width + markGap, y - line / 2, markLength, line)
    }
  }
  return out
}

function contact(options: ContactOptions, p: Page): Candidate {
  const { pictures, film: look, title } = options
  const first = options.first ?? 0
  if (!pictures[first]) throw new Error('there is no picture to lay out')
  const strip = filmStrip(look.format)
  const lead = strip.gap
  const space = 1
  const titleMm = title ? 9 : 0
  const inside = intersect(inset(p.sheet, allSides(options.marginMm ?? 5)), p.printable)
  const area = rect(inside.x, inside.y + titleMm, inside.width, inside.height - titleMm)
  if (!(area.width > 0 && area.height > 0)) throw new Error('the margin leaves no room for the contact sheet')

  const large = Math.min(p.sheet.width, p.sheet.height) >= 200 && Math.max(p.sheet.width, p.sheet.height) >= 250
  let mode = options.scale ?? (large ? 'roll' : 'actual')
  let perStrip = strip.perStrip
  let rows = Math.ceil(Math.min(pictures.length - first, strip.roll) / perStrip)
  let scale = 1
  if (mode === 'actual') {
    perStrip = Math.min(strip.perStrip, Math.floor((area.width - 2 * lead + strip.gap) / (strip.along + strip.gap)))
    rows = Math.floor((area.height + space) / (strip.film + space))
    if (perStrip < 1 || rows < 1) mode = 'roll'
    else rows = Math.min(rows, Math.ceil((pictures.length - first) / perStrip))
  }
  if (mode === 'roll') {
    perStrip = strip.perStrip
    rows = Math.ceil(Math.min(pictures.length - first, strip.roll) / perStrip)
    scale = Math.min(1, area.width / stripLength(strip, perStrip, lead), area.height / (rows * strip.film + (rows - 1) * space))
  }

  const out: Candidate = { elements: [], pictures: [], score: 0, warnings: [] }
  const onPage = Math.min(pictures.length - first, perStrip * rows)
  if (first + onPage < pictures.length) out.next = first + onPage
  // More frames first, then the larger scale.
  out.score = onPage * 10 + scale

  const length = stripLength(strip, perStrip, lead) * scale
  const height = (rows * strip.film + (rows - 1) * space) * scale
  const x = area.x + (area.width - length) / 2
  const y = area.y + (area.height - height) / 2
  if (title) {
    const dark = options.background && options.background[0] + options.background[1] + options.background[2] < 384
    const heightMm = fitText(title, 3.5, area.x + area.width - x)
    out.elements.push({ type: 'text', text: title, x, y: y - titleMm / 2, heightMm, colour: dark ? WHITE : BLACK, align: 'left', turn: 0 })
  }
  const firstNumber = look.firstNumber ?? 1
  for (let row = 0; row * perStrip < onPage; row++) {
    const start = first + row * perStrip
    const frames = pictures.slice(start, Math.min(start + perStrip, first + onPage)).map((size, i) => ({ picture: start + i, size }))
    const at = { x, y: y + row * (strip.film + space) * scale, scale, vertical: false, width: strip.film, lead }
    addStrip(out, strip, { ...look, sprockets: true }, at, frames, firstNumber + start, p.sheet)
  }
  if (scale < 0.999) out.warnings.push(`contact sheet reduced to ${Math.round(scale * 100)} % of true size`)
  return out
}

/** One line per problem however many pictures share it: a contact sheet has dozens. */
function pictureWarnings(placed: PlacedPicture[]): string[] {
  const out: string[] = []
  const warn = (hit: PlacedPicture[], one: (p: PlacedPicture) => string, many: (n: number) => string) => {
    const numbers = new Set(hit.map((p) => p.picture))
    if (numbers.size === 1) out.push(`picture ${hit[0]!.picture + 1}: ${one(hit[0]!)}`)
    else if (numbers.size > 1) out.push(many(numbers.size))
  }
  const cut = placed.filter((p) => p.lost > 0.005).sort((a, b) => b.lost - a.lost)
  const percent = (p: PlacedPicture) => `${(p.lost * 100).toFixed(1)} %`
  warn(cut, (p) => `${percent(p)} is cut off to fill its space`, (n) => `${n} pictures are cut off to fill their space, up to ${percent(cut[0]!)}`)
  const soft = placed.filter((p) => p.ppi < 180).sort((a, b) => a.ppi - b.ppi)
  const ppi = (p: PlacedPicture) => `${Math.round(p.ppi)} pixels per inch`
  warn(soft, (p) => `only ${ppi(p)} at this size`, (n) => `${n} pictures have too few pixels for this size, down to ${ppi(soft[0]!)}`)
  return out
}

/** Numbers from input fields: a NaN would become silently empty pages, a zero cell an endless loop. */
function check(options: LayoutOptions): void {
  const need = (ok: boolean, what: string) => {
    if (!ok) throw new Error(what)
  }
  const size = (v: number) => Number.isFinite(v) && v > 0
  const length = (v: number | undefined) => v === undefined || (Number.isFinite(v) && v >= 0)
  options.pictures.forEach((p, i) => need(size(p.width) && size(p.height), `picture ${i + 1} has no size`))
  if (options.layout === 'contact') {
    need(length(options.marginMm), 'the margin must not be negative')
    return
  }
  const { border, edge } = options
  if (border?.style === 'white') need(length(border.mm), 'the border must not be negative')
  if (border?.style === 'wide-bottom') need(length(border.mm) && length(border.bottomMm), 'the border must not be negative')
  if (border?.style === 'passepartout') need(length(border.ratio), 'the border must not be negative')
  need(length(edge?.mm), 'the line around the picture must not be negative')
  if (options.layout === 'grid') {
    need(size(options.cell.widthMm) && size(options.cell.heightMm), 'the small prints need a size')
    need(length(options.gapMm), 'the gap between prints must not be negative')
  }
}

/** Without compensation the layout cannot know what the printer cuts, but the person has to. */
function uncompensatedWarning(options: LayoutOptions, orientation: 'portrait' | 'landscape'): string[] {
  if (options.overscan !== 'none' || !options.medium.borderless) return []
  const mm = Math.max(...Object.values(page(options.medium, orientation, 'compensate').trimmedMm))
  return mm > 0.05 ? [`borderless printing enlarges the page and cuts up to ${mm.toFixed(1)} mm off its edges`] : []
}

export function layoutPage(options: LayoutOptions): PageLayout {
  check(options)
  const orientations = !options.orientation || options.orientation === 'auto' ? ['portrait', 'landscape'] as const : [options.orientation]
  let best: { page: Page; drawing: Candidate } | undefined
  let failure: unknown
  for (const orientation of orientations) {
    const p = page(options.medium, orientation, options.overscan ?? 'compensate')
    try {
      const drawing = options.layout === 'grid' ? grid(options, p) : options.layout === 'contact' ? contact(options, p) : single(options, p)
      if (!best || drawing.score > best.drawing.score + 1e-9) best = { page: p, drawing }
    } catch (error) {
      failure = error // the other orientation may still work
    }
  }
  if (!best) throw failure
  const { page: p, drawing } = best
  return {
    medium: options.medium,
    orientation: p.orientation,
    widthMm: p.sheet.width,
    heightMm: p.sheet.height,
    file: p.file,
    rotated: p.rotated,
    trimmedMm: p.trimmedMm,
    background: options.background ?? WHITE,
    elements: drawing.elements,
    pictures: drawing.pictures,
    next: drawing.next,
    warnings: [...uncompensatedWarning(options, p.orientation), ...drawing.warnings, ...pictureWarnings(drawing.pictures)],
  }
}
