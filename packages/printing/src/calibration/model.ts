/**
 * Forward model of a printer: sent RGB → colour on paper. A cubic polynomial in the ink amounts carries the overall shape and the
 * extrapolation; a 9³ lattice with a curvature penalty takes what is left (dot gain kinks, ink interactions). Both work on
 * v = f(XYZ / D50), the CIE companding, in which L*a*b* is a linear combination and errors are roughly perceptual.
 */
import type { Vec3 } from '@bromsilber/engine/types/common'
import { D50, labF } from './color.ts'
import { NormalEquations } from './linear.ts'

export interface Sample {
  /** Sent to the printer, 0..1. */
  rgb: Vec3
  /** Measured, XYZ D50 relative to the paper white. */
  xyz: Vec3
}

export type Forward = (r: number, g: number, b: number) => Vec3

export const toModelSpace = (xyz: Vec3): Vec3 => [labF(xyz[0] / D50[0]), labF(xyz[1]), labF(xyz[2] / D50[2])]
export const modelLab = (v: Vec3): Vec3 => [116 * v[1] - 16, 500 * (v[0] - v[1]), 200 * (v[1] - v[2])]

const NODES = 9
const STEP = NODES - 1

/** The 20 monomials up to degree 3 of the ink amounts c, m, y = 1 − r, g, b. */
function polynomial(r: number, g: number, b: number): number[] {
  const c = 1 - r, m = 1 - g, y = 1 - b
  return [1, c, m, y, c * c, m * m, y * y, c * m, c * y, m * y, c * c * c, m * m * m, y * y * y,
    c * c * m, c * c * y, m * m * c, m * m * y, y * y * c, y * y * m, c * m * y]
}

/** Trilinear weights of the eight lattice nodes around a position. */
function cell(r: number, g: number, b: number, indices: Int32Array, weights: Float64Array): void {
  const at = (v: number) => {
    const x = Math.min(1, Math.max(0, v)) * STEP
    const i = Math.min(STEP - 1, Math.floor(x))
    return [i, x - i]
  }
  const [i, u] = at(r), [j, v] = at(g), [k, w] = at(b)
  for (let n = 0; n < 8; n++) {
    const di = n >> 2, dj = (n >> 1) & 1, dk = n & 1
    indices[n] = (i + di) * NODES * NODES + (j + dj) * NODES + k + dk
    weights[n] = (di ? u : 1 - u) * (dj ? v : 1 - v) * (dk ? w : 1 - w)
  }
}

/** A linear demand on the lattice, one channel: Σ weights·x[indices] = value. */
interface Constraint {
  indices: number[]
  weights: number[]
  value: number
}

/** Longest reach of one equation: the two grey points of a constraint can lie in neighbouring cells. */
const BAND = 2 * (NODES * NODES + NODES + 1)

function fitLattice(samples: Sample[], residuals: Vec3[], smoothness: number, constraints: Constraint[]): Float64Array[] {
  const system = new NormalEquations(NODES ** 3, 3, BAND)
  const indices = new Int32Array(8), weights = new Float64Array(8)
  samples.forEach((s, i) => {
    cell(s.rgb[0], s.rgb[1], s.rgb[2], indices, weights)
    system.add(indices, weights, residuals[i])
  })
  const zero = [0, 0, 0]
  for (let i = 0; i < NODES; i++) {
    for (let j = 0; j < NODES; j++) {
      for (let k = 0; k < NODES; k++) {
        const n = i * NODES * NODES + j * NODES + k
        for (const [position, stride] of [[i, NODES * NODES], [j, NODES], [k, 1]]) {
          if (position > 0 && position < STEP) system.add([n - stride, n, n + stride], [1, -2, 1], zero, smoothness)
        }
        system.add([n], [1], zero, 1e-5)
      }
    }
  }
  for (const c of constraints) system.add(c.indices, c.weights, [c.value, c.value, c.value], 1e4)
  return system.solve()
}

const GREYS = 32
/** Smallest rise of f(Y) per 1/32 of input, about a third of a unit of L*. */
const MIN_RISE = 0.0025

/**
 * Refits the luminance channel until sending a lighter grey never predicts a darker print. Measurement noise and shadows can ask for that,
 * and inverting such a model would make jumps in the correction table.
 */
function riseAlongGreys(
  base: Forward,
  samples: Sample[],
  residuals: Vec3[],
  smoothness: number,
  free: Float64Array,
): Float64Array {
  const indices = new Int32Array(8), weights = new Float64Array(8)
  const grey = (t: number, lattice: Float64Array) => {
    cell(t, t, t, indices, weights)
    return weights.reduce((s, w, n) => s + w * lattice[indices[n]], base(t, t, t)[1])
  }
  const constraints = new Map<number, Constraint>()
  let lattice = free
  for (let round = 0; round < 8; round++) {
    const before = constraints.size
    for (let i = 0; i < GREYS; i++) {
      const t = i / GREYS, u = (i + 1) / GREYS
      if (grey(u, lattice) - grey(t, lattice) >= 0.5 * MIN_RISE || constraints.has(i)) continue
      cell(u, u, u, indices, weights)
      const upper = { indices: [...indices], weights: [...weights] }
      cell(t, t, t, indices, weights)
      constraints.set(i, {
        indices: [...upper.indices, ...indices],
        weights: [...upper.weights, ...weights.map(w => -w)],
        // The demand is on the lattice part, so the trend's share of the rise is subtracted.
        value: MIN_RISE - (base(u, u, u)[1] - base(t, t, t)[1]),
      })
    }
    if (constraints.size === before) break
    lattice = fitLattice(samples, residuals, smoothness, [...constraints.values()])[1]
  }
  return lattice
}

export function fitForward(samples: Sample[], smoothness: number): Forward {
  if (samples.length < 24) throw new Error('at least 24 different patches are needed to fit a printer')
  const targets = samples.map(s => toModelSpace(s.xyz))
  const trendSystem = new NormalEquations(20, 3)
  const all = Array.from({ length: 20 }, (_, i) => i)
  samples.forEach((s, i) => trendSystem.add(all, polynomial(...s.rgb), targets[i]))
  for (const i of all.slice(1)) trendSystem.add([i], [1], [0, 0, 0], i < 4 ? 1e-6 : 1e-3)
  const trend = trendSystem.solve()
  const base = (r: number, g: number, b: number): Vec3 => {
    const p = polynomial(r, g, b)
    const out: Vec3 = [0, 0, 0]
    for (let k = 0; k < 3; k++) for (let i = 0; i < 20; i++) out[k] += p[i] * trend[k][i]
    return out
  }
  const residuals = samples.map((s, i) => base(...s.rgb).map((v, k) => targets[i][k] - v) as Vec3)

  const lattice = fitLattice(samples, residuals, smoothness, [])
  // Only luminance takes the constrained solution; the colour channels keep the free one.
  lattice[1] = riseAlongGreys(base, samples, residuals, smoothness, lattice[1])

  const indices = new Int32Array(8), weights = new Float64Array(8)
  return (r, g, b) => {
    const out = base(r, g, b)
    cell(r, g, b, indices, weights)
    for (let k = 0; k < 3; k++) for (let n = 0; n < 8; n++) out[k] += weights[n] * lattice[k][indices[n]]
    return out
  }
}
