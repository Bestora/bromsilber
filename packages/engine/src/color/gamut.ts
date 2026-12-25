/**
 * Fitting a colour into the RGB cube of the output, in linear light. A colour inside the cube is not touched at all. Outside:
 *
 * 1. A channel below zero (too saturated for the output) moves on the straight line towards the grey of its own luminance until
 *    it reaches zero: luminance and dominant wavelength stay. Lines of constant Oklab hue are no use here: in several corners
 *    they leave the cube and come back, so the chroma that just fits jumps between neighbouring colours.
 * 2. A channel above 1 (too bright for this colour): the brightest channel stays at 1, the hue stays in Oklab (Ottosson 2020)
 *    and the saturation C/L fades with exposure (scaling linear light changes neither, so the colour stays on the surface of the
 *    cube). White is reached after ROLL_OFF_STOPS for a fully saturated colour, in proportion sooner for a pale one, and not
 *    before the luminance of the colour would have reached white: dark hues such as blue take longer.
 */
import { apply3, inv3, mul3 } from '../math/linalg.ts'
import type { Mat3, Vec3 } from '../types/common.ts'
import type { OutputSpace } from '../types/image.ts'
import { adaptationMatrix, BRADFORD } from './cat.ts'
import { D65_XY, SPACES } from './spaces.ts'

/** Exposure stops over which a colour with a channel at zero goes from the face of the cube to white. */
export const ROLL_OFF_STOPS = 2.5
/** Oklab: XYZ (D65) → cone responses. */
const XYZ_TO_LMS: Mat3 = [0.8189330101, 0.3618667424, -0.1288597137, 0.0329845436, 0.9293118715, 0.0361456387, 0.0482003018, 0.2643662691, 0.633851707]
/** Oklab: lightness L from the cube roots of the cone responses. */
const LIGHTNESS: Vec3 = [0.2104542553, 0.793617785, -0.0040720468]

/** Linear RGB of one output space ↔ Oklab's cone responses. */
export interface ConeMatrices { rgbToLms: Mat3; lmsToRgb: Mat3 }

function cones(space: OutputSpace): ConeMatrices {
  const { toXyz, white } = SPACES[space]
  const m = mul3(XYZ_TO_LMS, mul3(adaptationMatrix(white, D65_XY, BRADFORD), toXyz))
  // Each row adds up to 1, so that white and greys have no chroma at all in spite of the rounding of the published matrix.
  const rgbToLms = m.map((v, i) => { const row = i - (i % 3); return v / (m[row] + m[row + 1] + m[row + 2]) }) as Mat3
  return { rgbToLms, lmsToRgb: inv3(rgbToLms) }
}

export const CONES = Object.fromEntries((Object.keys(SPACES) as OutputSpace[]).map(s => [s, cones(s)])) as Record<OutputSpace, ConeMatrices>

const map = (v: Vec3, f: (x: number) => number): Vec3 => [f(v[0]), f(v[1]), f(v[2])]
const lightness = (root: Vec3) => LIGHTNESS[0] * root[0] + LIGHTNESS[1] * root[1] + LIGHTNESS[2] * root[2]

/** Linear RGB of an output space → linear RGB inside 0..1. `Y` is the luminance of `rgb`. */
export function fitToCube(rgb: Vec3, Y: number, { rgbToLms, lmsToRgb }: ConeMatrices): Vec3 {
  const low = Math.min(...rgb)
  if (low >= 0 && Math.max(...rgb) <= 1) return rgb
  if (Y <= 0) return [0, 0, 0]
  // Written so that the lowest channel ends at exactly zero: a pure gamma curve turns 1e-7 into a visible step of the 16-bit output.
  const inside = low < 0 ? map(rgb, x => (x - low) * (Y / (Y - low))) : rgb
  const peak = Math.max(...inside)
  if (peak <= 1) return inside

  // The brightest colour of the cube with this hue and saturation, and how far the exposure is beyond it.
  const face = map(inside, x => x / peak)
  const root = map(apply3(rgbToLms, face), Math.cbrt)
  const L = LIGHTNESS[0] * root[0] + LIGHTNESS[1] * root[1] + LIGHTNESS[2] * root[2]
  const stops = Math.max(ROLL_OFF_STOPS * (1 - Math.min(...face)), -3 * Math.log2(L), 1e-6)
  const x = Math.min(1, Math.log2(peak) / stops)
  const keep = 1 - x * x * (3 - 2 * x)
  // The share `keep` of the saturation, built at lightness 1 and scaled back onto the face.
  const faded = apply3(lmsToRgb, map(root, v => (1 + keep * (v / L - 1)) ** 3))
  const top = Math.max(...faded)
  // Oklab's hue lines pass up to 0.001 outside the cube next to the blue primary.
  return map(faded, v => Math.max(0, v / top))
}

/** XYZ D50 → linear RGB of an output space, inside 0..1. 'xyz-d50' is only clipped, its channels are not RGB. */
export function xyzToDisplay(xyz: Vec3, space: OutputSpace): Vec3 {
  const rgb = apply3(SPACES[space].fromXyzD50, xyz)
  return space === 'xyz-d50' ? map(rgb, x => Math.min(1, Math.max(0, x))) : fitToCube(rgb, xyz[1], CONES[space])
}

/** `fitToCube` for shaders. */
export const GAMUT_WGSL = /* wgsl */ `
fn fitToCube(rgb: vec3f, Y: f32, toLms: mat3x3f, toRgb: mat3x3f) -> vec3f {
  let low = min(rgb.x, min(rgb.y, rgb.z));
  if (low >= 0.0 && all(rgb <= vec3f(1.0))) { return rgb; }
  if (Y <= 0.0) { return vec3f(0.0); }
  var inside = rgb;
  if (low < 0.0) { inside = (rgb - low) * (Y / (Y - low)); }
  let peak = max(inside.x, max(inside.y, inside.z));
  if (peak <= 1.0) { return inside; }
  let face = inside / peak;
  // Signed: ProPhoto's blue has a negative cone response.
  let lms = toLms * face;
  let root = sign(lms) * pow(abs(lms), vec3f(1.0 / 3.0));
  let L = dot(root, vec3f(${LIGHTNESS}));
  let stops = max(max(${ROLL_OFF_STOPS} * (1.0 - min(face.x, min(face.y, face.z))), -3.0 * log2(L)), 1e-6);
  let x = min(1.0, log2(peak) / stops);
  let keep = 1.0 - x * x * (3.0 - 2.0 * x);
  let v = 1.0 + keep * (root / L - 1.0);
  let faded = toRgb * (v * v * v);
  return max(faded / max(faded.x, max(faded.y, faded.z)), vec3f(0.0));
}
`
