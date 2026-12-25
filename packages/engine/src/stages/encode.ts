/** XYZ D50 → pixels of the output space: matrix, gamut and highlight compression, transfer function, dither, packing. */
import { CONES, GAMUT_WGSL } from '../color/gamut.ts'
import { SPACES } from '../color/spaces.ts'
import type { EncodeStage as Contract } from '../contracts.ts'
import type { Field, Gpu } from '../gpu/gpu.ts'
import { COMMON, groups8 } from '../gpu/wgsl.ts'
import type { OutputSpace } from '../types/image.ts'

const ENCODE = /* wgsl */ `${COMMON}${GAMUT_WGSL}
struct Params {
  toRgb: mat3x3f,
  rgbToLms: mat3x3f,  // of the output space, for the gamut fit
  lmsToRgb: mat3x3f,
  curve: vec4f,       // 1/g, a, b, 1/c of the transfer curve
  cut: f32,           // linear value where its straight toe ends
  levels: f32,        // 255 or 65535
  seed: u32,
  isRgb: u32,         // 0 for XYZ output, which is only clipped
  size: vec2u,
  origin: vec2u,      // picture position of the first pixel (wraps around for negative ones)
}
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> xyz: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> pixels: array<u32>;

fn transfer(l: f32) -> f32 {
  // The ends are exact so that black and white stay pure: pow may miss 0 and 1 by an ulp, which the dither would turn into stray values.
  // White comes out of the f32 matrix a few ulp off.
  if (l >= 1.0 - 1e-6) { return 1.0; }
  if (l <= p.cut) { return l * p.curve.w; }
  return (pow(max(l, 1e-20), p.curve.x) - p.curve.z) / p.curve.y;
}

// See encode.reference.ts for the choice of noise.
fn quantise(v: f32, h: u32) -> u32 {
  let x = v * p.levels;
  var noise = unit(h) - 0.5;
  if (x >= 1.0 && x <= p.levels - 1.0) { noise = unit(h) + unit(pcg(h)) - 1.0; }
  return u32(clamp(floor(x + 0.5 + noise), 0.0, p.levels));
}

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= p.size)) { return; }
  let i = g.y * p.size.x + g.x;
  let c = xyz[i].xyz;
  var rgb = p.toRgb * c;
  if (p.isRgb == 1u) { rgb = fitToCube(rgb, c.y, p.rgbToLms, p.lmsToRgb); }
  rgb = clamp(rgb, vec3f(0.0), vec3f(1.0));
  let at = p.origin + g.xy;
  var q: vec3u;
  for (var k = 0u; k < 3u; k++) { q[k] = quantise(transfer(rgb[k]), hash4(p.seed, at.x, at.y, k)); }
  if (p.levels == 255.0) {
    pixels[i] = q.x | (q.y << 8u) | (q.z << 16u) | 0xff000000u;
  } else {
    pixels[2u * i] = q.x | (q.y << 16u);
    pixels[2u * i + 1u] = q.z | 0xffff0000u;
  }
}
`

const LINEAR = /* wgsl */ `
struct Params { toRgb: mat3x3f, size: vec2u }
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> xyz: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> rgb: array<vec4f>;

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= p.size)) { return; }
  let i = g.y * p.size.x + g.x;
  rgb[i] = vec4f(p.toRgb * xyz[i].xyz, 1.0);
}
`

export interface EncodeParams {
  space: OutputSpace
  bits: 8 | 16
  seed: number
  /** Position of the field's first pixel in the output picture. It keys the dither, so that tiles join without a repeating pattern. */
  origin?: [number, number]
}

export class EncodeStage implements Contract {
  private readonly gpu: Gpu

  constructor(gpu: Gpu) {
    this.gpu = gpu
  }

  /** The buffer comes from the field pool and belongs to the caller: read it, then `destroy()` it. */
  encode(enc: GPUCommandEncoder, xyz: Field, p: EncodeParams): GPUBuffer {
    const { width, height } = xyz
    const { fromXyzD50, trc } = SPACES[p.space]
    const { rgbToLms, lmsToRgb } = CONES[p.space]
    const out = this.gpu.field(width * (p.bits / 8), height, 1).buffer
    const params = this.gpu.uniform([
      ['mat3x3f', fromXyzD50], ['mat3x3f', rgbToLms], ['mat3x3f', lmsToRgb], ['vec4f', [1 / trc.g, trc.a, trc.b, trc.c ? 1 / trc.c : 0]], ['f32', trc.c * trc.d], ['f32', 2 ** p.bits - 1],
      ['u32', p.seed >>> 0], ['u32', p.space === 'xyz-d50' ? 0 : 1], ['vec2u', [width, height]], ['vec2u', p.origin ?? [0, 0]],
    ])
    this.gpu.compute(enc, ENCODE, [params, xyz, out], groups8(width, height))
    return out
  }

  linear(enc: GPUCommandEncoder, xyz: Field, space: OutputSpace): Field {
    const out = this.gpu.field(xyz.width, xyz.height)
    const params = this.gpu.uniform([['mat3x3f', SPACES[space].fromXyzD50], ['vec2u', [xyz.width, xyz.height]]])
    this.gpu.compute(enc, LINEAR, [params, xyz, out], groups8(xyz.width, xyz.height))
    return out
  }
}
