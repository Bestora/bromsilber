/**
 * Light scatter in the emulsion as two Gaussians per layer: (1 − w)·G(core) + w·G(wide), sigmas in µm on the film.
 * Its modulation transfer function is (1 − w)·exp(−2π²σc²ν²) + w·exp(−2π²σw²ν²).
 */
import type { Points } from '../types/common.ts'
import type { Emulsion } from '../types/film.ts'

export type Scatter = Emulsion['scatter']

const gaussianMtf = (sigmaUm: number, cyclesPerUm: number) => Math.exp(-2 * (Math.PI * sigmaUm * cyclesPerUm) ** 2)

/** Response 0..1 of the scatter model at a spatial frequency in cycles/mm. */
export function mtfOf(scatter: Scatter, cyclesPerMm: number): number {
  const nu = cyclesPerMm / 1000
  return (1 - scatter.wideWeight) * gaussianMtf(scatter.coreUm, nu) + scatter.wideWeight * gaussianMtf(scatter.wideUm, nu)
}

/**
 * Least-squares fit of the model to a published MTF curve as [cycles/mm, response in percent].
 * Responses above 100 % are adjacency effects of development, which the simulation produces itself, so only the part
 * of the curve from where it has fallen back to 100 % is used. A core sigma far below 1 µm stands for light that is
 * hardly scattered at all.
 */
export function scatterFromMtf(points: Points): Scatter {
  let start = 0
  points.forEach(([, percent], i) => { if (percent > 100) start = i + 1 })
  const data = points.slice(start).map(([cycles, percent]) => ({ nu: cycles / 1000, mtf: percent / 100 }))
  if (data.length < 3) throw new Error('scatterFromMtf: need at least 3 points at or below 100 %')

  // For fixed sigmas the best weight is a linear least-squares problem, so only the two sigmas have to be searched.
  const fit = (coreUm: number, wideUm: number) => {
    let ab = 0, bb = 0
    const terms = data.map(({ nu, mtf }) => {
      const core = gaussianMtf(coreUm, nu)
      const slope = gaussianMtf(wideUm, nu) - core
      ab += slope * (mtf - core)
      bb += slope * slope
      return [mtf - core, slope]
    })
    const wideWeight = bb > 0 ? Math.min(1, Math.max(0, ab / bb)) : 0
    return { coreUm, wideUm, wideWeight, error: terms.reduce((s, [rest, slope]) => s + (rest - wideWeight * slope) ** 2, 0) }
  }

  // Grid in (ln core, ln wide/core), then zoom in around the best cell.
  let lo = [Math.log(0.1), 0]
  let hi = [Math.log(40), Math.log(30)]
  let best = fit(1, 3)
  for (let round = 0; round < 5; round++) {
    const cells = 32
    const step = lo.map((v, k) => (hi[k] - v) / cells)
    for (let i = 0; i <= cells; i++) {
      for (let j = 0; j <= cells; j++) {
        const core = Math.exp(lo[0] + i * step[0])
        const trial = fit(core, core * Math.exp(lo[1] + j * step[1]))
        if (trial.error < best.error) best = trial
      }
    }
    const centre = [Math.log(best.coreUm), Math.log(best.wideUm / best.coreUm)]
    lo = centre.map((c, k) => (k === 1 ? Math.max(0, c - 2 * step[k]) : c - 2 * step[k]))
    hi = centre.map((c, k) => c + 2 * step[k])
  }
  // All weight on one side means the curve is a single Gaussian: say so instead of returning an unused second sigma.
  if (best.wideWeight > 0.999) return { coreUm: best.wideUm, wideUm: best.wideUm, wideWeight: 0 }
  if (best.wideWeight < 0.001) return { coreUm: best.coreUm, wideUm: best.coreUm, wideWeight: 0 }
  return { coreUm: best.coreUm, wideUm: best.wideUm, wideWeight: best.wideWeight }
}
