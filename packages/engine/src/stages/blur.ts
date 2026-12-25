import type { BlurStage as BlurContract } from '../contracts.ts'
import type { Field, Gpu } from '../gpu/gpu.ts'
import { COMMON, groups8 } from '../gpu/wgsl.ts'
import { gammaP } from '../math/special.ts'
import type { Vec4 } from '../types/common.ts'

/** Below this sigma (pixels) a Gaussian puts less than 1e-20 of its weight outside the centre pixel. */
const COPY_BELOW = 0.05
/** Kernel radius in sigmas. The cut tail holds 7e-6 of the light, small enough not to show as an edge around a lamp. */
const REACH = 4.5
/** vec4 reads per dispatch: some ten milliseconds on a weak GPU, far from any watchdog. */
const TAPS_PER_DISPATCH = 2 ** 24

/**
 * Weights w_0 … w_R of a Gaussian integrated over pixels, w_k = ∫ from k − ½ to k + ½ of G(x) dx, normalised to w_0 + 2·Σ w_k = 1.
 * Integrating instead of sampling keeps sigmas below one pixel exact.
 */
export function gaussianWeights(sigma: number): Float64Array {
  if (!(sigma >= COPY_BELOW)) return Float64Array.of(1)
  // Upper tail Φ(−x/σ) for x > 0, from the incomplete gamma function: erf(z) = P(½, z²).
  const above = (x: number) => 0.5 * (1 - gammaP(0.5, (x * x) / (2 * sigma * sigma)))
  const w = new Float64Array(Math.ceil(REACH * sigma) + 1)
  w[0] = 1 - 2 * above(0.5)
  for (let k = 1; k < w.length; k++) w[k] = above(k - 0.5) - above(k + 0.5)
  const total = w.reduce((s, v) => s + 2 * v, -w[0])
  return w.map(v => v / total)
}

/**
 * One direction of the separable blur. `inputs` and `outputs` are 1 or 2: the two Gaussians of a double blur share
 * their passes (rows read one field and write two, columns read two and write their mix).
 */
const shader = (inputs: 1 | 2, outputs: 1 | 2) => {
  const kernels = Math.max(inputs, outputs)
  return /* wgsl */ `${COMMON}
struct P { size: vec2u, axis: u32, radius: u32, mixing: vec4f, first: u32 }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> weights: array<vec4f>; // ${kernels} per distance
@group(0) @binding(2) var<storage, read> in0: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> out0: array<vec4f>;
${inputs === 2 ? '@group(0) @binding(4) var<storage, read> in1: array<vec4f>;' : ''}
${outputs === 2 ? '@group(0) @binding(4) var<storage, read_write> out1: array<vec4f>;' : ''}

// Half-sample mirroring (-1 → 0, n → n-1), repeated as often as a wide kernel needs. It keeps the total light.
fn mirror(i: i32, n: i32) -> u32 {
  let m = ((i % (2 * n)) + 2 * n) % (2 * n);
  return u32(min(m, 2 * n - 1 - m));
}
fn index(line: u32, along: u32) -> u32 {
  return select(line * p.size.x + along, along * p.size.x + line, p.axis == 1u);
}

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  let at = vec2u(g.x, g.y + p.first);
  if (any(at >= p.size)) { return; }
  let n = i32(select(p.size.x, p.size.y, p.axis == 1u));
  let along = i32(select(at.x, at.y, p.axis == 1u));
  let line = select(at.y, at.x, p.axis == 1u);
  let here = at.y * p.size.x + at.x;
  var a = weights[0] * in0[here];
  ${kernels === 2 ? `var b = weights[1] * ${inputs === 2 ? 'in1' : 'in0'}[here];` : ''}
  for (var k = 1; k <= i32(p.radius); k++) {
    let lo = index(line, mirror(along - k, n));
    let hi = index(line, mirror(along + k, n));
    let pair = in0[lo] + in0[hi];
    a += weights[${kernels}u * u32(k)] * pair;
    ${kernels === 2 ? `b += weights[2u * u32(k) + 1u] * ${inputs === 2 ? '(in1[lo] + in1[hi])' : 'pair'};` : ''}
  }
  ${outputs === 2 ? 'out0[here] = a; out1[here] = b;' : inputs === 2 ? 'out0[here] = (1.0 - p.mixing) * a + p.mixing * b;' : 'out0[here] = a;'}
}
`
}

/** Separable Gaussian per lane with mirrored borders. */
export class BlurStage implements BlurContract {
  private gpu: Gpu

  constructor(gpu: Gpu) {
    this.gpu = gpu
  }

  encode(enc: GPUCommandEncoder, input: Field, sigma: Vec4): Field {
    const out = this.gpu.field(input.width, input.height)
    if (sigma.every(s => !(s >= COPY_BELOW))) {
      enc.copyBufferToBuffer(input.buffer, 0, out.buffer, 0, input.width * input.height * 16)
      return out
    }
    const weights = this.weights([sigma])
    const rows = this.gpu.field(input.width, input.height)
    this.pass(enc, weights, 0, [input], [rows])
    this.pass(enc, weights, 1, [rows], [out])
    this.gpu.release(rows)
    return out
  }

  encodeDouble(enc: GPUCommandEncoder, input: Field, core: Vec4, wide: Vec4, wideWeight: Vec4): Field {
    if (wideWeight.every(w => w === 0)) return this.encode(enc, input, core)
    const weights = this.weights([core, wide])
    const { width, height } = input
    const [a, b, out] = [this.gpu.field(width, height), this.gpu.field(width, height), this.gpu.field(width, height)]
    this.pass(enc, weights, 0, [input], [a, b])
    this.pass(enc, weights, 1, [a, b], [out], wideWeight)
    this.gpu.release(a, b)
    return out
  }

  /** Weight table [(k·kernels + kernel)·4 + lane] up to the widest of all sigmas. */
  private weights(sigmas: Vec4[]): { buffer: GPUBuffer; radius: number } {
    const tables = sigmas.map(s => s.map(gaussianWeights))
    const length = Math.max(...tables.flat().map(w => w.length))
    const data = new Float32Array(length * sigmas.length * 4)
    tables.forEach((lanes, kernel) => lanes.forEach((w, lane) => w.forEach((v, k) => (data[(k * sigmas.length + kernel) * 4 + lane] = v))))
    return { buffer: this.gpu.temporary(data), radius: length - 1 }
  }

  private pass(enc: GPUCommandEncoder, weights: { buffer: GPUBuffer; radius: number }, axis: 0 | 1, inputs: Field[], outputs: Field[], mixing: Vec4 = [0, 0, 0, 0]): void {
    const { width, height } = inputs[0]
    const code = shader(inputs.length as 1 | 2, outputs.length as 1 | 2)
    const rows = Math.max(1, Math.floor(TAPS_PER_DISPATCH / (width * (2 * weights.radius + 1) * 8))) * 8
    for (let first = 0; first < height; first += rows) {
      const uniform = this.gpu.uniform([['vec2u', [width, height]], ['u32', axis], ['u32', weights.radius], ['vec4f', mixing], ['u32', first]])
      this.gpu.compute(enc, code, [uniform, weights.buffer, inputs[0], outputs[0], ...inputs.slice(1), ...outputs.slice(1)], groups8(width, Math.min(rows, height - first)))
    }
  }
}
