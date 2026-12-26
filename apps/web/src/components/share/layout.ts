/**
 * Geometry of pictures for Instagram, in pixels: the photo on 35 mm film drawn to scale, as a darkroom print, or filling the format.
 *
 * On film the photo comes with its negative: below it, or next to it if there is no room for two upright pictures one above the other.
 */
export type ShareFormat = 'story' | 'post' | 'square'
export type ShareLook = 'strip' | 'print' | 'full'
export type Content = 'final' | 'negative'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** A piece of film with one frame. `edges`: where the two lines of edge print stand, before and after the picture. */
export interface Piece {
  content: Content
  body: Rect
  image: Rect
  holes: Rect[]
  holeRadius: number
  edges: [Rect, Rect]
}

export interface SharePlan {
  width: number
  height: number
  look: ShareLook
  /** Photo and negative, only for the strip. */
  pieces: Piece[]
  image: Rect
  /** Lines of text below a print or on a full picture, from top to bottom. */
  lines: Rect[]
  /** Between these heights text can be read. */
  readable: [number, number]
}

/** What there is to write. */
export interface Words {
  title: boolean
  watermark: boolean
}

export const SHARE_SIZE: Record<ShareFormat, [number, number]> = { story: [1080, 1920], post: [1080, 1350], square: [1080, 1080] }
/** Instagram lays its own controls over these parts of a story: nothing to read may lie there. */
export const STORY_COVERED = { top: 250, bottom: 340 }

/** 35 mm film in millimetres: frame, distance from its edge to the picture, and KS perforations. */
const FILM = { long: 36, short: 24, margin: 5.5, along: 1.98, across: 2.79, edge: 2.01, pitch: 4.75, radius: 0.5 }
/** Gap between two pieces of film lying next to each other. */
const APART = 14
/** The film goes on beyond the border of the format. */
const BEYOND = 200

/** Part of the format in which text can be read. */
const readable = (format: ShareFormat, height: number): [number, number] => (format === 'story' ? [STORY_COVERED.top, height - STORY_COVERED.bottom] : [0, height])

/** Perforations along a piece, symmetrical about its picture. The film is cut between two of them. `scale`: pixels per mm. */
function perforate(from: number, to: number, centre: number, scale: number): number[] {
  const [pitch, along] = [FILM.pitch * scale, FILM.along * scale]
  const first = Math.ceil((from - centre) / pitch - 1)
  return Array.from({ length: Math.ceil((to - from) / pitch) + 2 }, (_, i) => centre + (first + i + 0.5) * pitch - along / 2).filter(at => at > from + 6 && at + along < to - 6)
}

/** How much of the negative has to be visible at least. The photo is as large as that allows. */
const SEEN: Record<ShareFormat, number> = { story: 0.6, post: 0.5, square: 0.5 }

/** Landscape: two strips lie across the format, as on a contact sheet. The print between photo and negative is in the middle, where nothing covers it. */
function rows(format: ShareFormat, aspect: number): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  const tall = FILM.long / aspect
  const scale = Math.min(width / (FILM.long + 1.4), (height - APART) / (3 * FILM.margin + (1 + SEEN[format]) * tall))
  const across = (tall + 2 * FILM.margin) * scale
  const top = Math.max(0, (height - 2 * across - APART) / 2)
  const piece = (content: Content, y: number) => strip(content, { x: -BEYOND, y, width: width + 2 * BEYOND, height: across }, width / 2, { width: FILM.long * scale, height: tall * scale }, scale)
  return planOf(format, piece('final', top), piece('negative', top + across + APART))
}

/** Upright, next to each other: half-frame film, which is made for upright pictures. Both can be seen completely. */
function pair(format: ShareFormat, aspect: number): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  const wide = FILM.short * aspect
  const scale = Math.min((width - APART) / (2 * wide + 4), height / (FILM.short + 2 * FILM.margin))
  const across = (FILM.short + 2 * FILM.margin) * scale
  const half = (width - APART) / 2
  const piece = (content: Content, x: number, centre: number) =>
    strip(content, { x, y: (height - across) / 2, width: half + BEYOND, height: across }, centre, { width: wide * scale, height: FILM.short * scale }, scale)
  return planOf(format, piece('final', -BEYOND, half / 2), piece('negative', half + APART, width - half / 2))
}

/** A piece of film running from left to right with one picture. */
function strip(content: Content, body: Rect, centre: number, size: Pick<Rect, 'width' | 'height'>, scale: number): Piece {
  const x = centre - size.width / 2
  const end = body.y + body.height
  const lines = [body.y + FILM.edge * scale, end - (FILM.edge + FILM.across) * scale]
  const holes = lines.flatMap(y => perforate(body.x, body.x + body.width, centre, scale).map(from => ({ x: from, y, width: FILM.along * scale, height: FILM.across * scale })))
  const edge = (y: number): Rect => ({ x, y, width: size.width, height: FILM.edge * scale })
  return { content, body, image: { x, y: body.y + FILM.margin * scale, ...size }, holes, holeRadius: FILM.radius * scale, edges: [edge(body.y), edge(end - FILM.edge * scale)] }
}

/** Upright story: the film runs from top to bottom, and the edge print stands between the frames, where it can be read. */
function column(format: ShareFormat, aspect: number): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  const bar = 100
  /** What is left of the bar above the photo. */
  const rest = 40
  const tall = FILM.short / aspect
  const scale = Math.min(width / (FILM.short + 2 * FILM.margin), (height - rest - 2 * bar - APART) / ((1 + SEEN[format]) * tall))
  const size = { width: FILM.short * scale, height: tall * scale }
  const across = (FILM.short + 2 * FILM.margin) * scale
  const left = (width - across) / 2
  const x = left + FILM.margin * scale
  const piece = (content: Content, y: number): Piece => {
    const body = { x: left, y, width: across, height: size.height + 2 * bar }
    const holes = [left + FILM.edge * scale, left + across - (FILM.edge + FILM.across) * scale].flatMap(line =>
      perforate(body.y, body.y + body.height, body.y + body.height / 2, scale).map(from => ({ x: line, y: from, width: FILM.across * scale, height: FILM.along * scale })))
    const edge = (from: number): Rect => ({ x, y: from, width: size.width, height: bar })
    return { content, body, image: { x, y: y + bar, ...size }, holes, holeRadius: FILM.radius * scale, edges: [edge(y), edge(y + bar + size.height)] }
  }
  return planOf(format, piece('final', rest - bar), piece('negative', rest + size.height + bar + APART))
}

function planOf(format: ShareFormat, photo: Piece, negative: Piece): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  return { width, height, look: 'strip', pieces: [photo, negative], image: photo.image, lines: [], readable: readable(format, height) }
}

const LINE = 48

/** White paper with a margin; title, film and address stand below the picture like a caption. */
function print(format: ShareFormat, aspect: number, words: Words): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  const [top, bottom] = readable(format, height)
  const margin = 64
  const above = 36
  const noteOf = (count: number) => (count ? above + LINE * count : 0)
  const widthWith = (count: number) => Math.min(width - 2 * margin, (bottom - top - (format === 'story' ? 0 : 2 * margin) - noteOf(count)) * aspect)
  let count = words.title ? (words.watermark ? 3 : 2) : words.watermark ? 2 : 0
  // Below a wide picture film and address share a line.
  if (count === 3 && widthWith(2) >= 860) count = 2
  const wide = widthWith(count)
  const image = { x: (width - wide) / 2, y: (top + bottom - wide / aspect - noteOf(count)) / 2, width: wide, height: wide / aspect }
  const lines = Array.from({ length: count }, (_, i) => ({ x: image.x, y: image.y + image.height + above + LINE * i, width: wide, height: LINE }))
  return { width, height, look: 'print', pieces: [], image, lines, readable: [top, bottom] }
}

/** The photo fills the format; what does not fit is cut off evenly. */
function full(format: ShareFormat, aspect: number, words: Words): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  const [top, bottom] = readable(format, height)
  const wide = Math.max(width, height * aspect)
  const image = { x: (width - wide) / 2, y: (height - wide / aspect) / 2, width: wide, height: wide / aspect }
  const heights = [...(words.title ? [84] : []), ...(words.watermark ? [60] : [])]
  let y = bottom - 60 - heights.reduce((sum, h) => sum + h, 0)
  const lines = heights.map(h => ({ x: 60, y: (y += h) - h, width: width - 120, height: h }))
  return { width, height, look: 'full', pieces: [], image, lines, readable: [top, bottom] }
}

/** `aspect`: width / height of the photo. */
export function planShare(format: ShareFormat, look: ShareLook, aspect: number, words: Words): SharePlan {
  if (look === 'print') return print(format, aspect, words)
  if (look === 'full') return full(format, aspect, words)
  return aspect >= 1 ? rows(format, aspect) : format === 'story' ? column(format, aspect) : pair(format, aspect)
}

/** Which part of a picture can be seen at all. */
export function visible(image: Rect, plan: Pick<SharePlan, 'width' | 'height'>): Rect {
  const x = Math.max(0, image.x), y = Math.max(0, image.y)
  return { x, y, width: Math.max(0, Math.min(plan.width, image.x + image.width) - x), height: Math.max(0, Math.min(plan.height, image.y + image.height) - y) }
}
