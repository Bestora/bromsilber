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

/** Roll film and sheets have no perforations: the picture reaches up to the rim that carries the edge print. */
export const PLAIN = {
  path: `M0 0H${SEGMENT_MM + 0.05}V${FILM.width}H0z`,
  gate: { x: 1, y: 2.6, width: SEGMENT_MM - 2, height: FILM.width - 5.2 },
}

/** What is printed along the edge: the film's own text, else its name in capitals as film does it. */
export function edgeText(film: { name: string; packaging?: { edgeText?: string } } | undefined): string {
  return (film?.packaging?.edgeText ?? film?.name ?? '').toUpperCase()
}

/** Frame numbers as on the film: 12 at the start of the frame, 12A half a frame later. */
export function edgeNumbers(frame: number): [string, string] {
  return [String(frame), `${frame}A`]
}

/**
 * Width of one bar module of the DX edge barcode. Measured on a photo of a processed strip (Wikimedia Commons,
 * "Dx-film-edge-barcode.jpg"): the 31 modules span 13.0 mm of the 19 mm from one half frame to the next, the number has the rest.
 */
export const DX_MODULE_MM = 0.42
export const DX_MODULES = 31

/**
 * The DX barcode that 135 film carries below every frame number and half frame number, two tracks of 31 modules each. The data track
 * along the very edge: entry 101010, part 1 of the DX number (7 bits, high bit first), 0, part 2 (4 bits), frame number (6 bits),
 * half frame (1 bit), 0, even parity, exit 0101. The clock track beside the perforations: 11111, every second module, 111.
 * The two tracks touch.
 * As in Kodak's patent US 4,965,628; bit order as implemented by Zint (BSD) and BWIPP (MIT). Undefined where it cannot be encoded.
 */
export function dxCode(dx: string | undefined, frame: number, half: boolean): { clock: string; data: string } | undefined {
  const [, part1, part2] = /^(\d{1,3})-(\d{1,2})$/.exec(dx ?? '')?.map(Number) ?? []
  if (!part1 || part1 > 127 || part2! > 15 || !Number.isInteger(frame) || frame < 0 || frame > 63) return undefined
  const bits = (value: number, length: number) => value.toString(2).padStart(length, '0')
  const body = `${bits(part1, 7)}0${bits(part2!, 4)}${bits(frame, 6)}${half ? 1 : 0}0`
  const parity = [...body].filter(bit => bit === '1').length % 2
  return { clock: `11111${'01'.repeat(11)}0111`, data: `101010${body}${parity}0101` }
}

/** The dark bars of a track as [first module, number of modules]. */
export function bars(track: string): [number, number][] {
  return [...track.matchAll(/1+/g)].map(run => [run.index, run[0].length])
}

export interface EdgeType {
  weight: number
  stretch: 'condensed' | 'normal' | 'expanded'
  /** Letter spacing in em. */
  spacing: number
}

/** How a maker's edge lettering looks, as near as one typeface gets: Kodak heavy and narrow, Fuji light and wide, Ilford upright and plain. */
export function edgeType(print: string): EdgeType {
  if (/^(KODAK|EASTMAN)\b/.test(print)) return { weight: 700, stretch: 'condensed', spacing: 0.08 }
  if (/^FUJI/.test(print)) return { weight: 500, stretch: 'expanded', spacing: 0.06 }
  if (/^(ILFORD|HARMAN|KENTMERE)\b/.test(print)) return { weight: 700, stretch: 'normal', spacing: 0.05 }
  return { weight: 600, stretch: 'normal', spacing: 0.1 }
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

/**
 * Blank pieces of film after the piece that holds the add button: enough to reach the end of a window `width` px wide with
 * pieces `piece` px long, and never so few that a short roll cannot be wound along. Both are 0 before the strip is measured.
 */
export function blankPieces(frames: number, width: number, piece: number): number {
  const filling = piece > 0 ? Math.ceil(width / piece) - frames - 1 : 0
  return Math.max(3, 8 - frames, filling)
}
