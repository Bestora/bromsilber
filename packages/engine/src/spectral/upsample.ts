import type { Xy } from '../types/common.ts'
import { GRID, GRID_STEP, integrate } from './grid.ts'
import { observer } from './tables.ts'

/** Error of the tristimulus values (Y = 1) at which the Newton iteration stops. */
const TOLERANCE = 1e-7
/**
 * What is warm keeps getting brighter towards the red end: skin, wood, earth and incandescent light alike. Rise of log L / L_ref per grid
 * step from this wavelength on, and how far in x from white it takes to count in full. Measured, see docs/PHYSICS.md section 1.
 */
const WARM = { rise: 0.02, from: 600, within: 0.03 }

/** Tristimulus values of a spectrum on GRID (no scaling). */
export const tristimulus = (spectrum: ArrayLike<number>): [number, number, number] => [
  integrate(spectrum, observer.x), integrate(spectrum, observer.y), integrate(spectrum, observer.z),
]

export function chromaticity(spectrum: ArrayLike<number>): Xy {
  const [X, Y, Z] = tristimulus(spectrum)
  const s = X + Y + Z
  return [X / s, Y / s]
}

/** Closed polygon of the spectral locus; the closing edge is the purple line. */
export const LOCUS: readonly Xy[] = GRID.map((_, i) => {
  const s = observer.x[i] + observer.y[i] + observer.z[i]
  return [observer.x[i] / s, observer.y[i] / s]
})

/** Part of the way from the white point to the locus that noise is kept away from it. */
export const LOCUS_MARGIN = 0.01

/** Pull a chromaticity towards the white point until it is inside the spectral locus, at least `margin` of the way back from its edge. */
export function clampToLocus(xy: Xy, white: Xy, margin = LOCUS_MARGIN): Xy {
  const dx = xy[0] - white[0], dy = xy[1] - white[1]
  // Where the ray white + t·(dx, dy) leaves the locus: the nearest crossing with one of its edges.
  let exit = Infinity
  for (let i = 0, j = LOCUS.length - 1; i < LOCUS.length; j = i++) {
    const ex = LOCUS[i][0] - LOCUS[j][0], ey = LOCUS[i][1] - LOCUS[j][1]
    const rx = LOCUS[j][0] - white[0], ry = LOCUS[j][1] - white[1]
    const det = dx * ey - dy * ex
    if (det === 0) continue
    const t = (rx * ey - ry * ex) / det
    const s = (rx * dy - ry * dx) / det
    // The tolerance keeps a ray through a corner from slipping between its two edges by rounding.
    if (t > 0 && s >= -1e-9 && s <= 1 + 1e-9 && t < exit) exit = t
  }
  const t = (1 - margin) * exit
  return t >= 1 ? xy : [white[0] + t * dx, white[1] + t * dy]
}

/** A solved spectrum: z = log(L / L_ref) on GRID, and the multipliers of its three tristimulus conditions. */
export interface Shape {
  z: Float64Array
  multipliers: [number, number, number]
}

/**
 * The flattest spectra relative to one reference illuminant: of all L = L_ref·exp(z) with a given chromaticity the one whose z has the
 * smallest sum of squared steps from one wavelength to the next. `fit` solves for z by Newton's method, `write` puts L on GRID, scaled to
 * ∫ L·ȳ dλ = 1.
 *
 * Where the observer sees nothing, a step costs without helping, so z runs level into both ends of the spectrum. Real surfaces do the
 * same: the foliage patch of a ColorChecker reflects at 700 nm still 60 % of what it does at 550 nm. A bell-shaped spectrum goes to
 * zero there instead.
 */
export function spectrumFamily(reference: ArrayLike<number>) {
  const n = GRID.length
  const white = chromaticity(reference)
  const unit = tristimulus(reference)[1]
  /** Tristimulus weights of exp(z), with quadrature and reference multiplied in: the reference itself has Y = 1. */
  const [wx, wy, wz] = [observer.x, observer.y, observer.z].map(cmf =>
    Float64Array.from(GRID, (_, i) => ((i === 0 || i === n - 1 ? 0.5 : 1) * GRID_STEP * reference[i] * cmf[i]) / unit))
  /** Gradient of the wanted rise: −1 at the first step that rises, +1 at the last. */
  const firstRise = GRID.findIndex(nm => nm >= WARM.from)

  /** Right-hand sides of one Newton step, the gradient and the three conditions, solved in place; and the conditions themselves. */
  const g = new Float64Array(n), px = new Float64Array(n), py = new Float64Array(n), pz = new Float64Array(n)
  const bx = new Float64Array(n), by = new Float64Array(n), bz = new Float64Array(n), factor = new Float64Array(n)

  /**
   * One Newton step in place. Returns the largest change of z and the largest error of the conditions before the step. The matrix of
   * second differences is tridiagonal, so one elimination over the wavelengths serves all four right-hand sides. Written out, because a
   * table of colours takes some fifty thousand of these steps.
   */
  function step({ z, multipliers }: Shape, target: number[], rise: number): { change: number; error: number } {
    const [l0, l1, l2] = multipliers
    let ex = -target[0], ey = -target[1], ez = -target[2]
    let before = 0
    for (let i = 0; i < n; i++) {
      const v = Math.exp(z[i])
      const x = (bx[i] = wx[i] * v), y = (by[i] = wy[i] * v), q = (bz[i] = wz[i] * v)
      ex += x
      ey += y
      ez += q
      const pull = l0 * x + l1 * y + l2 * q
      const after = i < n - 1 ? z[i] - z[i + 1] : 0
      let gi = -2 * (before + after) - pull
      if (i === firstRise) gi -= 2 * rise
      if (i === n - 1) gi += 2 * rise
      before = -after
      // Second difference with free ends, twice, plus the curvature of the conditions. The last term keeps a level z solvable.
      const diagonal = (i === 0 || i === n - 1 ? 2 : 4) + pull + 1e-7
      if (i === 0) {
        factor[0] = diagonal
        g[0] = gi
        px[0] = x
        py[0] = y
        pz[0] = q
        continue
      }
      const m = 2 / factor[i - 1]
      const pivot = diagonal - 2 * m
      factor[i] = Math.abs(pivot) < 1e-9 ? 1e-9 : pivot
      g[i] = gi + m * g[i - 1]
      px[i] = x + m * px[i - 1]
      py[i] = y + m * py[i - 1]
      pz[i] = q + m * pz[i - 1]
    }
    // Back substitution, and the three equations for the change of the multipliers on the way.
    let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0, gx = ex, gy = ey, gz = ez
    for (let i = n - 1; i >= 0; i--) {
      const inverse = 1 / factor[i]
      const last = i === n - 1
      const a = (g[i] = (g[i] + (last ? 0 : 2 * g[i + 1])) * inverse)
      const p = (px[i] = (px[i] + (last ? 0 : 2 * px[i + 1])) * inverse)
      const q = (py[i] = (py[i] + (last ? 0 : 2 * py[i + 1])) * inverse)
      const r = (pz[i] = (pz[i] + (last ? 0 : 2 * pz[i + 1])) * inverse)
      xx += bx[i] * p
      xy += bx[i] * q
      xz += bx[i] * r
      yy += by[i] * q
      yz += by[i] * r
      zz += bz[i] * r
      gx += bx[i] * a
      gy += by[i] * a
      gz += bz[i] * a
    }
    const [d0, d1, d2] = solve3([[xx, xy, xz, gx], [xy, yy, yz, gy], [xz, yz, zz, gz]])
    let change = 0
    for (let i = 0; i < n; i++) {
      g[i] -= d0 * px[i] + d1 * py[i] + d2 * pz[i]
      change = Math.max(change, Math.abs(g[i]))
    }
    // Trust region: exp must not run away.
    const length = Math.min(1, 2 / change)
    for (let i = 0; i < n; i++) z[i] += length * g[i]
    multipliers[0] += length * d0
    multipliers[1] += length * d1
    multipliers[2] += length * d2
    return { change, error: Math.max(Math.abs(ex), Math.abs(ey), Math.abs(ez)) }
  }

  function newton([x, y]: Xy, start?: Shape): { shape: Shape; solved: boolean } {
    const target = [x / y, 1, (1 - x - y) / y]
    const u = Math.min(1, Math.max(0, (x - white[0]) / WARM.within))
    const rise = WARM.rise * u * u * (3 - 2 * u)
    const shape: Shape = start ? { z: start.z.slice(), multipliers: [...start.multipliers] } : { z: new Float64Array(n), multipliers: [0, 0, 0] }
    const size = Math.max(...target)
    for (let iteration = 0; iteration < 60; iteration++) {
      const { change, error } = step(shape, target, rise)
      if (!Number.isFinite(change)) break
      // Newton's method squares its error: after a change this small the next one would be far below the tolerance.
      if (error <= 1e3 * TOLERANCE * size && change < 1e-3) return { shape, solved: true }
    }
    return { shape, solved: false }
  }

  return {
    /** Chromaticity of the reference, the member z = 0. */
    white,
    /** The spectrum of a chromaticity inside the locus. A close `start` (a neighbouring colour) saves iterations. */
    fit(target: Xy, start?: Shape): Shape {
      const direct = newton(target, start)
      if (direct.solved) return direct.shape
      // Too far from the start (only near the locus): walk there from white, in more steps each time.
      for (let steps = 8; steps <= 512; steps *= 4) {
        let next: Shape | undefined, solved = true
        for (let k = 1; k <= steps && solved; k++) {
          const t = k / steps
          const at = newton([white[0] + t * (target[0] - white[0]), white[1] + t * (target[1] - white[1])], next)
          next = at.shape
          solved = at.solved
        }
        if (solved) return next!
      }
      throw new RangeError(`no spectrum for the chromaticity ${target}`)
    },
    write({ z }: Shape, out: Float32Array | Float64Array): void {
      let Y = 0
      for (let i = 0; i < n; i++) Y += wy[i] * Math.exp(z[i])
      for (let i = 0; i < n; i++) out[i] = (reference[i] * Math.exp(z[i])) / (Y * unit)
    },
  }
}

/** Solves three equations, each [a, b, c, right-hand side], by elimination with pivoting. */
function solve3(m: number[][]): [number, number, number] {
  for (let k = 0; k < 3; k++) {
    let best = k
    for (let r = k + 1; r < 3; r++) if (Math.abs(m[r][k]) > Math.abs(m[best][k])) best = r
    ;[m[k], m[best]] = [m[best], m[k]]
    for (let r = k + 1; r < 3; r++) {
      const f = m[r][k] / m[k][k]
      for (let c = k; c < 4; c++) m[r][c] -= f * m[k][c]
    }
  }
  const c = m[2][3] / m[2][2]
  const b = (m[1][3] - m[1][2] * c) / m[1][1]
  return [(m[0][3] - m[0][1] * b - m[0][2] * c) / m[0][0], b, c]
}

/**
 * Flattest positive spectrum with the given chromaticity relative to `reference`, scaled so that ∫ L·ȳ dλ = 1.
 * Chromaticities outside the spectral locus are first pulled towards the white of the reference.
 */
export function spectrumForXy(xy: Xy, reference: Float64Array): Float64Array {
  const family = spectrumFamily(reference)
  const out = new Float64Array(GRID.length)
  family.write(family.fit(clampToLocus(xy, family.white)), out)
  return out
}
