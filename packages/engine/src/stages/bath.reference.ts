/** Double-precision reference of stages/bath.ts. */
import type { CompiledFilm, Region } from '../contracts.ts'
import { developedAfter, DEVELOP_STEPS } from '../film/neutral.ts'
import { LANES } from '../types/common.ts'
import { diffuse, discreteGaussian, latentDensity, sampleBilinear, stepVariance, type Plane } from './develop.reference.ts'

export const BATH_STEPS = DEVELOP_STEPS
/**
 * Largest pixel pitch on which the developer is followed, µm. It moves hundreds of µm during development and at least
 * about 40 µm before agitation replaces it, so finer fields are block-averaged first.
 */
export const BATH_PITCH_UM = 40
/** T_agit of normal agitation in units of the standard time, the value film/compile.ts gives to `agitation: 'normal'`. */
export const NORMAL_REPLENISH_TIME = 0.03

/** Side of the pixel blocks that form one cell of the developer grid. */
export const bathBlock = (pitchUm: number): number => Math.max(1, Math.ceil(BATH_PITCH_UM / pitchUm))

/** Developer state of one spot. `used` = 1 − A is the missing developer strength, `usedTime` its integral over time. */
export interface Spot {
  used: number
  usedTime: number
  g: number[]
  inhibitor: number[]
}

export const freshSpot = (): Spot => ({ used: 0, usedTime: 0, g: [0, 0, 0, 0], inhibitor: [0, 0, 0, 0] })

/**
 * One time step at one spot: the film develops with the developer that is there and uses some of it up, agitation brings it back.
 * With consumption proportional to A, dA/dt = (1 − A)/T − λ·A is solved exactly over the step, so A stays within 0…1 for any T.
 */
export function bathStep(film: CompiledFilm, X: ArrayLike<number>, spot: Spot, replenishTime: number, dt: number): void {
  const d = film.development
  const A = 1 - spot.used
  const keep = Math.exp(-dt / d.inhibitorLifetime)
  const g = spot.g.map((before, c) => developedAfter(before, spot.inhibitor, d.inhibition[c], d.rate[c] * A * dt))
  let consumed = 0
  for (let c = 0; c < LANES; c++) {
    consumed += X[c] * (g[c] - spot.g[c])
    spot.inhibitor[c] = spot.inhibitor[c] * keep + X[c] * (g[c] - spot.g[c])
  }
  spot.g = g
  const lambda = (d.exhaustion * consumed) / (Math.max(A, 1e-6) * dt)
  const rate = 1 / replenishTime + lambda
  const equilibrium = lambda / rate
  const decay = Math.exp(-rate * dt)
  spot.usedTime += equilibrium * dt + ((spot.used - equilibrium) * (1 - decay)) / rate
  spot.used = equilibrium + (spot.used - equilibrium) * decay
}

/**
 * Effective development time per lane for the coarse exposure of the whole frame: ∫A dt at each place divided by ∫A dt of an
 * endless even area with the same exposure and normal agitation. The measured characteristic curves were made like that.
 */
export function bathReference(film: CompiledFilm, exposure: Plane, region: Region, steps = BATH_STEPS): Float64Array {
  const d = film.development
  const { width, height } = exposure
  const dt = d.time / steps
  const pitch = region.umPerPixel * region.scale
  const block = bathBlock(pitch)
  const X = latentDensity(film, exposure)

  const bw = Math.ceil(width / block), bh = Math.ceil(height / block)
  const blockX = new Float64Array(bw * bh * LANES)
  for (let j = 0; j < bh; j++)
    for (let i = 0; i < bw; i++) {
      const cols = Math.min(block, width - i * block), rows = Math.min(block, height - j * block)
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++)
          for (let c = 0; c < LANES; c++) blockX[(j * bw + i) * LANES + c] += X[((j * block + y) * width + i * block + x) * LANES + c] / (cols * rows)
    }

  const cells = Array.from({ length: bw * bh }, freshSpot)
  const kernel = discreteGaussian(stepVariance(d.developerUm, dt, pitch * block))
  for (let s = 0; s < steps; s++) {
    cells.forEach((cell, i) => bathStep(film, blockX.subarray(i * LANES, (i + 1) * LANES), cell, d.replenishTime, dt))
    // The developer diffuses; only its strength moves, not what the film has done with it.
    const used = diffuse({ data: Float64Array.from(cells, c => c.used), width: bw, height: bh }, 1, kernel)
    cells.forEach((cell, i) => (cell.used = used[i]))
  }
  const usedTime: Plane = { data: Float64Array.from(cells, c => c.usedTime), width: bw, height: bh }

  const tau = new Float64Array(width * height * LANES)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const even = freshSpot()
      for (let s = 0; s < steps; s++) bathStep(film, X.subarray(i * LANES, (i + 1) * LANES), even, NORMAL_REPLENISH_TIME, dt)
      const here = sampleBilinear(usedTime, 1, (x + 0.5) / block - 0.5, (y + 0.5) / block - 0.5, 0)
      tau.fill(1 + (even.usedTime - here) / (d.time - even.usedTime), i * LANES, (i + 1) * LANES)
    }
  return tau
}
