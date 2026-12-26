import type { ExposeParams, ExposeStage as ExposeContract, Region } from '../contracts.ts'
import type { Field, Gpu } from '../gpu/gpu.ts'
import { COMMON, groups8 } from '../gpu/wgsl.ts'

/**
 * Luminance (mid grey = 0.18) below which a pixel's colour is blended towards equal-energy
 * white: 12 stops under mid grey, where a camera file holds only noise and the ratio of its channels means nothing.
 */
export const DARK_LUMINANCE = 0.18 / 4096

const SHADER = /* wgsl */ `
struct Params {
  toXyz: mat3x3f,
  size: vec2u,
  offset: vec2f,
  centre: vec2f,
  scale: f32,
  inverseCorner2: f32,
  vignette: f32,
  gain: f32,
  lamps: f32,
  lutSize: u32,
  lutPerUv: f32,
  dark: f32,
}
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> rgb: array<vec4f>;
@group(0) @binding(2) var<storage, read> lut: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> exposure: array<vec4f>;

/** Catmull-Rom weights of the four texels around the fraction t of the middle interval. */
fn weights(t: f32) -> vec4f {
  return vec4f(
    t * (-0.5 + t * (1.0 - 0.5 * t)),
    1.0 + t * t * (-2.5 + 1.5 * t),
    t * (0.5 + t * (2.0 - 1.5 * t)),
    t * t * (-0.5 + 0.5 * t));
}

/** Bicubic lookup over (u', v'). The table continues past the locus below 0 and the cubic can undershoot: no light is negative. */
fn response(uv: vec2f) -> vec4f {
  let last = i32(p.lutSize) - 1;
  let at = clamp(uv * p.lutPerUv, vec2f(0.0), vec2f(f32(last)));
  let cell = min(vec2i(at), vec2i(last - 1));
  let wx = weights(at.x - f32(cell.x));
  let wy = weights(at.y - f32(cell.y));
  var sum = vec4f(0.0);
  for (var b = 0; b < 4; b++) {
    let row = clamp(cell.y + b - 1, 0, last) * (last + 1);
    for (var a = 0; a < 4; a++) {
      sum += wx[a] * wy[b] * lut[row + clamp(cell.x + a - 1, 0, last)];
    }
  }
  return max(sum, vec4f(0.0));
}

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= p.size)) { return; }
  let i = g.y * p.size.x + g.x;
  // Noise can push a channel below zero, light cannot be.
  var xyz = max(p.toXyz * rgb[i].rgb, vec3f(0.0));
  let c = xyz + max(p.dark - xyz.y, 0.0);
  // Light sources in finished pictures, source/lamps.ts: the fourth channel holds their part of R + G + B.
  let light = dot(rgb[i].rgb, vec3f(1.0));
  if (p.lamps > 0.0 && light > 0.0) { xyz *= 1.0 + p.lamps * clamp(rgb[i].a / light, 0.0, 1.0); }
  let uv = vec2f(4.0 * c.x, 9.0 * c.y) / (c.x + 15.0 * c.y + 3.0 * c.z);
  // cos^4 law: (1 + tan^2)^-2, scaled so that the corner of the frame loses the given number of stops.
  let d = p.offset + (vec2f(g.xy) + 0.5) * p.scale - p.centre;
  let cos2 = 1.0 / (1.0 + p.vignette * dot(d, d) * p.inverseCorner2);
  exposure[i] = p.gain * xyz.y * cos2 * cos2 * response(uv);
}
`

/** (r_corner / f)² of the cos⁴ law that loses `stops` in the corners. */
export const vignetteFactor = (stops: number): number => 2 ** (stops / 2) - 1

/** Camera RGB → exposure of every layer in lux·s, see docs/PHYSICS.md section 1. */
export class ExposeStage implements ExposeContract {
  private readonly gpu: Gpu

  constructor(gpu: Gpu) {
    this.gpu = gpu
  }

  encode(enc: GPUCommandEncoder, rgb: Field, region: Region, p: ExposeParams): Field {
    const { gpu } = this
    const { width, height } = rgb
    const out = gpu.field(width, height)
    const centre = [region.frameWidth / 2, region.frameHeight / 2]
    const uniform = gpu.uniform([
      ['mat3x3f', p.toXyz],
      ['vec2u', [width, height]],
      ['vec2f', [region.x, region.y]],
      ['vec2f', centre],
      ['f32', region.scale],
      ['f32', 1 / (centre[0] ** 2 + centre[1] ** 2)],
      ['f32', vignetteFactor(p.vignetteStops)],
      ['f32', p.gain],
      ['f32', p.lamps],
      ['u32', p.chroma.size],
      ['f32', (p.chroma.size - 1) / p.chroma.uvMax],
      ['f32', DARK_LUMINANCE],
    ])
    gpu.compute(enc, `${COMMON}${SHADER}`, [uniform, rgb, gpu.constant(p.chroma.data), out], groups8(width, height))
    return out
  }
}
