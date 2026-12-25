/** White points: chromaticity helpers, correlated colour temperature and chromatic adaptation. */
import { apply3, diag3, inv3, mul3 } from '../math/linalg.ts'
import { planck } from '../spectral/tables.ts'
import { chromaticity } from '../spectral/upsample.ts'
import type { Mat3, Vec3, Xy } from '../types/common.ts'

export const xyToXyz = ([x, y]: Xy, Y = 1): Vec3 => [(x / y) * Y, Y, ((1 - x - y) / y) * Y]
export const xyzToXy = ([X, Y, Z]: Vec3): Xy => [X / (X + Y + Z), Y / (X + Y + Z)]

/** CIE 1960 (u, v), the diagram in which colour temperature and Duv are defined. (u', v') = (u, 1.5·v). */
export const xyToUv1960 = ([x, y]: Xy): [number, number] => { const d = -2 * x + 12 * y + 3; return [(4 * x) / d, (6 * y) / d] }
export const uv1960ToXy = ([u, v]: [number, number]): Xy => { const d = 2 * u - 8 * v + 4; return [(3 * u) / d, (2 * v) / d] }

/* ------------------------------------------------------------------ colour temperature */

const locus = (mired: number) => xyToUv1960(chromaticity(planck(1e6 / mired)))

/** Unit normal of the Planckian locus at `mired`, pointing to the green side (positive Duv). */
function locusNormal(mired: number): [number, number] {
  const a = locus(mired - 0.5), b = locus(mired + 0.5)
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  // Towards higher mired the locus runs to +u (red), so the normal to its left points up.
  return [(a[1] - b[1]) / len, (b[0] - a[0]) / len]
}

const MIRED_STEP = 25
/** Coarse locus from 1,000,000 K to 1000 K to find the neighbourhood of the nearest point. Built on first use. */
let coarse: { mired: number; uv: [number, number] }[] | undefined

/** Correlated colour temperature (K) and distance from the Planckian locus in CIE 1960 uv (positive = greenish). */
export function xyToCct(xy: Xy): { cct: number; duv: number } {
  const [u, v] = xyToUv1960(xy)
  const distance = (p: [number, number]) => Math.hypot(u - p[0], v - p[1])
  coarse ??= Array.from({ length: 1000 / MIRED_STEP + 1 }, (_, i) => { const mired = Math.max(1, i * MIRED_STEP); return { mired, uv: locus(mired) } })
  const start = coarse.reduce((best, p) => (distance(p.uv) < distance(best.uv) ? p : best)).mired

  // Golden-section search between the two neighbours of the best coarse point.
  const g = (Math.sqrt(5) - 1) / 2
  let lo = Math.max(1, start - MIRED_STEP), hi = Math.min(1000, start + MIRED_STEP)
  while (hi - lo > 1e-4) {
    const a = hi - g * (hi - lo), b = lo + g * (hi - lo)
    if (distance(locus(a)) < distance(locus(b))) hi = b
    else lo = a
  }
  const mired = (lo + hi) / 2
  const p = locus(mired), n = locusNormal(mired)
  return { cct: 1e6 / mired, duv: (u - p[0]) * n[0] + (v - p[1]) * n[1] }
}

/** Inverse of `xyToCct`. */
export function cctToXy(cct: number, duv = 0): Xy {
  const mired = 1e6 / cct
  const p = locus(mired), n = locusNormal(mired)
  return uv1960ToXy([p[0] + duv * n[0], p[1] + duv * n[1]])
}

/* ------------------------------------------------------------------ adaptation */

/** XYZ → sharpened cone responses. CAT16 (Li et al. 2017). */
export const CAT16: Mat3 = [0.401288, 0.650173, -0.051461, -0.250268, 1.204414, 0.045854, -0.002079, 0.048952, 0.953127]
/** XYZ → sharpened cone responses, linear Bradford as ICC profiles use it. */
export const BRADFORD: Mat3 = [0.8951, 0.2664, -0.1614, -0.7502, 1.7135, 0.0367, 0.0389, -0.0685, 1.0296]

/** Von Kries adaptation (complete): XYZ seen under white `from` → the corresponding colour under white `to`. Keeps the luminance of the white. */
export function adaptationMatrix(from: Xy, to: Xy, cone: Mat3 = CAT16): Mat3 {
  const a = apply3(cone, xyToXyz(from))
  const b = apply3(cone, xyToXyz(to))
  return mul3(inv3(cone), mul3(diag3([b[0] / a[0], b[1] / a[1], b[2] / a[2]]), cone))
}
