/**
 * Bayer samples → camera RGB in sensor orientation, in six passes. The method and its double-precision version are in
 * demosaic.reference.ts. The first pass also normalises, applies the lens shading and restores clipped highlights, so the
 * interpolation already sees a consistent mosaic.
 */
import type { BayerTile, DemosaicStage as Contract } from '../contracts.ts'
import type { Field, Gpu } from '../gpu/gpu.ts'
import { COMMON, groups8 } from '../gpu/wgsl.ts'
import { HIGHLIGHT_WGSL } from '../source/highlights.ts'
import { SHADING_WGSL, type Shading } from '../source/shading.ts'

export interface ShadedBayerTile extends BayerTile {
  /** Lens shading: the gain grid over the whole sensor (planes = CFA positions of the sensor) and where the tile lies on it. */
  shading?: { map: Shading; x: number; y: number; imageWidth: number; imageHeight: number }
  /** See SourceImage: the samples are taken as they are. */
  highlightsRestored?: boolean
}

/** Pixels around a result that influence it (1 + 2 + 1 + 4 + 3 + 1): tiles need this margin to match the whole picture. */
export const DEMOSAIC_SUPPORT = 12

/**
 * The interpolation works on sqrt(level + ROOT_OFFSET). In linear light the gradient correction overshoots at strong edges: a
 * clipped lamp gets magenta rings and black holes around it. The root compresses such steps and evens out shot noise; the offset
 * (1 % of the clipping level) keeps it nearly linear in deep shadows, where a plain root would shift the mean.
 */
export const ROOT_OFFSET = 0.01

/**
 * Every interpolated value stays within the samples of its colour around the pixel and the sample measured at the pixel itself,
 * plus this share of that range. Without the limit the gradient correction runs past zero where the colours change in opposite
 * ways, and saturated lights get dark rims. The pixel's own sample belongs to the range because on grey detail it is the best
 * witness of the value: with the neighbours alone, fine detail would be cut flat.
 */
export const OVERSHOOT = 0.1

const HEADER = /* wgsl */ `
struct P {
  size: vec2u, cfa: vec4u, black: vec4f, white: vec4f, neutral: vec4f,
  shadeAt: vec2f, imageSize: vec2f, gridSize: vec2u, gridOrigin: vec2f, gridSpacing: vec2f, clips: f32,
}
@group(0) @binding(0) var<uniform> p: P;

/* Mirrored about the border pixel, which keeps the CFA colour. */
fn mirrored(q: vec2i) -> vec2u {
  let n = max(vec2i(p.size) - 1, vec2i(1));
  let m = ((q % (2 * n)) + 2 * n) % (2 * n);
  return vec2u(min(n - abs(m - n), vec2i(p.size) - 1));
}
fn index(q: vec2i) -> u32 { let m = mirrored(q); return m.y * p.size.x + m.x; }
fn colour(q: vec2i) -> u32 { return p.cfa[u32((q.y & 1) * 2 + (q.x & 1))]; }
`

const ENTRY = '@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {\n  if (any(g.xy >= p.size)) { return; }\n  let q = vec2i(g.xy);\n  let i = g.y * p.size.x + g.x;'

/* Pass 0: the root of levels = value / neutral. */
const MOSAIC = /* wgsl */ `
@group(0) @binding(1) var<storage, read> samples: array<u32>;
@group(0) @binding(2) var<storage, read> grid: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> mosaic: array<f32>;
${SHADING_WGSL}
/* (level, clippedness) of one sample. */
fn level_at(m: vec2u) -> vec2f {
  let k = (m.y & 1u) * 2u + (m.x & 1u);
  let j = m.y * p.size.x + m.x;
  let raw = f32((samples[j >> 1u] >> ((j & 1u) * 16u)) & 0xffffu);
  let v = (raw - p.black[k]) / (p.white[k] - p.black[k]);
  let sensor = p.shadeAt + vec2f(m);
  let plane = (u32(sensor.y) & 1u) * 2u + (u32(sensor.x) & 1u);
  return vec2f(v * gain_at((sensor + 0.5) / p.imageSize)[plane] / p.neutral[p.cfa[k]], p.clips * clippedness(v));
}
${ENTRY}
  let own = level_at(g.xy);
  var w = own.x;
  if (own.y > 0.0) {
    // The pixel formula on the brightest sample of each colour around (see demosaic.reference.ts).
    var brightest = vec3f(-1e9);
    var measured = vec3f(0.0);
    for (var dy = -1; dy <= 1; dy++) {
      for (var dx = -1; dx <= 1; dx++) {
        let r = q + vec2i(dx, dy);
        let c = colour(r);
        let s = level_at(mirrored(r));
        if (s.x > brightest[c]) {
          brightest[c] = s.x;
          measured[c] = 1.0 - s.y;
        }
      }
    }
    let peak = max(brightest.r, max(brightest.g, brightest.b));
    let level = highlight_level(dot(measured, brightest), dot(measured, vec3f(1.0)), peak);
    w += own.y * max(0.0, level - w);
  }
  mosaic[i] = sqrt(max(w + ${ROOT_OFFSET}, 0.0));
}`

/* Pass 1: G − C along rows and columns. */
const DIFFERENCES = /* wgsl */ `
@group(0) @binding(1) var<storage, read> mosaic: array<f32>;
@group(0) @binding(2) var<storage, read_write> difference: array<vec2f>;
fn m(q: vec2i) -> f32 { return mosaic[index(q)]; }
${ENTRY}
  let c = m(q);
  let h = 0.5 * (m(q - vec2i(1, 0)) + m(q + vec2i(1, 0))) + 0.25 * (2.0 * c - m(q - vec2i(2, 0)) - m(q + vec2i(2, 0)));
  let v = 0.5 * (m(q - vec2i(0, 1)) + m(q + vec2i(0, 1))) + 0.25 * (2.0 * c - m(q - vec2i(0, 2)) - m(q + vec2i(0, 2)));
  difference[i] = select(1.0, -1.0, colour(q) == 1u) * (vec2f(h, v) - c);
}`

/* Pass 2: how fast the differences change along their direction. */
const ACTIVITY = /* wgsl */ `
@group(0) @binding(1) var<storage, read> difference: array<vec2f>;
@group(0) @binding(2) var<storage, read_write> activity: array<vec2f>;
fn d(q: vec2i) -> vec2f { return difference[index(q)]; }
${ENTRY}
  activity[i] = vec2f(abs(d(q - vec2i(1, 0)).x - d(q + vec2i(1, 0)).x), abs(d(q - vec2i(0, 1)).y - d(q + vec2i(0, 1)).y));
}`

/* The limit of OVERSHOOT on an interpolated value of colour c at q. */
const LIMITED = /* wgsl */ `
fn limited(v: f32, q: vec2i, c: u32) -> f32 {
  var low = mosaic[index(q)];
  var high = low;
  for (var dy = -1; dy <= 1; dy++) {
    for (var dx = -1; dx <= 1; dx++) {
      let n = q + vec2i(dx, dy);
      if (colour(n) != c) { continue; }
      let s = mosaic[index(n)];
      low = min(low, s);
      high = max(high, s);
    }
  }
  let slack = ${OVERSHOOT} * (high - low);
  return clamp(v, low - slack, high + slack);
}`

/* Pass 3: green, from the differences to the north, south, west and east. */
const GREEN = /* wgsl */ `
@group(0) @binding(1) var<storage, read> mosaic: array<f32>;
@group(0) @binding(2) var<storage, read> difference: array<vec2f>;
@group(0) @binding(3) var<storage, read> activity: array<vec2f>;
@group(0) @binding(4) var<storage, read_write> green: array<f32>;
${LIMITED}
${ENTRY}
  if (colour(q) == 1u) { green[i] = mosaic[i]; return; }
  var change = vec4f(0.0);
  for (var dy = -4; dy <= 4; dy++) {
    let reach = select(2, 4, abs(dy) <= 2);
    for (var dx = -reach; dx <= reach; dx++) {
      let a = activity[index(q + vec2i(dx, dy))];
      if (abs(dx) <= 2) { change += vec4f(select(0.0, a.y, dy <= 0), select(0.0, a.y, dy >= 0), 0.0, 0.0); }
      if (abs(dy) <= 2) { change += vec4f(0.0, 0.0, select(0.0, a.x, dx <= 0), select(0.0, a.x, dx >= 0)); }
    }
  }
  var mean = vec4f(0.0);
  for (var k = 0; k <= 4; k++) {
    mean += 0.2 * vec4f(difference[index(q - vec2i(0, k))].y, difference[index(q + vec2i(0, k))].y,
                        difference[index(q - vec2i(k, 0))].x, difference[index(q + vec2i(k, 0))].x);
  }
  let weight = 1.0 / (change * change + 1e-9);
  green[i] = limited(mosaic[i] + dot(weight, mean) / dot(weight, vec4f(1.0)), q, 1u);
}`

/* Pass 4: at red and blue pixels, G − (the other of the two), from the diagonals. */
const DIAGONAL = /* wgsl */ `
@group(0) @binding(1) var<storage, read> mosaic: array<f32>;
@group(0) @binding(2) var<storage, read> green: array<f32>;
@group(0) @binding(3) var<storage, read_write> other: array<f32>;
fn d(q: vec2i) -> f32 { let j = index(q); return green[j] - mosaic[j]; }
${ENTRY}
  if (colour(q) == 1u) { other[i] = 0.0; return; }
  var near = 0.0;
  var far = 0.0;
  for (var sy = -1; sy <= 1; sy += 2) {
    for (var sx = -1; sx <= 1; sx += 2) {
      near += d(q + vec2i(sx, sy));
      far += d(q + vec2i(3 * sx, sy)) + d(q + vec2i(sx, 3 * sy));
    }
  }
  other[i] = (10.0 * near - far) / 32.0;
}`

/* Pass 5: full colour, back from levels to camera RGB. */
const COMBINE = /* wgsl */ `
@group(0) @binding(1) var<storage, read> mosaic: array<f32>;
@group(0) @binding(2) var<storage, read> green: array<f32>;
@group(0) @binding(3) var<storage, read> other: array<f32>;
@group(0) @binding(4) var<storage, read_write> rgb: array<vec4f>;
${LIMITED}
${ENTRY}
  let own = colour(q);
  var c = vec3f(0.0, green[i], 0.0);
  if (own != 1u) {
    c[own] = mosaic[i];
    c[2u - own] = green[i] - other[i];
  } else {
    var sum = vec2f(0.0);
    for (var k = 0; k < 4; k++) {
      let step = array<vec2i, 4>(vec2i(-1, 0), vec2i(1, 0), vec2i(0, -1), vec2i(0, 1))[k];
      let n = q + step;
      let j = index(n);
      let here = green[j] - mosaic[j];
      sum += select(vec2f(other[j], here), vec2f(here, other[j]), colour(n) == 0u);
    }
    c.r = green[i] - 0.25 * sum.x;
    c.b = green[i] - 0.25 * sum.y;
  }
  if (own != 0u) { c.r = limited(c.r, q, 0u); }
  if (own != 2u) { c.b = limited(c.b, q, 2u); }
  c = max(c, vec3f(0.0));
  rgb[i] = vec4f(max(c * c - ${ROOT_OFFSET}, vec3f(0.0)) * p.neutral.rgb, 1.0);
}`

const shader = (body: string) => COMMON + HIGHLIGHT_WGSL + HEADER + body
const UNSHADED: Shading = { columns: 1, rows: 1, originX: 0, originY: 0, spacingX: 1, spacingY: 1, gains: new Float32Array([1, 1, 1, 1]) }

export class DemosaicStage implements Contract {
  private gpu: Gpu

  constructor(gpu: Gpu) {
    this.gpu = gpu
  }

  encode(enc: GPUCommandEncoder, input: ShadedBayerTile): Field {
    const { gpu } = this
    const { width, height, shading } = input
    const map = shading?.map ?? UNSHADED
    const p = gpu.uniform([
      ['vec2u', [width, height]], ['vec4u', input.cfa], ['vec4f', input.black], ['vec4f', input.white], ['vec4f', [...input.neutral, 1]],
      ['vec2f', [shading?.x ?? 0, shading?.y ?? 0]], ['vec2f', [shading?.imageWidth ?? width, shading?.imageHeight ?? height]],
      ['vec2u', [map.columns, map.rows]], ['vec2f', [map.originX, map.originY]], ['vec2f', [map.spacingX, map.spacingY]],
      ['f32', input.highlightsRestored ? 0 : 1],
    ])
    const groups = groups8(width, height)
    const run = (body: string, ...bindings: (GPUBuffer | Field)[]) => gpu.compute(enc, shader(body), [p, ...bindings], groups)
    const plane = () => gpu.field(width, height, 1)
    const pair = () => gpu.field(2 * width, height, 1)

    const mosaic = plane()
    run(MOSAIC, gpu.temporary(input.samples), gpu.constant(map.gains), mosaic)
    const difference = pair()
    run(DIFFERENCES, mosaic, difference)
    const activity = pair()
    run(ACTIVITY, difference, activity)
    const green = plane()
    run(GREEN, mosaic, difference, activity, green)
    gpu.release(difference, activity)
    const other = plane()
    run(DIAGONAL, mosaic, green, other)
    const rgb = gpu.field(width, height)
    run(COMBINE, mosaic, green, other, rgb)
    gpu.release(mosaic, green, other)
    return rgb
  }
}
