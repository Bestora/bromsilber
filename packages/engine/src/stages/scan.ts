import { SPACES } from '../color/spaces.ts'
import type { CompiledScan, ScanStage as ScanStageContract } from '../contracts.ts'
import type { Field, Gpu } from '../gpu/gpu.ts'
import { COMMON, groups8 } from '../gpu/wgsl.ts'
import { TABLE_SIZE, type ScanProgram } from '../scan/compile.ts'
import { TONE } from '../scan/tone.ts'

/** Light through the film, summed over the 36 wavelengths for three channels. Needs `spectrum` (scan/spectrum.ts) in scope. */
export const TRANSMITTED = /* wgsl */ `
fn transmitted(q: vec4f) -> vec3f {
  var sum = vec3f(0.0);
  for (var i = 0u; i < 36u; i++) {
    let dyes = spectrum[2u * i];
    let weight = spectrum[2u * i + 1u];
    sum += weight.xyz * exp(-LN10 * (weight.w + dot(q, dyes)));
  }
  return sum;
}
`

const vec3 = (v: ArrayLike<number>) => `vec3f(${v[0]}, ${v[1]}, ${v[2]})`
const matrix = (m: ArrayLike<number>) => `mat3x3f(${vec3([m[0], m[3], m[6]])}, ${vec3([m[1], m[4], m[7]])}, ${vec3([m[2], m[5], m[8]])})`

const { toXyz, toXyzD50 } = SPACES['linear-rec2020']

const SHADER = /* wgsl */ `
struct Params {
  matrix: mat3x3f,
  shift: vec3f,
  contrast: f32,
  size: vec2u,
  pivot: f32,
  black: f32,
  range: f32,
  saturation: f32,
  lift: f32,
}
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> amount: array<vec4f>;
@group(0) @binding(2) var<storage, read> spectrum: array<vec4f>;
@group(0) @binding(3) var<storage, read> table: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> xyz: array<vec4f>;
${TRANSMITTED}
fn lookup(density: f32, k: u32) -> f32 {
  var lo = 0u;
  var hi = ${TABLE_SIZE - 1}u;
  while (hi - lo > 1u) {
    let m = (lo + hi) / 2u;
    if (table[m][k] < density) { lo = m; } else { hi = m; }
  }
  let d0 = table[lo][k];
  let f = clamp((density - d0) / max(table[hi][k] - d0, 1e-7), 0.0, 1.0);
  return mix(table[lo].w, table[hi].w, f);
}

// scan/tone.ts
fn roll(x: f32, power: f32) -> f32 { return x / pow(1.0 + pow(x, power), 1.0 / power); }
fn paper(x: f32) -> f32 {
  let above = x >= 0.0;
  let range = select(${TONE.mid - TONE.black}, ${-TONE.mid}, above);
  let t = max(${TONE.slope} * abs(x) / range, 1e-6);
  return ${TONE.mid} + select(-1.0, 1.0, above) * range * roll(t, select(${TONE.toe.toFixed(3)}, ${TONE.shoulder.toFixed(3)}, above));
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= p.size.x || id.y >= p.size.y) { return; }
  let at = id.y * p.size.x + id.x;
  let density = -log(max(transmitted(amount[at]), vec3f(1e-10))) / LN10;
  let value = vec3f(lookup(density.x, 0u), lookup(density.y, 1u), lookup(density.z, 2u));
  let linear = p.matrix * exp(value * LN10);
  let exposure = p.pivot + p.contrast * (log(max(linear, vec3f(1e-7))) / LN10 - p.pivot) + p.shift;
  var rgb: vec3f;
  for (var k = 0u; k < 3u; k++) {
    var y: f32;
    if (p.lift > 0.0) {
      let x = min(exposure[k], 0.0);
      y = x + log(p.lift / (1.0 + (p.lift - 1.0) * exp(x * LN10))) / LN10;
    } else {
      y = paper(clamp(exposure[k], -12.0, 12.0));
    }
    rgb[k] = exp(LN10 * min(0.0, ${TONE.black} + (y - (${TONE.black}) + p.black * (${TONE.black})) / p.range));
  }
  let luma = dot(rgb, ${vec3(toXyz.slice(3, 6))});
  rgb = max(vec3f(luma) + p.saturation * (rgb - luma), vec3f(0.0));
  xyz[at] = vec4f(${matrix(toXyzD50)} * rgb, 1.0);
}
`

/** Lane amounts → scanned and rendered picture in XYZ (D50, media white Y = 1). Does not apply the scanner's blur. */
export class ScanStage implements ScanStageContract {
  private gpu: Gpu

  constructor(gpu: Gpu) {
    this.gpu = gpu
  }

  encode(enc: GPUCommandEncoder, amount: Field, compiled: CompiledScan): Field {
    const p = compiled as ScanProgram
    const out = this.gpu.field(amount.width, amount.height)
    const params = this.gpu.uniform([
      ['mat3x3f', p.matrix], ['vec3f', p.shift], ['f32', p.contrast], ['vec2u', [amount.width, amount.height]],
      ['f32', p.pivot], ['f32', p.black], ['f32', Math.max(p.white - p.black, 0.01)], ['f32', p.saturation], ['f32', p.lift],
    ])
    this.gpu.compute(enc, COMMON + SHADER, [params, amount, this.gpu.constant(p.spectrum), this.gpu.constant(p.table), out], groups8(amount.width, amount.height))
    return out
  }
}
