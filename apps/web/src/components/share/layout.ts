/**
 * Geometry of pictures for Instagram, in pixels: the photo on 35 mm film drawn to scale, as a darkroom print, or filling the format.
 *
 * On the strip the photo lies between two other pieces of film: its own negative above, the crystals it is made of below.
 */
export type ShareFormat = 'story' | 'post' | 'square'
export type ShareLook = 'strip' | 'print' | 'full'
export type Content = 'negative' | 'final' | 'crystals'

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
  pieces: Piece[]
  image: Rect
  /** Room for the watermark of the looks without film. */
  signature: Rect
}

export const SHARE_SIZE: Record<ShareFormat, [number, number]> = { story: [1080, 1920], post: [1080, 1350], square: [1080, 1080] }
/** Instagram lays its own controls over these parts of a story: nothing to read may lie there. */
export const STORY_COVERED = { top: 250, bottom: 340 }

/** 35 mm film in millimetres: frame, distance from its edge to the picture, and KS perforations. */
const FILM = { long: 36, short: 24, margin: 5.5, along: 1.98, across: 2.79, edge: 2.01, pitch: 4.75, radius: 0.5 }
/** Gap between two pieces of film lying next to each other. */
const APART = 14

/** Part of the format in which text can be read. */
const readable = (format: ShareFormat, height: number): [number, number] => (format === 'story' ? [STORY_COVERED.top, height - STORY_COVERED.bottom] : [0, height])

/** Perforations along a piece, symmetrical about its picture. `scale`: pixels per mm. */
function perforate(from: number, to: number, centre: number, scale: number): number[] {
  const pitch = FILM.pitch * scale
  const first = Math.ceil((from - centre) / pitch - 1)
  return Array.from({ length: Math.ceil((to - from) / pitch) + 2 }, (_, i) => centre + (first + i + 0.5) * pitch - (FILM.along * scale) / 2).filter(at => at < to && at + FILM.along * scale > from)
}

/** Landscape: strips lie across the format as on a contact sheet. */
function rows(format: ShareFormat, aspect: number): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  const [top, bottom] = readable(format, height)
  let scale = width / (FILM.long + 1.4)
  const tall = () => (FILM.long / aspect + 2 * FILM.margin) * scale
  scale *= Math.min(1, ((bottom - top) * 0.95) / tall())
  const across = tall()
  const image = { width: FILM.long * scale, height: (FILM.long / aspect) * scale }
  const room = height - across
  // A post shows the negative above; without room for that the strip lies in the middle.
  const y = format === 'story' || room < 200 ? (top + bottom - across) / 2 : room - 2 * APART
  const row = (content: Content, at: number): Piece => {
    const x = (width - image.width) / 2
    const box = { x, y: at + FILM.margin * scale, ...image }
    const lines = [at + FILM.edge * scale, at + across - (FILM.edge + FILM.across) * scale]
    const holes = lines.flatMap(line => perforate(0, width, width / 2, scale).map(from => ({ x: from, y: line, width: FILM.along * scale, height: FILM.across * scale })))
    const edge = (from: number): Rect => ({ x, y: from, width: image.width, height: FILM.edge * scale })
    return { content, body: { x: 0, y: at, width, height: across }, image: box, holes, holeRadius: FILM.radius * scale, edges: [edge(at), edge(at + across - FILM.edge * scale)] }
  }
  const pieces = [row('negative', y - across - APART), row('final', y), row('crystals', y + across + APART)]
  return { width, height, look: 'strip', pieces, image: pieces[1]!.image, signature: pieces[1]!.edges[1] }
}

/** Upright: the film runs from top to bottom, and the edge print stands between the frames, where it can be read. */
function column(format: ShareFormat, aspect: number): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  const [top, bottom] = readable(format, height)
  const bar = 100
  const tallest = bottom - top - 2 * bar - (format === 'story' ? 0 : 80)
  const wide = Math.min((width * FILM.short) / (FILM.short + 2 * FILM.margin), tallest * aspect)
  const scale = wide / FILM.short
  const size = { width: wide, height: wide / aspect }
  const across = (FILM.short + 2 * FILM.margin) * scale
  const left = (width - across) / 2
  const x = left + FILM.margin * scale
  const piece = (content: Content, at: number): Piece => {
    const body = { x: left, y: at, width: across, height: size.height + 2 * bar }
    const holes = [left + FILM.edge * scale, left + across - (FILM.edge + FILM.across) * scale].flatMap(line =>
      perforate(body.y, body.y + body.height, body.y + body.height / 2, scale)
        // The film is cut between two perforations.
        .filter(from => from > body.y + 8 && from + FILM.along * scale < body.y + body.height - 8)
        .map(from => ({ x: line, y: from, width: FILM.across * scale, height: FILM.along * scale })))
    const edge = (from: number): Rect => ({ x, y: from, width: wide, height: bar })
    return { content, body, image: { x, y: at + bar, ...size }, holes, holeRadius: FILM.radius * scale, edges: [edge(at), edge(at + bar + size.height)] }
  }
  const step = size.height + 2 * bar + APART
  const y = (top + bottom - step + APART) / 2
  const pieces = [piece('negative', y - step), piece('final', y), piece('crystals', y + step)]
  return { width, height, look: 'strip', pieces, image: pieces[1]!.image, signature: pieces[1]!.edges[1] }
}

/** White paper with a margin; the signature stands below the picture like a pencil note. */
function print(format: ShareFormat, aspect: number, signed: boolean): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  const [top, bottom] = readable(format, height)
  const margin = 64
  const widthWith = (note: number) => Math.min(width - 2 * margin, (bottom - top - (format === 'story' ? 0 : 2 * margin) - note) * aspect)
  // Below a narrow picture the signature takes three lines instead of two.
  const lines = widthWith(132) < 720 ? 3 : 2
  const note = signed ? 36 + 48 * lines : 0
  const wide = widthWith(note)
  const image = { x: (width - wide) / 2, y: (top + bottom - wide / aspect - note) / 2, width: wide, height: wide / aspect }
  return { width, height, look: 'print', pieces: [], image, signature: { x: image.x, y: image.y + image.height + 36, width: wide, height: 48 * lines } }
}

/** The photo fills the format; what does not fit is cut off evenly. */
function full(format: ShareFormat, aspect: number): SharePlan {
  const [width, height] = SHARE_SIZE[format]
  const wide = Math.max(width, height * aspect)
  const image = { x: (width - wide) / 2, y: (height - wide / aspect) / 2, width: wide, height: wide / aspect }
  return { width, height, look: 'full', pieces: [], image, signature: { x: 60, y: readable(format, height)[1] - 156, width: width - 120, height: 96 } }
}

/** `aspect`: width / height of the photo. */
export function planShare(format: ShareFormat, look: ShareLook, aspect: number, watermark: boolean): SharePlan {
  if (look === 'print') return print(format, aspect, watermark)
  if (look === 'full') return full(format, aspect)
  return aspect >= 1 ? rows(format, aspect) : column(format, aspect)
}

/** Which part of a piece can be seen at all. */
export function visible(image: Rect, plan: Pick<SharePlan, 'width' | 'height'>): Rect {
  const x = Math.max(0, image.x), y = Math.max(0, image.y)
  return { x, y, width: Math.max(0, Math.min(plan.width, image.x + image.width) - x), height: Math.max(0, Math.min(plan.height, image.y + image.height) - y) }
}

/**
 * A good place for the microscope, 0..1 in the picture: neither black nor white, colourful, not too close to the edge.
 * `rgba`: a small copy of the picture.
 */
export function crystalSpot(rgba: ArrayLike<number>, width: number, height: number): { x: number; y: number } {
  let best = -Infinity
  let spot = { x: 0.5, y: 0.5 }
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const i = (y * width + x) * 4
      const [r, g, b] = [rgba[i]! / 255, rgba[i + 1]! / 255, rgba[i + 2]! / 255]
      const light = 0.2 * r + 0.7 * g + 0.1 * b
      const score = 1 - 2 * Math.abs(light - 0.5) + 0.8 * (Math.max(r, g, b) - Math.min(r, g, b))
      if (score > best) { best = score; spot = { x: (x + 0.5) / width, y: (y + 0.5) / height } }
    }
  }
  return spot
}
