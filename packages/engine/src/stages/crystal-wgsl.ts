/**
 * The crystals of the negative. Nothing is stored: a crystal is regenerated from (frame seed, cell, population, index) whenever it
 * is needed, so the render, the microscope and every tile see the same one. A cell is one full-resolution negative pixel in absolute
 * frame coordinates. `crystals.reference.ts` mirrors the WGSL below in double precision.
 *
 * One 32-bit word decides almost everything about a crystal in the render:
 *   bits 0..9    size: quantile of the log-normal size distribution (table below)
 *   bits 10..13  light: quantile of the log-normal efficiency distribution (second part of the table)
 *   bits 14..31  fate: fog, or not developed (granular development only), or "develops if the photons suffice"
 * Photons (two 16-bit uniforms per further hash; in long exposures one each for the first two) are only drawn for crystals of the last kind. Position, orientation and depth come
 * from a second stream that only the microscope reads.
 */
import { LOG_H, POPULATION_STRIDE, type CompiledFilm } from '../contracts.ts'
import { gammaP } from '../math/special.ts'
import { LANES, POPULATIONS_PER_LANE } from '../types/common.ts'

export const SIZE_BINS = 1024
/** Quantiles of the quantum efficiency; their factors follow the size table. */
export const LIGHT_BINS = 16
export const LIGHT_OFFSET = LANES * POPULATIONS_PER_LANE * SIZE_BINS
/** Below this mean the Poisson count is inverted exactly, above it the normal approximation with skew correction is used. */
export const POISSON_EXACT_BELOW = 32
/** −ln of the smallest 16-bit uniform, 2^−17: no gap between two photons is drawn longer than this many mean gaps. */
export const MAX_GAP = 11.79
/**
 * With this many mean gaps to spare every crystal develops: P(20 gaps > 80) < 1e-15, and 20 photons is the highest threshold a
 * film may have. Also keeps e^−µ a normal f32; past it (µ > 87) product and limit would both be 0 and compare wrongly.
 */
export const SURE_GAPS = 80
/** Poisson terms beyond the mean that are smaller than this no longer change an f32 sum near 1. */
export const NEGLIGIBLE_TERM = 6e-8
/**
 * From this many grains on a pixel their noise (1/√n, below 0.04 %) is invisible, and the mean is taken as it is. Without the
 * limit the count of a large, dense pixel (large format in a small picture) would not fit in a u32 and the highlights turn thin.
 */
export const MANY_GRAINS = 1e7
/** Exposure time / state lifetime below which the single atom practically never decays in time to matter (as in film/latent.ts). */
export const NO_DECAY = 1e-9

export const SALT_COUNT = 0x2545f491
export const SALT_SHAPE = 0x68bc21eb

export interface Population {
  /** Position in `film.populations`, lane·3 + slot. Also selects the random stream and the size table. */
  index: number
  lane: number
  coveragePerUm2: number
  medianUm: number
  /** Photons per lux·s that reach the latent image of a crystal of median size. */
  muPerLux: number
  threshold: number
  ratio: number
  /** Lane density·µm² of a developed crystal of median size. */
  density: number
  aspect: number
  habit: number
  /** Coupler next to the crystals of this population, in units of density; 0 = unlimited. */
  capacity: number
}

export function populationsOf(film: CompiledFilm): Population[] {
  const list: Population[] = []
  for (let index = 0; index < LANES * POPULATIONS_PER_LANE; index++) {
    const p = film.populations.subarray(index * POPULATION_STRIDE, (index + 1) * POPULATION_STRIDE)
    if (!p[11]) continue
    const medianUm = Math.exp(p[1])
    list.push({ index, lane: p[10], coveragePerUm2: p[0], medianUm, muPerLux: p[3] * medianUm * medianUm, threshold: p[4], ratio: p[5], density: p[6], aspect: p[8], habit: p[9], capacity: p[13] })
  }
  return list
}

export const crystalsPerUm2 = (film: CompiledFilm): number => populationsOf(film).reduce((s, p) => s + p.coveragePerUm2, 0)

/** Upper limit of the count in a cell, six standard deviations above the mean: the sizes of dispatches rely on it. */
export const countBound = (mean: number): number => Math.ceil(mean + 6 * Math.sqrt(mean) + 10)

const phi = (z: number): number => 0.5 + 0.5 * Math.sign(z) * gammaP(0.5, (z * z) / 2)

/** Edges of SIZE_BINS equally probable intervals of the standard normal distribution. */
let edges: Float64Array | undefined
function quantileEdges(): Float64Array {
  if (edges) return edges
  edges = new Float64Array(SIZE_BINS + 1)
  edges[0] = -Infinity
  edges[SIZE_BINS] = Infinity
  for (let i = 1; i < SIZE_BINS; i++) {
    let lo = -6, hi = 6
    for (let k = 0; k < 50; k++) { const mid = (lo + hi) / 2; if (phi(mid) < i / SIZE_BINS) lo = mid; else hi = mid }
    edges[i] = (lo + hi) / 2
  }
  return edges
}

/** Mean of a standard normal number in LIGHT_BINS equally probable intervals, scaled to keep the variance at 1. */
let light: number[] | undefined
function lightQuantiles(): number[] {
  if (light) return light
  const step = SIZE_BINS / LIGHT_BINS
  const edge = quantileEdges().filter((_, i) => i % step === 0)
  const pdf = (z: number) => (Number.isFinite(z) ? Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI) : 0)
  const means = Array.from({ length: LIGHT_BINS }, (_, i) => (pdf(edge[i]) - pdf(edge[i + 1])) * LIGHT_BINS)
  const rms = Math.sqrt(means.reduce((s, m) => s + m * m, 0) / LIGHT_BINS)
  return (light = means.map(m => m / rms))
}

const tables = new WeakMap<Float32Array, Float32Array>()

/**
 * Area of a crystal relative to the median crystal, per population and size bin: [population·SIZE_BINS + bin].
 * After it, from LIGHT_OFFSET on, the efficiency of a crystal relative to the median: [population·LIGHT_BINS + bin].
 * Each entry is the exact mean area inside its quantile interval, so the mean area of the table is exp(2σ²) without sampling error.
 */
export function sizeTable(film: CompiledFilm): Float32Array {
  let table = tables.get(film.populations)
  if (!table) {
    table = new Float32Array(LIGHT_OFFSET + LANES * POPULATIONS_PER_LANE * LIGHT_BINS)
    const z = quantileEdges()
    for (const { index } of populationsOf(film)) {
      // Area ∝ diameter², ln(area) is normal with sigma 2σ; its partial expectation is a shifted normal integral.
      const s = 2 * film.populations[index * POPULATION_STRIDE + 2]
      const mean = Math.exp((s * s) / 2)
      let below = 0
      for (let i = 0; i < SIZE_BINS; i++) {
        const above = i === SIZE_BINS - 1 ? 1 : phi(z[i + 1] - s)
        table[index * SIZE_BINS + i] = mean * (above - below) * SIZE_BINS
        below = above
      }
      const sigma = film.populations[index * POPULATION_STRIDE + 14]
      lightQuantiles().forEach((q, i) => (table![LIGHT_OFFSET + index * LIGHT_BINS + i] = Math.exp(sigma * q)))
    }
    tables.set(film.populations, table)
  }
  return table
}

/** WGSL, to be placed after COMMON from gpu/wgsl.ts. */
export const CRYSTAL_WGSL = /* wgsl */ `
const SIZE_BINS = ${SIZE_BINS}u;
const LIGHT_BINS = ${LIGHT_BINS}u;
const LIGHT_OFFSET = ${LIGHT_OFFSET}u;

/** Start of the random stream of one population in one cell. */
fn cellKey(seed: u32, cell: vec2i, population: u32) -> u32 {
  return hash4(seed, bitcast<u32>(cell.x), bitcast<u32>(cell.y), population);
}

/** Poisson number with the given mean from one hash, never above bound. */
fn poissonCount(h: u32, mean: f32, bound: u32) -> u32 {
  if (mean < ${POISSON_EXACT_BELOW}.0) {
    let u = unit(h);
    var p = exp(-mean);
    var sum = p;
    var k = 0u;
    // The rounded sum can end just below 1 and below u, so the loop also stops where the terms no longer count.
    while (u > sum && k < bound && (f32(k) < mean || p > ${NEGLIGIBLE_TERM})) {
      k += 1u;
      p *= mean / f32(k);
      sum += p;
    }
    return k;
  }
  let z = normal(h);
  return min(bound, u32(max(0.0, mean + sqrt(mean) * z + (z * z - 1.0) / 6.0 + 0.5)));
}

fn crystalCount(key: u32, mean: f32, bound: u32) -> u32 { return poissonCount(pcg(key ^ ${SALT_COUNT}u), mean, bound); }

/** The word of crystal k of a stream: size bin in the low 10 bits, efficiency bin in the next 4, fate above. */
fn crystalWord(key: u32, k: u32) -> u32 { return pcg(key + k); }

/**
 * How far this crystal ends up developed, 0..1. mu: mean number of useful photons it receives, fog: share that develops completely
 * regardless. g: granular development picks that share of the developable crystals and develops them completely; partial
 * development takes every developable crystal to g.
 */
fn crystalDevelopment(word: u32, mu: f32, threshold: f32, ratio: f32, fog: f32, g: f32, partial: bool) -> f32 {
  let u = (f32(word >> 14u) + 0.5) / 262144.0;
  if (u < fog) { return 1.0; }
  let share = (1.0 - fog) * select(g, 1.0, partial);
  if (u >= fog + share) { return 0.0; }

  // Literal photon test: each uniform is one gap between photons, all of them must fit into the exposure:
  // u1·u2·…·un ≥ e^(−µ). A fractional threshold asks for one photon more in that share of the crystals;
  // where u lies inside its interval is still uniform and serves as that random number.
  if (mu <= 0.0) { return 0.0; }
  let reached = select(1.0, g, partial);
  let whole = floor(threshold);
  var left = u32(whole) + select(0u, 1u, u - fog < (threshold - whole) * share);
  // Reciprocity failure (film/latent.ts, reciprocityStretch): a single silver atom decays again, which in the end only changes
  // the weights of the first two gaps: u1^s · u2^(1/s) · u3·…·un ≥ e^(−µ), s = 1 without decay.
  var stretch = 1.0;
  if (left >= 2u && ratio > ${NO_DECAY}) {
    let q = min(ratio / (2.0 * mu), 1e6);
    stretch = 1.0 + q + sqrt(q * (q + 2.0));
  }
  // What is left of µ for the gaps still to be drawn.
  var free = mu;
  var h = word;
  if (stretch > 1.0) {
    // The two weighted gaps as logarithms: their powers underflow f32. A large s needs every bit of a hash for each of them.
    h = pcg(h);
    let a = unit(h);
    h = pcg(h);
    free += stretch * log(a) + log(unit(h)) / stretch;
    if (free < 0.0) { return 0.0; }
    left -= 2u;
  }
  if (free >= min(f32(left) * ${MAX_GAP}, ${SURE_GAPS}.0)) { return reached; }
  let needed = exp(-free);
  var product = 1.0;
  // Two 16-bit uniforms from every further hash, stopping as soon as the product is too small.
  while (left > 0u) {
    h = pcg(h);
    let pair = left > 1u;
    let b = select(1.0, (f32(h & 0xffffu) + 0.5) / 65536.0, pair);
    product *= (f32(h >> 16u) + 0.5) / 65536.0 * b;
    if (product < needed) { return 0.0; }
    left -= select(1u, 2u, pair);
  }
  return reached;
}

/* Expected potential S of a population and its coupler: film/neutral.ts (potentialMoments) and film/coupler.ts. */

/** Where an exposure lies on the LOG_H axis: entry \`low\` and the way from it to the next one. */
struct TablePosition { low: u32, t: f32 }
fn tablePosition(exposure: f32) -> TablePosition {
  let last = ${LOG_H.count - 1}.0;
  let x = clamp((log10f(max(exposure, 1e-30)) - (${LOG_H.min}.0)) * (last / ${LOG_H.max - LOG_H.min}.0), 0.0, last);
  let low = min(u32(x), ${LOG_H.count - 2}u);
  return TablePosition(low, x - f32(low));
}

/** X: potential if every developable crystal develops; maximum: if every crystal does. */
fn potentialMean(X: f32, maximum: f32, g: f32, fog: f32, reversal: bool) -> f32 {
  if (reversal) { return (1.0 - fog) * (maximum - g * X); }
  return (1.0 - fog) * g * X + fog * maximum;
}

/** The same for variance × area. Granular development chooses crystals, partial development scales each of them. */
fn potentialVariance(V: f32, maximum: f32, g: f32, fog: f32, reversal: bool, partial: bool) -> f32 {
  if (reversal) { return (1.0 - fog) * max(0.0, maximum - select(g, g * (2.0 - g), partial) * V); }
  return (1.0 - fog) * select(g, g * g, partial) * V + fog * maximum;
}

fn dyeAmount(potential: f32, capacity: f32) -> f32 {
  if (capacity > 0.0) { return capacity * (1.0 - exp(-potential / capacity)); }
  return potential;
}

fn dyeSlope(potential: f32, capacity: f32) -> f32 {
  if (capacity > 0.0) { return exp(-potential / capacity); }
  return 1.0;
}

struct CrystalShape {
  /** Position inside the cell, 0..1. */
  at: vec2f,
  /** Rotation in the film plane, radians. */
  angle: f32,
  /** Depth inside the emulsion layer, 0 = top. */
  depth: f32,
  /** Uniform number that picks the outline (hexagon, triangle …). */
  variant: f32,
  /** Further random bits for irregular outlines. */
  bits: u32,
}

fn crystalShape(word: u32) -> CrystalShape {
  let a = pcg(word ^ ${SALT_SHAPE}u);
  let b = pcg(a);
  let at = (vec2f(f32(a >> 16u), f32(a & 0xffffu)) + 0.5) / 65536.0;
  let angle = TAU * f32(b >> 20u) / 4096.0;
  let depth = (f32((b >> 8u) & 0xfffu) + 0.5) / 4096.0;
  return CrystalShape(at, angle, depth, (f32(b & 0xffu) + 0.5) / 256.0, pcg(b));
}
`
