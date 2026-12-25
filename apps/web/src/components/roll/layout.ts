/**
 * Where everything lies on the light table. Pure geometry, so that only the rows on screen need to exist (500 photos and more).
 * Film measurements in mm, screen in CSS px.
 */
import { FORMAT_MM, type FilmFormat, type Recipe } from '@bromsilber/engine/types/recipe'

export interface Shape {
  width?: number
  height?: number
  developed: boolean
  recipe: Pick<Recipe, 'frame'>
}

/** Window the camera exposes on the film, as it lies on the strip (width along the film). */
export function frameWindow(format: FilmFormat): [number, number] {
  const [long, short] = FORMAT_MM[format]
  return format === 'half-frame' ? [short, long] : [long, short]
}

/** Aspect (width / height) of the thumbnail: the upright picture, or the film frame once it has been developed. */
export function aspectOf({ width, height, developed, recipe }: Shape): number {
  const { format, crop, turns = 0 } = recipe.frame
  const sideways = turns % 2 === 1
  let w = width ?? 3
  let h = height ?? 2
  if (sideways) [w, h] = [h, w]
  if (developed) {
    const [long, short] = FORMAT_MM[format]
    const ratio = long / short
    const landscape = w >= h
    return (landscape ? ratio : 1 / ratio) * (crop ? (landscape ? crop.width / crop.height : crop.height / crop.width) : 1)
  }
  return clamp(w / h, 0.4, 2.5)
}

export const PERFORATED: ReadonlySet<FilmFormat> = new Set(['35mm', 'half-frame', 'super-35'])

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export interface Placed {
  id: string
  /** Left edge and size of the clickable frame, relative to its row. */
  x: number
  width: number
  height: number
}

/** One cut strip of film. */
export interface Strip {
  /** Left edge in its row. */
  x: number
  width: number
  height: number
  format: FilmFormat
  filmId: string
  /** Height of the band above and below the frames (perforations and edge print). */
  margin: number
  /** Distance between two frames. */
  gap: number
  /** Frames, relative to the strip. */
  frames: Placed[]
}

/** A line of the table: one strip, or several short ones lying side by side. */
export interface StripRow {
  kind: 'strips'
  y: number
  height: number
  strips: Strip[]
  /** All frames of the line, relative to the row. */
  items: Placed[]
}

export interface PrintRow {
  kind: 'prints'
  y: number
  height: number
  /** Height of the pictures; the caption lies below. */
  picture: number
  items: Placed[]
}

export type Row = StripRow | PrintRow

export interface StripItem {
  id: string
  filmId: string
  format: FilmFormat
}

export interface StripOptions {
  /** Available width. */
  width: number
  /** Finger or mouse: decides how small a frame may get. */
  coarse: boolean
  /** Space between two strips. */
  space: number
}

export const MIN_MARGIN = 27
const MAX_FRAME_WIDTH = 236

/** How many frames a strip holds: negative sleeves take six 35 mm frames, fewer on a narrow screen. */
export function framesPerStrip(format: FilmFormat, width: number, coarse: boolean): number {
  const [w, h] = frameWindow(format)
  const smallest = (coarse ? 76 : 100) * (w / h)
  const most = PERFORATED.has(format) ? (format === 'half-frame' ? 12 : 6) : w / h < 1.2 ? 6 : 4
  return clamp(Math.floor(width / smallest), w > h ? 2 : 3, most)
}

/**
 * Consecutive photos on the same film lie on the same strips, as frames of one roll do. Strips too short to fill a line (a roll that
 * changes its film every few frames) are laid next to each other.
 */
export function stripLayout(items: StripItem[], { width, coarse, space }: StripOptions): StripRow[] {
  const rows: StripRow[] = []
  let used = 0
  for (let i = 0; i < items.length; ) {
    const { filmId, format } = items[i]
    const [w, h] = frameWindow(format)
    const gapMm = PERFORATED.has(format) ? 38 - 36 : w * 0.06
    const per = framesPerStrip(format, width, coarse)
    const scale = Math.min(width / (per * (w + gapMm) + gapMm), MAX_FRAME_WIDTH / Math.max(w, h))
    const chunk: StripItem[] = []
    while (chunk.length < per && items[i]?.filmId === filmId && items[i].format === format) chunk.push(items[i++])
    const band = PERFORATED.has(format) ? (35 - 24) / 2 : 2.75
    const margin = Math.round(Math.max(MIN_MARGIN, band * scale))
    const gap = gapMm * scale
    const frameW = w * scale
    const frameH = Math.round(h * scale)
    const strip: Strip = {
      x: 0, format, filmId, margin, gap,
      height: frameH + 2 * margin,
      width: chunk.length * (frameW + gap) + gap,
      frames: chunk.map(({ id }, n) => ({ id, x: gap + n * (frameW + gap), width: frameW, height: frameH })),
    }
    let row = rows.at(-1)
    if (row && used + space + strip.width <= width) strip.x = used + space
    else rows.push((row = { kind: 'strips', y: 0, height: 0, strips: [], items: [] }))
    row.strips.push(strip)
    row.items.push(...strip.frames.map(frame => ({ ...frame, x: strip.x + frame.x })))
    row.height = Math.max(row.height, strip.height)
    used = strip.x + strip.width
  }
  let y = 0
  for (const row of rows) {
    row.y = y
    y += row.height + space
  }
  return rows
}

export interface PrintOptions {
  width: number
  /** Height the rows aim for. */
  target: number
  space: number
  /** Room for the caption under each picture. */
  caption: number
}

/** Justified rows: every picture keeps its shape, every row but the last fills the width. */
export function printLayout(items: { id: string; aspect: number }[], { width, target, space, caption }: PrintOptions): PrintRow[] {
  const rows: PrintRow[] = []
  let y = 0
  let start = 0
  let sum = 0
  const close = (end: number, height: number) => {
    const picture = Math.round(height)
    let x = 0
    const placed = items.slice(start, end).map(({ id, aspect }) => {
      const w = aspect * height
      const item = { id, x, width: w, height: picture }
      x += w + space
      return item
    })
    rows.push({ kind: 'prints', y, height: picture + caption, picture, items: placed })
    y += picture + caption + space
    start = end
    sum = 0
  }
  for (let i = 0; i < items.length; i++) {
    sum += items[i].aspect
    const count = i - start + 1
    const height = (width - (count - 1) * space) / sum
    if (height > target) continue
    // Take this picture into the row only if that comes closer to the wanted height than leaving it out.
    const without = count > 1 ? (width - (count - 2) * space) / (sum - items[i].aspect) : Infinity
    if (without - target < target - height && without <= target * 1.35) {
      sum -= items[i].aspect
      close(i, without)
      i--
    } else close(i + 1, height)
  }
  if (start < items.length) close(items.length, Math.min(target, (width - (items.length - start - 1) * space) / sum))
  return rows
}

export const totalHeight = (rows: readonly Row[]): number => (rows.length ? rows[rows.length - 1].y + rows[rows.length - 1].height : 0)

/** Indexes [from, to) of the rows that touch the band between `top` and `bottom`. */
export function visibleRows(rows: readonly Row[], top: number, bottom: number): [number, number] {
  let low = 0
  let high = rows.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (rows[middle].y + rows[middle].height < top) low = middle + 1
    else high = middle
  }
  let end = low
  while (end < rows.length && rows[end].y <= bottom) end++
  return [low, end]
}

export interface Position {
  row: number
  column: number
}

export function positionOf(rows: readonly Row[], id: string): Position | undefined {
  for (let row = 0; row < rows.length; row++) {
    const column = rows[row].items.findIndex(item => item.id === id)
    if (column >= 0) return { row, column }
  }
  return undefined
}

export type Move = 'left' | 'right' | 'up' | 'down' | 'rowStart' | 'rowEnd' | 'first' | 'last' | 'pageUp' | 'pageDown'

/** The frame the keyboard moves to. Up and down go to the frame that lies closest, not to the same column number. */
export function neighbour(rows: readonly Row[], id: string, move: Move, page = 3): string | undefined {
  const at = positionOf(rows, id)
  if (!at) return rows[0]?.items[0]?.id
  const { row, column } = at
  const items = rows[row].items
  switch (move) {
    case 'left':
      return column > 0 ? items[column - 1].id : rows[row - 1]?.items.at(-1)?.id ?? id
    case 'right':
      return column < items.length - 1 ? items[column + 1].id : rows[row + 1]?.items[0].id ?? id
    case 'rowStart':
      return items[0].id
    case 'rowEnd':
      return items[items.length - 1].id
    case 'first':
      return rows[0].items[0].id
    case 'last':
      return rows[rows.length - 1].items.at(-1)!.id
    default: {
      const step = move === 'up' ? -1 : move === 'down' ? 1 : move === 'pageUp' ? -page : page
      const target = rows[clamp(row + step, 0, rows.length - 1)]
      if (target === rows[row]) return id
      const centre = items[column].x + items[column].width / 2
      const distance = (p: Placed) => Math.abs(p.x + p.width / 2 - centre)
      return target.items.reduce((best, item) => (distance(item) < distance(best) ? item : best)).id
    }
  }
}
