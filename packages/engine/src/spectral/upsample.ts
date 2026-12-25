import type { Xy } from '../types/common.ts'
import { GRID, GRID_STEP, integrate } from './grid.ts'
import { observer } from './tables.ts'

/** Wavelength coordinate u = (λ − 560 nm) / 100 nm of docs/PHYSICS.md section 1. */
const U = Float64Array.from(GRID, nm => (nm - 560) / 100)
const FIRST = U[0], LAST = U[U.length - 1]
/** Chromaticity error at which the Newton iteration stops. */
const TOLERANCE = 1e-7
/** Largest |a2|: a band of about 2 nm sigma, narrower than the grid resolves. */
const A2_LIMIT = 2000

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

export type Coefficients = [a1: number, a2: number]

/**
 * The spectra reference·exp(a1·u + a2·u²) of one reference illuminant: `fit` finds the member with a chromaticity inside the
 * locus, `write` puts its values on GRID, scaled to ∫ L·ȳ dλ = 1.
 */
export function spectrumFamily(reference: ArrayLike<number>) {
  const n = U.length
  // Quadrature weights of X, Y and X + Y + Z with the reference already multiplied in.
  const wx = new Float64Array(n), wy = new Float64Array(n), ws = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const w = (i === 0 || i === n - 1 ? 0.5 : 1) * GRID_STEP * reference[i]
    wx[i] = w * observer.x[i]
    wy[i] = w * observer.y[i]
    ws[i] = w * (observer.x[i] + observer.y[i] + observer.z[i])
  }
  const white = chromaticity(reference)

  /** exp(a1·u + a2·u²) on GRID, divided by its largest sample: filled by `exponential`. */
  const e = new Float64Array(n)

  /**
   * The exponent has a constant second difference on an even grid, so two multiplications per sample replace exp. Starting at
   * the largest sample and walking outwards nothing can overflow.
   */
  function exponential(a1: number, a2: number): void {
    const h = U[1] - U[0]
    const at = a2 < 0
      ? Math.round((Math.min(LAST, Math.max(FIRST, -a1 / (2 * a2))) - FIRST) / h)
      : LAST * (a1 + a2 * LAST) > FIRST * (a1 + a2 * FIRST) ? n - 1 : 0
    const q = Math.exp(2 * a2 * h * h)
    e[at] = 1
    for (let i = at + 1, r = Math.exp(h * (a1 + a2 * (2 * U[at] + h))); i < n; i++, r *= q) e[i] = e[i - 1] * r
    for (let i = at - 1, r = Math.exp(-h * (a1 + a2 * (2 * U[at] - h))); i >= 0; i--, r *= q) e[i] = e[i + 1] * r
  }

  /** Chromaticity and its Jacobian with respect to (a1, a2): moments of one pass over the spectrum. */
  function moments(a1: number, a2: number) {
    exponential(a1, a2)
    let X = 0, X1 = 0, X2 = 0, Y = 0, Y1 = 0, Y2 = 0, S = 0, S1 = 0, S2 = 0
    for (let i = 0; i < n; i++) {
      const u = U[i], v = e[i], vu = v * u, vuu = vu * u
      X += wx[i] * v; X1 += wx[i] * vu; X2 += wx[i] * vuu
      Y += wy[i] * v; Y1 += wy[i] * vu; Y2 += wy[i] * vuu
      S += ws[i] * v; S1 += ws[i] * vu; S2 += ws[i] * vuu
    }
    const x = X / S, y = Y / S
    return { x, y, xa1: (X1 - x * S1) / S, xa2: (X2 - x * S2) / S, ya1: (Y1 - y * S1) / S, ya2: (Y2 - y * S2) / S }
  }

  /** Damped Newton iteration from `start`. */
  function newton(target: Xy, start: Coefficients): { a: Coefficients; error: number } {
    let [a1, a2] = start
    let m = moments(a1, a2)
    let error = Math.hypot(m.x - target[0], m.y - target[1])
    for (let iteration = 0; iteration < 40 && error > TOLERANCE; iteration++) {
      const fx = m.x - target[0], fy = m.y - target[1]
      const det = m.xa1 * m.ya2 - m.xa2 * m.ya1
      let d1 = (fy * m.xa2 - fx * m.ya2) / det
      let d2 = (fx * m.ya1 - fy * m.xa1) / det
      if (!Number.isFinite(d1 + d2)) break
      // Trust region that grows with the coefficients: narrow bands need large ones.
      const limit = 2 + 0.5 * Math.hypot(a1, a2)
      const shrink = Math.min(1, limit / Math.hypot(d1, d2))
      d1 *= shrink
      d2 *= shrink
      let improved = false
      for (let step = 1; step > 1e-3 && !improved; step /= 2) {
        const b1 = a1 + step * d1, b2 = Math.max(-A2_LIMIT, Math.min(A2_LIMIT, a2 + step * d2))
        const trial = moments(b1, b2)
        const e = Math.hypot(trial.x - target[0], trial.y - target[1])
        if (e < error) { a1 = b1; a2 = b2; m = trial; error = e; improved = true }
      }
      if (!improved) break
    }
    return { a: [a1, a2], error }
  }

  return {
    /** Chromaticity of the reference, the member a1 = a2 = 0. */
    white,
    /** Coefficients for a chromaticity inside the locus. A close `start` (a neighbouring colour) saves iterations. */
    fit(target: Xy, start: Coefficients = [0, 0]): Coefficients {
      let best = newton(target, start)
      // Too far from the start (only near the locus of extreme illuminants): walk there from white, in more steps each time.
      for (let steps = 8; !(best.error <= TOLERANCE) && steps <= 512; steps *= 4) {
        let next = { a: [0, 0] as Coefficients, error: Infinity }
        for (let k = 1; k <= steps; k++) {
          const t = k / steps
          next = newton([white[0] + t * (target[0] - white[0]), white[1] + t * (target[1] - white[1])], next.a)
        }
        if (!(best.error <= next.error)) best = next
      }
      return best.a
    },
    write([a1, a2]: Coefficients, out: Float32Array | Float64Array): void {
      exponential(a1, a2)
      let Y = 0
      for (let i = 0; i < n; i++) Y += wy[i] * e[i]
      for (let i = 0; i < n; i++) out[i] = (reference[i] * e[i]) / Y
    },
  }
}

/**
 * Smoothest positive spectrum with the given chromaticity: reference · exp(a0 + a1·u + a2·u²), scaled so that ∫ L·ȳ dλ = 1.
 * Chromaticities outside the spectral locus are first pulled towards the white of the reference.
 */
export function spectrumForXy(xy: Xy, reference: Float64Array): Float64Array {
  const family = spectrumFamily(reference)
  const out = new Float64Array(GRID.length)
  family.write(family.fit(clampToLocus(xy, family.white)), out)
  return out
}
