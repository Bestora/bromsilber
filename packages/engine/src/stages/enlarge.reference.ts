/** Double-precision reference of the enlarge stage, pixel by pixel. */
import type { Region } from '../contracts.ts'
import { CURVE_STEPS, type CompiledPrint } from '../print/compile.ts'
import type { LocalExposure } from '../types/recipe.ts'

const smooth = (t: number) => t * t * (3 - 2 * t)
const unit = (t: number) => Math.min(1, Math.max(0, t))

/**
 * Dodging and burning at frame pixel (px, py), in stops; positive darkens. A circle's edge fades from
 * radius·(1 − feather) to radius·(1 + feather). A gradient fades over `size` in the direction of `angle`
 * (degrees clockwise, 0 = full effect at the top); it has no hard edge, so `feather` does not apply to it.
 */
export function localStops(local: LocalExposure[], region: Region, px: number, py: number): number {
  const long = Math.max(region.frameWidth, region.frameHeight)
  return local.reduce((sum, l) => {
    const dx = (px - l.x * region.frameWidth) / long
    const dy = (py - l.y * region.frameHeight) / long
    let weight: number
    if (l.shape === 'circle') {
      weight = 1 - smooth(unit((Math.hypot(dx, dy) / Math.max(l.size, 1e-6) - 1) / (2 * Math.max(l.feather, 1e-3)) + 0.5))
    } else {
      const angle = ((l.angle ?? 0) * Math.PI) / 180
      weight = 1 - smooth(unit((-Math.sin(angle) * dx + Math.cos(angle) * dy) / Math.max(l.size, 1e-6) + 0.5))
    }
    return sum + weight * l.stops
  }, 0)
}

/** Lane amounts [i·4 + lane] → XYZ (D50, media white Y = 1) with w = 1. */
export function enlargeReference(amount: ArrayLike<number>, width: number, height: number, region: Region, p: CompiledPrint): Float64Array {
  const { film } = p
  const out = new Float64Array(width * height * 4)
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const at = (j * width + i) * 4
      const exposure = [0, 0, 0]
      for (let b = 0; b < 36; b++) {
        let D = film.dmin[b]
        for (let lane = 0; lane < 4; lane++) D += amount[at + lane] * film.dyes[b * 4 + lane]
        const T = 10 ** -D
        for (let k = 0; k < 3; k++) exposure[k] += p.expose[b * 4 + k] * T
      }
      const stops = p.darkening * localStops(p.local, region, region.x + (i + 0.5) * region.scale, region.y + (j + 0.5) * region.scale)
      const amounts = exposure.map((e, k) => {
        const logE = Math.log10(Math.max(e * 2 ** stops + p.flash[k], 1e-30))
        const x = unit((logE - p.curveFrom) / p.curveStep / (CURVE_STEPS - 1)) * (CURVE_STEPS - 1)
        const n = Math.min(CURVE_STEPS - 2, Math.floor(x))
        return p.curves[n * 4 + k] + (x - n) * (p.curves[(n + 1) * 4 + k] - p.curves[n * 4 + k])
      })
      for (let b = 0; b < 36; b++) {
        const D = amounts.reduce((s, q, k) => s + q * p.dyes[b * 4 + k], p.dmin[b])
        const R = 10 ** -D + p.flare
        for (let c = 0; c < 3; c++) out[at + c] += p.view[b * 4 + c] * R
      }
      out[at + 3] = 1
    }
  }
  return out
}
