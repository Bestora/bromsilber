import observerData from '../../../../data/spectra/observer.json' with { type: 'json' }
import illuminantData from '../../../../data/spectra/illuminants.json' with { type: 'json' }
import densityData from '../../../../data/spectra/densitometry.json' with { type: 'json' }
import { clamp } from '../math/special.ts'
import { GRID, integrate } from './grid.ts'

const arr = (v: number[]) => Float64Array.from(v)

/** CIE 1931 2° observer on GRID. */
export const observer = { x: arr(observerData.x), y: arr(observerData.y), z: arr(observerData.z) }

/** Scale a spectrum so that ∫ L·ȳ dλ = 1. */
export function unitLuminance(v: ArrayLike<number>): Float64Array {
  const f = 1 / integrate(v, observer.y)
  return Float64Array.from({ length: GRID.length }, (_, i) => v[i] * f)
}

/** Blackbody radiator. */
export const planck = (kelvin: number): Float64Array =>
  unitLuminance(GRID.map(nm => (560 / nm) ** 5 / (Math.exp(1.4387769e7 / (nm * kelvin)) - 1)))

/** CIE daylight of a correlated colour temperature between 4000 and 25000 K; balanceIlluminant extends it to 3500 K. */
export function daylight(kelvin: number): Float64Array {
  const t = 1000 / kelvin
  const x = kelvin <= 7000 ? -4.607 * t ** 3 + 2.9678 * t ** 2 + 0.09911 * t + 0.244063 : -2.0064 * t ** 3 + 1.9018 * t ** 2 + 0.24748 * t + 0.23704
  const y = -3 * x * x + 2.87 * x - 0.275
  const m = 0.0241 + 0.2562 * x - 0.7341 * y
  const m1 = (-1.3515 - 1.7703 * x + 5.9114 * y) / m
  const m2 = (0.03 - 31.4424 * x + 30.0717 * y) / m
  const { S0, S1, S2 } = illuminantData
  return unitLuminance(GRID.map((_, i) => S0[i] + m1 * S1[i] + m2 * S2[i]))
}

/**
 * Light a film is balanced for: incandescent up to 3500 K, daylight from 4500 K, ∫ L·ȳ dλ = 1. The two loci are about 0.007
 * apart in xy, so in between the spectra are mixed with a smoothstep and the white point moves without a step or a kink.
 */
export function balanceIlluminant(kelvin: number): Float64Array {
  const t = clamp((kelvin - 3500) / 1000, 0, 1)
  const share = t * t * (3 - 2 * t)
  if (share === 0) return planck(kelvin)
  if (share === 1) return daylight(kelvin)
  const sun = daylight(kelvin)
  return planck(kelvin).map((lamp, i) => lamp + share * (sun[i] - lamp))
}

export type IlluminantId = 'A' | 'D50' | 'D55' | 'D65' | 'E' | 'F2' | 'F11' | 'LED-B3'
const ILLUMINANTS: readonly string[] = ['A', 'D50', 'D55', 'D65', 'E', 'F2', 'F11', 'LED-B3'] satisfies IlluminantId[]

/** Tabulated CIE illuminant, ∫ L·ȳ dλ = 1. */
export function illuminant(id: string): Float64Array {
  if (!ILLUMINANTS.includes(id)) throw new Error(`Unknown illuminant '${id}'`)
  return unitLuminance(illuminantData[id as IlluminantId])
}

/** Spectral products of a densitometer (red, green, blue channel), each normalised to ∫ = 1 for `integrate`. */
export function densitometer(kind: 'status-M' | 'status-A' | 'visual'): [Float64Array, Float64Array, Float64Array] {
  const norm = (v: number[]) => { const s = integrate(v); return Float64Array.from(v, x => x / s) }
  if (kind === 'visual') { const v = norm(densityData.visual); return [v, v, v] }
  const s = kind === 'status-M' ? densityData.status_m : densityData.status_a
  return [norm(s.r), norm(s.g), norm(s.b)]
}
