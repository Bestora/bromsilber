import type { HalationStage as HalationContract, RadialKernel, Region } from '../contracts.ts'
import type { Field, Gpu } from '../gpu/gpu.ts'
import { COMMON, groups8 } from '../gpu/wgsl.ts'
import { transferAt, transferFunction, type TransferTable } from '../optics/halation.ts'
import type { Vec4 } from '../types/common.ts'
import { FFT_MAX, FftStage } from './fft.ts'

/** Padded FFT sizes in pixels. The larger one takes 32 MB per buffer, three of them: what phones can still afford. */
const FFT_PIXELS = [2 ** 20, 2 ** 21]
/**
 * The smaller grid (half the work) is taken while its pitch is at most 1/60 of the kernel's reach, which is 2·d/5 of base
 * thickness: four pixels or more inside the ring. Large formats need the larger one.
 */
const PITCHES_IN_REACH = 60

/** The grid on which the whole frame is convolved. */
export interface SpreadPlan {
  /** µm per FFT pixel, and input pixels per FFT pixel (≥ 1). */
  pitchUm: number
  factor: number
  /** Padded size, both powers of two. */
  size: [number, number]
}

/**
 * The finest grid, at most as fine as the input, that holds the frame plus a margin as wide as the kernel reaches.
 * The margin stays dark (no light comes from outside the frame) and stops the cyclic convolution from wrapping around.
 */
function finestGrid(width: number, height: number, pitchUm: number, reachUm: number, pixels: number): SpreadPlan {
  // Steps of 1/16 are exact in f32, so shader and reference cut the input pixels at the same places.
  for (let factor = 1; ; factor += 1 / 16) {
    const pitch = pitchUm * factor
    // +3: the cubic resampling reads two more pixels.
    const size = [width, height].map(n => 2 ** Math.ceil(Math.log2(n / factor + Math.ceil(reachUm / pitch) + 3))) as [number, number]
    if (size[0] <= FFT_MAX && size[1] <= FFT_MAX && size[0] * size[1] <= pixels) return { pitchUm: pitch, factor, size }
  }
}

/** The finest grid on the smaller FFT size if that still resolves the ring, else on the larger one. */
export function planSpread(width: number, height: number, pitchUm: number, reachUm: number): SpreadPlan {
  const small = finestGrid(width, height, pitchUm, reachUm, FFT_PIXELS[0])
  return small.pitchUm <= reachUm / PITCHES_IN_REACH ? small : finestGrid(width, height, pitchUm, reachUm, FFT_PIXELS[1])
}

/**
 * The factor each value of the spectrum is multiplied by: one quadrant, the filter is even in both frequencies. Computed
 * once per grid on the CPU, so that the GPU needs a single read per pixel.
 */
function gridFilter(table: TransferTable, [nx, ny]: [number, number], pitchUm: number): Float32Array {
  const sinc2 = (x: number) => (x === 0 ? 1 : (Math.sin(Math.PI * x) / (Math.PI * x)) ** 2)
  // Per frequency of one axis (cycles per pixel, 0 … 0.5): the frequencies that alias onto it, their pixel aperture, and
  // the cubic spline prefilter, so that the B-spline resampling afterwards interpolates instead of blurring.
  const axis = (n: number) => Array.from({ length: n / 2 + 1 }, (_, i) => ({
    spline: (2 + Math.cos((2 * Math.PI * i) / n)) / 3,
    aliases: [-1, 0, 1].map(k => ({ nu: i / n + k, aperture: sinc2(i / n + k) })),
  }))
  const xs = axis(nx)
  const out = new Float32Array(xs.length * (ny / 2 + 1))
  axis(ny).forEach((y, j) => xs.forEach((x, i) => {
    // Kernel between two pixels (not two points): pixel apertures on both sides. It is never negative, so the discrete
    // convolution cannot ring on coarse grids.
    let h = 0
    for (const a of x.aliases) for (const b of y.aliases) h += transferAt(table, Math.sqrt(a.nu * a.nu + b.nu * b.nu) / pitchUm) * a.aperture * b.aperture
    out[j * xs.length + i] = h / (x.spline * y.spline * nx * ny)
  }))
  return out
}

/** Cubic B-spline weights of the samples at -1, 0, 1, 2 for a position t in [0, 1): smooth, never negative, sums to 1. */
const BSPLINE = /* wgsl */ `
fn bspline(t: f32) -> vec4f {
  let s = 1.0 - t;
  return vec4f(s * s * s, (3.0 * t - 6.0) * t * t + 4.0, (3.0 * s - 6.0) * s * s + 4.0, t * t * t) / 6.0;
}
`

/** Frame → padded FFT grid: mean over the input pixels each FFT pixel covers, dark outside the frame. */
const LOAD = /* wgsl */ `${COMMON}
struct P { frame: vec2u, size: vec2u, factor: f32 }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> src: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> dst: array<vec4f>;

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= p.size)) { return; }
  let lo = vec2f(g.xy) * p.factor;
  let hi = lo + p.factor;
  var sum = vec4f(0.0);
  for (var y = u32(lo.y); y < p.frame.y && f32(y) < hi.y; y++) {
    let h = min(f32(y) + 1.0, hi.y) - max(f32(y), lo.y);
    for (var x = u32(lo.x); x < p.frame.x && f32(x) < hi.x; x++) {
      let w = min(f32(x) + 1.0, hi.x) - max(f32(x), lo.x);
      sum += w * h * src[y * p.frame.x + x];
    }
  }
  dst[g.y * p.size.x + g.x] = sum / (p.factor * p.factor);
}
`

/**
 * Spectrum × filter. A pixel holds two complex numbers (lane 0 + i·lane 1, lane 2 + i·lane 3); the filter is real and
 * even, so the lanes come out of the inverse transform separated.
 */
const MULTIPLY = /* wgsl */ `
struct P { size: vec2u }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> quadrant: array<f32>;
@group(0) @binding(2) var<storage, read> src: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> dst: array<vec4f>;

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= p.size)) { return; }
  let m = min(g.xy, p.size - g.xy);
  let i = g.y * p.size.x + g.x;
  dst[i] = src[i] * quadrant[m.y * (p.size.x / 2u + 1u) + m.x];
}
`

/** FFT grid → pixels of the input frame. */
const STORE = /* wgsl */ `${COMMON}${BSPLINE}
struct P { to: vec2u, size: vec2u, factor: f32 }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> src: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> dst: array<vec4f>;

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= p.to)) { return; }
  let at = (vec2f(g.xy) + 0.5) / p.factor - 0.5;
  let base = floor(at);
  let wx = bspline(at.x - base.x);
  let wy = bspline(at.y - base.y);
  // The grid is cyclic: position -1 sits at the far end of the dark margin.
  let xs = vec4u(vec4i(i32(base.x) + i32(p.size.x)) + vec4i(-1, 0, 1, 2)) % p.size.x;
  let ys = vec4u(vec4i(i32(base.y) + i32(p.size.y)) + vec4i(-1, 0, 1, 2)) % p.size.y;
  var sum = vec4f(0.0);
  for (var j = 0; j < 4; j++) {
    let row = ys[j] * p.size.x;
    sum += wy[j] * (wx[0] * src[row + xs[0]] + wx[1] * src[row + xs[1]] + wx[2] * src[row + xs[2]] + wx[3] * src[row + xs[3]]);
  }
  dst[g.y * p.to.x + g.x] = max(sum, vec4f(0.0));
}
`

/**
 * Adds the returned light. The spread field is smooth on its own pixels, so bilinear sampling is enough; where the two
 * grids coincide (the whole frame) it is read exactly.
 */
const MERGE = /* wgsl */ `${COMMON}
struct P { size: vec2u, spreadSize: vec2u, offset: vec2f, ratio: f32, gain: vec4f }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> exposure: array<vec4f>;
@group(0) @binding(2) var<storage, read> spread: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> dst: array<vec4f>;

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= p.size)) { return; }
  let at = p.offset + (vec2f(g.xy) + 0.5) * p.ratio - 0.5;
  let base = floor(at);
  let t = at - base;
  let last = vec2i(p.spreadSize) - 1;
  let lo = vec2u(clamp(vec2i(base), vec2i(0), last));
  let hi = vec2u(clamp(vec2i(base) + 1, vec2i(0), last));
  let w = p.spreadSize.x;
  let above = mix(spread[lo.y * w + lo.x], spread[lo.y * w + hi.x], t.x);
  let below = mix(spread[hi.y * w + lo.x], spread[hi.y * w + hi.x], t.x);
  let k = g.y * p.size.x + g.x;
  dst[k] = (exposure[k] + p.gain * mix(above, below, t.y)) / (1.0 + p.gain);
}
`

export class HalationStage implements HalationContract {
  private gpu: Gpu
  private fft: FftStage
  private filters = new WeakMap<RadialKernel, { table: TransferTable; grids: Map<string, Float32Array> }>()

  constructor(gpu: Gpu) {
    this.gpu = gpu
    this.fft = new FftStage(gpu)
  }

  spread(enc: GPUCommandEncoder, coarse: Field, region: Region, psf: RadialKernel): Field {
    const from: [number, number] = [coarse.width, coarse.height]
    const { pitchUm, factor, size } = planSpread(...from, region.scale * region.umPerPixel, (psf.value.length - 1) * psf.stepUm)

    const loaded = this.gpu.field(...size)
    this.gpu.compute(enc, LOAD, [this.gpu.uniform([['vec2u', from], ['vec2u', size], ['f32', factor]]), coarse, loaded], groups8(...size))
    const spectrum = this.fft.encode(enc, loaded)
    this.gpu.release(loaded)

    const filtered = this.gpu.field(...size)
    const quadrant = this.gpu.constant(this.filterFor(psf, size, pitchUm))
    this.gpu.compute(enc, MULTIPLY, [this.gpu.uniform([['vec2u', size]]), quadrant, spectrum, filtered], groups8(...size))
    this.gpu.release(spectrum)
    const spatial = this.fft.encode(enc, filtered, true)
    this.gpu.release(filtered)

    const out = this.gpu.field(...from)
    this.gpu.compute(enc, STORE, [this.gpu.uniform([['vec2u', from], ['vec2u', size], ['f32', factor]]), spatial, out], groups8(...from))
    this.gpu.release(spatial)
    return out
  }

  private filterFor(psf: RadialKernel, size: [number, number], pitchUm: number): Float32Array {
    let of = this.filters.get(psf)
    if (!of) this.filters.set(psf, (of = { table: transferFunction(psf), grids: new Map() }))
    const key = `${size} ${pitchUm}`
    let grid = of.grids.get(key)
    if (!grid) {
      if (of.grids.size >= 4) of.grids.clear() // the grid follows the crop: keep the memory bounded
      of.grids.set(key, (grid = gridFilter(of.table, size, pitchUm)))
    }
    return grid
  }

  merge(enc: GPUCommandEncoder, exposure: Field, region: Region, spread: Field, spreadRegion: Region, gain: Vec4): Field {
    const out = this.gpu.field(exposure.width, exposure.height)
    const uniform = this.gpu.uniform([
      ['vec2u', [exposure.width, exposure.height]],
      ['vec2u', [spread.width, spread.height]],
      ['vec2f', [(region.x - spreadRegion.x) / spreadRegion.scale, (region.y - spreadRegion.y) / spreadRegion.scale]],
      ['f32', region.scale / spreadRegion.scale],
      ['vec4f', gain],
    ])
    this.gpu.compute(enc, MERGE, [uniform, exposure, spread, out], groups8(exposure.width, exposure.height))
    return out
  }
}
