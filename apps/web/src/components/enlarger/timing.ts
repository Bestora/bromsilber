/**
 * F-stop timing: the exposure of a print is kept in stops and shown as the time an enlarger timer would run.
 * The engine only knows stops relative to the print that renders mid grey neutral; BASE_SECONDS is what we call that print.
 */
import { formatStops } from '../../i18n.ts'

export const BASE_SECONDS = 16

/** Step sizes of the timer in stops. */
export const TIMER_STEPS = [1 / 2, 1 / 3, 1 / 6, 1 / 12] as const

export const EXPOSURE_RANGE = { min: -4, max: 4 } as const

export const printSeconds = (stops: number): number => BASE_SECONDS * 2 ** stops

/** One press of the timer button. Stays on the grid of twelfths, so that mixed step sizes come back to zero exactly. */
export function nudge(stops: number, step: number, direction: 1 | -1): number {
  const next = Math.round((stops + direction * step) * 12) / 12
  return Math.min(EXPOSURE_RANGE.max, Math.max(EXPOSURE_RANGE.min, next))
}

const STEP_NAMES: Record<number, string> = { 6: '½', 4: '⅓', 3: '¼', 2: '⅙', 1: '1/12' }

/** "½", "⅓", "⅙", "1/12" for the step switch. */
export const stepName = (step: number): string => STEP_NAMES[Math.round(step * 12)] ?? String(step)

/** For plural forms: up to one stop it is "stop", beyond it "stops". */
export const stopCount = (stops: number): number => (Math.abs(stops) <= 1.005 ? 1 : 2)

/** Stops as written at the enlarger: the shared fractions plus sixths, "+⅚". */
export function stopsText(stops: number): string {
  const size = Math.abs(stops)
  const rest = size - Math.floor(size + 0.01)
  const sixth = Math.abs(rest - 1 / 6) < 0.011 ? '⅙' : Math.abs(rest - 5 / 6) < 0.011 ? '⅚' : undefined
  return sixth ? `${stops > 0 ? '+' : '−'}${Math.floor(size + 0.01) || ''}${sixth}` : formatStops(stops)
}
