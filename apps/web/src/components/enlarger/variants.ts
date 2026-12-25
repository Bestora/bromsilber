/** The settings a test strip or a ring-around tries out, one variant per stripe or patch. */
import type { PrintSettings } from '@bromsilber/engine/types/recipe'
import { EXPOSURE_RANGE } from './timing.ts'

export type Channel = 'yellow' | 'magenta' | 'cyan'
/** Position of each filter in `PrintSettings.filters`. */
export const FILTER_INDEX: Record<Channel, 0 | 1 | 2> = { cyan: 0, magenta: 1, yellow: 2 }
/** Dial range in CC units on top of the neutral filter pack. */
export const FILTER_RANGE = 80
/**
 * The neutral pack is made of yellow and magenta: cyan stays out of the beam (engine print/balance.ts), and a filter that is out
 * cannot be taken out further. So those two turn both ways and cyan only goes in.
 */
export const FILTER_MIN: Record<Channel, number> = { yellow: -FILTER_RANGE, magenta: -FILTER_RANGE, cyan: 0 }

/** Multigrade settings: 00 (written -1), 0, then halves up to 5. */
export const GRADES = [-1, 0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5] as const
export const DEFAULT_GRADE = 2
/** As printed on the filter set, the same in every language: 00, 0, ½, 1, 1½ … 5. */
export const gradeName = (grade: number): string => (grade < 0 ? '00' : grade % 1 ? `${Math.floor(grade) || ''}½` : String(grade))

export type StripKind = 'exposure' | Channel | 'grade'

export interface Variant {
  value: number
  /** Is this what the print is set to now? */
  current: boolean
  output: PrintSettings
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function withFilter(filters: PrintSettings['filters'], channel: Channel, value: number): PrintSettings['filters'] {
  const next: PrintSettings['filters'] = [...filters]
  next[FILTER_INDEX[channel]] = clamp(value, FILTER_MIN[channel], FILTER_RANGE)
  return next
}

/** `count` values `step` apart with `centre` in the middle; the window slides inwards at the ends of the range. */
function windowAround(centre: number, step: number, count: number, min: number, max: number): number[] {
  let first = centre - Math.floor(count / 2) * step
  first -= Math.max(0, first + (count - 1) * step - max)
  first += Math.max(0, min - first)
  return Array.from({ length: count }, (_, i) => Math.round((first + i * step) * 1e6) / 1e6)
}

/** `step`: stops for exposure, CC units for a filter, half grades (1 = next setting) for grade. */
export function stripVariants(output: PrintSettings, kind: StripKind, step: number, count: number): Variant[] {
  const variant = (value: number, current: number, patch: Partial<PrintSettings>): Variant =>
    ({ value, current: Math.abs(value - current) < 1e-6, output: { ...output, ...patch } })

  if (kind === 'exposure') {
    return windowAround(output.exposure, step, count, EXPOSURE_RANGE.min, EXPOSURE_RANGE.max)
      .map(v => variant(v, output.exposure, { exposure: v }))
  }
  if (kind === 'grade') {
    const grade = output.grade ?? DEFAULT_GRADE
    const at = GRADES.reduce<number>((best, g, i) => (Math.abs(g - grade) < Math.abs(GRADES[best] - grade) ? i : best), 0)
    const n = Math.min(count, GRADES.length)
    return windowAround(at, step, n, 0, GRADES.length - 1).map(i => variant(GRADES[i], grade, { grade: GRADES[i] }))
  }
  const now = output.filters[FILTER_INDEX[kind]]
  return windowAround(now, step, count, FILTER_MIN[kind], FILTER_RANGE).map(v => variant(v, now, { filters: withFilter(output.filters, kind, v) }))
}

export type Shift = 'current' | 'redder' | 'yellower' | 'greener' | 'cyaner' | 'bluer' | 'magentier'

/** Rows of the ring-around, laid out as the colour circle: opposite colours face each other across the middle. */
export const RING_ROWS: Shift[][] = [['yellower', 'redder'], ['greener', 'current', 'magentier'], ['cyaner', 'bluer']]

export interface FilterChange {
  channel: Channel
  /** CC units added to that filter. */
  delta: number
}

export interface RingVariant {
  shift: Shift
  current: boolean
  output: PrintSettings
  changes: FilterChange[]
}

/** Which filters to move so that the print takes this colour. More of a filter removes its colour of light. */
function moves(shift: Exclude<Shift, 'current'>, filters: PrintSettings['filters'], step: number): FilterChange[] {
  switch (shift) {
    case 'redder': return [{ channel: 'cyan', delta: step }]
    case 'greener': return [{ channel: 'magenta', delta: step }]
    case 'magentier': return [{ channel: 'magenta', delta: -step }]
    case 'bluer': return [{ channel: 'yellow', delta: step }]
    case 'yellower': return [{ channel: 'yellow', delta: -step }]
    case 'cyaner': {
      // Take cyan out as far as it is in; the rest is done by holding back red's opposite: yellow and magenta together.
      const out = clamp(filters[FILTER_INDEX.cyan], 0, step)
      const rest = step - out
      return [
        ...(out ? [{ channel: 'cyan' as const, delta: -out }] : []),
        ...(rest ? [{ channel: 'yellow' as const, delta: rest }, { channel: 'magenta' as const, delta: rest }] : []),
      ]
    }
  }
}

export function ringVariants(output: PrintSettings, step: number): RingVariant[] {
  return RING_ROWS.flat().map(shift => {
    if (shift === 'current') return { shift, current: true, output, changes: [] }
    let filters = output.filters
    const changes: FilterChange[] = []
    for (const { channel, delta } of moves(shift, output.filters, step)) {
      const before = filters[FILTER_INDEX[channel]]
      filters = withFilter(filters, channel, before + delta)
      // What really happened: at the end of a dial the step is cut short.
      const done = filters[FILTER_INDEX[channel]] - before
      if (done) changes.push({ channel, delta: done })
    }
    return { shift, current: false, output: { ...output, filters }, changes }
  })
}

/** "+10", "−10", "0". */
export const signed = (value: number): string => (value > 0 ? `+${value}` : value < 0 ? `−${-value}` : '0')
