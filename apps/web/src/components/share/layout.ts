/**
 * Geometry of pictures for Instagram, in pixels. `film`: the photo fills the format, and the edges of a film lie over it. `frame`: the whole
 * photo as one frame of 35 mm film on a light table, drawn to scale. `print`: a darkroom print. `full`: the photo alone.
 */
import { DX_MODULE_MM, DX_MODULES } from '../shell/filmStrip.ts'
export type ShareFormat = 'story' | 'post' | 'square'
export type ShareLook = 'film' | 'frame' | 'print' | 'full'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** Room for one line of text of this size. `turned`: it runs from bottom to top. */
export interface Place extends Rect {
  size: number
  align?: 'right' | 'center'
  turned?: boolean
}

/** What the maker of a film prints along its edge: its name, frame numbers and, below each number, the DX barcode. */
export interface Mark {
  what: 'name' | 'number' | 'dx'
  /** Half frames after the start of this frame: 0 is "12", 1 is "▸12A", −1 is "▸11A". */
  step: number
  /** For 'dx' the size is the height of one track of the barcode. */
  place: Place
}

/** The film in the picture. */
export interface Film {
  body: Rect
  holes: Rect[]
  marks: Mark[]
  /** Pixels per millimetre. */
  scale: number
  /** Width of the edges that lie over the photo. */
  band: number
  /** Runs from top to bottom. */
  upright: boolean
}

export interface SharePlan {
  width: number
  height: number
  look: ShareLook
  film?: Film
  image: Rect
  title?: Place
  /** Name of the film below a print. */
  filmName?: Place
  address?: Place
}

/** What there is to write. */
export interface Words {
  title: string
  watermark: boolean
}

/** Which part of a photo is left where it fills the format: −1 its left or upper end, 0 the middle, 1 the other end. */
export type Shift = number

export const SHARE_SIZE: Record<ShareFormat, [number, number]> = { story: [1080, 1920], post: [1080, 1350], square: [1080, 1080] }
/** Instagram lays its own controls over these parts of a story: nothing that has to be read may lie there. */
export const STORY_COVERED = { top: 250, bottom: 340 }

/** 35 mm film in millimetres: frame, distance from its edge to the picture (`plainMargin`: on film without perforations), and KS perforations. */
export const FILM = { long: 36, short: 24, margin: 5.5, plainMargin: 2.6, along: 1.98, across: 2.79, edge: 2.01, pitch: 4.75, radius: 0.5 }
/** Along the number edge, in mm: half a frame from number to number, of it the DX barcode, and before that the room for the number. */
export const EDGE = { label: 19 - DX_MODULES * DX_MODULE_MM, code: DX_MODULES * DX_MODULE_MM, half: 19, track: 0.85, number: 1.9, halfNumber: 1.6 }
/** Room for the number of a frame and the barcode after it, if there is one. */
const numberRoom = (perforated: boolean) => EDGE.label + (perforated ? EDGE.code : 0)
/** The film goes on beyond the border of the format. */
const BEYOND = 200

/** Perforations along a film, symmetrical about its picture. */
function perforate(length: number, scale: number): number[] {
  const pitch = FILM.pitch * scale
  const count = Math.ceil(length / pitch / 2) + 1
  return Array.from({ length: 2 * count }, (_, i) => length / 2 + (i - count + 0.5) * pitch - (FILM.along * scale) / 2)
}

const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/**
 * Frame numbers and barcodes along an edge of `long` pixels, as the factory exposed them: every half frame, whatever else lies there.
 * `first`: where the number of this frame begins. `at` turns a stretch of the edge into a place. What `taken` covers is left out,
 * and so is a number that the border of the format would cut; a barcode may run beyond it. Only perforated film has barcodes.
 */
function numbering(long: number, scale: number, first: number, taken: Rect[], barcodes: boolean, at: (start: number, length: number, size: number) => Place): Mark[] {
  const [label, code, pitch] = [EDGE.label * scale, EDGE.code * scale, EDGE.half * scale]
  const free = (place: Place) => !taken.some(other => overlaps(place, other))
  const marks: Mark[] = []
  for (let step = -Math.ceil((first + label + code) / pitch); first + step * pitch < long; step++) {
    const start = first + step * pitch
    // The number stands in the middle of its room; half numbers are printed smaller.
    const number: Place = { ...at(start, label, (step % 2 ? EDGE.halfNumber : EDGE.number) * scale), align: 'center' }, dx = at(start + label, code, EDGE.track * scale)
    if (start >= 0 && start + label <= long && free(number)) marks.push({ what: 'number', step, place: number })
    if (barcodes && start + label + code > 0 && start + label < long && free(dx)) marks.push({ what: 'dx', step, place: dx })
  }
  return marks
}

/** Part of the format in which text can be read. */
const readable = (format: ShareFormat): [number, number] => {
  const height = SHARE_SIZE[format][1]
  return format === 'story' ? [STORY_COVERED.top, height - STORY_COVERED.bottom] : [40, height - 40]
}

/** The edges of a film lying over a photo: room for text, and perforations a good third smaller than to scale, so that more of the photo is left. */
const OVER = { text: 54, scale: 18, inner: 13 }

/** The photo fills the format, and the film lies over it. Title and address stand on its edges, where there is always room for them. */
function film(format: ShareFormat, aspect: number, words: Words, shift: Shift, perforated: boolean): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  // A film runs along the longer side of the format; in a square along that of the photo.
  const upright = height > width || aspect < 1
  const { text, scale, inner } = OVER
  const band = text + (perforated ? FILM.across * scale : 0) + inner
  const [long, short] = upright ? [height, width] : [width, height]
  const holes = (perforated ? [text, short - text - FILM.across * scale] : []).flatMap(at => perforate(long, scale).map(along => (upright
    ? { x: at, y: along, width: FILM.across * scale, height: FILM.along * scale }
    : { x: along, y: at, width: FILM.along * scale, height: FILM.across * scale })))
  const [from, to] = upright ? readable(format) : [40, width - 40]
  /** A part of an edge, 0 = where the text begins (at the bottom if the film is upright). */
  const part = (second: boolean, start: number, end: number, size: number): Place => {
    const [at, length] = [second ? short - text : 0, (end - start) * (to - from)]
    return upright ? { x: at, y: to - end * (to - from), width: text, height: length, size, turned: true } : { x: from + start * (to - from), y: at, width: length, height: text, size }
  }
  const small = 23
  const plan: SharePlan = { ...full(format, aspect, { title: '', watermark: false }, shift), look: 'film', film: { body: { x: 0, y: 0, width, height }, holes, scale, band, upright, marks: [] } }
  const { marks } = plan.film!
  marks.push({ what: 'name', step: 0, place: words.title ? { ...part(false, 0.7, 1, small), align: 'right' } : part(false, 0, 0.6, small) })
  if (words.title) plan.title = part(false, 0, 0.67, 36)
  // The other edge is the one with the numbers. This frame's number ends where reading ends; the address takes what lies before it.
  const edge = (start: number, length: number, size: number): Place =>
    upright ? { x: short - text, y: long - start - length, width: text, height: length, size, turned: true } : { x: start, y: short - text, width: length, height: text, size }
  const first = (upright ? long - from : to) - numberRoom(perforated) * scale
  const begin = upright ? long - to : from
  if (words.watermark) plan.address = edge(begin, first - 24 - begin, 31)
  marks.push(...numbering(long, scale, first, plan.address ? [plan.address] : [], perforated, edge))
  return plan
}

/**
 * One frame of film, as large as the format allows without cutting off anything of the photo. Upright and square photos stand on half-frame film,
 * which is made for them: there the film fills a story from top to bottom, with its perforations where Instagram has its controls.
 */
function frame(format: ShareFormat, aspect: number, words: Words, _shift: Shift, perforated: boolean): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  const upright = aspect <= 1
  const [wide, tall] = upright ? [FILM.short * aspect, FILM.short] : [FILM.long, FILM.long / aspect]
  // Beside an upright photo there is room for title and address.
  const margin = perforated ? FILM.margin : FILM.plainMargin
  const scale = Math.min(width / (wide + (upright ? 2.5 : 1.4)), height / (tall + 2 * margin))
  const high = (tall + 2 * margin) * scale
  const top = (height - high) / 2
  const image = { x: (width - wide * scale) / 2, y: top + margin * scale, width: wide * scale, height: tall * scale }
  const holes = (perforated ? [top + FILM.edge * scale, top + high - (FILM.edge + FILM.across) * scale] : []).flatMap(y =>
    perforate(width, scale).map(x => ({ x, y, width: FILM.along * scale, height: FILM.across * scale })))
  const edge = FILM.edge * scale
  // The film goes on beside the frame: its top edge carries name and title, its bottom edge the numbers and the address.
  const row = (y: number, size: number): Place => ({ x: Math.max(24, image.x + 6), y, width: Math.min(width - 48, image.width - 12), height: edge, size })
  const above = row(top, 0.92 * scale)
  const below = row(top + high - edge, 0.92 * scale)
  const marks: Mark[] = []
  const plan: SharePlan = { width, height, look: 'frame', image, film: { body: { x: -BEYOND, y: top, width: width + 2 * BEYOND, height: high }, holes, scale, band: 0, upright: false, marks } }
  const unit = numberRoom(perforated) * scale
  const size = Math.min(42, edge * 0.72)
  if (upright) {
    const side = image.x
    const [from, to] = readable(format)
    const y = Math.max(from, image.y)
    const column = (x: number): Place => ({ x, y, width: side, height: Math.min(to, image.y + image.height) - y, size: Math.min(44, side * 0.62), turned: true })
    if (words.title) plan.title = column(0)
    if (words.watermark) plan.address = { ...column(width - side), size: Math.min(44, side * 0.62) * 0.86 }
    marks.push({ what: 'name', step: 0, place: { ...above, align: 'right' } })
  } else {
    if (words.title) plan.title = { ...above, width: above.width * 0.6, size }
    marks.push({ what: 'name', step: 0, place: words.title ? { ...above, x: above.x + above.width * 0.62, width: above.width * 0.38, align: 'right' } : above })
    // The address follows this frame's number and barcode.
    if (words.watermark) plan.address = { ...below, x: below.x + unit + 24, width: Math.max(below.width, width - 48) - unit - 24, size: size * 0.86, align: 'right' }
  }
  const first = Math.min(below.x, width - unit - 4)
  marks.push(...numbering(width, scale, first, plan.address && !upright ? [plan.address] : [], perforated, (start, length, size) => ({ ...below, x: start, width: length, size })))
  return plan
}

/** White paper with a margin; title, film and address stand below the picture like a caption. */
function print(format: ShareFormat, aspect: number, { title, watermark }: Words): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  const [top, bottom] = format === 'story' ? [STORY_COVERED.top, height - STORY_COVERED.bottom] : [64, height - 64]
  const margin = 72
  const [big, small] = [42, 28]
  const noteOf = (lines: number) => (lines ? 44 + big + (lines - 1) * (small + 18) : 0)
  const widthWith = (lines: number) => Math.min(width - 2 * margin, (bottom - top - noteOf(lines)) * aspect)
  let lines = title ? (watermark ? 3 : 2) : watermark ? 2 : 0
  // Below a wide picture film and address share a line.
  if (lines === 3 && widthWith(2) >= 820) lines = 2
  const wide = widthWith(lines)
  const image = { x: (width - wide) / 2, y: (top + bottom - wide / aspect - noteOf(lines)) / 2, width: wide, height: wide / aspect }
  const plan: SharePlan = { width, height, look: 'print', image }
  if (!lines) return plan
  const first = image.y + image.height + 44
  // Below a narrow picture the caption may be wider: the paper goes on.
  const room = width - margin - image.x
  const row = (i: number): Place => ({ x: image.x, y: first + big + 18 + (i - 1) * (small + 18), width: room, height: small, size: small })
  plan.title = { x: image.x, y: first, width: room, height: big, size: big }
  if (title) plan.filmName = lines === 2 && watermark ? { ...row(1), width: wide * 0.42 } : row(1)
  if (watermark) plan.address = title && lines === 2 ? { ...row(1), x: image.x + wide * 0.46, width: wide * 0.54, align: 'right' } : row(lines - 1)
  return plan
}

/** The photo fills the format; what does not fit is cut off. */
function full(format: ShareFormat, aspect: number, { title, watermark }: Words, shift: Shift): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  const wide = Math.max(width, height * aspect)
  const tall = wide / aspect
  const part = (1 + Math.min(1, Math.max(-1, shift))) / 2
  const plan: SharePlan = { width, height, look: 'full', image: { x: (width - wide) * part, y: (height - tall) * part, width: wide, height: tall } }
  let y = (format === 'story' ? height - STORY_COVERED.bottom : height) - 56
  if (watermark) plan.address = { x: 60, y: (y -= 32), width: width - 120, height: 32, size: 32 }
  if (title) plan.title = { x: 60, y: (y -= watermark ? 54 + 22 : 54), width: width - 120, height: 54, size: 54 }
  return plan
}

/**
 * The shift after the photo has been dragged by `dx`, `dy` pixels of the finished picture: it moves with the finger, to whole
 * percents like the slider, and only along the side on which something is cut off.
 */
export function dragged(format: ShareFormat, aspect: number, shift: Shift, dx: number, dy: number): Shift {
  const [width, height] = SHARE_SIZE[format]
  const { image } = full(format, aspect, { title: '', watermark: false }, 0)
  const [over, by] = image.width - width > image.height - height ? [image.width - width, dx] : [image.height - height, dy]
  // Less than a pixel over: nothing to choose.
  if (over < 1) return shift
  return Math.round(100 * Math.min(1, Math.max(-1, shift - (2 * by) / over))) / 100
}

/** `aspect`: width / height of the photo. `perforated`: film with holes along its edges, which roll film and sheets do not have. */
export function planShare(format: ShareFormat, look: ShareLook, aspect: number, words: Words, shift: Shift = 0, perforated = true): SharePlan {
  return { film, frame, print, full }[look](format, aspect, words, shift, perforated)
}

/** Whether a photo loses something in this format and look. */
export function cropped(format: ShareFormat, look: ShareLook, aspect: number): boolean {
  if (look !== 'film' && look !== 'full') return false
  const [width, height] = SHARE_SIZE[format]
  return Math.abs(Math.log((aspect * height) / width)) > 0.01
}
