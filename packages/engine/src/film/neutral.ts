/**
 * What an even area turns into, the CPU reference for the stages: how much dye a lane forms and how noisy it is
 * (docs/PHYSICS.md section 5) and how far development comes (section 4).
 */
import { LOG_H, POPULATION_STRIDE, type CompiledDevelopment, type CompiledFilm, type NeutralScale } from '../contracts.ts'
import { LANES, POPULATIONS_PER_LANE, type Vec4 } from '../types/common.ts'
import { dyeAmount, dyeSlope } from './coupler.ts'
import { populationLimit } from './latent.ts'

/** Value of a [i·columns + column] table on the LOG_H axis at exposure H (linear interpolation in log H). */
export function atExposure(table: Float32Array, exposure: number, column: number, columns = LANES): number {
  const x = ((Math.log10(Math.max(exposure, 1e-30)) - LOG_H.min) / (LOG_H.max - LOG_H.min)) * (LOG_H.count - 1)
  const i = Math.min(LOG_H.count - 2, Math.max(0, Math.floor(x)))
  const f = Math.min(1, Math.max(0, x - i))
  return table[i * columns + column] * (1 - f) + table[(i + 1) * columns + column] * f
}

/* ------------------------------------------------------------------ what a lane forms */

/** Potential of one population, and its variance × area, with every crystal developed. */
export function populationMaximum(film: CompiledFilm, population: number): { mean: number; variance: number } {
  const at = population * POPULATION_STRIDE
  const p = film.populations
  return populationLimit({ coverage: p[at], spread: p[at + 2], density: p[at + 6] })
}

export const couplerOf = (film: CompiledFilm, population: number): number => film.populations[population * POPULATION_STRIDE + 13]

/**
 * Expected potential S of one population (oxidised developer in units of density) and its variance × area, at exposure H and
 * developed fraction g. Negative film counts what developed, reversal film what was left over for the second developer.
 */
export function potentialMoments(film: CompiledFilm, population: number, exposure: number, g: number): { mean: number; variance: number } {
  const d = film.development
  const fog = d.fog[Math.floor(population / POPULATIONS_PER_LANE)]
  const columns = LANES * POPULATIONS_PER_LANE
  const X = atExposure(film.populationLatent, exposure, population, columns)
  const V = atExposure(film.populationVariance, exposure, population, columns)
  const max = populationMaximum(film, population)
  if (film.reversal) {
    // Partial development leaves 1 − g of every developable crystal: V_max − V + (1 − g)²·V.
    const taken = d.partial ? g * (2 - g) : g
    return { mean: (1 - fog) * (max.mean - g * X), variance: (1 - fog) * (max.variance - taken * V) }
  }
  const spread = d.partial ? g * g : g
  return { mean: (1 - fog) * g * X + fog * max.mean, variance: (1 - fog) * spread * V + fog * max.variance }
}

/**
 * Mean lane amounts (before the fog offset) and their variance × area for one exposure and developed fraction. Each population
 * meets its own coupler; the noise is what the slope of d(S) leaves of the noise of S.
 */
export function laneMoments(film: CompiledFilm, exposure: ArrayLike<number>, developed: ArrayLike<number>): { mean: Vec4; variance: Vec4 } {
  const mean: Vec4 = [0, 0, 0, 0]
  const variance: Vec4 = [0, 0, 0, 0]
  for (let s = 0; s < LANES * POPULATIONS_PER_LANE; s++) {
    const lane = Math.floor(s / POPULATIONS_PER_LANE)
    const S = potentialMoments(film, s, exposure[lane], developed[lane])
    const Q = couplerOf(film, s)
    mean[lane] += dyeAmount(S.mean, Q)
    variance[lane] += dyeSlope(S.mean, Q) ** 2 * S.variance
  }
  return { mean, variance }
}

/** Mean lane amounts of the picture: what forms, without the fog that D-min already contains. */
export function laneAmount(film: CompiledFilm, exposure: ArrayLike<number>, developed: ArrayLike<number>): Vec4 {
  const { mean } = laneMoments(film, exposure, developed)
  return mean.map((q, c) => (film.reversal ? q : Math.max(0, q - film.development.fogOffset[c]))) as Vec4
}

/* ------------------------------------------------------------------ kinetics */

export const DEVELOP_STEPS = 24

/**
 * Lengths of the time steps. They grow with the cube of time: the inhibitor builds up within the first few percent of the
 * development, faster still in strongly exposed places, and that is where the steps have to be short.
 */
export function developStepLengths(time: number, steps = DEVELOP_STEPS): number[] {
  return Array.from({ length: steps }, (_, s) => time * (((s + 1) / steps) ** 3 - (s / steps) ** 3))
}

/**
 * One step of ∂g/∂t = k·(1 − g) / (1 + Σ_j B_cj·I_j), exact as long as the inhibitor I stays constant over the step, so it is
 * stable for any step size. `kdt` is rate × developer strength × step length of lane c.
 */
export function developedAfter(g: number, inhibitor: ArrayLike<number>, inhibition: Vec4, kdt: number): number {
  let slow = 1
  for (let j = 0; j < LANES; j++) slow += inhibition[j] * inhibitor[j]
  return 1 - (1 - g) * Math.exp(-kdt / slow)
}

/**
 * One step of development with its inhibitor, ∂I_j/∂t = X_j·∂g_j/∂t − I_j/T_I, at one spot; `g` and `inhibitor` are updated.
 * Second order: a first guess with the inhibitor at the start of the step, then the step again with the mean of both ends. What
 * is released during a step has on average half a step left to decay.
 */
export function developStep(d: CompiledDevelopment, X: ArrayLike<number>, kdt: ArrayLike<number>, dt: number, g: number[], inhibitor: number[]): void {
  const keep = Math.exp(-dt / d.inhibitorLifetime)
  const half = Math.sqrt(keep)
  const after = (present: number[]) => g.map((v, c) => developedAfter(v, present, d.inhibition[c], kdt[c]))
  const left = (now: number[], j: number) => inhibitor[j] * keep + X[j] * (now[j] - g[j]) * half
  const guess = after(inhibitor)
  const now = after(inhibitor.map((v, j) => (v + left(guess, j)) / 2))
  for (let c = 0; c < LANES; c++) {
    inhibitor[c] = left(now, c)
    g[c] = now[c]
  }
}

/** Development of an even area: docs/PHYSICS.md section 4 without sideways diffusion. */
export function developEven(film: CompiledFilm, exposure: Vec4, tau: Vec4 = [1, 1, 1, 1], steps = DEVELOP_STEPS): { developed: Vec4; amount: Vec4 } {
  const d = film.development
  const X = [0, 1, 2, 3].map(c => atExposure(film.latent, exposure[c], c))
  const k = [0, 1, 2, 3].map(c => d.rate[c] * tau[c] * atExposure(d.rateFactor, exposure[c], c))
  const g: Vec4 = [0, 0, 0, 0]
  const inhibitor = [0, 0, 0, 0]
  for (const dt of developStepLengths(d.time, steps)) developStep(d, X, k.map(v => v * dt), dt, g, inhibitor)
  return { developed: g, amount: laneAmount(film, exposure, g) }
}

/** The film's own neutral scale: lane amounts for neutral exposures around mid grey. */
export function neutralScale(film: CompiledFilm): NeutralScale {
  const mid = Math.log10(film.midExposure)
  const logH = Float64Array.from({ length: 256 }, (_, i) => mid - 4.5 + (9 * i) / 255)
  const amount = [0, 1, 2, 3].map(() => new Float64Array(256)) as NeutralScale['amount']
  logH.forEach((lh, i) => {
    const H = 10 ** lh
    developEven(film, [H, H, H, H]).amount.forEach((q, c) => (amount[c][i] = q))
  })
  return { logH, amount }
}
