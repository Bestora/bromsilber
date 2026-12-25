/**
 * RGB colour spaces of the output (and of JPEG, PNG and TIFF sources): primaries, white, transfer function and the matrices to and from
 * XYZ D50, adapted with linear Bradford as ICC profiles do it.
 */
import { apply3, diag3, IDENTITY, inv3, mul3 } from '../math/linalg.ts'
import type { Mat3, Vec3, Xy } from '../types/common.ts'
import type { OutputSpace } from '../types/image.ts'
import { adaptationMatrix, BRADFORD, xyToXyz, xyzToXy } from './cat.ts'

/** White of the ICC profile connection space. XYZ from the scan, print and direct stages is relative to it. */
export const D50_XYZ: Vec3 = [0.9642, 1, 0.8249]
export const D50_XY: Xy = xyzToXy(D50_XYZ)
export const D65_XY: Xy = [0.3127, 0.329]

/** ICC parametric curve (type 3), from encoded value V to linear light: (a·V + b)^g for V ≥ d, c·V below. */
export interface TransferCurve { g: number; a: number; b: number; c: number; d: number }

export const decodeTransfer = ({ g, a, b, c, d }: TransferCurve, v: number): number => (v <= 0 ? 0 : v >= d ? (a * v + b) ** g : c * v)
export const encodeTransfer = ({ g, a, b, c, d }: TransferCurve, l: number): number => (l <= 0 ? 0 : l >= c * d ? (l ** (1 / g) - b) / a : l / c)

const gamma = (g: number): TransferCurve => ({ g, a: 1, b: 0, c: 0, d: 0 })
const LINEAR = gamma(1)
const SRGB: TransferCurve = { g: 2.4, a: 1 / 1.055, b: 0.055 / 1.055, c: 1 / 12.92, d: 0.04045 }
/** ROMM RGB: gamma 1.8 with a linear toe of slope 16 below 1/512 in linear light. */
const ROMM: TransferCurve = { g: 1.8, a: 1, b: 0, c: 1 / 16, d: 1 / 32 }
/** ITU-R BT.2020: the inverse of its camera curve. */
const BT2020_ALPHA = 1.09929682680944, BT2020_BETA = 0.018053968510807
const BT2020: TransferCurve = { g: 1 / 0.45, a: 1 / BT2020_ALPHA, b: (BT2020_ALPHA - 1) / BT2020_ALPHA, c: 1 / 4.5, d: 4.5 * BT2020_BETA }

export interface RgbSpace {
  /** Description written into the ICC profile. */
  name: string
  white: Xy
  trc: TransferCurve
  /** Linear RGB → XYZ under the space's own white, white has Y = 1. */
  toXyz: Mat3
  /** Bradford matrix from the space's white to D50 (the ICC `chad` tag). */
  adaptation: Mat3
  toXyzD50: Mat3
  fromXyzD50: Mat3
}

/** Linear RGB → XYZ from the chromaticities of the primaries [rx, ry, gx, gy, bx, by] and the white. */
function rgbToXyz([rx, ry, gx, gy, bx, by]: number[], white: Xy): Mat3 {
  const r = xyToXyz([rx, ry]), g = xyToXyz([gx, gy]), b = xyToXyz([bx, by])
  const m: Mat3 = [r[0], g[0], b[0], r[1], g[1], b[1], r[2], g[2], b[2]]
  // Scale the primaries so that equal R, G and B add up to the white.
  return mul3(m, diag3(apply3(inv3(m), xyToXyz(white))))
}

function space(name: string, white: Xy, trc: TransferCurve, toXyz: Mat3): RgbSpace {
  const adaptation = adaptationMatrix(white, D50_XY, BRADFORD)
  const toXyzD50 = mul3(adaptation, toXyz)
  return { name, white, trc, toXyz, adaptation, toXyzD50, fromXyzD50: inv3(toXyzD50) }
}

const rgb = (name: string, primaries: number[], white: Xy, trc: TransferCurve) => space(name, white, trc, rgbToXyz(primaries, white))

const P3 = [0.68, 0.32, 0.265, 0.69, 0.15, 0.06]
const REC2020 = [0.708, 0.292, 0.17, 0.797, 0.131, 0.046]

export const SPACES: Record<OutputSpace, RgbSpace> = {
  'srgb': rgb('sRGB', [0.64, 0.33, 0.3, 0.6, 0.15, 0.06], D65_XY, SRGB),
  'display-p3': rgb('Display P3', P3, D65_XY, SRGB),
  'adobe-rgb': rgb('Compatible with Adobe RGB (1998)', [0.64, 0.33, 0.21, 0.71, 0.15, 0.06], D65_XY, gamma(563 / 256)),
  'prophoto': rgb('ProPhoto RGB', [0.734699, 0.265301, 0.159597, 0.840403, 0.036598, 0.000105], [0.3457, 0.3585], ROMM),
  'rec2020': rgb('Rec. 2020', REC2020, D65_XY, BT2020),
  'linear-rec2020': rgb('Linear Rec. 2020', REC2020, D65_XY, LINEAR),
  /** Not an RGB space: the three channels are X, Y, Z. */
  'xyz-d50': space('XYZ D50', D50_XY, LINEAR, IDENTITY),
}
