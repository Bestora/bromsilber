/**
 * Development in the emulsion at field resolution (docs/PHYSICS.md section 4). While a lane develops it releases inhibitor, which
 * spreads sideways and into the other lanes: edge effects and interimage come out of this, nothing sharpens or saturates.
 *
 * Every time step reacts at each pixel (film/neutral.ts, developStep) and then spreads the inhibitor over the time from the middle
 * of this step to the middle of the next one (Strang splitting), so the whole is second order in the step length.
 */
import { LOG_H, type CompiledFilm, type DevelopStage as Contract, type Region } from '../contracts.ts'
import { developStepLengths } from '../film/neutral.ts'
import type { Field, Gpu, UniformEntry } from '../gpu/gpu.ts'
import { COMMON, groups8 } from '../gpu/wgsl.ts'
import { discreteGaussian, stepVariance } from './develop.reference.ts'

/** WGSL twin of `developedAfter`. Column c of `inhibition` is row c of the film's matrix. */
export const DEVELOPED_AFTER = /* wgsl */ `
fn developedAfter(g: vec4f, inhibitor: vec4f, inhibition: mat4x4f, kdt: vec4f) -> vec4f {
  return 1.0 - (1.0 - g) * exp(-kdt / (1.0 + inhibitor * inhibition));
}
`

/** WGSL twin of `atExposure`: a [i·4 + lane] table on the LOG_H axis, bound as `table`, at one exposure per lane. */
const atExposures = (name: string, table: string) => /* wgsl */ `
fn ${name}(exposure: vec4f) -> vec4f {
  let last = ${LOG_H.count - 1}.0;
  let x = clamp((log10v(max(exposure, vec4f(1e-30))) - (${LOG_H.min}.0)) * (last / ${LOG_H.max - LOG_H.min}.0), vec4f(0.0), vec4f(last));
  let i = min(vec4u(x), vec4u(${LOG_H.count - 2}u));
  let low = vec4f(${table}[i.x].x, ${table}[i.y].y, ${table}[i.z].z, ${table}[i.w].w);
  let high = vec4f(${table}[i.x + 1u].x, ${table}[i.y + 1u].y, ${table}[i.z + 1u].z, ${table}[i.w + 1u].w);
  return mix(low, high, x - vec4f(i));
}
`

/** WGSL twin of `latentDensity`. The shader binds `latent`, the film's X table on the LOG_H axis. */
export const LATENT_DENSITY = atExposures('latentDensity', 'latent')

/** WGSL twin of `sampleBilinear` for a storage array `source` of `size` pixels. Written so that an even source comes out unchanged. */
export const bilinear = (name: string, source: string, type: 'f32' | 'vec4f') => /* wgsl */ `
fn ${name}(at: vec2f, size: vec2u) -> ${type} {
  let q = clamp(at, vec2f(0.0), vec2f(size - 1u));
  let i = vec2u(q);
  let j = min(i + 1u, size - 1u);
  let f = q - vec2f(i);
  let a = ${source}[i.y * size.x + i.x];
  let b = ${source}[i.y * size.x + j.x];
  let c = ${source}[j.y * size.x + i.x];
  let d = ${source}[j.y * size.x + j.x];
  let top = a + (b - a) * f.x;
  let bottom = c + (d - c) * f.x;
  return top + (bottom - top) * f.y;
}
`

/** One axis of the convolution. Differences to the centre leave an even field bit for bit as it was. */
const diffusionShader = (type: 'f32' | 'vec4f') => /* wgsl */ `
struct P { size: vec2u, axis: vec2i, radius: u32 }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> weights: array<f32>;
@group(0) @binding(2) var<storage, read> src: array<${type}>;
@group(0) @binding(3) var<storage, read_write> dst: array<${type}>;

fn index(q: vec2i) -> u32 {
  let n = vec2i(p.size);
  let m = ((q % (2 * n)) + 2 * n) % (2 * n);
  let r = select(2 * n - 1 - m, m, m < n);
  return u32(r.y * n.x + r.x);
}

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= p.size)) { return; }
  let at = vec2i(id.xy);
  let centre = src[index(at)];
  var sum = ${type}();
  for (var k = 1; k <= i32(p.radius); k++) {
    sum += weights[k] * (src[index(at - k * p.axis)] + src[index(at + k * p.axis)] - 2.0 * centre);
  }
  dst[index(at)] = centre + sum;
}
`

/**
 * Sideways diffusion of a field by `variance` px², in place (via `scratch`), with mirrored borders. Separable and a positive,
 * normalised kernel: stable and sum-conserving for any step size and pixel pitch.
 */
export function diffusion(gpu: Gpu, variance: number): (enc: GPUCommandEncoder, field: Field, scratch: Field) => void {
  const kernel = discreteGaussian(variance)
  if (kernel.length === 1) return () => {}
  const weights = gpu.temporary(Float32Array.from(kernel))
  return (enc, field, scratch) => {
    const shader = diffusionShader(field.channels === 4 ? 'vec4f' : 'f32')
    const { width, height } = field
    for (const [from, to, axis] of [[field, scratch, [1, 0]], [scratch, field, [0, 1]]] as const) {
      const uniform = gpu.uniform([['vec2u', [width, height]], ['vec2i', axis], ['u32', kernel.length - 1]])
      gpu.compute(enc, shader, [uniform, weights, from, to], groups8(width, height))
    }
  }
}

/** Per pixel: developable density X and rate × tau per unit of development time, both constant during development. */
const PREPARE = /* wgsl */ `${COMMON}
struct P { size: vec2u, bathSize: vec2u, origin: vec2f, step: f32, rate: vec4f }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> exposure: array<vec4f>;
@group(0) @binding(2) var<storage, read> latent: array<vec4f>;
@group(0) @binding(3) var<storage, read> factor: array<vec4f>;
@group(0) @binding(4) var<storage, read> tau: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> X: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> k: array<vec4f>;
${LATENT_DENSITY}
${atExposures('rateFactor', 'factor')}
${bilinear('tauAt', 'tau', 'vec4f')}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= p.size)) { return; }
  let i = id.y * p.size.x + id.x;
  X[i] = latentDensity(exposure[i]);
  k[i] = p.rate * rateFactor(exposure[i]) * tauAt(p.origin + p.step * vec2f(id.xy), p.bathSize);
}
`

/** One time step without the sideways part, the WGSL twin of `developStep`: develop, release inhibitor, let it decay. */
const REACT = /* wgsl */ `
struct P { size: vec2u, dt: f32, keep: f32, b0: vec4f, b1: vec4f, b2: vec4f, b3: vec4f }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> X: array<vec4f>;
@group(0) @binding(2) var<storage, read> k: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> g: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> inhibitor: array<vec4f>;
${DEVELOPED_AFTER}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= p.size)) { return; }
  let i = id.y * p.size.x + id.x;
  let inhibition = mat4x4f(p.b0, p.b1, p.b2, p.b3);
  let kdt = k[i] * p.dt;
  let before = g[i];
  let present = inhibitor[i];
  let kept = present * p.keep;
  let released = X[i] * sqrt(p.keep);
  // A first guess with the inhibitor at the start of the step, then the step again with the mean of both ends.
  let guess = developedAfter(before, present, inhibition, kdt);
  let now = developedAfter(before, 0.5 * (present + kept + released * (guess - before)), inhibition, kdt);
  g[i] = now;
  inhibitor[i] = kept + released * (now - before);
}
`

export class DevelopStage implements Contract {
  private gpu: Gpu

  constructor(gpu: Gpu) {
    this.gpu = gpu
  }

  encode(enc: GPUCommandEncoder, exposure: Field, region: Region, bath: Field, bathRegion: Region, film: CompiledFilm): Field {
    const gpu = this.gpu
    const d = film.development
    const { width, height } = exposure
    const groups = groups8(width, height)
    const [X, k, g, inhibitor, scratch] = Array.from({ length: 5 }, () => gpu.field(width, height))

    // Position of field pixel (i, j) in pixels of the bath field: origin + step·(i, j).
    const step = region.scale / bathRegion.scale
    const origin = [region.x - bathRegion.x, region.y - bathRegion.y].map(v => v / bathRegion.scale + 0.5 * step - 0.5)
    const prepare = gpu.uniform([['vec2u', [width, height]], ['vec2u', [bath.width, bath.height]], ['vec2f', origin], ['f32', step], ['vec4f', d.rate]])
    gpu.compute(enc, PREPARE, [prepare, exposure, gpu.constant(film.latent), gpu.constant(d.rateFactor), bath, X, k], groups)

    enc.clearBuffer(g.buffer)
    enc.clearBuffer(inhibitor.buffer)
    const steps = developStepLengths(d.time)
    const pitch = region.umPerPixel * region.scale
    steps.forEach((dt, s) => {
      const uniform = gpu.uniform([
        ['vec2u', [width, height]], ['f32', dt], ['f32', Math.exp(-dt / d.inhibitorLifetime)], ...d.inhibition.map((row): UniformEntry => ['vec4f', row]),
      ])
      gpu.compute(enc, REACT, [uniform, X, k, g, inhibitor], groups)
      // The inhibitor of the last step has nothing left to slow down.
      if (s < steps.length - 1) diffusion(gpu, stepVariance(d.inhibitorUm, (dt + steps[s + 1]) / 2, pitch))(enc, inhibitor, scratch)
    })
    gpu.release(X, k, inhibitor, scratch)
    return g
  }
}
