/** The arithmetic of sliders, kept apart from the component so it can be tested. */

/** Removes the float dust that adding thirds or tenths leaves behind. */
export const tidy = (value: number): number => Number(value.toFixed(10))

export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

/** Nearest step. Bipolar ranges count their steps from zero, so that zero is always reachable; others from `min`. */
export function snap(value: number, min: number, max: number, step: number): number {
  if (!(step > 0)) return clamp(value, min, max)
  const origin = min < 0 && max > 0 ? 0 : min
  return tidy(clamp(origin + Math.round((value - origin) / step) * step, min, max))
}

/** Position of a value on the track, 0..1. */
export const ratio = (value: number, min: number, max: number): number => (max > min ? clamp((value - min) / (max - min), 0, 1) : 0)

/** The part of the groove that is filled: from zero for bipolar ranges, from the left otherwise. */
export function filled(value: number, min: number, max: number): { from: number; to: number } {
  const zero = min < 0 && max > 0 ? ratio(0, min, max) : 0
  const at = ratio(value, min, max)
  return { from: Math.min(zero, at), to: Math.max(zero, at) }
}

/** Decimal places needed to write multiples of `step` (at most 3). */
export function decimalsOf(step: number): number {
  for (let d = 0; d < 3; d++) if (Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) < 1e-6) return d
  return 2
}

const FRACTIONS: Record<string, number> = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 }

/**
 * What people type: "1,5", "-0.3", "−⅔", "+1 1/3", "1/250", "5 µm". A trailing unit is ignored.
 * Returns undefined for anything else.
 */
export function parseNumber(text: string): number | undefined {
  const clean = text.trim().replace(/[−–]/g, '-').replace(/,/g, '.')
  const match = /^([+-])?\s*(\d+(?:\.\d*)?|\.\d+)?\s*(?:([¼½¾⅓⅔])|(?:(?<=\s)(\d+)\s*\/\s*(\d+))|\/\s*(\d+(?:\.\d+)?))?\s*(?:[^\d\s./+-][^\d]*)?$/.exec(clean)
  if (!match) return undefined
  const [, sign, whole, glyph, numerator, denominator, under] = match
  if (whole === undefined && !glyph) return undefined
  let value = whole === undefined ? 0 : Number(whole)
  if (glyph) value += FRACTIONS[glyph]
  if (numerator) value += Number(numerator) / Number(denominator)
  if (under) value /= Number(under)
  if (!Number.isFinite(value)) return undefined
  return sign === '-' ? -value : value
}

/** New value for a key press, or undefined if the key does nothing. */
export function keyValue(key: string, shift: boolean, value: number, min: number, max: number, step: number): number | undefined {
  const by = (steps: number) => snap(value + steps * step, min, max, step)
  const jump = shift ? 10 : 1
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return by(jump)
    case 'ArrowLeft':
    case 'ArrowDown':
      return by(-jump)
    case 'PageUp':
      return by(10)
    case 'PageDown':
      return by(-10)
    case 'Home':
      return min
    case 'End':
      return max
    default:
      return undefined
  }
}

/**
 * How many typed units make one unit of the value. A formatter may write 0.92 as "92%": what people then type is
 * on the scale they see, so "90" has to mean 0.9 and not ninety times the maximum.
 */
export function fieldScale(write: (value: number) => string, min: number, max: number): number {
  const probe = max !== 0 ? max : min
  const text = write(probe)
  if (probe === 0 || !text.includes('%')) return 1
  const written = parseNumber(text)
  return written !== undefined && Math.abs(written / probe - 100) < 1 ? 100 : 1
}

/** Index of the option nearest to `wanted`: thirds of a stop computed another way still find their step. */
export function nearestIndex(values: readonly (string | number)[], wanted: string | number): number {
  const exact = values.indexOf(wanted)
  if (exact >= 0) return exact
  const gap = (i: number) => Math.abs(Number(values[i]) - Number(wanted))
  return values.reduce<number>((best, _, i) => (gap(i) < gap(best) ? i : best), 0)
}
