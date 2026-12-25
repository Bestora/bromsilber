/**
 * Geometry of 35 mm film in millimetres (ISO 1007, KS perforations). The strip draws one segment of
 * eight perforations per 36 × 24 mm frame, so neighbouring segments join without a seam.
 */
import type { FilmKind } from '@bromsilber/engine/types/film'

export const FILM = {
  width: 35,
  perforation: { along: 1.98, across: 2.8, pitch: 4.75, radius: 0.5, perFrame: 8 },
  /** From the edge of the film to the near side of a perforation. */
  perforationInset: 2.01,
  frame: { width: 36, height: 24 },
} as const

/** One frame plus the gap to the next: 8 × 4.75 mm. */
export const SEGMENT_MM = FILM.perforation.perFrame * FILM.perforation.pitch
export const GATE = { x: (SEGMENT_MM - FILM.frame.width) / 2, y: (FILM.width - FILM.frame.height) / 2, ...FILM.frame }

function roundedRect(x: number, y: number, w: number, h: number, r: number): string {
  return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z`
}

export function perforations(): { x: number; y: number }[] {
  const { along, across, pitch, perFrame } = FILM.perforation
  const rows = [FILM.perforationInset, FILM.width - FILM.perforationInset - across]
  return rows.flatMap(y => Array.from({ length: perFrame }, (_, i) => ({ x: (pitch - along) / 2 + i * pitch, y })))
}

/** The film base of one segment with the perforations punched out (use with fill-rule evenodd). */
export function segmentPath(): string {
  const { along, across, radius } = FILM.perforation
  const holes = perforations().map(p => roundedRect(round(p.x), round(p.y), along, across, radius)).join('')
  // A hair wider than the segment so that no seam shows between neighbours at fractional zoom.
  return `M0 0H${SEGMENT_MM + 0.05}V${FILM.width}H0z${holes}`
}

const round = (v: number) => Math.round(v * 1000) / 1000

/** Every piece of film has the same outline. */
export const SEGMENT_PATH = segmentPath()

/** What is printed along the edge: the film's own text, else its name in capitals as film does it. */
export function edgeText(film: { name: string; packaging?: { edgeText?: string } } | undefined): string {
  return (film?.packaging?.edgeText ?? film?.name ?? '').toUpperCase()
}

/** Frame numbers as on the film: 12 at the start of the frame, 12A half a frame later. */
export function edgeNumbers(frame: number): [string, string] {
  return [String(frame), `${frame}A`]
}

export interface StripColours {
  /** The processed, unexposed film around the pictures. */
  base: string
  /** The exposed and developed lettering in the margins. */
  print: string
}

/** How the rebate of a processed film looks on a light table, by kind of film. */
export function stripColours(kind: FilmKind | undefined): StripColours {
  switch (kind) {
    case 'color-negative': return { base: '#1d1410', print: '#f0a63c' }
    case 'color-reversal': return { base: '#0c0c0c', print: '#f2d36b' }
    default: return { base: '#121212', print: '#e8e8e8' }
  }
}

/** Arrow keys, Home and End in the strip. Returns the new index, or undefined for other keys. */
export function stripStep(key: string, index: number, count: number): number | undefined {
  if (key === 'ArrowLeft') return Math.max(0, index - 1)
  if (key === 'ArrowRight') return Math.min(count - 1, index + 1)
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return undefined
}
