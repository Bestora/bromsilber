import type { CompiledFilm } from '../contracts.ts'
import { viewSpectrum, type DirectView } from '../scan/direct.ts'
import { transmitted } from '../scan/spectrum.ts'

/** Double-precision version of DirectStage: amounts (4 per pixel) → XYZ1 (4 per pixel). `brightness` in stops. */
export function directReference(amount: ArrayLike<number>, film: CompiledFilm, view: DirectView, brightness = 0): Float64Array {
  const spectrum = viewSpectrum(film, view)
  const gain = 2 ** brightness
  const out = new Float64Array(amount.length)
  for (let i = 0; i < amount.length; i += 4) {
    const xyz = transmitted(spectrum, [amount[i], amount[i + 1], amount[i + 2], amount[i + 3]])
    out.set([xyz[0] * gain, xyz[1] * gain, xyz[2] * gain, 1], i)
  }
  return out
}
