import { adaptationMatrix, BRADFORD, xyzToXy } from '../color/cat.ts'
import { D50_XY } from '../color/spaces.ts'
import type { CompiledFilm } from '../contracts.ts'
import { apply3 } from '../math/linalg.ts'
import { GPU_GRID, weightsForGpu } from '../spectral/grid.ts'
import { lightSource } from '../spectral/library.ts'
import { illuminant, observer } from '../spectral/tables.ts'
import type { Vec3 } from '../types/common.ts'
import { spectrumTable, transmitted } from './spectrum.ts'

export type DirectView = 'lightbox' | 'projection'

/** A projector's condenser is partly directed light: silver slides look more contrasty on the screen than on the light table. */
const PROJECTOR_CALLIER = 1.3

/**
 * Spectrum table whose three channels are XYZ (D50) of the film looked at directly.
 * `lightbox`: D50 behind the film, Y = 1 is the bare light table, so base and orange mask show.
 * `projection`: tungsten halogen slide projector in a dark room, the eye adapts to its light, Y = 1 is the clear film.
 */
export function viewSpectrum(film: CompiledFilm, view: DirectView): Float32Array {
  const lamp = view === 'lightbox' ? illuminant('D50') : lightSource('halogen_3200k')
  const weights = [observer.x, observer.y, observer.z].map(cmf => weightsForGpu(lamp.map((v, i) => v * cmf[i])))
  const white = weights.map(w => w.reduce((a, b) => a + b, 0)) as Vec3
  const toD50 = adaptationMatrix(xyzToXy(white), D50_XY, BRADFORD)
  const adapted = weights.map(() => new Float64Array(GPU_GRID.length))
  for (let i = 0; i < GPU_GRID.length; i++) apply3(toD50, [weights[0][i], weights[1][i], weights[2][i]]).forEach((v, k) => (adapted[k][i] = v))
  const callier = view === 'lightbox' ? 1 : PROJECTOR_CALLIER
  if (view === 'projection') {
    const clear = transmitted(spectrumTable(film, adapted, callier), [0, 0, 0, 0])[1]
    for (const channel of adapted) channel.forEach((v, i) => (channel[i] = v / clear))
  }
  return spectrumTable(film, adapted, callier)
}
