/**
 * The little colorimetry calibration needs. Everything is relative colorimetry against D50 (the ICC white): the paper white of a print
 * counts as white, because that is what the eye adapts to when it looks at the print.
 */
import type { Mat3, Vec3 } from '@bromsilber/engine/types/common'

export const D50: Vec3 = [0.96422, 1, 0.82521]

/** Linear sRGB → XYZ, Bradford-adapted to D50. */
export const SRGB_TO_XYZ: Mat3 = [0.4360747, 0.3850649, 0.1430804, 0.2225045, 0.7168786, 0.0606169, 0.0139322, 0.0971045, 0.7141733]
export const XYZ_TO_SRGB: Mat3 = [3.1338561, -1.6168667, -0.4906146, -0.9787684, 1.9161415, 0.033454, 0.0719453, -0.2289914, 1.4052427]

const BRADFORD: Mat3 = [0.8951, 0.2664, -0.1614, -0.7502, 1.7135, 0.0367, 0.0389, -0.0685, 1.0296]
const BRADFORD_INVERSE: Mat3 = [0.9869929, -0.1470543, 0.1599627, 0.4323053, 0.5183603, 0.0492912, -0.0085287, 0.0400428, 0.9684867]

export const srgbDecode = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
export const srgbEncode = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

export const mulVec = (m: Mat3, v: Vec3): Vec3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
]

/** sRGB (encoded, 0..1) → XYZ D50. */
export const srgbToXyz = (rgb: Vec3): Vec3 => mulVec(SRGB_TO_XYZ, [srgbDecode(rgb[0]), srgbDecode(rgb[1]), srgbDecode(rgb[2])])

/** Bradford adaptation of `xyz`, seen under the white `from`, to D50 with the Y of `from` becoming 1. */
export function adaptToD50(xyz: Vec3, from: Vec3): Vec3 {
  const cone = mulVec(BRADFORD, xyz)
  const source = mulVec(BRADFORD, [from[0] / from[1], 1, from[2] / from[1]])
  const target = mulVec(BRADFORD, D50)
  const adapted = mulVec(BRADFORD_INVERSE, [0, 1, 2].map(i => (cone[i] * target[i]) / source[i]) as Vec3)
  return [adapted[0] / from[1], adapted[1] / from[1], adapted[2] / from[1]]
}

/** CIE L*a*b* companding, including the linear toe that keeps deep blacks finite. */
export const labF = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116)

export function xyzToLab(xyz: Vec3): Vec3 {
  const x = labF(xyz[0] / D50[0]), y = labF(xyz[1]), z = labF(xyz[2] / D50[2])
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

/** CIEDE2000 (Sharma, Wu, Dalal 2005) between the L*a*b* triples at `offset` of both arrays. */
export function deltaE2000(first: ArrayLike<number>, second: ArrayLike<number>, offset = 0): number {
  const L1 = first[offset], a1 = first[offset + 1], b1 = first[offset + 2]
  const L2 = second[offset], a2 = second[offset + 1], b2 = second[offset + 2]
  const rad = Math.PI / 180
  const seventh = (c: number) => Math.sqrt(c ** 7 / (c ** 7 + 25 ** 7))
  const g = 0.5 * (1 - seventh((Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2))
  const p1 = a1 * (1 + g), p2 = a2 * (1 + g)
  const C1 = Math.hypot(p1, b1), C2 = Math.hypot(p2, b2)
  const hue = (a: number, b: number) => (a === 0 && b === 0 ? 0 : (Math.atan2(b, a) / rad + 360) % 360)
  const h1 = hue(p1, b1), h2 = hue(p2, b2)
  const chromatic = C1 * C2 !== 0

  let dh = chromatic ? h2 - h1 : 0
  if (dh > 180) dh -= 360
  else if (dh < -180) dh += 360
  const dL = L2 - L1, dC = C2 - C1, dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh / 2) * rad)

  let mean = h1 + h2
  if (chromatic) mean = Math.abs(h1 - h2) <= 180 ? mean / 2 : (mean < 360 ? mean + 360 : mean - 360) / 2
  const L = (L1 + L2) / 2, C = (C1 + C2) / 2
  const T = 1 - 0.17 * Math.cos((mean - 30) * rad) + 0.24 * Math.cos(2 * mean * rad) +
    0.32 * Math.cos((3 * mean + 6) * rad) - 0.2 * Math.cos((4 * mean - 63) * rad)
  const sl = 1 + (0.015 * (L - 50) ** 2) / Math.sqrt(20 + (L - 50) ** 2)
  const sc = 1 + 0.045 * C
  const sh = 1 + 0.015 * C * T
  const rt = -2 * seventh(C) * Math.sin(60 * rad * Math.exp(-(((mean - 275) / 25) ** 2)))
  const l = dL / sl, c = dC / sc, h = dH / sh
  return Math.sqrt(l * l + c * c + h * h + rt * c * h)
}

/** Oklab from linear sRGB. Used for gamut mapping only, because lines of constant hue stay straight there (CIELAB turns blue purple). */
export function linearToOklab(rgb: Vec3): Vec3 {
  const [r, g, b] = rgb
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

export function oklabToLinear(lab: Vec3): Vec3 {
  const [L, a, b] = lab
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}
