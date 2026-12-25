/**
 * The developer bath on the coarse grid (docs/PHYSICS.md section 4): developer is used up where much develops, diffuses in the
 * gelatin and is replenished by agitation. The result is exactly 1 for every even field with normal agitation.
 */
import type { BathStage as Contract, CompiledFilm, Region } from '../contracts.ts'
import type { Field, Gpu, UniformEntry } from '../gpu/gpu.ts'
import { COMMON, groups8 } from '../gpu/wgsl.ts'
import { bathBlock, BATH_STEPS, NORMAL_REPLENISH_TIME } from './bath.reference.ts'
import { bilinear, DEVELOPED_AFTER, diffusion, LATENT_DENSITY } from './develop.ts'
import { stepVariance } from './develop.reference.ts'

/** Developable density X of every block of coarse pixels: the developer grid sees only the mean. */
const AVERAGE = /* wgsl */ `${COMMON}
struct P { size: vec2u, cells: vec2u, block: u32 }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> exposure: array<vec4f>;
@group(0) @binding(2) var<storage, read> latent: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> average: array<vec4f>;
${LATENT_DENSITY}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= p.cells)) { return; }
  let first = id.xy * p.block;
  let end = min(first + p.block, p.size);
  var sum = vec4f();
  for (var y = first.y; y < end.y; y++) {
    for (var x = first.x; x < end.x; x++) { sum += latentDensity(exposure[y * p.size.x + x]); }
  }
  average[id.y * p.cells.x + id.x] = sum / f32((end.x - first.x) * (end.y - first.y));
}
`

/** WGSL twin of `bathStep`; used by the developer grid and by the even reference area, so both round alike. */
const BATH_STEP = /* wgsl */ `
struct Film { b0: vec4f, b1: vec4f, b2: vec4f, b3: vec4f, kdt: vec4f, keep: f32, exhaustion: f32, dt: f32, replenishTime: f32 }
struct Spot { used: f32, usedTime: f32, g: vec4f, inhibitor: vec4f }
${DEVELOPED_AFTER}
fn bathStep(f: Film, X: vec4f, spot: Spot) -> Spot {
  let A = 1.0 - spot.used;
  let g = developedAfter(spot.g, spot.inhibitor, mat4x4f(f.b0, f.b1, f.b2, f.b3), f.kdt * A);
  let released = X * (g - spot.g);
  let lambda = f.exhaustion * dot(released, vec4f(1.0)) / (max(A, 1e-6) * f.dt);
  let rate = 1.0 / f.replenishTime + lambda;
  let equilibrium = lambda / rate;
  let decay = exp(-rate * f.dt);
  return Spot(
    equilibrium + (spot.used - equilibrium) * decay,
    spot.usedTime + equilibrium * f.dt + (spot.used - equilibrium) * (1.0 - decay) / rate,
    g,
    spot.inhibitor * f.keep + released,
  );
}
`

/** `size` is the coarse field, `cells` the developer grid of blocks with `block` pixels a side, `time` the development time. */
const PARAMS = /* wgsl */ `
struct P { film: Film, size: vec2u, cells: vec2u, block: f32, time: f32 }
@group(0) @binding(0) var<uniform> p: P;
`

/** One time step of the developer grid. `used` is kept apart from the rest because only it diffuses. */
const REACT = /* wgsl */ `${BATH_STEP}${PARAMS}
struct Emulsion { g: vec4f, inhibitor: vec4f }
@group(0) @binding(1) var<storage, read> X: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> used: array<f32>;
@group(0) @binding(3) var<storage, read_write> usedTime: array<f32>;
@group(0) @binding(4) var<storage, read_write> emulsion: array<Emulsion>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= p.cells)) { return; }
  let i = id.y * p.cells.x + id.x;
  let next = bathStep(p.film, X[i], Spot(used[i], usedTime[i], emulsion[i].g, emulsion[i].inhibitor));
  used[i] = next.used;
  usedTime[i] = next.usedTime;
  emulsion[i] = Emulsion(next.g, next.inhibitor);
}
`

/** tau = ∫A here / ∫A of an endless even area with this exposure and normal agitation, written as 1 + difference. */
const TAU_SHADER = /* wgsl */ `${COMMON}${BATH_STEP}${PARAMS}
@group(0) @binding(1) var<storage, read> exposure: array<vec4f>;
@group(0) @binding(2) var<storage, read> latent: array<vec4f>;
@group(0) @binding(3) var<storage, read> usedTime: array<f32>;
@group(0) @binding(4) var<storage, read_write> tau: array<vec4f>;
${LATENT_DENSITY}
${bilinear('usedTimeAt', 'usedTime', 'f32')}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= p.size)) { return; }
  let i = id.y * p.size.x + id.x;
  let X = latentDensity(exposure[i]);
  var even = Spot();
  for (var s = 0; s < ${BATH_STEPS}; s++) { even = bathStep(p.film, X, even); }
  let here = usedTimeAt((vec2f(id.xy) + 0.5) / p.block - 0.5, p.cells);
  tau[i] = vec4f(1.0 + (even.usedTime - here) / (p.time - even.usedTime));
}
`

export class BathStage implements Contract {
  private gpu: Gpu

  constructor(gpu: Gpu) {
    this.gpu = gpu
  }

  encode(enc: GPUCommandEncoder, coarseExposure: Field, region: Region, film: CompiledFilm): Field {
    const gpu = this.gpu
    const d = film.development
    const { width, height } = coarseExposure
    const dt = d.time / BATH_STEPS
    const pitch = region.umPerPixel * region.scale
    const block = bathBlock(pitch)
    const cells: [number, number] = [Math.ceil(width / block), Math.ceil(height / block)]
    const uniform = (replenishTime: number) =>
      gpu.uniform([
        ...d.inhibition.map((row): UniformEntry => ['vec4f', row]),
        ['vec4f', d.rate.map(k => k * dt)],
        ['f32', Math.exp(-dt / d.inhibitorLifetime)],
        ['f32', d.exhaustion],
        ['f32', dt],
        ['f32', replenishTime],
        ['vec2u', [width, height]],
        ['vec2u', cells],
        ['f32', block],
        ['f32', d.time],
      ])

    const latent = gpu.constant(film.latent)
    const cellX = gpu.field(...cells)
    const average = gpu.uniform([['vec2u', [width, height]], ['vec2u', cells], ['u32', block]])
    gpu.compute(enc, AVERAGE, [average, coarseExposure, latent, cellX], groups8(...cells))

    const used = gpu.field(...cells, 1)
    const usedTime = gpu.field(...cells, 1)
    const scratch = gpu.field(...cells, 1)
    const emulsion = gpu.field(2 * cells[0], cells[1]) // g and inhibitor, two vec4f per cell
    for (const f of [used, usedTime, emulsion]) enc.clearBuffer(f.buffer)
    const chosen = uniform(d.replenishTime)
    const spread = diffusion(gpu, stepVariance(d.developerUm, dt, pitch * block))
    for (let s = 0; s < BATH_STEPS; s++) {
      gpu.compute(enc, REACT, [chosen, cellX, used, usedTime, emulsion], groups8(...cells))
      spread(enc, used, scratch)
    }

    const tau = gpu.field(width, height)
    gpu.compute(enc, TAU_SHADER, [uniform(NORMAL_REPLENISH_TIME), coarseExposure, latent, usedTime, tau], groups8(width, height))
    gpu.release(cellX, used, usedTime, scratch, emulsion)
    return tau
  }
}
