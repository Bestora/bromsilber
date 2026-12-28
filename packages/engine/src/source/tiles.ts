/**
 * Full-resolution camera RGB of any part of the upright negative, computed on demand: only the sensor samples behind the requested
 * rectangle (plus the margin the demosaicing needs) go to the GPU.
 */
import type { Field, Gpu, UniformEntry } from '../gpu/gpu.ts'
import { COMMON, groups8 } from '../gpu/wgsl.ts'
import { DEMOSAIC_SUPPORT, DemosaicStage } from '../stages/demosaic.ts'
import type { SourceImage } from '../types/image.ts'
import { mirrorIndex, sensorRect, type FrameGeometry, type Rect } from './geometry.ts'
import { HIGHLIGHT_WGSL } from './highlights.ts'
import { LAMP_WGSL } from './lamps.ts'
import { SHADING_WGSL, shadingOf, type Shading } from './shading.ts'

/* Output pixel → negative pixel (mirrored beyond the frame) → sensor pixel relative to the uploaded rectangle. */
const PLACEMENT = /* wgsl */ `
fn source_pixel(q: vec2u) -> vec2u {
  let n = vec2i(p.frame);
  let m = ((p.origin + vec2i(q)) % (2 * n) + 2 * n) % (2 * n);
  let neg = min(m, 2 * n - 1 - m);
  let sensor = p.offset + vec2i(p.axes.x * neg.x + p.axes.y * neg.y, p.axes.z * neg.x + p.axes.w * neg.y);
  return vec2u(sensor - p.corner);
}
`

const PLACE_UNIFORM = 'size: vec2u, frame: vec2u, origin: vec2i, offset: vec2i, axes: vec4i, corner: vec2i, width: u32'

/* Demosaiced field (sensor orientation) → upright field. */
const ORIENT = /* wgsl */ `
struct P { ${PLACE_UNIFORM} }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> rgb: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> out: array<vec4f>;
${PLACEMENT}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= p.size)) { return; }
  let s = source_pixel(g.xy);
  out[g.y * p.size.x + g.x] = rgb[s.y * p.width + s.x];
}`

/* RGB files need no demosaicing: normalise, shade, restore highlights and place in one pass. */
const RGB = /* wgsl */ `
struct P { ${PLACE_UNIFORM}, black: vec4f, white: vec4f, neutral: vec4f, imageSize: vec2f, gridSize: vec2u, gridOrigin: vec2f, gridSpacing: vec2f, clips: f32, finished: f32, ceiling: f32 }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> samples: array<f32>;
@group(0) @binding(2) var<storage, read> grid: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> out: array<vec4f>;
${PLACEMENT}
${SHADING_WGSL}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= p.size)) { return; }
  let s = source_pixel(g.xy);
  let j = 3u * (s.y * p.width + s.x);
  let v = (vec3f(samples[j], samples[j + 1u], samples[j + 2u]) - p.black.rgb) / (p.white.rgb - p.black.rgb);
  let a = p.clips * vec3f(clippedness(v.r), clippedness(v.g), clippedness(v.b));
  var w = v * gain_at((vec2f(p.corner + vec2i(s)) + 0.5) / p.imageSize).rgb / p.neutral.rgb;
  let u = 1.0 - a;
  let level = highlight_level(dot(u, w), dot(u, vec3f(1.0)), max(w.r, max(w.g, w.b)));
  w += a * max(vec3f(0.0), vec3f(level) - w);
  let lamps = p.finished * lamp_share(v / p.ceiling) * dot(v, vec3f(1.0));
  out[g.y * p.size.x + g.x] = vec4f(max(w * p.neutral.rgb, vec3f(0.0)), lamps);
}`

/** Smallest range of 0..n−1 that contains the mirrored indices start .. start + length − 1. */
function mirroredRange(start: number, length: number, n: number): [first: number, count: number] {
  let lo = n - 1
  let hi = 0
  for (let i = start; i < start + length; i++) {
    const m = mirrorIndex(i, n)
    lo = Math.min(lo, m)
    hi = Math.max(hi, m)
  }
  return [lo, hi - lo + 1]
}

export class SourceTiles {
  private gpu: Gpu
  private source: SourceImage
  private geometry: FrameGeometry
  private shading: Shading
  private demosaic: DemosaicStage
  /** Floating point Bayer data are rescaled to 16 bit once; `code = (value − low) · steps`. */
  private quantise: { low: number; steps: number } | undefined

  constructor(gpu: Gpu, source: SourceImage, geometry: FrameGeometry) {
    this.gpu = gpu
    this.source = source
    this.geometry = geometry
    this.shading = shadingOf(source)
    this.demosaic = new DemosaicStage(gpu)
    if (source.layout === 'bayer' && source.data instanceof Float32Array) {
      let low = Math.min(...source.black)
      let high = Math.max(...source.white)
      for (const v of source.data) {
        if (v < low) low = v
        else if (v > high) high = v
      }
      this.quantise = { low, steps: 65535 / (high - low) }
    }
  }

  /**
   * Upright camera RGB (black/white normalised, shading applied, highlights restored; fourth channel see lamps.ts) of a rectangle of the negative at full
   * resolution. Parts outside the frame are its mirror image. The caller releases the field.
   */
  encode(enc: GPUCommandEncoder, rect: Rect): Field {
    const { gpu, geometry } = this
    const [x, width] = mirroredRange(rect.x, rect.width, geometry.frameWidth)
    const [y, height] = mirroredRange(rect.y, rect.height, geometry.frameHeight)
    const needed = sensorRect(geometry, { x, y, width, height })
    const { map } = geometry
    const place = (uploaded: Rect): UniformEntry[] => [
      ['vec2u', [rect.width, rect.height]], ['vec2u', [geometry.frameWidth, geometry.frameHeight]], ['vec2i', [rect.x, rect.y]],
      ['vec2i', [map.x0, map.y0]], ['vec4i', [map.xx, map.xy, map.yx, map.yy]], ['vec2i', [uploaded.x, uploaded.y]], ['u32', uploaded.width],
    ]
    const out = gpu.field(rect.width, rect.height)
    const groups = groups8(rect.width, rect.height)

    if (this.source.layout === 'bayer') {
      const { rgb, uploaded } = this.bayer(enc, needed)
      gpu.compute(enc, ORIENT, [gpu.uniform(place(uploaded)), rgb, out], groups)
      gpu.release(rgb)
    } else {
      const { black, white, color, width: imageWidth, height: imageHeight } = this.source
      const s = this.shading
      const uniform = gpu.uniform([
        ...place(needed), ['vec4f', black], ['vec4f', white], ['vec4f', [...color.neutral, 1]], ['vec2f', [imageWidth, imageHeight]],
        ['vec2u', [s.columns, s.rows]], ['vec2f', [s.originX, s.originY]], ['vec2f', [s.spacingX, s.spacingY]],
        ['f32', this.source.highlightsRestored ? 0 : 1], ['f32', this.source.finished ? 1 : 0], ['f32', this.source.headroom ?? 1],
      ])
      gpu.compute(enc, COMMON + HIGHLIGHT_WGSL + LAMP_WGSL + RGB, [uniform, gpu.temporary(this.rgbSamples(needed)), gpu.constant(s.gains), out], groups)
    }
    return out
  }

  /** Demosaic the sensor rectangle with enough surroundings that its pixels equal those of the whole picture. */
  private bayer(enc: GPUCommandEncoder, needed: Rect): { rgb: Field; uploaded: Rect } {
    const { data, width: imageWidth, height: imageHeight, cfa, black, white, color, highlightsRestored } = this.source
    const x = Math.max(0, needed.x - DEMOSAIC_SUPPORT)
    const y = Math.max(0, needed.y - DEMOSAIC_SUPPORT)
    const width = Math.min(imageWidth, needed.x + needed.width + DEMOSAIC_SUPPORT) - x
    const height = Math.min(imageHeight, needed.y + needed.height + DEMOSAIC_SUPPORT) - y

    const samples = new Uint16Array(width * height)
    for (let row = 0; row < height; row++) {
      const start = (y + row) * imageWidth + x
      const line = data.subarray(start, start + width)
      if (this.quantise) {
        const { low, steps } = this.quantise
        for (let i = 0; i < width; i++) samples[row * width + i] = Math.round((line[i] - low) * steps)
      } else {
        samples.set(line, row * width)
      }
    }
    // Levels and colours of the sensor's 2×2 block as seen from the corner of the tile.
    const corner = [0, 1, 2, 3].map(k => (((y + (k >> 1)) & 1) << 1) | ((x + k) & 1))
    const code = (v: number) => (this.quantise ? (v - this.quantise.low) * this.quantise.steps : v)
    const quad = (values: ArrayLike<number>) => corner.map(k => values[k]) as [number, number, number, number]
    const rgb = this.demosaic.encode(enc, {
      samples, width, height, cfa: quad(cfa!), black: quad(black.map(code)), white: quad(white.map(code)), neutral: color.neutral,
      shading: { map: this.shading, x, y, imageWidth, imageHeight }, highlightsRestored,
    })
    return { rgb, uploaded: { x, y, width, height } }
  }

  private rgbSamples({ x, y, width, height }: Rect): Float32Array {
    const { data, width: imageWidth } = this.source
    const samples = new Float32Array(width * height * 3)
    for (let row = 0; row < height; row++) {
      const start = 3 * ((y + row) * imageWidth + x)
      samples.set(data.subarray(start, start + 3 * width), row * width * 3)
    }
    return samples
  }
}
