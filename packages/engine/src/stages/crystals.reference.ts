/** Double-precision mirror of `crystal-wgsl.ts` and `crystals.ts`, one field pixel at a time. */
import type { CompiledFilm, Region } from '../contracts.ts'
import { dyeAmount, dyeSlope } from '../film/coupler.ts'
import { reciprocityStretch } from '../film/latent.ts'
import { laneMoments, potentialMoments } from '../film/neutral.ts'
import { hash, pcg, unit } from '../math/rng.ts'
import type { Vec4 } from '../types/common.ts'
import { grainArea } from './crystals.ts'
import { LIGHT_BINS, LIGHT_OFFSET, MANY_GRAINS, MAX_GAP, NEGLIGIBLE_TERM, NO_DECAY, POISSON_EXACT_BELOW, SALT_COUNT, SALT_SHAPE, SIZE_BINS, SURE_GAPS, countBound, populationsOf, sizeTable, type Population } from './crystal-wgsl.ts'

export const cellKey = (seed: number, cellX: number, cellY: number, population: number): number => hash(seed, cellX, cellY, population)

function normal(h: number): number {
  return Math.sqrt(-2 * Math.log(unit(h))) * Math.cos(2 * Math.PI * unit(pcg((h ^ 0x5bd1e995) >>> 0)))
}

export function poissonCount(h: number, mean: number, bound: number): number {
  if (mean < POISSON_EXACT_BELOW) {
    const u = unit(h)
    let p = Math.exp(-mean), sum = p, k = 0
    while (u > sum && k < bound && (k < mean || p > NEGLIGIBLE_TERM)) { k++; p *= mean / k; sum += p }
    return k
  }
  const z = normal(h)
  return Math.min(bound, Math.floor(Math.max(0, mean + Math.sqrt(mean) * z + (z * z - 1) / 6 + 0.5)))
}

export const crystalCount = (key: number, mean: number, bound = countBound(mean)): number => poissonCount(pcg((key ^ SALT_COUNT) >>> 0), mean, bound)

export const crystalWord = (key: number, k: number): number => pcg((key + k) >>> 0)

export function crystalDevelopment(word: number, mu: number, threshold: number, ratio: number, fog: number, g: number, partial: boolean): number {
  const u = ((word >>> 14) + 0.5) / 262144
  if (u < fog) return 1
  const share = (1 - fog) * (partial ? 1 : g)
  if (u >= fog + share) return 0
  if (mu <= 0) return 0
  const reached = partial ? g : 1
  const whole = Math.floor(threshold)
  let left = whole + (u - fog < (threshold - whole) * share ? 1 : 0)
  const stretch = left >= 2 && ratio > NO_DECAY ? reciprocityStretch(mu, Math.min(ratio, 2e6 * mu)) : 1
  let free = mu, h = word
  if (stretch > 1) {
    h = pcg(h)
    const a = unit(h)
    h = pcg(h)
    free += stretch * Math.log(a) + Math.log(unit(h)) / stretch
    if (free < 0) return 0
    left -= 2
  }
  if (free >= Math.min(left * MAX_GAP, SURE_GAPS)) return reached
  const needed = Math.exp(-free)
  let product = 1
  while (left > 0) {
    h = pcg(h)
    const b = left > 1 ? ((h & 0xffff) + 0.5) / 65536 : 1
    product *= (((h >>> 16) + 0.5) / 65536) * b
    if (product < needed) return 0
    left -= left > 1 ? 2 : 1
  }
  return reached
}

export function crystalShape(word: number) {
  const a = pcg((word ^ SALT_SHAPE) >>> 0)
  const b = pcg(a)
  return {
    atX: ((a >>> 16) + 0.5) / 65536,
    atY: ((a & 0xffff) + 0.5) / 65536,
    angle: (2 * Math.PI * (b >>> 20)) / 4096,
    depth: (((b >>> 8) & 0xfff) + 0.5) / 4096,
    variant: ((b & 0xff) + 0.5) / 256,
    bits: pcg(b),
  }
}

export interface Crystal {
  word: number
  /** Area relative to the median crystal of the population. */
  area: number
  /** 0 = untouched, 1 = developed completely. */
  developed: number
}

/** All crystals of one population in one cell, exposed to H (lux·s) and developed to the fraction g. */
export function cellCrystals(film: CompiledFilm, population: Population, cellAreaUm2: number, seed: number, cellX: number, cellY: number, H: number, g: number): Crystal[] {
  const table = sizeTable(film)
  const mean = population.coveragePerUm2 * cellAreaUm2
  const key = cellKey(seed, cellX, cellY, population.index)
  return Array.from({ length: crystalCount(key, mean) }, (_, k) => {
    const word = crystalWord(key, k)
    const area = table[population.index * SIZE_BINS + (word & (SIZE_BINS - 1))]
    const light = table[LIGHT_OFFSET + population.index * LIGHT_BINS + ((word >>> 10) & (LIGHT_BINS - 1))]
    const mu = Math.max(H, 0) * population.muPerLux * area * light
    const { fog, partial } = film.development
    return { word, area, developed: crystalDevelopment(word, mu, population.threshold, population.ratio, fog[population.lane], g, partial) }
  })
}

/** Full-resolution cells [first, end) whose centres lie inside field pixel `index` along one axis. */
export function cellsOfPixel(origin: number, index: number, scale: number): [number, number] {
  const corner = origin + index * scale
  const first = Math.floor(corner + 0.5)
  return [first, Math.max(Math.floor(corner + scale + 0.5), first + 1)]
}

/** The share of a crystal that forms the image: what developed on negative film, what was left over on reversal film. */
export const imageShare = (film: CompiledFilm, developed: number): number => (film.reversal ? 1 - developed : developed)

/** Lane amounts of one field pixel, every crystal simulated. */
export function explicitPixel(film: CompiledFilm, region: Region, seed: number, col: number, row: number, H: ArrayLike<number>, g: ArrayLike<number>): Vec4 {
  const [x0, x1] = cellsOfPixel(region.x, col, region.scale)
  const [y0, y1] = cellsOfPixel(region.y, row, region.scale)
  const cellArea = region.umPerPixel ** 2
  const amount = film.development.fogOffset.map(v => -v) as Vec4
  for (const p of populationsOf(film)) {
    let sum = 0
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        for (const c of cellCrystals(film, p, cellArea, seed, x, y, H[p.lane], g[p.lane])) sum += c.area * imageShare(film, c.developed)
      }
    }
    const potential = (sum * p.density) / (cellArea * (x1 - x0) * (y1 - y0))
    const expected = potentialMoments(film, p.index, H[p.lane], g[p.lane]).mean
    amount[p.lane] += dyeAmount(expected, p.capacity) + dyeSlope(expected, p.capacity) * (potential - expected)
  }
  return amount
}

/** Lane amounts of one field pixel from the first two moments; `noise` false gives the mean. */
export function statisticalPixel(film: CompiledFilm, region: Region, seed: number, col: number, row: number, H: ArrayLike<number>, g: ArrayLike<number>, noise = true, spotUm = 0): Vec4 {
  const { mean, variance } = laneMoments(film, H, g)
  const x = Math.floor(region.x + (col + 0.5) * region.scale)
  const y = Math.floor(region.y + (row + 0.5) * region.scale)
  return mean.map((m, lane) => {
    let q = m
    if (noise && m > 0 && variance[lane] > 0) {
      // Poisson number of equal grains with the same mean and variance: exact in both, never negative.
      const grains = (m * m * grainArea(film.cloudUm[lane], spotUm, region.umPerPixel, region.scale)) / variance[lane]
      if (grains < MANY_GRAINS) q = (poissonCount(hash(seed, x, y, 16 + lane), grains, 0xffffff00) * m) / grains
    }
    return q - film.development.fogOffset[lane]
  }) as Vec4
}
