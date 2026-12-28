/**
 * The same crystals as in `crystals.ts`, drawn one by one as they would look through a microscope.
 *
 * Every crystal in view is splatted once into fixed-point atomic accumulators. The accumulators are a few images (planes) of different
 * resolution, one per amount of blur: each is blurred on its own grid, which keeps large blurs as cheap as small ones, and a final
 * pass samples them all and turns densities into the colour of transmitted light.
 *
 * With little coupler (docs/PHYSICS.md section 5) clouds in dense areas are fainter and lie on an even veil of dye: every cloud
 * gets the slope d'(S̄) of its population, the rest, d(S̄) − d'(S̄)·S̄, is laid down evenly.
 *
 * `crystals`: the undeveloped emulsion under a high-power objective. Silver bromide is nearly clear and slightly yellow; what one sees
 * is mostly refraction at its edges. Crystals that will develop are dark, each layer has its own tint, and the shallow depth of field
 * blurs the layers above and below the focus. `clouds`: the processed film, dye clouds in their real colours or grains of silver.
 */
import type { CompiledFilm, MicroscopeView, Region } from '../contracts.ts'
import type { Field, Gpu, UniformEntry } from '../gpu/gpu.ts'
import { COMMON, groups8 } from '../gpu/wgsl.ts'
import { SPACES } from '../color/spaces.ts'
import { inv3 } from '../math/linalg.ts'
import { couplerOf, populationMaximum } from '../film/neutral.ts'
import { GRID, integrate, weightsForGpu } from '../spectral/grid.ts'
import { illuminant, observer } from '../spectral/tables.ts'
import { LANES, POPULATIONS_PER_LANE, type Mat3 } from '../types/common.ts'
import { CRYSTAL_WGSL, SIZE_BINS, countBound, populationsOf, sizeTable, type Population } from './crystal-wgsl.ts'

const POPULATIONS = LANES * POPULATIONS_PER_LANE

/* ------------------------------------------------------------------ optics and appearance */

/** Blur of a good oil immersion objective, sigma in µm. */
const OPTICS_UM = 0.035
/** Blur of the three depth planes of the `crystals` view: in focus, one layer out of focus, haze of everything else. */
export const DEPTH_SIGMA_UM = [OPTICS_UM, 0.11, 0.8]
/**
 * A whole emulsion is opaque, so `crystals` shows an optical section: a slice of this thickness (µm, with soft edges) from the middle
 * of every visible layer. The layer in the middle of the stack is in focus. The rest only adds a faint haze of depth.
 */
export const SECTION = { half: 0.25, edge: 0.2, outOfFocus: 0.85, haze: 0.01 }
/** Absorbance per µm of silver bromide thickness in red, green and blue: it absorbs blue, so it looks yellow. */
export const BROMIDE = [0.02, 0.07, 0.3]
/** Extra absorbance that gives every layer its colour: red-, green-, blue-sensitive, fourth. */
export const TINT = [[0.01, 0.15, 0.13], [0.16, 0.02, 0.11], [0.17, 0.08, 0.0], [0.08, 0.15, 0.01]]
/** A developed crystal: nearly opaque, brownish black. */
export const DEVELOPED = [0.72, 0.8, 0.88]
/** Width of the dark outline that refraction draws around a crystal, µm. */
export const RIM_UM = 0.06
/** Absorbance of a silver grain where it covers: opaque. */
export const OPAQUE = 3
/** Grains below this many texels across (√area) and crystals below this diameter in texels are not drawn, only their coverage. */
export const SMALL_GRAIN = 1.5
export const SMALL_CRYSTAL = 1.6
/** Area of an opaque silver grain per unit of density·µm²: Nutting's law D = 0.4343·n·a. */
export const NUTTING = Math.LN10
/**
 * A silver grain is a tangle of filaments, unresolved by light: a core with four bent arms that thin out. All in units of √area;
 * the radius is calibrated so that the union of the parts has exactly that area (checked in the test).
 */
export const CLUMP = { radius: 0.2873, core: 1.25, tip: 0.65, inner: [0.16, 0.28], outer: [0.12, 0.26], reach: 1.1 }
/**
 * Dye forms inside droplets of coupler solvent: the cloud of one crystal is drawn as this many droplets scattered with the cloud's
 * Gaussian, which keeps its mean shape and gives it the mottle of a real micrograph.
 */
export const DROPLETS = { count: 8, sigmaUm: 0.14 }
/** Silver grains further from the focal plane than this are out of focus, µm, and blurred by that sigma. */
export const SILVER_FOCUS = { halfUm: 1.5, sigmaUm: 0.4 }
/** Light reaching the eye through a bare `crystals` preparation, linear sRGB. */
export const GELATIN = [0.84, 0.83, 0.79]
/** The clear film is this bright in the `clouds` view (largest channel of D_min). */
export const CLEAR_LEVEL = 0.92
/** Darkening towards the corners of the eyepiece. */
export const VIGNETTE = 0.14

export const FIXED = 65536
/** At most: dye, silver in focus, silver out of focus; or the three depth planes of `crystals`. */
export const MAX_PLANES = 3
/** Texels written per dispatch of the splat pass, roughly: keeps a dispatch well below a second on a phone. */
const SPLAT_BUDGET = 2 ** 24

/* ------------------------------------------------------------------ layout */

export interface Plane {
  sigmaUm: number
  /** Size of a texel on the film, never finer than the output pixel. */
  texelUm: number
  originX: number
  originY: number
  width: number
  height: number
  /** First texel of the plane in the shared buffers. */
  offset: number
  /** Accumulates absorbance and is blurred as transmission (optics); otherwise accumulates and blurs density (dye diffusion). */
  opacity: boolean
}

export interface MicroscopeLayout {
  planes: Plane[]
  texels: number
  /** µm per output pixel and position of the top left corner of the view on the film. */
  pixelUm: number
  leftUm: number
  topUm: number
  /** `clouds`: plane of the dye clouds or the silver of a lane. `crystals`: plane of the section through it. */
  planeOfLane: number[]
  /** `crystals`: contrast of the section of each lane. */
  strength: number[]
  silver: boolean[]
  laneThickness: number[]
  /** How far outside the planes a crystal can still reach in, µm. */
  marginUm: number
}

export function microscopeLayout(film: CompiledFilm, view: MicroscopeView): MicroscopeLayout {
  const pixelUm = view.widthUm / view.outputWidth
  const heightUm = pixelUm * view.outputHeight
  const leftUm = view.centerXUm - view.widthUm / 2
  const topUm = view.centerYUm - heightUm / 2

  const silver = [false, false, false, false]
  const laneThickness = [1, 1, 1, 1]
  for (const e of film.stock.emulsions) {
    silver[e.lane] = e.image.type === 'silver'
    laneThickness[e.lane] = e.thicknessUm
  }

  const planes: Plane[] = []
  let texels = 0
  const addPlane = (sigmaUm: number, opacity: boolean): number => {
    const texelUm = Math.max(pixelUm, sigmaUm / 2.5)
    // Margin for the blur, a whole number of texels so that texels and output pixels line up when they have the same size.
    const margin = Math.ceil((3 * sigmaUm) / texelUm) + 1
    const width = Math.ceil((view.widthUm / texelUm) + 2 * margin)
    const height = Math.ceil((heightUm / texelUm) + 2 * margin)
    planes.push({ sigmaUm, texelUm, originX: leftUm - margin * texelUm, originY: topUm - margin * texelUm, width, height, offset: texels, opacity })
    texels += width * height
    return planes.length - 1
  }

  const planeOfLane = [0, 0, 0, 0]
  const strength = [1, 1, 1, 1]
  if (view.show === 'crystals') {
    for (const sigma of DEPTH_SIGMA_UM) addPlane(sigma, true)
    // Emulsions are listed from top to bottom: focus on the middle one of those shown.
    const visible = film.stock.emulsions.filter(e => view.lanes[e.lane])
    const focused = visible[visible.length >> 1]?.lane
    for (let lane = 0; lane < 4; lane++) {
      planeOfLane[lane] = lane === focused ? 0 : 1
      strength[lane] = lane === focused ? 1 : SECTION.outOfFocus
    }
  } else {
    const byKey = new Map<string, number>()
    for (const e of film.stock.emulsions) {
      if (!view.lanes[e.lane]) continue
      // Dye: the droplets carry the cloud's shape themselves. Silver: the plane in focus, followed by the one out of focus.
      const key = silver[e.lane] ? 'silver' : 'dye'
      let plane = byKey.get(key)
      if (plane === undefined) {
        plane = addPlane(silver[e.lane] ? OPTICS_UM : Math.hypot(Math.min(DROPLETS.sigmaUm, film.cloudUm[e.lane] || OPTICS_UM), OPTICS_UM), silver[e.lane])
        if (silver[e.lane]) addPlane(SILVER_FOCUS.sigmaUm, true)
        byKey.set(key, plane)
      }
      planeOfLane[e.lane] = plane
    }
    if (!planes.length) addPlane(OPTICS_UM, false)
  }

  let largest = 0
  const table = sizeTable(film)
  for (const p of populationsOf(film)) {
    const area = table[p.index * SIZE_BINS + SIZE_BINS - 1]
    // Crystals reach at most one diameter from their centre; silver clumps about √area.
    // Droplet offsets are cut off at three sigma.
    largest = Math.max(largest, p.medianUm * Math.sqrt(area), CLUMP.reach * Math.sqrt(NUTTING * p.density * area), 3 * film.cloudUm[p.lane])
  }
  const marginUm = largest + Math.max(...planes.map(p => Math.max(leftUm - p.originX, p.originX + p.width * p.texelUm - leftUm - view.widthUm, p.originY + p.height * p.texelUm - topUm - heightUm)))

  return { planes, texels, pixelUm, leftUm, topUm, planeOfLane, strength, silver, laneThickness, marginUm }
}

/** Colour matching functions × white light on the GPU wavelengths, ∫ y = 1, and the matrix from XYZ to linear sRGB. */
export function lightWeights(): { x: Float32Array; y: Float32Array; z: Float32Array; toRgb: Mat3 } {
  const white = illuminant('D65')
  const unit = integrate(white, observer.y)
  const weights = (cmf: Float64Array) => weightsForGpu(GRID.map((_, i) => (white[i] * cmf[i]) / unit))
  return { x: weights(observer.x), y: weights(observer.y), z: weights(observer.z), toRgb: inv3(SPACES.srgb.toXyz) }
}

/** 36 × dye densities, 36 × D_min, 36 × light weights, as vec4f each. */
export function spectrumTable(film: CompiledFilm): Float32Array {
  const table = new Float32Array(3 * 36 * 4)
  const light = lightWeights()
  table.set(film.dyes, 0)
  for (let i = 0; i < 36; i++) {
    table[(36 + i) * 4] = film.dmin[i]
    table.set([light.x[i], light.y[i], light.z[i]], (72 + i) * 4)
  }
  return table
}

/** Brightness of the lamp in the `clouds` view: the clear film shows with CLEAR_LEVEL in its strongest channel. */
export function lampLevel(film: CompiledFilm): number {
  const light = lightWeights()
  const xyz = [light.x, light.y, light.z].map(w => w.reduce((s, v, i) => s + v * 10 ** -film.dmin[i], 0))
  const rgb = [0, 3, 6].map(r => light.toRgb[r] * xyz[0] + light.toRgb[r + 1] * xyz[1] + light.toRgb[r + 2] * xyz[2])
  return CLEAR_LEVEL / Math.max(...rgb)
}

/* ------------------------------------------------------------------ WGSL */

const vec3 = (v: number[]) => `vec3f(${v.join(', ')})`

const SPLAT = /* wgsl */ `
${COMMON}${CRYSTAL_WGSL}
struct Params {
  /** originX, originY (µm from the corner of cell cellStart), texel size (µm), unused */
  place: array<vec4f, ${MAX_PLANES}>,
  /** offset, width, height, unused */
  shape: array<vec4u, ${MAX_PLANES}>,
  cellStart: vec2i,
  cells: vec2u,
  fieldOrigin: vec2i,
  fieldSize: vec2u,
  cellUm: f32,
  seed: u32,
  firstCell: u32,
  cellCount: u32,
  population: u32,
  lane: u32,
  reversal: u32,
  bound: u32,
  mean: f32,
  muPerLux: f32,
  threshold: f32,
  ratio: f32,
  fog: f32,
  /** density·µm² of a crystal of median size */
  density: f32,
  median: f32,
  aspect: f32,
  habit: u32,
  clouds: u32,
  silver: u32,
  plane: u32,
  laneThickness: f32,
  strength: f32,
  /** Spread of the droplets of a dye cloud, µm: with the droplet's own size it gives the cloud's sigma. */
  spread: f32,
  /** Extra absorbance of this layer's crystals. */
  tint: vec3f,
  partial: u32,
  /** Potential with every crystal developed and the coupler capacity of this population. */
  maximum: f32,
  capacity: f32,
}
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> exposure: array<vec4f>;
@group(0) @binding(2) var<storage, read> developed: array<vec4f>;
@group(0) @binding(3) var<storage, read> sizes: array<f32>;
@group(0) @binding(4) var<storage, read_write> planes: array<atomic<i32>>;
@group(0) @binding(5) var<storage, read> latent: array<f32>;

fn add(texel: u32, channel: u32, value: f32) {
  let fixed = i32(round(value * ${FIXED}.0));
  if (fixed != 0) { atomicAdd(&planes[texel * 4u + channel], fixed); }
}
fn add3(texel: u32, value: vec3f) { add(texel, 0u, value.x); add(texel, 1u, value.y); add(texel, 2u, value.z); }

/** Spread a value per unit area over the four nearest texels: for things smaller than a texel. */
fn splatPoint(plane: u32, centre: vec2f, channel: u32, amount: f32) {
  let at = (centre - p.place[plane].xy) / p.place[plane].z - 0.5;
  let base = vec2i(floor(at));
  let f = at - vec2f(base);
  let size = vec2i(p.shape[plane].yz);
  let value = amount / (p.place[plane].z * p.place[plane].z);
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1);
    let t = base + o;
    if (any(t < vec2i(0)) || any(t >= size)) { continue; }
    let w = select(1.0 - f.x, f.x, o.x == 1) * select(1.0 - f.y, f.y, o.y == 1);
    add(p.shape[plane].x + u32(t.y * size.x + t.x), channel, value * w);
  }
}

/**
 * A body of the given area and absorbance, smaller than a texel: it covers a share of the four nearest ones. Adding the absorbance
 * of covered shares keeps the mean transmission of randomly placed bodies the same at every zoom; spreading densities would not.
 */
fn splatCover(plane: u32, centre: vec2f, channel: u32, area: f32, absorbance: f32) {
  let at = (centre - p.place[plane].xy) / p.place[plane].z - 0.5;
  let base = vec2i(floor(at));
  let f = at - vec2f(base);
  let size = vec2i(p.shape[plane].yz);
  let share = area / (p.place[plane].z * p.place[plane].z);
  let opacity = 1.0 - pow(10.0, -absorbance);
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1);
    let t = base + o;
    if (any(t < vec2i(0)) || any(t >= size)) { continue; }
    let w = select(1.0 - f.x, f.x, o.x == 1) * select(1.0 - f.y, f.y, o.y == 1);
    add(p.shape[plane].x + u32(t.y * size.x + t.x), channel, -log10f(1.0 - min(1.0, share * w) * opacity));
  }
}

/** First and one past the last texel of the square of half width radius around centre. */
fn footprint(plane: u32, centre: vec2f, radius: f32) -> vec4i {
  let size = vec2i(p.shape[plane].yz);
  let a = vec2i(floor((centre - radius - p.place[plane].xy) / p.place[plane].z));
  let b = vec2i(ceil((centre + radius - p.place[plane].xy) / p.place[plane].z));
  return vec4i(clamp(a, vec2i(0), size), clamp(b, vec2i(0), size));
}

/** Absorbance of a texel of which the share cover is covered by something of absorbance a. */
fn covered(a: vec3f, cover: f32) -> vec3f { return -log10v3(1.0 - cover * (1.0 - pow(vec3f(10.0), -a))); }
fn log10v3(x: vec3f) -> vec3f { return log(x) / LN10; }

/* -------- dye clouds */

fn splatDye(centre: vec2f, shape: CrystalShape, dye: f32) {
  let amount = dye / ${DROPLETS.count}.0;
  var h = shape.bits;
  for (var k = 0; k < ${DROPLETS.count}; k++) {
    h = pcg(h + 1u);
    // Box–Muller, cut off at three sigma.
    let r = min(3.0, sqrt(-2.0 * log((f32(h >> 16u) + 0.5) / 65536.0)));
    let a = TAU * f32(h & 0xffffu) / 65536.0;
    splatPoint(p.plane, centre + p.spread * r * vec2f(cos(a), sin(a)), p.lane, amount);
  }
}

/* -------- silver grains: three bent strands */

struct Clump { nodes: array<vec2f, 9>, radius: f32 }

fn clump(shape: CrystalShape, area: f32) -> Clump {
  var c: Clump;
  let unitUm = sqrt(area);
  c.radius = ${CLUMP.radius} * unitUm;
  for (var s = 0u; s < 4u; s++) {
    let a = pcg(shape.bits + s);
    let u = (vec4f(f32(a & 0xffu), f32((a >> 8u) & 0xffu), f32((a >> 16u) & 0xffu), f32(a >> 24u)) + 0.5) / 256.0;
    let first = shape.angle + TAU * f32(s) / 4.0 + (u.x - 0.5) * 1.8;
    let second = first + (u.w - 0.5) * 3.0;
    let knee = (${CLUMP.inner[0]} + ${CLUMP.inner[1]} * u.y) * unitUm * vec2f(cos(first), sin(first));
    c.nodes[1u + 2u * s] = knee;
    c.nodes[2u + 2u * s] = knee + (${CLUMP.outer[0]} + ${CLUMP.outer[1]} * u.z) * unitUm * vec2f(cos(second), sin(second));
  }
  return c;
}

fn segment(q: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ab = b - a;
  return length(q - a - ab * clamp(dot(q - a, ab) / dot(ab, ab), 0.0, 1.0));
}

fn splatSilver(plane: u32, centre: vec2f, shape: CrystalShape, area: f32) {
  // Opaque area with the grain's density (Nutting). What is smaller than a texel or so only covers a share of it.
  let grain = ${NUTTING} * p.density * area;
  let texel = p.place[plane].z;
  if (sqrt(grain) < ${SMALL_GRAIN} * texel) { splatCover(plane, centre, p.lane, grain, ${OPAQUE}.0); return; }
  let c = clump(shape, grain);
  let box = footprint(plane, centre, ${CLUMP.reach} * sqrt(grain) + texel);
  for (var y = box.y; y < box.w; y++) {
    for (var x = box.x; x < box.z; x++) {
      let q = p.place[plane].xy + (vec2f(f32(x), f32(y)) + 0.5) * texel - centre;
      // Signed distance to the union of the core and the tapering arms.
      var d = length(q) - ${CLUMP.core} * c.radius;
      for (var s = 0u; s < 4u; s++) {
        let knee = c.nodes[1u + 2u * s];
        d = min(d, min(segment(q, vec2f(0.0), knee) - c.radius, segment(q, knee, c.nodes[2u + 2u * s]) - ${CLUMP.tip} * c.radius));
      }
      let cover = clamp(0.5 - d / texel, 0.0, 1.0);
      if (cover > 0.0) { add(p.shape[plane].x + u32(y) * p.shape[plane].y + u32(x), p.lane, -log10f(1.0 - cover * (1.0 - pow(10.0, -${OPAQUE}.0)))); }
    }
  }
}

/* -------- silver bromide crystals */

struct Outline {
  kind: u32,
  /** hexagon: half widths along three axes; triangle: apothem, corner cut; square: half side; irregular: radius */
  size: vec3f,
  /** irregular: phases */
  phase: vec3f,
  /** radius of a circle around the whole outline */
  reach: f32,
}

const HEXAGON = 0u;
const TRIANGLE = 1u;
const SQUARE = 2u;
const PYRAMID = 3u;
const IRREGULAR = 4u;

/** The outline with the projected area π δ²/4. */
fn outline(habit: u32, shape: CrystalShape, diameter: f32) -> Outline {
  let a = pcg(shape.bits + 7u);
  let u = (vec3f(f32(a & 0x3ffu), f32((a >> 10u) & 0x3ffu), f32((a >> 20u) & 0x3ffu)) + 0.5) / 1024.0;
  let v = shape.variant;
  if (habit == 2u) {
    // Tabular: mostly hexagons with sides of unequal length, some (truncated) triangles.
    if (v < 0.72) { let h = 0.4761 * diameter * (1.0 + 0.3 * (u - 0.5)); return Outline(HEXAGON, h, u, 1.35 * diameter * 0.55); }
    // Apothem and cut of the corners; both give the area of the circle.
    return Outline(TRIANGLE, select(vec3f(0.4026 * diameter, 1.55, 0.0), vec3f(0.3894 * diameter, 1.9, 0.0), v > 0.9), u, 0.81 * diameter);
  }
  if (habit == 0u) { return Outline(SQUARE, vec3f(0.4431 * diameter), u, 0.64 * diameter); }
  if (habit == 1u) {
    if (v < 0.55) { return Outline(PYRAMID, vec3f(0.4431 * diameter), u, 0.64 * diameter); }
    return Outline(HEXAGON, vec3f(0.4761 * diameter), u, 0.56 * diameter);
  }
  return Outline(IRREGULAR, vec3f(0.49 * diameter), TAU * u, 0.65 * diameter);
}

/** Signed distance to the edge, negative inside. */
fn edgeDistance(o: Outline, q: vec2f) -> f32 {
  if (o.kind == HEXAGON) {
    return max(abs(q.x) - o.size.x, max(abs(0.5 * q.x + 0.8660254 * q.y) - o.size.y, abs(-0.5 * q.x + 0.8660254 * q.y) - o.size.z));
  }
  if (o.kind == TRIANGLE) {
    let a = -q.y;
    let b = 0.8660254 * q.x + 0.5 * q.y;
    let c = -0.8660254 * q.x + 0.5 * q.y;
    return max(max(a, max(b, c)) - o.size.x, max(-a, max(-b, -c)) - o.size.y * o.size.x);
  }
  if (o.kind == IRREGULAR) {
    let t = atan2(q.y, q.x);
    return length(q) - o.size.x * (1.0 + 0.14 * cos(2.0 * t + o.phase.x) + 0.1 * cos(3.0 * t + o.phase.y) + 0.06 * cos(5.0 * t + o.phase.z));
  }
  return max(abs(q.x), abs(q.y)) - o.size.x;
}

fn thickness(diameter: f32) -> f32 {
  if (p.habit == 0u) { return 0.89 * diameter; }
  if (p.habit == 1u) { return 0.7 * diameter; }
  return diameter / max(p.aspect, 1.0);
}

/** Absorbance of one crystal at signed distance d from its edge: translucent body, dark outline, bright line inside it. */
fn crystalColour(o: Outline, q: vec2f, d: f32, texel: f32, depth: f32, dark: bool, bits: u32) -> vec3f {
  let inside = -d;
  // A rim thinner than a texel is widened so that it is not missed, and made as much fainter.
  let width = max(${RIM_UM}, texel);
  let rim = (1.0 - smoothstep(0.4 * ${RIM_UM}, width + 0.02, inside)) * (${RIM_UM} / width);
  var body = p.tint + depth * ${vec3(BROMIDE)} + 0.012;
  // An octahedron seen from a corner: four faces that refract the light differently, and the ridges between them.
  if (o.kind == PYRAMID) {
    let face = select(select(0.0, 0.035, q.y > 0.0), select(0.07, 0.105, q.x > 0.0), abs(q.x) > abs(q.y));
    body += vec3f(face + 0.2 * (1.0 - smoothstep(0.0, 0.6 * ${RIM_UM}, abs(abs(q.x) - abs(q.y)))));
  }
  if (dark) {
    // Filaments of silver, about 0.07 µm, make the developed grain mottled. Larger texels average the mottle out.
    let c = vec2u(vec2i(floor(q / 0.07)));
    let mottle = 0.9 * min(1.0, 0.07 / texel) * (unit(hash3(c.x, c.y, bits)) - 0.5);
    return ${vec3(DEVELOPED)} * (1.0 + mottle) + 0.6 * p.tint;
  }
  let line = smoothstep(0.6 * ${RIM_UM}, ${RIM_UM}, inside) * (1.0 - smoothstep(1.4 * ${RIM_UM}, 2.4 * ${RIM_UM}, inside));
  return body + rim * (0.45 + 0.5 * min(depth, 0.6)) - line * 0.11;
}

/** Draw one crystal into a depth plane with the given share. */
fn splatCrystal(plane: u32, share: f32, centre: vec2f, shape: CrystalShape, area: f32, dark: bool) {
  let diameter = p.median * sqrt(area);
  let o = outline(p.habit, shape, diameter);
  let depth = thickness(diameter);
  let texel = p.place[plane].z;
  if (diameter < ${SMALL_CRYSTAL} * texel) {
    // Too small to draw: the mean transmission of its body and its rim over its area.
    var body = p.tint + depth * ${vec3(BROMIDE)} + 0.012;
    var rim = min(1.0, 3.0 * ${RIM_UM} / diameter);
    if (dark) {
      body = ${vec3(DEVELOPED)} + 0.6 * p.tint;
      rim = 0.0;
    }
    let edge = body + 0.45 + 0.5 * min(depth, 0.6);
    let a = -log10v3(mix(pow(vec3f(10.0), -share * body), pow(vec3f(10.0), -share * edge), rim));
    let area = 0.785398 * diameter * diameter;
    splatCover(plane, centre, 0u, area, a.x);
    splatCover(plane, centre, 1u, area, a.y);
    splatCover(plane, centre, 2u, area, a.z);
    return;
  }
  // Tablets lie almost flat: a small tilt foreshortens one direction.
  let tilt = unit(pcg(shape.bits + 11u));
  let flatten = 1.0 - 0.3 * tilt * tilt;
  let c = cos(shape.angle);
  let s = sin(shape.angle);
  // The ragged outline of a developed crystal sticks out a little further.
  let box = footprint(plane, centre, o.reach + 0.04 * diameter + texel);
  for (var y = box.y; y < box.w; y++) {
    for (var x = box.x; x < box.z; x++) {
      let r = p.place[plane].xy + (vec2f(f32(x), f32(y)) + 0.5) * texel - centre;
      let q = vec2f(c * r.x + s * r.y, (c * r.y - s * r.x) / flatten);
      var d = edgeDistance(o, q);
      // Developing silver starts to sprout from the surface: a ragged outline.
      if (dark) {
        let t = atan2(q.y, q.x);
        d += 0.018 * diameter * (sin(7.0 * t + TAU * tilt) + sin(12.0 * t + 9.0 * shape.variant));
      }
      let cover = clamp(0.5 - d / texel, 0.0, 1.0);
      if (cover <= 0.0) { continue; }
      add3(p.shape[plane].x + u32(y) * p.shape[plane].y + u32(x), share * covered(crystalColour(o, q, d, texel, depth, dark, shape.bits), cover));
    }
  }
}

@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.y >= p.cellCount) { return; }
  let n = p.firstCell + id.y;
  let offset = vec2u(n % p.cells.x, n / p.cells.x);
  let cell = p.cellStart + vec2i(offset);
  let key = cellKey(p.seed, cell, p.population);
  if (id.x >= crystalCount(key, p.mean, p.bound)) { return; }
  let word = crystalWord(key, id.x);
  let area = sizes[p.population * SIZE_BINS + (word & (SIZE_BINS - 1u))];
  let shape = crystalShape(word);
  // Positions count from the first cell in view: f32 µm from the frame corner would be a texel off at high power.
  let centre = (vec2f(offset) + shape.at) * p.cellUm;

  let at = clamp(cell - p.fieldOrigin, vec2i(0), vec2i(p.fieldSize) - 1);
  let i = u32(at.y) * p.fieldSize.x + u32(at.x);
  let light = sizes[LIGHT_OFFSET + p.population * LIGHT_BINS + ((word >> 10u) & (LIGHT_BINS - 1u))];
  let mu = max(exposure[i][p.lane], 0.0) * p.muPerLux * area * light;
  let g = developed[i][p.lane];
  let done = crystalDevelopment(word, mu, p.threshold, p.ratio, p.fog, g, p.partial == 1u);

  if (p.clouds == 1u) {
    let image = area * select(done, 1.0 - done, p.reversal == 1u);
    if (image <= 0.0) { return; }
    if (p.silver == 1u) {
      let defocused = abs(shape.depth - 0.5) * p.laneThickness > ${SILVER_FOCUS.halfUm};
      splatSilver(p.plane + u32(defocused), centre, shape, image);
    } else {
      let position = tablePosition(exposure[i][p.lane]);
      let column = position.low * ${POPULATIONS}u + p.population;
      let X = mix(latent[column], latent[column + ${POPULATIONS}u], position.t);
      let slope = dyeSlope(potentialMean(X, p.maximum, g, p.fog, p.reversal == 1u), p.capacity);
      splatDye(centre, shape, p.density * image * slope);
    }
    return;
  }
  // The optical section through the middle of the layer, everything outside it as haze.
  let distance = abs(shape.depth - 0.5) * p.laneThickness;
  let section = clamp((${SECTION.half + SECTION.edge} - distance) / ${SECTION.edge}, 0.0, 1.0);
  if (section > 0.0) { splatCrystal(p.plane, section * p.strength, centre, shape, area, done > 0.0); }
  if (section < 1.0) { splatCrystal(2u, (1.0 - section) * ${SECTION.haze}, centre, shape, area, done > 0.0); }
}
`

/**
 * One direction of the Gaussian blur of one plane. The first pass reads the fixed-point sums and writes to the scratch buffer,
 * the second brings the result back to the plane's place.
 */
const BLUR = (first: boolean) => /* wgsl */ `
struct Params { offset: u32, width: u32, height: u32, opacity: u32, sigma: f32 }
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> source: array<${first ? 'vec4i' : 'vec4f'}>;
@group(0) @binding(2) var<storage, read_write> result: array<vec4f>;

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= p.width || id.y >= p.height) { return; }
  let radius = i32(ceil(3.0 * p.sigma));
  let step = ${first ? 'vec2i(1, 0)' : 'vec2i(0, 1)'};
  var sum = vec4f(0.0);
  var total = 0.0;
  for (var k = -radius; k <= radius; k++) {
    let t = clamp(vec2i(id.xy) + k * step, vec2i(0), vec2i(i32(p.width), i32(p.height)) - 1);
    var v = ${first ? `vec4f(source[p.offset + u32(t.y) * p.width + u32(t.x)]) / ${FIXED}.0` : 'source[u32(t.y) * p.width + u32(t.x)]'};
    ${first ? 'if (p.opacity == 1u) { v = pow(vec4f(10.0), -v); }' : ''}
    let w = exp(-0.5 * f32(k * k) / (p.sigma * p.sigma));
    sum += w * v;
    total += w;
  }
  result[${first ? '' : 'p.offset + '}id.y * p.width + id.x] = sum / total;
}
`

const COMPOSE = /* wgsl */ `
${COMMON}${CRYSTAL_WGSL}
struct Params {
  place: array<vec4f, ${MAX_PLANES}>,
  shape: array<vec4u, ${MAX_PLANES}>,
  toRgb: mat3x3f,
  /** Subtracted from the lane amounts: mean fog, which D_min already contains. */
  offset: vec4f,
  size: vec2u,
  start: vec2f,
  pixelUm: f32,
  planeCount: u32,
  clouds: u32,
  /** 1 where the plane holds silver (transmission to be turned back into density). */
  silverMask: u32,
  lamp: f32,
  /** Where the view's um = 0 lies in the fields, in cells. */
  cellOrigin: vec2i,
  fieldSize: vec2u,
  cellUm: f32,
  reversal: u32,
  fog: vec4f,
  /** Per population: potential with every crystal developed, coupler capacity, 1 if it is drawn. */
  limits: array<vec4f, ${POPULATIONS}>,
}
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> planes: array<vec4f>;
/** [0..35] dye densities per lane, [36..71] D_min in x, [72..107] light × colour matching functions. */
@group(0) @binding(2) var<storage, read> spectrum: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> image: array<vec4f>;
@group(0) @binding(4) var<storage, read> exposure: array<vec4f>;
@group(0) @binding(5) var<storage, read> developed: array<vec4f>;
@group(0) @binding(6) var<storage, read> latent: array<f32>;

/** The even dye under the clouds in one cell, per lane: what the slopes of the clouds leave of d(S̄). */
fn veilOfCell(cell: vec2i) -> vec4f {
  let at = clamp(cell, vec2i(0), vec2i(p.fieldSize) - 1);
  let i = u32(at.y) * p.fieldSize.x + u32(at.x);
  var veil = vec4f(0.0);
  for (var s = 0u; s < ${POPULATIONS}u; s++) {
    let limit = p.limits[s];
    if (limit.z == 0.0) { continue; }
    let lane = s / ${POPULATIONS_PER_LANE}u;
    let position = tablePosition(exposure[i][lane]);
    let column = position.low * ${POPULATIONS}u + s;
    let X = mix(latent[column], latent[column + ${POPULATIONS}u], position.t);
    let S = potentialMean(X, limit.x, developed[i][lane], p.fog[lane], p.reversal == 1u);
    veil[lane] += dyeAmount(S, limit.y) - dyeSlope(S, limit.y) * S;
  }
  return veil;
}

fn veil(um: vec2f) -> vec4f {
  // Bilinear between cell centres.
  let at = um / p.cellUm - 0.5;
  let base = vec2i(floor(at));
  let f = at - vec2f(base);
  let c = p.cellOrigin + base;
  return mix(mix(veilOfCell(c), veilOfCell(c + vec2i(1, 0)), f.x), mix(veilOfCell(c + vec2i(0, 1)), veilOfCell(c + 1), f.x), f.y);
}

fn sample(plane: u32, um: vec2f) -> vec4f {
  let size = vec2i(p.shape[plane].yz);
  let at = (um - p.place[plane].xy) / p.place[plane].z - 0.5;
  let base = vec2i(floor(at));
  let f = at - vec2f(base);
  let a = clamp(base, vec2i(0), size - 1);
  let b = clamp(base + 1, vec2i(0), size - 1);
  let o = p.shape[plane].x;
  let w = u32(size.x);
  let top = mix(planes[o + u32(a.y) * w + u32(a.x)], planes[o + u32(a.y) * w + u32(b.x)], f.x);
  let bottom = mix(planes[o + u32(b.y) * w + u32(a.x)], planes[o + u32(b.y) * w + u32(b.x)], f.x);
  return mix(top, bottom, f.y);
}

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= p.size)) { return; }
  let um = p.start + (vec2f(id.xy) + 0.5) * p.pixelUm;
  var rgb: vec3f;
  if (p.clouds == 1u) {
    var amount = veil(um) - p.offset;
    for (var k = 0u; k < p.planeCount; k++) {
      let v = sample(k, um);
      if ((p.silverMask & (1u << k)) != 0u) { amount -= log10v(max(v, vec4f(1e-6))); } else { amount += v; }
    }
    var xyz = vec3f(0.0);
    for (var l = 0u; l < 36u; l++) {
      let density = spectrum[36u + l].x + dot(spectrum[l], amount);
      xyz += spectrum[72u + l].xyz * exp(-LN10 * density);
    }
    rgb = p.lamp * (p.toRgb * xyz);
  } else {
    rgb = ${vec3(GELATIN)};
    for (var k = 0u; k < p.planeCount; k++) { rgb *= sample(k, um).xyz; }
  }
  // The eyepiece darkens a little towards the corners.
  let centred = (vec2f(id.xy) + 0.5 - 0.5 * vec2f(p.size)) / (0.5 * length(vec2f(p.size)));
  let r2 = dot(centred, centred);
  image[id.y * p.size.x + id.x] = vec4f(clamp(rgb * (1.0 - ${VIGNETTE} * r2 * r2), vec3f(0.0), vec3f(1.0)), 1.0);
}
`

/* ------------------------------------------------------------------ stage */

export class MicroscopeStage {
  private gpu: Gpu

  constructor(gpu: Gpu) {
    this.gpu = gpu
  }

  encode(enc: GPUCommandEncoder, exposure: Field, developed: Field, region: Region, film: CompiledFilm, view: MicroscopeView): Field {
    if (region.scale !== 1) throw new Error('The microscope needs full-resolution exposure and development (scale 1)')
    const { gpu } = this
    const layout = microscopeLayout(film, view)
    const sums = gpu.field(poolSize(layout.texels), 1)
    const scratch = gpu.field(poolSize(Math.max(...layout.planes.map(p => p.width * p.height))), 1)
    enc.clearBuffer(sums.buffer)
    const cellStart = [layout.leftUm, layout.topUm].map(um => Math.floor((um - layout.marginUm) / region.umPerPixel))
    const anchor = cellStart.map(c => c * region.umPerPixel)
    const planes = layout.planes.map(p => ({ ...p, originX: p.originX - anchor[0], originY: p.originY - anchor[1] }))
    this.splat(enc, exposure, developed, region, film, view, layout, cellStart, planes, sums)
    for (const plane of layout.planes) {
      const params = gpu.uniform([['u32', plane.offset], ['u32', plane.width], ['u32', plane.height], ['u32', plane.opacity ? 1 : 0], ['f32', plane.sigmaUm / plane.texelUm]])
      gpu.compute(enc, BLUR(true), [params, sums, scratch], groups8(plane.width, plane.height))
      gpu.compute(enc, BLUR(false), [params, scratch, sums], groups8(plane.width, plane.height))
    }

    const image = gpu.field(view.outputWidth, view.outputHeight)
    const clouds = view.show === 'clouds'
    const offset = film.development.fogOffset.map((v, lane) => (view.lanes[lane] ? v : 0))
    const limits = Array.from({ length: POPULATIONS }, (_, i): UniformEntry => {
      const drawn = view.lanes[Math.floor(i / POPULATIONS_PER_LANE)]
      return ['vec4f', [populationMaximum(film, i).mean, couplerOf(film, i), drawn ? 1 : 0, 0]]
    })
    const params = gpu.uniform([
      ...planeEntries(planes),
      ['mat3x3f', lightWeights().toRgb], ['vec4f', offset], ['vec2u', [view.outputWidth, view.outputHeight]],
      ['vec2f', [layout.leftUm - anchor[0], layout.topUm - anchor[1]]],
      ['f32', layout.pixelUm], ['u32', layout.planes.length], ['u32', clouds ? 1 : 0],
      ['u32', layout.planes.reduce((m, p, k) => m | (clouds && p.opacity ? 1 << k : 0), 0)], ['f32', lampLevel(film)],
      ['vec2i', [cellStart[0] - Math.floor(region.x + 0.5), cellStart[1] - Math.floor(region.y + 0.5)]], ['vec2u', [exposure.width, exposure.height]],
      ['f32', region.umPerPixel], ['u32', film.reversal ? 1 : 0], ['vec4f', film.development.fog], ...limits,
    ])
    const fields = [exposure, developed, gpu.constant(film.populationLatent)]
    gpu.compute(enc, COMPOSE, [params, sums, gpu.temporary(spectrumTable(film)), image, ...fields], groups8(view.outputWidth, view.outputHeight))
    gpu.release(sums, scratch)
    return image
  }

  private splat(
    enc: GPUCommandEncoder, exposure: Field, developed: Field, region: Region, film: CompiledFilm, view: MicroscopeView, layout: MicroscopeLayout,
    cellStart: number[], planes: Plane[], sums: Field,
  ): void {
    const { gpu } = this
    const cellUm = region.umPerPixel
    const heightUm = layout.pixelUm * view.outputHeight
    const cells = [
      Math.floor((layout.leftUm + view.widthUm + layout.marginUm) / cellUm) - cellStart[0] + 1,
      Math.floor((layout.topUm + heightUm + layout.marginUm) / cellUm) - cellStart[1] + 1,
    ]
    const total = cells[0] * cells[1]
    const sizes = gpu.constant(sizeTable(film))
    const latent = gpu.constant(film.populationLatent)
    for (const pop of populationsOf(film)) {
      if (!view.lanes[pop.lane]) continue
      const mean = pop.coveragePerUm2 * cellUm ** 2
      const bound = countBound(mean)
      // Texels under one crystal of median size on the finest plane it can be drawn on.
      const footprint = Math.max(32, ((2 * pop.medianUm) / layout.planes[0].texelUm) ** 2)
      const chunk = Math.min(65535, Math.max(1, Math.floor(SPLAT_BUDGET / (bound * footprint))))
      for (let first = 0; first < total; first += chunk) {
        const count = Math.min(chunk, total - first)
        const params = gpu.uniform([
          ...planeEntries(planes),
          ['vec2i', cellStart], ['vec2u', cells], ['vec2i', [Math.floor(region.x + 0.5), Math.floor(region.y + 0.5)]], ['vec2u', [exposure.width, exposure.height]],
          ['f32', cellUm], ['u32', view.seed], ['u32', first], ['u32', count],
          ...populationEntries(film, pop, mean, bound),
          ['u32', view.show === 'clouds' ? 1 : 0], ['u32', layout.silver[pop.lane] ? 1 : 0], ['u32', layout.planeOfLane[pop.lane]],
          ['f32', layout.laneThickness[pop.lane]], ['f32', layout.strength[pop.lane]],
          ['f32', Math.sqrt(Math.max(0, film.cloudUm[pop.lane] ** 2 - DROPLETS.sigmaUm ** 2))],
          // A single emulsion needs no tint to be told apart.
          ['vec3f', film.stock.emulsions.length > 1 ? TINT[pop.lane] : [0, 0, 0]],
          ['u32', film.development.partial ? 1 : 0], ['f32', populationMaximum(film, pop.index).mean], ['f32', pop.capacity],
        ])
        gpu.compute(enc, SPLAT, [params, exposure, developed, sizes, sums, latent], [Math.ceil(bound / 64), count])
      }
    }
  }
}

/** Size of the largest buffer a view needs, the planes of the crystals: four numbers of four bytes per texel. */
export const microscopeBytes = (film: CompiledFilm, view: MicroscopeView): number => 16 * poolSize(microscopeLayout(film, view).texels)

/** Zooming changes the plane sizes all the time: round up to two steps per octave so that the buffer pool stays small. */
const poolSize = (texels: number): number => Math.ceil(2 ** (Math.ceil(2 * Math.log2(texels)) / 2))

function planeEntries(planes: Plane[]): UniformEntry[] {
  const padded = Array.from({ length: MAX_PLANES }, (_, i) => planes[i])
  return [
    ...padded.map((p): UniformEntry => ['vec4f', p ? [p.originX, p.originY, p.texelUm, 0] : [0, 0, 1, 0]]),
    ...padded.map((p): UniformEntry => ['vec4u', p ? [p.offset, p.width, p.height, 0] : [0, 1, 1, 0]]),
  ]
}

function populationEntries(film: CompiledFilm, pop: Population, mean: number, bound: number): UniformEntry[] {
  return [
    ['u32', pop.index], ['u32', pop.lane], ['u32', film.reversal ? 1 : 0], ['u32', bound], ['f32', mean], ['f32', pop.muPerLux], ['f32', pop.threshold],
    ['f32', pop.ratio], ['f32', film.development.fog[pop.lane]], ['f32', pop.density], ['f32', pop.medianUm], ['f32', pop.aspect], ['u32', pop.habit],
  ]
}
