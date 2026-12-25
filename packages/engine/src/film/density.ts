import type { CompiledFilm } from '../contracts.ts'
import { GRID, integrate } from '../spectral/grid.ts'
import { densitometer } from '../spectral/tables.ts'

/** Spectral density of the processed film on GRID for given lane amounts. */
export const spectralDensity = (film: Pick<CompiledFilm, 'dminGrid' | 'dyesGrid'>, amount: ArrayLike<number>): Float64Array =>
  Float64Array.from(GRID, (_, i) => film.dyesGrid.reduce((d, dye, lane) => d + (amount[lane] ?? 0) * dye[i], film.dminGrid[i]))

/** What a densitometer reads: −log10 of the weighted transmittance, red, green and blue channel. */
export function readDensity(spectral: Float64Array, kind: 'status-M' | 'status-A' | 'visual'): [number, number, number] {
  const T = spectral.map(d => 10 ** -d)
  return densitometer(kind).map(w => -Math.log10(integrate(w, T))) as [number, number, number]
}
