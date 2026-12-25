/**
 * Latent image statistics: how likely a crystal becomes developable and what that means for a whole population.
 * Formulas: docs/PHYSICS.md section 3.
 */
import { LOG_H } from '../contracts.ts'
import { normalNodes } from '../math/special.ts'

/** Photons per µm² and lux·second that a spectrum delivers, per nm. Spectrum L has ∫ L·ȳ dλ = 1 (so it carries 1/683 W/m² per lux). */
export const photonsPerNm = (powerPerLux: number, nm: number): number => ((powerPerLux / 683) * nm * 1e-9) / 1.98644586e-25 / 1e12

export const logHAt = (i: number): number => LOG_H.min + ((LOG_H.max - LOG_H.min) * i) / (LOG_H.count - 1)

/** Below this exposure time / state lifetime the single atom practically never decays in time to matter. */
const NO_DECAY = 1e-9

/**
 * The single silver atom decays with lifetime τ and leaves an empty crystal, so the next photon starts again. With `ratio` = t/τ the
 * time until two atoms sit together is distributed exactly like Exp(µ/s) + Exp(µ·s) (in units of the exposure time t).
 * The literal per-crystal test therefore only changes the weight of the first two random numbers:
 *
 *     developable  ⇔  u₁^s · u₂^(1/s) · u₃ ⋯ u_n  ≥  e^(−µ)
 *
 * s = 1 without decay; s → ratio/µ in very weak light. Only meaningful for µ > 0 and thresholds of at least two atoms.
 */
export function reciprocityStretch(mu: number, ratio: number): number {
  const q = ratio / (2 * mu)
  return 1 + q + Math.sqrt(q * (q + 2))
}

/**
 * P(n, µ) for whole n: the probability that a Poisson variable with mean µ is at least n. The same as `gammaP` of math/special, but
 * several times faster for the small whole numbers needed here, with full relative accuracy when it is small.
 */
function atLeast(n: number, mu: number): number {
  if (n <= 0) return 1
  if (!(mu > 0)) return 0
  if (mu > 700 + 4 * n) return 1
  let term = Math.exp(-mu)
  let sum = 0
  if (mu < n) {
    for (let k = 1; k <= n; k++) term *= mu / k
    for (let k = n + 1; term > sum * 1e-15; k++) { sum += term; term *= mu / k }
    return sum
  }
  for (let k = 0; k < n; k++) { sum += term; term *= mu / (k + 1) }
  return 1 - sum
}

/** Gauss–Legendre nodes and weights on (0, 1). */
function legendreNodes(count: number): { x: number; w: number }[] {
  return Array.from({ length: count }, (_, i) => {
    let z = Math.cos((Math.PI * (i + 0.75)) / (count + 0.5))
    let slope = 0
    for (let it = 0; it < 8; it++) {
      let p = 1, previous = 0
      for (let k = 1; k <= count; k++) [p, previous] = [((2 * k - 1) * z * p - (k - 1) * previous) / k, p]
      slope = (count * (z * p - previous)) / (z * z - 1)
      z -= p / slope
    }
    return { x: (1 - z) / 2, w: 1 / ((1 - z * z) * slope * slope) }
  })
}
const QUADRATURE = legendreNodes(20)

/** P(developable) for a whole number of atoms n within one exposure: P(Exp(µ/s) + Exp(µ·s) + Gamma(n − 2, µ) ≤ 1). */
function developableWhole(mu: number, n: number, ratio: number): number {
  // P ≤ µ, so there is nothing to compute in next to no light (and q below would overflow).
  if (!(mu > 1e-50)) return 0
  if (n < 2 || !(ratio > NO_DECAY)) return atLeast(n, mu)
  const q = ratio / (2 * mu)
  const excess = q + Math.sqrt(q * (q + 2)) // s − 1
  const slow = mu / (1 + excess)
  const fast = mu * (1 + excess)
  // Every wait is over long before the exposure ends.
  if (slow > 40 && mu > 40 + 4 * n) return 1
  const m = n - 2
  const gap = mu - slow
  // P(Exp(slow) + Gamma(m, µ) ≤ T), in closed form.
  const rest = (T: number): number =>
    m === 0 ? -Math.expm1(-slow * T) : atLeast(m, mu * T) - Math.exp(-slow * T) * (mu / gap) ** m * atLeast(m, gap * T)
  // The second exponential is integrated numerically; after 32 of its mean times nothing is left of it.
  const span = Math.min(1, 32 / fast)
  let sum = 0
  for (const { x, w } of QUADRATURE) sum += w * Math.exp(-fast * span * x) * rest(1 - span * x)
  return Math.min(1, Math.max(0, fast * span * sum))
}

/**
 * Probability that a crystal with mean photon count µ becomes developable when the exposure lasts `ratio` times the lifetime of the
 * one-atom state. A fractional threshold n = k + f means: with probability f one more photon is needed.
 */
export function developableSlow(mu: number, threshold: number, ratio: number): number {
  const k = Math.floor(threshold)
  const f = threshold - k
  const low = developableWhole(mu, k, ratio)
  return f > 0 ? (1 - f) * low + f * developableWhole(mu, k + 1, ratio) : low
}

/** P(n, µ): the same without reciprocity failure. */
export const developable = (mu: number, threshold: number): number => developableSlow(mu, threshold, 0)

interface Table {
  /** ln µ of the first interval. */
  from: number
  step: number
  /** Samples at from − step, from, …: one extra on both sides for the cubic interpolation. */
  values: Float64Array
}

function buildTable(threshold: number, ratio: number): Table {
  const n = Math.max(1, Math.floor(threshold))
  // P ≤ µ^n/n!, so below `from` it is smaller than 1e-9. Beyond `to` every crystal develops to better than 1e-7.
  let factorial = 1
  for (let k = 2; k <= n; k++) factorial *= k
  const from = Math.log(1e-9 * factorial) / n
  const to = Math.log(Math.max(n + 7 * Math.sqrt(n + 1) + 20, 44 + 5 * Math.sqrt(ratio)))
  // The rise of P(n, µ) gets steeper in ln µ with 1/√n.
  const intervals = Math.ceil(((to - from) * Math.sqrt(n + 1)) / 0.1)
  const step = (to - from) / intervals
  const values = Float64Array.from({ length: intervals + 3 }, (_, i) => developableSlow(Math.exp(from + (i - 1) * step), threshold, ratio))
  return { from, step, values }
}

/** Tables by threshold, then by ratio. */
const tables = new Map<number, Map<number, Table>>()

function tableFor(threshold: number, ratio: number): Table {
  let byRatio = tables.get(threshold)
  if (!byRatio) {
    if (tables.size > 100) tables.clear()
    tables.set(threshold, (byRatio = new Map()))
  }
  let table = byRatio.get(ratio)
  if (!table) {
    if (byRatio.size > 100) byRatio.clear()
    byRatio.set(ratio, (table = buildTable(threshold, ratio)))
  }
  return table
}

/** Probability at ln µ, cubic interpolation in the table (error below 2e-5). */
function lookUp({ from, step, values }: Table, lnMu: number): number {
  const x = (lnMu - from) / step
  if (!(x > 0)) return 0
  if (x >= values.length - 3) return 1
  const i = Math.floor(x)
  const t = x - i
  const a = values[i], b = values[i + 1], c = values[i + 2], d = values[i + 3]
  // Catmull–Rom spline through b and c.
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
}

/** Same as `developableSlow`, from a table over ln µ. Built once per threshold and ratio. */
export function developableTable(threshold: number, ratio: number): (mu: number) => number {
  const table = tableFor(threshold, ratio)
  return mu => (mu > 0 ? lookUp(table, Math.log(mu)) : 0)
}

export interface PopulationNumbers {
  /** crystals per µm² */
  coverage: number
  medianUm: number
  /** ln-sigma of the log-normal diameter distribution */
  spread: number
  /** ln-sigma of the quantum efficiency, independent of the size; default 0 */
  efficiencySpread?: number
  /** µ = H · scale · δ² */
  scale: number
  threshold: number
  /** exposure time / lifetime */
  ratio: number
  /** density·µm² of a developed crystal of median size */
  density: number
}

const { z: NODES, w: WEIGHTS } = normalNodes(33, 4)

/**
 * Mean density X(H) and variance × area V(H) of one population if every developable crystal develops.
 * Weighting a log-normal by area (or area²) is the same distribution shifted by 2σ (or 4σ) in z, times e^(2σ²) (or e^(8σ²)). Using
 * that identity keeps the large crystals in the integral and makes X and V reach `populationLimit` exactly.
 */
export function populationResponse(p: PopulationNumbers, exposure: number): { mean: number; variance: number } {
  const table = tableFor(p.threshold, p.ratio)
  const median = Math.log(exposure * p.scale * p.medianUm * p.medianUm)
  const s2 = p.spread * p.spread
  // µ ∝ area × efficiency, both log-normal and independent; the weights w and w² depend on the area only.
  const sigma = Math.hypot(2 * p.spread, p.efficiencySpread ?? 0)
  let mean = 0
  let variance = 0
  for (let i = 0; i < NODES.length; i++) {
    const lnMu = median + sigma * NODES[i]
    mean += WEIGHTS[i] * lookUp(table, lnMu + 4 * s2)
    variance += WEIGHTS[i] * lookUp(table, lnMu + 8 * s2)
  }
  const limit = populationLimit(p)
  return { mean: limit.mean * mean, variance: limit.variance * variance }
}

/** Upper limits: every crystal develops. */
export function populationLimit(p: Pick<PopulationNumbers, 'coverage' | 'density' | 'spread'>): { mean: number; variance: number } {
  const s2 = p.spread * p.spread
  return { mean: p.coverage * p.density * Math.exp(2 * s2), variance: p.coverage * p.density * p.density * Math.exp(8 * s2) }
}
