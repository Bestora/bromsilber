import type { CompiledFilm, DirectStage as DirectStageContract } from '../contracts.ts'
import type { Field, Gpu } from '../gpu/gpu.ts'
import { COMMON, groups8 } from '../gpu/wgsl.ts'
import { viewSpectrum, type DirectView } from '../scan/direct.ts'
import { TRANSMITTED } from './scan.ts'

const SHADER = /* wgsl */ `
struct Params { size: vec2u, gain: f32 }
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> amount: array<vec4f>;
@group(0) @binding(2) var<storage, read> spectrum: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> xyz: array<vec4f>;
${TRANSMITTED}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= p.size.x || id.y >= p.size.y) { return; }
  let at = id.y * p.size.x + id.x;
  xyz[at] = vec4f(p.gain * transmitted(amount[at]), 1.0);
}
`

/** The film itself on a light table or on a projection screen. Lane amounts → XYZ (D50). */
export class DirectStage implements DirectStageContract {
  private gpu: Gpu
  /** Per compiled film, so that previews do not rebuild and re-upload the table for every frame. */
  private tables = new WeakMap<CompiledFilm, Partial<Record<DirectView, Float32Array>>>()

  constructor(gpu: Gpu) {
    this.gpu = gpu
  }

  /** `brightness` in stops. */
  encode(enc: GPUCommandEncoder, amount: Field, film: CompiledFilm, p: { view: DirectView; brightness: number }): Field {
    let views = this.tables.get(film)
    if (!views) this.tables.set(film, (views = {}))
    const spectrum = (views[p.view] ??= viewSpectrum(film, p.view))
    const out = this.gpu.field(amount.width, amount.height)
    const params = this.gpu.uniform([['vec2u', [amount.width, amount.height]], ['f32', 2 ** p.brightness]])
    this.gpu.compute(enc, COMMON + SHADER, [params, amount, this.gpu.constant(spectrum), out], groups8(amount.width, amount.height))
    return out
  }
}
