/**
 * The darkroom print (docs/PHYSICS.md section 8): per pixel the lamp shines through the negative onto the paper's
 * emulsions, their curves give dye or silver, and the viewing light comes back from the paper (or through the print film).
 */
import type { CompiledPrint as PrintContract, EnlargeStage as EnlargeContract, Region } from '../contracts.ts'
import type { Field, Gpu } from '../gpu/gpu.ts'
import { COMMON, groups8 } from '../gpu/wgsl.ts'
import { CURVE_STEPS, type CompiledPrint } from '../print/compile.ts'

/** f32 per wavelength sample in the spectra buffer: film dyes, exposure weights, paper dyes, view weights, two base densities. */
const BAND = 20

const SHADER = /* wgsl */ `
struct Params {
  size: vec2u,
  localCount: u32,
  curveSteps: u32,
  origin: vec2f,
  step: f32,
  flare: f32,
  curveFrom: f32,
  curveStep: f32,
  flash: vec4f,
}
struct Band { filmDyes: vec4f, expose: vec4f, paperDyes: vec4f, view: vec4f, base: vec4f }
struct Local { centre: vec2f, direction: vec2f, size: f32, feather: f32, stops: f32, shape: u32 }

@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> amount: array<vec4f>;
@group(0) @binding(2) var<storage, read> bands: array<Band, 36>;
@group(0) @binding(3) var<storage, read> curves: array<vec4f>;
@group(0) @binding(4) var<storage, read> locals: array<Local>;
@group(0) @binding(5) var<storage, read_write> xyz: array<vec4f>;

/** Dodging and burning in stops at a position measured in long sides of the frame. */
fn localStops(at: vec2f) -> f32 {
  var stops = 0.0;
  for (var i = 0u; i < p.localCount; i++) {
    let l = locals[i];
    let d = at - l.centre;
    var weight: f32;
    if (l.shape == 0u) {
      let t = clamp((length(d) / l.size - 1.0) / (2.0 * l.feather) + 0.5, 0.0, 1.0);
      weight = 1.0 - t * t * (3.0 - 2.0 * t);
    } else {
      let t = clamp(dot(d, l.direction) / l.size + 0.5, 0.0, 1.0);
      weight = 1.0 - t * t * (3.0 - 2.0 * t);
    }
    stops += weight * l.stops;
  }
  return stops;
}

fn curve(logE: vec4f) -> vec4f {
  let last = f32(p.curveSteps - 1u);
  let x = clamp((logE - p.curveFrom) / p.curveStep, vec4f(0.0), vec4f(last));
  let n = min(vec4u(x), vec4u(p.curveSteps - 2u));
  let low = vec4f(curves[n.x].x, curves[n.y].y, curves[n.z].z, curves[n.w].w);
  let high = vec4f(curves[n.x + 1u].x, curves[n.y + 1u].y, curves[n.z + 1u].z, curves[n.w + 1u].w);
  return mix(low, high, x - vec4f(n));
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= p.size)) { return; }
  let index = g.y * p.size.x + g.x;
  let q = amount[index];
  var exposure = vec4f(0.0);
  for (var b = 0u; b < 36u; b++) {
    let T = exp(-LN10 * (bands[b].base.x + dot(q, bands[b].filmDyes)));
    exposure += bands[b].expose * T;
  }
  let stops = localStops(p.origin + (vec2f(g.xy) + 0.5) * p.step);
  let paper = curve(log10v(max(exposure * exp2(stops) + p.flash, vec4f(1e-30))));
  var seen = vec3f(0.0);
  for (var b = 0u; b < 36u; b++) {
    let R = exp(-LN10 * (bands[b].base.y + dot(paper, bands[b].paperDyes))) + p.flare;
    seen += bands[b].view.xyz * R;
  }
  xyz[index] = vec4f(seen, 1.0);
}
`

export class EnlargeStage implements EnlargeContract {
  private gpu: Gpu
  private spectra = new WeakMap<CompiledPrint, Float32Array>()

  constructor(gpu: Gpu) {
    this.gpu = gpu
  }

  encode(enc: GPUCommandEncoder, amount: Field, region: Region, print: PrintContract): Field {
    const p = print as CompiledPrint
    const out = this.gpu.field(amount.width, amount.height)
    const long = Math.max(region.frameWidth, region.frameHeight)
    const locals = new Float32Array(8 * Math.max(1, p.local.length))
    const shapes = new Uint32Array(locals.buffer)
    p.local.forEach((l, i) => {
      const angle = ((l.angle ?? 0) * Math.PI) / 180
      locals.set([(l.x * region.frameWidth) / long, (l.y * region.frameHeight) / long, -Math.sin(angle), Math.cos(angle), Math.max(l.size, 1e-6),
        Math.max(l.feather, 1e-3), p.darkening * l.stops], i * 8)
      shapes[i * 8 + 7] = l.shape === 'circle' ? 0 : 1
    })
    const uniform = this.gpu.uniform([
      ['vec2u', [amount.width, amount.height]], ['u32', p.local.length], ['u32', CURVE_STEPS],
      ['vec2f', [region.x / long, region.y / long]], ['f32', region.scale / long], ['f32', p.flare],
      ['f32', p.curveFrom], ['f32', p.curveStep], ['vec4f', p.flash],
    ])
    this.gpu.compute(enc, COMMON + SHADER,
      [uniform, amount, this.gpu.constant(this.bands(p)), this.gpu.constant(p.curves), this.gpu.temporary(locals), out],
      groups8(amount.width, amount.height))
    return out
  }

  /** The spectra of film and paper packed per wavelength; built once per compiled print. */
  private bands(p: CompiledPrint): Float32Array {
    let bands = this.spectra.get(p)
    if (!bands) {
      bands = new Float32Array(36 * BAND)
      for (let b = 0; b < 36; b++) {
        const lanes = (a: Float32Array) => a.subarray(b * 4, b * 4 + 4)
        bands.set(lanes(p.film.dyes), b * BAND)
        bands.set(lanes(p.expose), b * BAND + 4)
        bands.set(lanes(p.dyes), b * BAND + 8)
        bands.set(lanes(p.view), b * BAND + 12)
        bands.set([p.film.dmin[b], p.dmin[b]], b * BAND + 16)
      }
      this.spectra.set(p, bands)
    }
    return bands
  }
}
