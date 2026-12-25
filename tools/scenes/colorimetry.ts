/** Reflectance spectra → linear Rec.2020 under a daylight, with the engine's own observer and illuminants. */
import { adaptationMatrix, BRADFORD } from '../../packages/engine/src/color/cat.ts'
import { SPACES } from '../../packages/engine/src/color/spaces.ts'
import { apply3, inv3, mul3 } from '../../packages/engine/src/math/linalg.ts'
import { balanceIlluminant, observer } from '../../packages/engine/src/spectral/tables.ts'
import { chromaticity } from '../../packages/engine/src/spectral/upsample.ts'
import type { Vec3, Xy } from '../../packages/engine/src/types/common.ts'

/** Chromaticity of daylight (4000 K and up) or of a black body (below), as the engine balances films. */
export const whiteOf = (kelvin: number): Xy => chromaticity(balanceIlluminant(kelvin))

/**
 * Colour of a reflectance sampled from 380 to 730 nm in equal steps, lit by `kelvin`.
 * Returns the luminance factor Y (0..1) and linear Rec.2020 values in which that light is R = G = B (white balanced).
 */
export function colorOf(reflectance: ArrayLike<number>, kelvin: number): { Y: number; rgb: Vec3 } {
  const light = balanceIlluminant(kelvin)
  const step = (light.length - 1) / (reflectance.length - 1)
  const XYZ: Vec3 = [0, 0, 0]
  let white = 0
  for (let i = 0; i < light.length; i++) {
    const at = i / step, lo = Math.floor(at), hi = Math.min(reflectance.length - 1, lo + 1)
    const r = reflectance[lo]! + (reflectance[hi]! - reflectance[lo]!) * (at - lo)
    const l = light[i]!
    XYZ[0] += r * l * observer.x[i]!
    XYZ[1] += r * l * observer.y[i]!
    XYZ[2] += r * l * observer.z[i]!
    white += l * observer.y[i]!
  }
  const adapt = adaptationMatrix(whiteOf(kelvin), SPACES.rec2020.white, BRADFORD)
  const rgb = apply3(mul3(inv3(SPACES.rec2020.toXyz), adapt), XYZ.map(v => v / white) as Vec3)
  return { Y: XYZ[1] / white, rgb: rgb.map(v => Math.max(0, v)) as Vec3 }
}
