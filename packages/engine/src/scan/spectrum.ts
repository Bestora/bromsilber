import type { CompiledFilm } from '../contracts.ts'
import { GPU_GRID, onGrid, sampleForGpu } from '../spectral/grid.ts'
import { LANES, type Vec3 } from '../types/common.ts'

/**
 * A film seen through three spectral channels, ready for the shaders: per GPU wavelength
 * (dye density of lane 0..3, weight of channel 0..2, D_min). 36 × 8 floats.
 */
export const SPECTRUM_STRIDE = 8

/**
 * Density per unit of lane amount when the film is lit by partly directed light. Silver scatters light past the lens and looks
 * `callier` times denser than to a densitometer; dyes only absorb and are unaffected (Callier effect).
 */
function seenDyes(film: CompiledFilm, callier: number): Float64Array[] {
  return film.dyesGrid.map((dye, lane) => {
    const emulsion = film.stock.emulsions.find(e => e.lane === lane)
    if (!emulsion || callier === 1) return dye
    const image = onGrid(emulsion.image.density)
    // Silver is the image itself in black and white film, and what a skipped bleach left next to the dye in colour film.
    return dye.map((d, i) => d + (callier - 1) * (emulsion.image.type === 'silver' ? image[i] : d - image[i]))
  })
}

/** `weights`: three spectra binned for the GPU (see weightsForGpu). */
export function spectrumTable(film: CompiledFilm, weights: ArrayLike<number>[], callier: number): Float32Array {
  const out = new Float32Array(GPU_GRID.length * SPECTRUM_STRIDE)
  seenDyes(film, callier).forEach((dye, lane) => sampleForGpu(dye).forEach((v, i) => (out[i * SPECTRUM_STRIDE + lane] = v)))
  for (let i = 0; i < GPU_GRID.length; i++) {
    for (let k = 0; k < 3; k++) out[i * SPECTRUM_STRIDE + LANES + k] = weights[k][i]
    out[i * SPECTRUM_STRIDE + 7] = film.dmin[i]
  }
  return out
}

/** Σ_λ weight_k(λ) · 10^(−D(λ)) for the three channels, D = D_min + Σ q_c · d_c. */
export function transmitted(spectrum: Float32Array, amount: ArrayLike<number>): Vec3 {
  const out: Vec3 = [0, 0, 0]
  for (let at = 0; at < spectrum.length; at += SPECTRUM_STRIDE) {
    let density = spectrum[at + 7]
    for (let lane = 0; lane < LANES; lane++) density += amount[lane] * spectrum[at + lane]
    const T = 10 ** -density
    for (let k = 0; k < 3; k++) out[k] += spectrum[at + LANES + k] * T
  }
  return out
}
