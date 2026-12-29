/**
 * From exposure and developed fraction to lane amounts q: the grain of the picture. docs/PHYSICS.md section 5.
 *
 * `explicit` runs every crystal of every cell through the literal photon test. `statistical` draws one number per pixel and lane
 * with the same mean and variance, `mean` none at all. The amounts are relative to the mean fog, which is already part of D_min,
 * so single pixels of unexposed film scatter around zero and may be slightly negative.
 *
 * The coupler is shared far beyond one pixel (the reach of the dye clouds), so it is the local mean of a population that runs
 * into it, not the crystals that happen to lie in a pixel: d(S) is taken linear around the expected S̄ of the pixel.
 */
import type { CompiledFilm, Region } from '../contracts.ts'
import type { Field, Gpu, UniformEntry } from '../gpu/gpu.ts'
import { couplerOf, populationMaximum } from '../film/neutral.ts'
import { COMMON, groups8 } from '../gpu/wgsl.ts'
import { LANES, POPULATIONS_PER_LANE, type Vec4 } from '../types/common.ts'
import { gaussianWeights } from './blur.ts'
import { CRYSTAL_WGSL, MANY_GRAINS, countBound, crystalsPerUm2, populationsOf, sizeTable } from './crystal-wgsl.ts'

const POPULATIONS = LANES * POPULATIONS_PER_LANE

export type CrystalMode = 'explicit' | 'statistical' | 'mean' | 'auto'

/** `auto` simulates single crystals up to this many per field pixel. */
export const EXPLICIT_LIMIT = 2000

/** Which mode `auto` stands for. */
export function resolveMode(film: CompiledFilm, region: Pick<Region, 'scale' | 'umPerPixel'>, mode: CrystalMode, limit = EXPLICIT_LIMIT): 'explicit' | 'statistical' | 'mean' {
  if (mode !== 'auto') return mode
  return crystalsPerUm2(film) * (region.scale * region.umPerPixel) ** 2 <= limit ? 'explicit' : 'statistical'
}

/**
 * Variance of the mean of n neighbouring pixels of white noise blurred by these Gaussians (sigma in pixels), along one axis and
 * relative to the same without blur: Σ (1 − |d|/n)·R(d) over |d| < n, with R the autocorrelation of the whole kernel.
 */
function blockShare(sigmas: number[], n: number): number {
  let kernel = [1]
  for (const sigma of sigmas) {
    const half = gaussianWeights(sigma)
    const next = new Array<number>(kernel.length + 2 * (half.length - 1)).fill(0)
    for (let k = 1 - half.length; k < half.length; k++) kernel.forEach((v, i) => (next[i + k + half.length - 1] += v * half[Math.abs(k)]))
    kernel = next
  }
  let sum = 0
  for (let d = 1 - kernel.length; d < kernel.length; d++) {
    const overlap = kernel.reduce((s, v, i) => s + v * (kernel[i + d] ?? 0), 0)
    sum += Math.max(0, 1 - Math.abs(d) / n) * overlap
  }
  return sum
}

/**
 * Area (µm²) over which one field pixel averages its grain. In a picture made smaller, dye clouds and scanner spot reach into the
 * neighbours before the pixels are put together, which takes grain away (a factor 0.84 in sigma for a 6 µm spot and 42 µm pixels).
 * The blurs that follow on the coarse grid are too narrow to do that, so the pixel collects its grain over a larger area instead.
 */
export function grainArea(cloudUm: number, spotUm: number, umPerPixel: number, scale: number): number {
  const side = scale * umPerPixel
  if (scale <= 1) return side ** 2
  const wanted = blockShare([cloudUm / umPerPixel, spotUm / umPerPixel], scale)
  const followsAnyway = blockShare([cloudUm / side, spotUm / side], 1)
  return ((side * followsAnyway) / wanted) ** 2
}

/** Start every lane at minus the mean fog, so that the populations can simply add to it. */
const CLEAR = /* wgsl */ `
struct Params { offset: vec4f, size: vec2u }
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read_write> amount: array<vec4f>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= p.size)) { return; }
  amount[id.y * p.size.x + id.x] = -p.offset;
}
`

/** One population over a band of rows. */
const EXPLICIT = /* wgsl */ `
${COMMON}${CRYSTAL_WGSL}
struct Params {
  size: vec2u,
  origin: vec2f,
  scale: f32,
  seed: u32,
  row: u32,
  rows: u32,
  population: u32,
  lane: u32,
  reversal: u32,
  bound: u32,
  mean: f32,
  muPerLux: f32,
  threshold: f32,
  ratio: f32,
  fog: f32,
  partial: u32,
  /** Potential of a median crystal spread over one cell, in units of density. */
  weight: f32,
  /** Potential with every crystal developed and the coupler capacity of this population. */
  maximum: f32,
  capacity: f32,
}
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> exposure: array<vec4f>;
@group(0) @binding(2) var<storage, read> developed: array<vec4f>;
@group(0) @binding(3) var<storage, read> sizes: array<f32>;
@group(0) @binding(4) var<storage, read> latent: array<f32>;
@group(0) @binding(5) var<storage, read_write> amount: array<vec4f>;

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let at = vec2u(id.x, p.row + id.y);
  if (at.x >= p.size.x || id.y >= p.rows) { return; }
  let i = at.y * p.size.x + at.x;
  let corner = p.origin + vec2f(at) * p.scale;
  let first = vec2i(floor(corner + 0.5));
  let end = max(vec2i(floor(corner + p.scale + 0.5)), first + 1);
  let mu = max(exposure[i][p.lane], 0.0) * p.muPerLux;
  let g = developed[i][p.lane];
  let table = p.population * SIZE_BINS;
  let light = LIGHT_OFFSET + p.population * LIGHT_BINS;
  let reversal = p.reversal == 1u;
  var sum = 0.0;
  for (var y = first.y; y < end.y; y++) {
    for (var x = first.x; x < end.x; x++) {
      let key = cellKey(p.seed, vec2i(x, y), p.population);
      let count = crystalCount(key, p.mean, p.bound);
      for (var k = 0u; k < count; k++) {
        let word = crystalWord(key, k);
        let area = sizes[table + (word & (SIZE_BINS - 1u))];
        // Negative film forms its image on what developed, reversal film on what was left over.
        let done = crystalDevelopment(word, mu * area * sizes[light + ((word >> 10u) & (LIGHT_BINS - 1u))], p.threshold, p.ratio, p.fog, g, p.partial == 1u);
        sum += area * select(done, 1.0 - done, reversal);
      }
    }
  }
  let cells = end - first;
  let potential = sum * p.weight / f32(cells.x * cells.y);
  let position = tablePosition(exposure[i][p.lane]);
  let column = position.low * ${POPULATIONS}u + p.population;
  let X = mix(latent[column], latent[column + ${POPULATIONS}u], position.t);
  let expected = potentialMean(X, p.maximum, g, p.fog, reversal);
  amount[i][p.lane] += dyeAmount(expected, p.capacity) + dyeSlope(expected, p.capacity) * (potential - expected);
}
`

const STATISTICAL = /* wgsl */ `
${COMMON}${CRYSTAL_WGSL}
struct Params {
  size: vec2u,
  origin: vec2f,
  scale: f32,
  seed: u32,
  reversal: u32,
  partial: u32,
  noise: u32,
  /** µm² over which a pixel averages the grain of each lane. */
  pixelArea: vec4f,
  fog: vec4f,
  offset: vec4f,
  /** Per population: potential and variance × area with every crystal developed, coupler capacity. */
  limits: array<vec4f, ${POPULATIONS}>,
}
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> exposure: array<vec4f>;
@group(0) @binding(2) var<storage, read> developed: array<vec4f>;
@group(0) @binding(3) var<storage, read> latent: array<f32>;
@group(0) @binding(4) var<storage, read> variance: array<f32>;
@group(0) @binding(5) var<storage, read_write> amount: array<vec4f>;

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= p.size)) { return; }
  let i = id.y * p.size.x + id.x;
  let reversal = p.reversal == 1u;
  let cell = vec2i(floor(p.origin + (vec2f(id.xy) + 0.5) * p.scale));
  var q: vec4f;
  for (var lane = 0u; lane < ${LANES}u; lane++) {
    let at = tablePosition(exposure[i][lane]);
    let g = developed[i][lane];
    var mean = 0.0;
    var spread = 0.0;
    // Empty slots have nothing in their tables and limits and add nothing.
    for (var s = lane * ${POPULATIONS_PER_LANE}u; s < (lane + 1u) * ${POPULATIONS_PER_LANE}u; s++) {
      let column = at.low * ${POPULATIONS}u + s;
      let limit = p.limits[s];
      let S = potentialMean(mix(latent[column], latent[column + ${POPULATIONS}u], at.t), limit.x, g, p.fog[lane], reversal);
      let V = potentialVariance(mix(variance[column], variance[column + ${POPULATIONS}u], at.t), limit.y, g, p.fog[lane], reversal, p.partial == 1u);
      let slope = dyeSlope(S, limit.z);
      mean += dyeAmount(S, limit.z);
      spread += slope * slope * V;
    }
    q[lane] = mean;
    if (p.noise == 1u && mean > 0.0 && spread > 0.0) {
      // Poisson number of equal grains with the same mean and variance: exact in both, never negative.
      let grains = mean * mean * p.pixelArea[lane] / spread;
      if (grains < ${MANY_GRAINS}.0) { q[lane] = f32(poissonCount(cellKey(p.seed, cell, 16u + lane), grains, 0xffffff00u)) * mean / grains; }
    }
  }
  amount[i] = q - p.offset;
}
`

export class CrystalStage {
  private gpu: Gpu
  /** Expected crystals per explicit dispatch. Keeps each one well below a second on a phone. */
  dispatchBudget = 2 ** 27
  /**
   * Expected crystals per command buffer, for callers that let this stage submit: a small photo or a large film format holds so
   * many crystals per pixel that even a small tile is far more than a phone may work on at a time.
   */
  submitBudget = 2 ** 28

  constructor(gpu: Gpu) {
    this.gpu = gpu
  }

  /**
   * `spotUm`: sigma of the scanner's spot, which averages grain together with the dye clouds in a picture made smaller. `next` submits what
   * has been recorded and returns a new encoder; the caller submits the one it was given last.
   */
  encode(enc: GPUCommandEncoder, exposure: Field, developed: Field, region: Region, film: CompiledFilm, p: { seed: number; mode: CrystalMode; spotUm?: number; next?: () => GPUCommandEncoder }): Field {
    const { width, height } = exposure
    const amount = this.gpu.field(width, height)
    const mode = resolveMode(film, region, p.mode)
    if (mode === 'explicit') this.explicit(enc, exposure, developed, region, film, p.seed, amount, p.next)
    else this.statistical(enc, exposure, developed, region, film, p.seed, mode === 'statistical', amount, p.spotUm ?? 0)
    return amount
  }

  private explicit(enc: GPUCommandEncoder, exposure: Field, developed: Field, region: Region, film: CompiledFilm, seed: number, amount: Field, next?: () => GPUCommandEncoder): void {
    const { gpu } = this
    const { width, height } = amount
    const offset = gpu.uniform([['vec4f', film.development.fogOffset], ['vec2u', [width, height]]])
    gpu.compute(enc, CLEAR, [offset, amount], groups8(width, height))
    const sizes = gpu.constant(sizeTable(film))
    const latent = gpu.constant(film.populationLatent)
    const cellArea = region.umPerPixel ** 2
    let recorded = 0
    for (const pop of populationsOf(film)) {
      const mean = pop.coveragePerUm2 * cellArea
      const perRow = width * Math.max(1, mean * region.scale ** 2)
      // Whole workgroups where the budget allows them, single rows where eight of them would already be too much.
      const fit = Math.floor(this.dispatchBudget / perRow)
      const band = fit >= 8 ? fit - (fit % 8) : Math.max(1, fit)
      for (let row = 0; row < height; row += band) {
        const rows = Math.min(band, height - row)
        // Before the uniform is made: a submit destroys the uniforms of everything recorded so far.
        if (next && recorded > 0 && recorded + perRow * rows > this.submitBudget) {
          enc = next()
          recorded = 0
        }
        recorded += perRow * rows
        const params = gpu.uniform([
          ['vec2u', [width, height]], ['vec2f', [region.x, region.y]], ['f32', region.scale], ['u32', seed], ['u32', row], ['u32', rows],
          ['u32', pop.index], ['u32', pop.lane], ['u32', film.reversal ? 1 : 0], ['u32', countBound(mean)],
          ['f32', mean], ['f32', pop.muPerLux], ['f32', pop.threshold], ['f32', pop.ratio],
          ['f32', film.development.fog[pop.lane]], ['u32', film.development.partial ? 1 : 0], ['f32', pop.density / cellArea],
          ['f32', populationMaximum(film, pop.index).mean], ['f32', pop.capacity],
        ])
        gpu.compute(enc, EXPLICIT, [params, exposure, developed, sizes, latent, amount], groups8(width, rows))
      }
    }
  }

  private statistical(enc: GPUCommandEncoder, exposure: Field, developed: Field, region: Region, film: CompiledFilm, seed: number, noise: boolean, amount: Field, spotUm: number): void {
    const { gpu } = this
    const { width, height } = amount
    const d = film.development
    const limits = Array.from({ length: POPULATIONS }, (_, i): UniformEntry => {
      const maximum = populationMaximum(film, i)
      return ['vec4f', [maximum.mean, maximum.variance, couplerOf(film, i), 0]]
    })
    const params = gpu.uniform([
      ['vec2u', [width, height]], ['vec2f', [region.x, region.y]], ['f32', region.scale], ['u32', seed], ['u32', film.reversal ? 1 : 0], ['u32', d.partial ? 1 : 0],
      ['u32', noise ? 1 : 0], ['vec4f', film.cloudUm.map(um => grainArea(um, spotUm, region.umPerPixel, region.scale)) as Vec4], ['vec4f', d.fog], ['vec4f', d.fogOffset], ...limits,
    ])
    const tables = [gpu.constant(film.populationLatent), gpu.constant(film.populationVariance)]
    gpu.compute(enc, STATISTICAL, [params, exposure, developed, ...tables, amount], groups8(width, height))
  }
}
