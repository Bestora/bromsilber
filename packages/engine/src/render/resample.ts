/**
 * A rectangle of one field as a field of another size: exact area average to make it smaller, nearest or bilinear to magnify it.
 */
import type { Field, Gpu } from '../gpu/gpu.ts'
import { groups8 } from '../gpu/wgsl.ts'

export interface Sampling {
  /** Source position, in source pixels, of the left and top edge of the first output pixel. */
  offset: [number, number]
  /** Source pixels per output pixel. */
  step: [number, number]
  /** `area` mirrors at the borders of the source (like the tiles of the sensor), the magnifying filters repeat the edge. */
  filter: 'area' | 'linear' | 'nearest'
}

const FILTERS = { area: 0, linear: 1, nearest: 2 }

const SHADER = /* wgsl */ `
struct P { size: vec2u, srcSize: vec2u, offset: vec2f, step: vec2f, filtering: u32 }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> src: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> dst: array<vec4f>;

fn mirror(i: i32, n: i32) -> i32 {
  let m = ((i % (2 * n)) + 2 * n) % (2 * n);
  return min(m, 2 * n - 1 - m);
}
fn at(x: i32, y: i32) -> vec4f { return src[u32(y) * p.srcSize.x + u32(x)]; }

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= p.size)) { return; }
  let n = vec2i(p.srcSize);
  let lo = p.offset + vec2f(g.xy) * p.step;
  var v = vec4f(0.0);
  if (p.filtering == 0u) {
    let hi = lo + p.step;
    for (var y = i32(floor(lo.y)); f32(y) < hi.y; y++) {
      let h = min(f32(y) + 1.0, hi.y) - max(f32(y), lo.y);
      for (var x = i32(floor(lo.x)); f32(x) < hi.x; x++) {
        let w = min(f32(x) + 1.0, hi.x) - max(f32(x), lo.x);
        v += w * h * at(mirror(x, n.x), mirror(y, n.y));
      }
    }
    v /= p.step.x * p.step.y;
  } else if (p.filtering == 2u) {
    let c = clamp(vec2i(floor(lo + 0.5 * p.step)), vec2i(0), n - 1);
    v = at(c.x, c.y);
  } else {
    let c = clamp(lo + 0.5 * p.step - 0.5, vec2f(0.0), vec2f(n - 1));
    let a = vec2i(floor(c));
    let b = min(a + 1, n - 1);
    let f = c - vec2f(a);
    v = mix(mix(at(a.x, a.y), at(b.x, a.y), f.x), mix(at(a.x, b.y), at(b.x, b.y), f.x), f.y);
  }
  dst[g.y * p.size.x + g.x] = v;
}
`

/** New field of `width` × `height`; the caller releases it. */
export function resample(gpu: Gpu, enc: GPUCommandEncoder, src: Field, width: number, height: number, p: Sampling): Field {
  const out = gpu.field(width, height)
  const uniform = gpu.uniform([['vec2u', [width, height]], ['vec2u', [src.width, src.height]], ['vec2f', p.offset], ['vec2f', p.step], ['u32', FILTERS[p.filter]]])
  gpu.compute(enc, SHADER, [uniform, src, out], groups8(width, height))
  return out
}

/** Copy a rectangle between two 4-channel fields. */
export function copyRect(enc: GPUCommandEncoder, src: Field, sx: number, sy: number, dst: Field, dx: number, dy: number, width: number, height: number): void {
  for (let row = 0; row < height; row++) {
    enc.copyBufferToBuffer(src.buffer, ((sy + row) * src.width + sx) * 16, dst.buffer, ((dy + row) * dst.width + dx) * 16, width * 16)
  }
}
