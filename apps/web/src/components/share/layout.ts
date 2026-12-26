/**
 * Geometry of pictures for Instagram, in pixels. `film`: the photo fills the format, and the edges of a film lie over it. `frame`: the whole
 * photo as one frame of 35 mm film on a light table, drawn to scale. `print`: a darkroom print. `full`: the photo alone.
 */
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

/** What the maker of a film prints along its edge. */
export interface Mark {
  what: 'name' | 'number' | 'half'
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

/** 35 mm film in millimetres: frame, distance from its edge to the picture, and KS perforations. */
export const FILM = { long: 36, short: 24, margin: 5.5, along: 1.98, across: 2.79, edge: 2.01, pitch: 4.75, radius: 0.5 }
/** The film goes on beyond the border of the format. */
const BEYOND = 200

/** Perforations along a film, symmetrical about its picture. */
function perforate(length: number, scale: number): number[] {
  const pitch = FILM.pitch * scale
  const count = Math.ceil(length / pitch / 2) + 1
  return Array.from({ length: 2 * count }, (_, i) => length / 2 + (i - count + 0.5) * pitch - (FILM.along * scale) / 2)
}

/** Part of the format in which text can be read. */
const readable = (format: ShareFormat): [number, number] => {
  const height = SHARE_SIZE[format][1]
  return format === 'story' ? [STORY_COVERED.top, height - STORY_COVERED.bottom] : [40, height - 40]
}

/** The edges of a film lying over a photo: room for text, and perforations a good third smaller than to scale, so that more of the photo is left. */
const OVER = { text: 54, scale: 18, inner: 13 }

/** The photo fills the format, and the film lies over it. Title and address stand on its edges, where there is always room for them. */
function film(format: ShareFormat, aspect: number, words: Words, shift: Shift): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  // A film runs along the longer side of the format; in a square along that of the photo.
  const upright = height > width || aspect < 1
  const { text, scale, inner } = OVER
  const band = text + FILM.across * scale + inner
  const [long, short] = upright ? [height, width] : [width, height]
  const holes = [text, short - text - FILM.across * scale].flatMap(at => perforate(long, scale).map(along => (upright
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
  marks.push({ what: 'name', place: words.title ? { ...part(false, 0.7, 1, small), align: 'right' } : part(false, 0, 0.6, small) })
  if (!words.title) marks.push({ what: 'number', place: { ...part(false, 0.7, 1, small), align: 'right' } })
  marks.push({ what: words.title ? 'number' : 'half', place: { ...part(true, 0.8, 1, small), align: 'right' } })
  if (words.title) plan.title = part(false, 0, 0.67, 36)
  if (words.watermark) plan.address = part(true, 0, 0.77, 31)
  return plan
}

/**
 * One frame of film, as large as the format allows without cutting off anything of the photo. Upright and square photos stand on half-frame film,
 * which is made for them: there the film fills a story from top to bottom, with its perforations where Instagram has its controls.
 */
function frame(format: ShareFormat, aspect: number, words: Words): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  const upright = aspect <= 1
  const [wide, tall] = upright ? [FILM.short * aspect, FILM.short] : [FILM.long, FILM.long / aspect]
  // Beside an upright photo there is room for title and address.
  const scale = Math.min(width / (wide + (upright ? 2.5 : 1.4)), height / (tall + 2 * FILM.margin))
  const high = (tall + 2 * FILM.margin) * scale
  const top = (height - high) / 2
  const image = { x: (width - wide * scale) / 2, y: top + FILM.margin * scale, width: wide * scale, height: tall * scale }
  const holes = [top + FILM.edge * scale, top + high - (FILM.edge + FILM.across) * scale].flatMap(y =>
    perforate(width, scale).map(x => ({ x, y, width: FILM.along * scale, height: FILM.across * scale })))
  const edge = FILM.edge * scale
  const row = (y: number, size: number): Place => ({ x: Math.max(24, image.x + 6), y, width: Math.min(width - 48, image.width - 12), height: edge, size })
  const above = row(top, 0.92 * scale)
  const marks: Mark[] = upright
    ? [{ what: 'number', place: above }, { what: 'name', place: { ...above, align: 'right' } }]
    : [{ what: 'number', place: above }, { what: 'name', place: { ...above, align: 'center' } }, { what: 'half', place: { ...above, align: 'right' } }]
  const plan: SharePlan = { width, height, look: 'frame', image, film: { body: { x: -BEYOND, y: top, width: width + 2 * BEYOND, height: high }, holes, scale, band: 0, upright: false, marks } }
  if (upright) {
    const side = image.x
    const size = Math.min(44, side * 0.62)
    const [from, to] = readable(format)
    const y = Math.max(from, image.y)
    const column = (x: number): Place => ({ x, y, width: side, height: Math.min(to, image.y + image.height) - y, size, turned: true })
    if (words.title) plan.title = column(0)
    if (words.watermark) plan.address = { ...column(width - side), size: size * 0.86 }
    return plan
  }
  const size = Math.min(42, edge * 0.72)
  const below = row(top + high - edge, size)
  if (words.title) plan.title = { ...below, width: below.width * (words.watermark ? 0.46 : 1) }
  if (words.watermark) plan.address = words.title ? { ...below, x: below.x + below.width * 0.5, width: below.width * 0.5, size: size * 0.86, align: 'right' } : below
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

/** `aspect`: width / height of the photo. */
export function planShare(format: ShareFormat, look: ShareLook, aspect: number, words: Words, shift: Shift = 0): SharePlan {
  return { film, frame, print, full }[look](format, aspect, words, shift)
}

/** Whether a photo loses something in this format and look. */
export function cropped(format: ShareFormat, look: ShareLook, aspect: number): boolean {
  if (look !== 'film' && look !== 'full') return false
  const [width, height] = SHARE_SIZE[format]
  return Math.abs(Math.log((aspect * height) / width)) > 0.01
}
