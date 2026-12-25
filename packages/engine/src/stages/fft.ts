import type { Field, Gpu } from '../gpu/gpu.ts'
import { COMMON, groups8 } from '../gpu/wgsl.ts'

/** Longest supported side. */
export const FFT_MAX = 4096

/** One Stockham butterfly pass of radix 2 or 4 along one axis. A pixel holds two complex numbers, (x + iy) and (z + iw). */
const shader = (radix: 2 | 4) => /* wgsl */ `${COMMON}
struct P { size: vec2u, axis: u32, done: u32, sign: f32 }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> roots: array<vec2f>; // exp(-2πik/n) for the length n of the axis
@group(0) @binding(2) var<storage, read> src: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> dst: array<vec4f>;

fn index(line: u32, along: u32) -> u32 {
  return select(line * p.size.x + along, along * p.size.x + line, p.axis == 1u);
}
fn turn(v: vec4f, w: vec2f) -> vec4f {
  return v * w.x + vec4f(-v.y, v.x, -v.w, v.z) * w.y;
}

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  let n = select(p.size.x, p.size.y, p.axis == 1u);
  let lines = select(p.size.y, p.size.x, p.axis == 1u);
  let j = g.x;
  let line = g.y;
  if (j >= n / ${radix}u || line >= lines) { return; }
  let k = j % p.done;                       // position inside the transforms finished so far (length done)
  let step = n / (p.done * ${radix}u);       // table step for the twiddle factors
  let to = (j - k) * ${radix}u + k;
  var v: array<vec4f, ${radix}>;
  for (var r = 0u; r < ${radix}u; r++) {
    let w = roots[r * k * step];
    v[r] = turn(src[index(line, j + r * (n / ${radix}u))], vec2f(w.x, p.sign * w.y));
  }
${radix === 2
  ? `  dst[index(line, to)] = v[0] + v[1];
  dst[index(line, to + p.done)] = v[0] - v[1];`
  : `  let a = v[0] + v[2];
  let b = v[0] - v[2];
  let c = v[1] + v[3];
  let d = turn(v[1] - v[3], vec2f(0.0, -p.sign));
  dst[index(line, to)] = a + c;
  dst[index(line, to + p.done)] = b + d;
  dst[index(line, to + 2u * p.done)] = a - c;
  dst[index(line, to + 3u * p.done)] = b - d;`}
}
`

/** 2D FFT of two complex numbers per pixel, both sides a power of two up to FFT_MAX. */
export class FftStage {
  private gpu: Gpu
  private roots = new Map<number, Float32Array>()

  constructor(gpu: Gpu) {
    this.gpu = gpu
  }

  /** Forward transform with exp(−iωx), inverse with exp(+iωx). Neither is normalised: forward then inverse gives width·height times the input. */
  encode(enc: GPUCommandEncoder, input: Field, inverse = false): Field {
    const { width, height } = input
    for (const n of [width, height]) if (n > FFT_MAX || (n & (n - 1)) !== 0) throw new Error(`fft: ${width}×${height} is not a supported size`)
    const passes: { axis: 0 | 1; done: number; radix: 2 | 4 }[] = []
    for (const axis of [0, 1] as const) {
      const n = axis === 0 ? width : height
      for (let done = 1; done < n; ) {
        const radix = done === 1 && Math.log2(n) % 2 === 1 ? 2 : 4
        passes.push({ axis, done, radix })
        done *= radix
      }
    }
    // Ping-pong between two fields; the first pass reads the caller's field, which is never written.
    const a = this.gpu.field(width, height)
    const b = passes.length > 1 ? this.gpu.field(width, height) : undefined
    let from = input
    for (const [i, { axis, done, radix }] of passes.entries()) {
      const to = i % 2 === 1 ? b! : a
      const uniform = this.gpu.uniform([['vec2u', [width, height]], ['u32', axis], ['u32', done], ['f32', inverse ? -1 : 1]])
      const n = axis === 0 ? width : height
      this.gpu.compute(enc, shader(radix), [uniform, this.gpu.constant(this.rootsOf(n)), from, to], groups8(n / radix, axis === 0 ? height : width))
      from = to
    }
    if (passes.length === 0) enc.copyBufferToBuffer(input.buffer, 0, a.buffer, 0, 16)
    else if (b) this.gpu.release(from === a ? b : a)
    return passes.length === 0 ? a : from
  }

  private rootsOf(n: number): Float32Array {
    let t = this.roots.get(n)
    if (!t) {
      t = new Float32Array(2 * n)
      for (let k = 0; k < n; k++) t.set([Math.cos((2 * Math.PI * k) / n), -Math.sin((2 * Math.PI * k) / n)], 2 * k)
      this.roots.set(n, t)
    }
    return t
  }
}
