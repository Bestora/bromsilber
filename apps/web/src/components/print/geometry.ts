/** Where the paper, the printed file and the rulers lie. All in millimetres on the print, origin at the paper's top left. */
import { layoutPage, type LayoutOptions, type PageLayout, type Rect } from '@bromsilber/printing/layout'
import type { Sides } from '@bromsilber/printing/printers'

export interface Sheet {
  layout: PageLayout
  /** The area the whole file covers as the printer puts it down: larger than the paper for borderless printing. */
  printed: Rect
  /** What falls off each edge. */
  cut: Sides
}

export function sheetOf(options: LayoutOptions): Sheet {
  const layout = layoutPage(options)
  // The layout knows the printer's enlargement only when it compensates for it, so ask for that rectangle.
  const printed = options.overscan === 'none' && options.medium.borderless
    ? layoutPage({ ...options, orientation: layout.orientation, overscan: 'compensate' }).file
    : layout.file
  return { layout, printed, cut: cutOf(printed, layout.widthMm, layout.heightMm) }
}

export function cutOf(printed: Rect, width: number, height: number): Sides {
  const positive = (v: number) => (v > 0.05 ? v : 0)
  return {
    left: positive(-printed.x),
    right: positive(printed.x + printed.width - width),
    top: positive(-printed.y),
    bottom: positive(printed.y + printed.height - height),
  }
}

export const hasCut = (cut: Sides) => cut.left + cut.right + cut.top + cut.bottom > 0

export interface Tick {
  mm: number
  /** 1 = millimetre, 2 = five, 3 = labelled. */
  level: 1 | 2 | 3
}

/** Ticks of a ruler running from `from` to `to` mm, as dense as `pxPerMm` can show without turning into a bar. */
export function ticks(from: number, to: number, pxPerMm: number): Tick[] {
  const step = pxPerMm >= 3.2 ? 1 : pxPerMm >= 1 ? 5 : 10
  // Labels need about 28 px of room.
  const label = [10, 20, 50, 100].find((l) => l * pxPerMm >= 28) ?? 200
  const out: Tick[] = []
  for (let mm = Math.ceil(from / step) * step; mm <= to + 1e-9; mm += step) {
    const value = mm === 0 ? 0 : mm // no minus zero
    out.push({ mm: value, level: value % label === 0 ? 3 : value % 5 === 0 ? 2 : 1 })
  }
  return out
}

export interface Fit {
  pxPerMm: number
  /** Position of the paper's top left corner inside the stage. */
  x: number
  y: number
}

/** Fits the printed area (which holds the paper) into a stage, leaving room for the two rulers. */
export function fitStage(printed: Rect, width: number, height: number, ruler: number, margin: number): Fit {
  const room = { width: Math.max(1, width - ruler - 2 * margin), height: Math.max(1, height - ruler - 2 * margin) }
  const pxPerMm = Math.max(0.05, Math.min(room.width / printed.width, room.height / printed.height))
  return {
    pxPerMm,
    x: ruler + margin + (room.width - printed.width * pxPerMm) / 2 - printed.x * pxPerMm,
    y: ruler + margin + (room.height - printed.height * pxPerMm) / 2 - printed.y * pxPerMm,
  }
}
