/**
 * Geometry of pictures for Instagram, in pixels: the photo and its negative as 35 mm film on a light table, drawn to scale; as a darkroom
 * print; or filling the format.
 */
export type ShareFormat = 'story' | 'post' | 'square'
export type ShareLook = 'strip' | 'print' | 'full'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** The outer edge of a film, where its maker prints. `turned`: the film runs upright, and the print with it. */
export interface Edge extends Rect {
  turned?: boolean
}

/** A piece of film with one frame. */
export interface Piece {
  content: 'final' | 'negative'
  body: Rect
  image: Rect
  holes: Rect[]
  edges: [Edge, Edge]
  /** Pixels per millimetre. */
  scale: number
}

/** Room for one line of text of this size. */
export interface Place extends Rect {
  size: number
  align?: 'right'
}

export interface SharePlan {
  width: number
  height: number
  look: ShareLook
  /** Photo and negative, only for the film strip. */
  pieces: Piece[]
  image: Rect
  title?: Place
  /** Name of the film below a print. On the strip it stands on the edge of the film. */
  film?: Place
  address?: Place
}

/** What there is to write. */
export interface Words {
  title: string
  watermark: boolean
}

export const SHARE_SIZE: Record<ShareFormat, [number, number]> = { story: [1080, 1920], post: [1080, 1350], square: [1080, 1080] }
/** Instagram lays its own controls over these parts of a story: nothing that has to be read may lie there. */
export const STORY_COVERED = { top: 250, bottom: 340 }

/** 35 mm film in millimetres: frame, distance from its edge to the picture, and KS perforations. */
export const FILM = { long: 36, short: 24, margin: 5.5, along: 1.98, across: 2.79, edge: 2.01, pitch: 4.75, radius: 0.5 }
/** How much of the negative has to be visible at least. The photo is as large as that allows. */
const SEEN: Record<ShareFormat, number> = { story: 0.6, post: 0.5, square: 0.5 }
/** The film goes on beyond the border of the format. */
const BEYOND = 200
/** Light table to be seen above the first film. */
const TOP = 28

/** Perforations along a piece, symmetrical about its picture. The film is cut between two of them. */
function perforate(from: number, to: number, centre: number, scale: number): number[] {
  const [pitch, along] = [FILM.pitch * scale, FILM.along * scale]
  const first = Math.ceil((from - centre) / pitch - 1)
  return Array.from({ length: Math.ceil((to - from) / pitch) + 2 }, (_, i) => centre + (first + i + 0.5) * pitch - along / 2).filter(at => at > from + 6 && at + along < to - 6)
}

/** Film running from left to right with one picture. */
function across(content: Piece['content'], body: Rect, centre: number, size: Pick<Rect, 'width' | 'height'>, scale: number): Piece {
  const end = body.y + body.height
  const holes = [body.y + FILM.edge * scale, end - (FILM.edge + FILM.across) * scale].flatMap(y =>
    perforate(body.x, body.x + body.width, centre, scale).map(x => ({ x, y, width: FILM.along * scale, height: FILM.across * scale })))
  const image = { x: centre - size.width / 2, y: body.y + FILM.margin * scale, ...size }
  const edge = (y: number): Edge => ({ x: image.x, y, width: size.width, height: FILM.edge * scale })
  return { content, body, image, holes, edges: [edge(body.y), edge(end - FILM.edge * scale)], scale }
}

/** Film running from top to bottom. */
function down(content: Piece['content'], body: Rect, top: number, size: Pick<Rect, 'width' | 'height'>, scale: number): Piece {
  const right = body.x + body.width
  const image = { x: body.x + FILM.margin * scale, y: top, ...size }
  const holes = [body.x + FILM.edge * scale, right - (FILM.edge + FILM.across) * scale].flatMap(x =>
    perforate(body.y, body.y + body.height, top + size.height / 2, scale).map(y => ({ x, y, width: FILM.across * scale, height: FILM.along * scale })))
  const edge = (x: number): Edge => ({ x, y: image.y, width: FILM.edge * scale, height: size.height, turned: true })
  return { content, body, image, holes, edges: [edge(body.x), edge(right - FILM.edge * scale)], scale }
}

/** Title and address on the light table. */
function caption({ title, watermark }: Words): { height: number; places(x: number, y: number, width: number): Pick<SharePlan, 'title' | 'address'> } {
  const [big, small, pad] = [50, 31, 34]
  if (!title && !watermark) return { height: 30, places: () => ({}) }
  const line = (x: number, y: number, width: number, size: number): Place => ({ x, y, width, height: size, size })
  if (!title) return { height: 2 * pad + small, places: (x, y, width) => ({ address: line(x, y + pad, width, small) }) }
  if (!watermark) return { height: 2 * pad + big, places: (x, y, width) => ({ title: line(x, y + pad, width, big) }) }
  return { height: 2 * pad + big + 20 + small, places: (x, y, width) => ({ title: line(x, y + pad, width, big), address: line(x, y + pad + big + 20, width, small) }) }
}

/** Landscape: photo above, negative below, as strips on a contact sheet. The caption between them is in the middle, where nothing covers it. */
function rows(format: ShareFormat, aspect: number, words: Words): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  const tall = FILM.long / aspect
  const text = caption(words)
  const scale = Math.min(width / (FILM.long + 1.4), (height - TOP - text.height) / (3 * FILM.margin + (1 + SEEN[format]) * tall))
  const high = (tall + 2 * FILM.margin) * scale
  const top = Math.max(TOP, (height - 2 * high - text.height) / 2)
  const piece = (content: Piece['content'], y: number) => across(content, { x: -BEYOND, y, width: width + 2 * BEYOND, height: high }, width / 2, { width: FILM.long * scale, height: tall * scale }, scale)
  const [photo, negative] = [piece('final', top), piece('negative', top + high + text.height)]
  const x = Math.max(40, photo.image.x)
  return { width, height, look: 'strip', pieces: [photo, negative], image: photo.image, ...text.places(x, top + high, width - 2 * x) }
}

/** Upright story: the film runs from top to bottom. */
function column(format: ShareFormat, aspect: number, words: Words): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  const tall = FILM.short / aspect
  const text = caption(words)
  /** Film left beyond the frame where it was cut. */
  const [rest, end] = [36, 44]
  const scale = Math.min(width / (FILM.short + 2 * FILM.margin), (height - rest - 2 * end - text.height) / ((1 + SEEN[format]) * tall))
  const size = { width: FILM.short * scale, height: tall * scale }
  const wide = (FILM.short + 2 * FILM.margin) * scale
  const left = (width - wide) / 2
  const cut = rest + size.height + end
  const photo = down('final', { x: left, y: -BEYOND, width: wide, height: cut + BEYOND }, rest, size, scale)
  const negative = down('negative', { x: left, y: cut + text.height, width: wide, height }, cut + text.height + end, size, scale)
  return { width, height, look: 'strip', pieces: [photo, negative], image: photo.image, ...text.places(photo.image.x, cut, size.width) }
}

/** Upright, next to each other: half-frame film, which is made for upright pictures. Both can be seen completely. */
function pair(format: ShareFormat, aspect: number, words: Words): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  const [margin, gap] = [40, 26]
  const text = caption(words)
  const wide = FILM.short * aspect
  const half = (width - 2 * margin - gap) / 2
  const scale = Math.min(half / (wide + 2.4), (height - margin - text.height) / (FILM.short + 2 * FILM.margin))
  const [w, h] = [(wide + 2.4) * scale, (FILM.short + 2 * FILM.margin) * scale]
  const left = (width - 2 * w - gap) / 2
  const top = (height - h - text.height + (text.height > 40 ? 0 : 10)) / 2
  const piece = (content: Piece['content'], x: number) => across(content, { x, y: top, width: w, height: h }, x + w / 2, { width: wide * scale, height: FILM.short * scale }, scale)
  const [photo, negative] = [piece('final', left), piece('negative', left + w + gap)]
  return { width, height, look: 'strip', pieces: [photo, negative], image: photo.image, ...text.places(left, top + h, 2 * w + gap) }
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
  const plan: SharePlan = { width, height, look: 'print', pieces: [], image }
  if (!lines) return plan
  const first = image.y + image.height + 44
  // Below a narrow picture the caption may be wider: the paper goes on.
  const room = width - margin - image.x
  const row = (i: number): Place => ({ x: image.x, y: first + big + 18 + (i - 1) * (small + 18), width: room, height: small, size: small })
  plan.title = { x: image.x, y: first, width: room, height: big, size: big }
  if (title) plan.film = lines === 2 && watermark ? { ...row(1), width: wide * 0.42 } : row(1)
  if (watermark) plan.address = title && lines === 2 ? { ...row(1), x: image.x + wide * 0.46, width: wide * 0.54, align: 'right' } : row(lines - 1)
  return plan
}

/** The photo fills the format; what does not fit is cut off evenly. */
function full(format: ShareFormat, aspect: number, { title, watermark }: Words): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  const wide = Math.max(width, height * aspect)
  const plan: SharePlan = { width, height, look: 'full', pieces: [], image: { x: (width - wide) / 2, y: (height - wide / aspect) / 2, width: wide, height: wide / aspect } }
  let y = (format === 'story' ? height - STORY_COVERED.bottom : height) - 56
  if (watermark) plan.address = { x: 60, y: (y -= 32), width: width - 120, height: 32, size: 32 }
  if (title) plan.title = { x: 60, y: (y -= watermark ? 54 + 22 : 54), width: width - 120, height: 54, size: 54 }
  return plan
}

/** `aspect`: width / height of the photo. */
export function planShare(format: ShareFormat, look: ShareLook, aspect: number, words: Words): SharePlan {
  if (look === 'print') return print(format, aspect, words)
  if (look === 'full') return full(format, aspect, words)
  return aspect >= 1 ? rows(format, aspect, words) : format === 'story' ? column(format, aspect, words) : pair(format, aspect, words)
}

/** Which part of a picture can be seen at all. */
export function visible(image: Rect, plan: Pick<SharePlan, 'width' | 'height'>): Rect {
  const x = Math.max(0, image.x), y = Math.max(0, image.y)
  return { x, y, width: Math.max(0, Math.min(plan.width, image.x + image.width) - x), height: Math.max(0, Math.min(plan.height, image.y + image.height) - y) }
}
