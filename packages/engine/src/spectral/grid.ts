import { lerpPoints } from '../math/interp.ts'
import type { Points } from '../types/common.ts'

/** CPU wavelength grid: 380..730 nm, 5 nm steps. */
export const GRID_STEP = 5
export const GRID: readonly number[] = Array.from({ length: 71 }, (_, i) => 380 + i * GRID_STEP)
/** GPU wavelength grid: 380..730 nm, 10 nm steps. */
export const GPU_GRID: readonly number[] = Array.from({ length: 36 }, (_, i) => 380 + i * 10)

/** Resample [nm, value] onto GRID. `outside` is used beyond the measured range ('edge' repeats the last value). */
export const onGrid = (p: Points, outside: 'edge' | number = 'edge'): Float64Array => Float64Array.from(GRID, nm => lerpPoints(p, nm, outside))

/** ∫ of values on GRID by the trapezoid rule. */
export function integrate(...factors: ArrayLike<number>[]): number {
  let sum = 0
  for (let i = 0; i < GRID.length; i++) {
    let v = i === 0 || i === GRID.length - 1 ? 0.5 : 1
    for (const f of factors) v *= f[i]
    sum += v
  }
  return sum * GRID_STEP
}

/** Smooth quantity (densities, transmittances): sample at the GPU wavelengths. */
export const sampleForGpu = (v: ArrayLike<number>): Float32Array => Float32Array.from(GPU_GRID, (_, i) => v[i * 2])

/**
 * Weights (light source × sensor, colour matching functions …): bin so that Σ gpu[i]·f(λ_i) ≈ ∫ v·f dλ for smooth f.
 * Every 5 nm sample between two GPU wavelengths is shared equally between them.
 */
export function weightsForGpu(v: ArrayLike<number>): Float32Array {
  const out = new Float32Array(GPU_GRID.length)
  for (let i = 0; i < GRID.length; i++) {
    const w = v[i] * GRID_STEP * (i === 0 || i === GRID.length - 1 ? 0.5 : 1)
    if (i % 2 === 0) out[i / 2] += w
    else { out[(i - 1) / 2] += w / 2; out[(i + 1) / 2] += w / 2 }
  }
  return out
}
