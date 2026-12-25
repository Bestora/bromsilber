/** Double-precision reference of the encode stage. Fields are width·height RGBA-like quadruples; XYZ is in the first three. */
import { xyzToDisplay } from '../color/gamut.ts'
import { encodeTransfer, SPACES } from '../color/spaces.ts'
import { hash, pcg, unit } from '../math/rng.ts'
import { apply3 } from '../math/linalg.ts'
import type { OutputSpace } from '../types/image.ts'
import type { EncodeParams } from './encode.ts'

/**
 * Round v (0..1) to an integer of 0..levels with zero-mean noise. Triangular noise of ±1 step makes mean and variance of the error
 * independent of the value. Within one step of black and white it would have to be clipped, which shifts the mean, so there the
 * noise is rectangular (±½ step): still unbiased, and pure black and white stay pure.
 */
export function dither(v: number, levels: number, h: number): number {
  const x = v * levels
  const noise = x >= 1 && x <= levels - 1 ? unit(h) + unit(pcg(h)) - 1 : unit(h) - 0.5
  return Math.min(levels, Math.max(0, Math.floor(x + 0.5 + noise)))
}

export function encodeReference(xyz: ArrayLike<number>, width: number, height: number, p: EncodeParams): Uint8ClampedArray | Uint16Array {
  const out = p.bits === 8 ? new Uint8ClampedArray(width * height * 4) : new Uint16Array(width * height * 4)
  const levels = 2 ** p.bits - 1
  const { trc } = SPACES[p.space]
  const [left, top] = p.origin ?? [0, 0]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const rgb = xyzToDisplay([xyz[i], xyz[i + 1], xyz[i + 2]], p.space)
      for (let c = 0; c < 3; c++) out[i + c] = dither(encodeTransfer(trc, rgb[c]), levels, hash(p.seed, left + x, top + y, c))
      out[i + 3] = levels
    }
  }
  return out
}

export function linearReference(xyz: ArrayLike<number>, space: OutputSpace): Float32Array {
  const out = new Float32Array(xyz.length)
  for (let i = 0; i < xyz.length; i += 4) out.set([...apply3(SPACES[space].fromXyzD50, [xyz[i], xyz[i + 1], xyz[i + 2]]), 1], i)
  return out
}
