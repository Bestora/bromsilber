import type { ChromaLut, ExposeParams, Region } from '../contracts.ts'
import { apply3 } from '../math/linalg.ts'
import { clamp } from '../math/special.ts'
import { LANES, type Vec4 } from '../types/common.ts'
import { DARK_LUMINANCE, vignetteFactor } from './expose.ts'

/** Catmull-Rom weights of the four texels around the fraction t of the middle interval. */
const weights = (t: number): Vec4 => [
  t * (-0.5 + t * (1 - 0.5 * t)),
  1 + t * t * (-2.5 + 1.5 * t),
  t * (0.5 + t * (2 - 1.5 * t)),
  t * t * (-0.5 + 0.5 * t),
]

/** Bicubic (Catmull-Rom) lookup of the lane responses at CIE 1976 (u', v'), never negative. */
export function lookupChroma(lut: ChromaLut, u: number, v: number): Vec4 {
  const x = clamp((u / lut.uvMax) * (lut.size - 1), 0, lut.size - 1)
  const y = clamp((v / lut.uvMax) * (lut.size - 1), 0, lut.size - 1)
  const i = Math.min(Math.floor(x), lut.size - 2)
  const j = Math.min(Math.floor(y), lut.size - 2)
  const wx = weights(x - i), wy = weights(y - j)
  const texel = (k: number) => clamp(k, 0, lut.size - 1)
  const out: Vec4 = [0, 0, 0, 0]
  for (let b = 0; b < 4; b++) {
    for (let a = 0; a < 4; a++) {
      const at = (texel(j + b - 1) * lut.size + texel(i + a - 1)) * LANES
      for (let lane = 0; lane < LANES; lane++) out[lane] += wx[a] * wy[b] * lut.data[at + lane]
    }
  }
  return out.map(v => Math.max(v, 0)) as Vec4
}

/** Double-precision version of stages/expose.ts. `rgb` holds 4 values per pixel, the result too. */
export function exposeReference(rgb: ArrayLike<number>, width: number, height: number, region: Region, p: ExposeParams): Float64Array {
  const out = new Float64Array(width * height * LANES)
  const cx = region.frameWidth / 2, cy = region.frameHeight / 2
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const at = (j * width + i) * LANES
      const xyz = apply3(p.toXyz, [rgb[at], rgb[at + 1], rgb[at + 2]]).map(v => Math.max(v, 0))
      const veil = Math.max(DARK_LUMINANCE - xyz[1], 0)
      const [X, Y, Z] = xyz.map(v => v + veil)
      const d = X + 15 * Y + 3 * Z
      const light = rgb[at] + rgb[at + 1] + rgb[at + 2]
      const lamps = p.lamps > 0 && light > 0 ? 1 + p.lamps * clamp(rgb[at + 3] / light, 0, 1) : 1
      const response = lookupChroma(p.chroma, (4 * X) / d, (9 * Y) / d)
      const dx = region.x + (i + 0.5) * region.scale - cx
      const dy = region.y + (j + 0.5) * region.scale - cy
      const falloff = (1 + (vignetteFactor(p.vignetteStops) * (dx * dx + dy * dy)) / (cx * cx + cy * cy)) ** -2
      for (let lane = 0; lane < LANES; lane++) out[at + lane] = p.gain * lamps * xyz[1] * falloff * response[lane]
    }
  }
  return out
}
