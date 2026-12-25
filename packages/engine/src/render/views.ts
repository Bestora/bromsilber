/**
 * What the diagnostic views show: per-layer numbers as colours, red-sensitive layer in red, green in green, blue in blue (black and
 * white film has one layer and shows grey).
 */
import { D50_XY, SPACES } from '../color/spaces.ts'
import { adaptationMatrix, BRADFORD } from '../color/cat.ts'
import type { Field, Gpu } from '../gpu/gpu.ts'
import { groups8 } from '../gpu/wgsl.ts'
import { mul3 } from '../math/linalg.ts'

/**
 * `exposure`: linear light = scale · value, so that a neutral grey card at scale 0.18 / mid-grey exposure looks like mid grey.
 * `time`: value is a development time (1 = nominal) and linear light = 0.18 · 2^(TIME_STOPS · (value − 1)).
 */
export type LayerView = { kind: 'exposure'; scale: number; monochrome: boolean } | { kind: 'time'; monochrome: boolean }

/** A development time 10 % off shows as one stop. */
export const TIME_STOPS = 10

/** Linear sRGB → XYZ D50, the space every picture ends in. */
export const SRGB_TO_XYZ_D50 = mul3(adaptationMatrix(SPACES.srgb.white, D50_XY, BRADFORD), SPACES.srgb.toXyz)

const SHADER = /* wgsl */ `
struct P { toXyz: mat3x3f, size: vec2u, kind: u32, scale: f32, monochrome: u32 }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> value: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> xyz: array<vec4f>;

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= p.size)) { return; }
  let i = g.y * p.size.x + g.x;
  var v = value[i].rgb;
  if (p.monochrome == 1u) { v = v.rrr; }
  if (p.kind == 1u) { v = 0.18 * exp2(${TIME_STOPS}.0 * (v - 1.0)); } else { v *= p.scale; }
  xyz[i] = vec4f(p.toXyz * v, 1.0);
}
`

export function layersToXyz(gpu: Gpu, enc: GPUCommandEncoder, value: Field, view: LayerView): Field {
  const out = gpu.field(value.width, value.height)
  const uniform = gpu.uniform([
    ['mat3x3f', SRGB_TO_XYZ_D50], ['vec2u', [value.width, value.height]], ['u32', view.kind === 'time' ? 1 : 0],
    ['f32', view.kind === 'exposure' ? view.scale : 1], ['u32', view.monochrome ? 1 : 0],
  ])
  gpu.compute(enc, SHADER, [uniform, value, out], groups8(value.width, value.height))
  return out
}
