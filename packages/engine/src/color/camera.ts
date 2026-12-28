/**
 * From camera values to scene colour, and from scene colour to what the film is exposed with.
 * The camera part follows the DNG specification 1.7, "Mapping Camera Color Space to CIE XYZ Space".
 */
import { apply3, diag3, IDENTITY, inv3, mul3 } from '../math/linalg.ts'
import { balanceIlluminant } from '../spectral/tables.ts'
import { chromaticity } from '../spectral/upsample.ts'
import type { Mat3, Vec3, Xy } from '../types/common.ts'
import type { OutputSpace, SourceColor, SourceImage } from '../types/image.ts'
import type { ExposureSettings } from '../types/recipe.ts'
import { adaptationMatrix, BRADFORD, cctToXy, xyToCct, xyToXyz, xyzToXy } from './cat.ts'
import { D50_XY, D65_XY, SPACES } from './spaces.ts'

export interface CameraProfile {
  /** XYZ → camera RGB, 9 values row by row (DNG ColorMatrix; LibRaw cam_xyz with illuminant 21). */
  colorMatrix1: ArrayLike<number>
  /** EXIF LightSource code of the matrix (DNG CalibrationIlluminant), e.g. 17 = A, 21 = D65. */
  illuminant1: number
  colorMatrix2?: ArrayLike<number>
  illuminant2?: number
  /** Per-unit calibration, 3×3 (DNG CameraCalibration). Only if its signature matches the profile. See `calibrationRepeatsWhite`. */
  calibration1?: ArrayLike<number>
  calibration2?: ArrayLike<number>
  /** White-balanced reference camera → XYZ D50 (DNG ForwardMatrix). Preferred by the specification for the colours when present. */
  forwardMatrix1?: ArrayLike<number>
  forwardMatrix2?: ArrayLike<number>
  /** DNG AnalogBalance, 3 values. */
  analogBalance?: ArrayLike<number>
  /** Camera RGB of the scene white (DNG AsShotNeutral; 1 / white balance multipliers). */
  asShotNeutral?: Vec3
  /** Used when the file gives the white as a chromaticity instead (DNG AsShotWhiteXY). */
  asShotWhiteXy?: Xy
}

/** Colour temperature of the EXIF LightSource codes, as the DNG SDK assigns them. */
const ILLUMINANT_KELVIN: Record<number, number> = {
  1: 5500, 2: 4150, 3: 2850, 4: 5500, 9: 5500, 10: 6500, 11: 7500, 12: 6400, 13: 5050, 14: 4150, 15: 3525, 16: 2925,
  17: 2850, 18: 5500, 19: 6500, 20: 5500, 21: 6500, 22: 7500, 23: 5000, 24: 3200,
}

const asMat3 = (v: ArrayLike<number>) => Array.from(v) as Mat3

/** How far R or B stand from G, as |ln ratio|. */
const cast = ([r, g, b]: Vec3) => Math.max(Math.abs(Math.log(r / g)), Math.abs(Math.log(b / g)))

/**
 * A calibration corrects one unit against the reference camera of the matrices: a few percent. Google's phones store the whole
 * white response of the sensor in it, and write neither calibration signature, so the specification says to apply it. That is
 * right where the matrix maps its illuminant to R = G = B (Pixel 7 Pro: without the calibration daylight reads green). It is
 * wrong where the matrix still holds the sensor's response (Pixel 6 Pro): the white is then counted twice and daylight reads
 * magenta. True for that second case: a large calibration that is, within a factor of 1.35, the response of its own matrix.
 */
function calibrationRepeatsWhite(p: CameraProfile): boolean {
  const sets = [[p.calibration1, p.colorMatrix1, p.illuminant1], [p.calibration2, p.colorMatrix2, p.illuminant2]] as const
  return !!p.calibration1 && sets.every(([calibration, matrix, illuminant]) => {
    if (!calibration) return true
    const kelvin = ILLUMINANT_KELVIN[illuminant ?? 0]
    if (!matrix || !kelvin) return false
    const gains: Vec3 = [calibration[0], calibration[4], calibration[8]]
    const white = apply3(asMat3(matrix), xyToXyz(cctToXy(kelvin)))
    return cast(gains) > Math.log(1.25) && cast([gains[0] / white[0], gains[1] / white[1], gains[2] / white[2]]) < Math.log(1.35)
  })
}

/**
 * The colour separation of a phone's Bayer sensor, for files that carry none (see `standInForSrgbMatrices`): the matrices
 * Google wrote into a Pixel 8 Pro DNG (raw.pixls.us sample 7751, CC0; illuminants A and D65). An estimate for any other
 * sensor: on a 24-patch chart, reading that sensor with Samsung's S22 or S23 matrices instead moves it 1.3 to 2.0 dE00 (mean).
 */
const PHONE_SENSOR = {
  colorMatrix1: [1.1648, -0.6376, 0.0243, -0.3076, 1.1736, 0.1491, 0.0019, 0.1399, 0.6466],
  illuminant1: 17,
  colorMatrix2: [0.849, -0.2014, -0.1226, -0.585, 1.4801, 0.1018, -0.186, 0.3981, 0.4547],
  illuminant2: 21,
  forwardMatrix1: [0.5537, 0.3071, 0.1035, 0.1179, 0.9242, -0.042, -0.0822, -0.5486, 1.4559],
  forwardMatrix2: [0.6528, 0.1466, 0.1649, 0.2572, 0.7861, -0.0433, 0.0293, -0.4764, 1.2722],
}

/** CIE standard illuminant A; D65 is in `spaces.ts`. */
const A_XY: Xy = [0.44757, 0.40745]

/**
 * A profile to use instead of one that only holds sRGB: Google's HDR+ writes, for the Pixel 6 Pro and 7 Pro, matrices that
 * are XYZ → linear sRGB times the sensor's white response. A colour filter array cannot see the sRGB primaries, so these are
 * placeholders, and followed as the specification says they leave the colours of the sensor unconverted: about half the
 * chroma. The white response is measured and kept, as a per-unit calibration of `PHONE_SENSOR`; only the separation of the
 * colours is borrowed, and the response too where the file has none. Returns
 * undefined for every other profile. Only meant for mosaic data: an RGB image may well be sRGB.
 */
export function standInForSrgbMatrices(given: CameraProfile): CameraProfile | undefined {
  const codes = [given.illuminant1, given.illuminant2]
  if (!given.colorMatrix2 || !codes.includes(17) || !codes.includes(21)) return undefined
  const profile = calibrationRepeatsWhite(given) ? { ...given, calibration1: undefined, calibration2: undefined } : given
  const sets = ([[2850, A_XY], [6500, D65_XY]] as const).map(([kelvin, xy]) => {
    const { xyzToCamera } = profileAt(profile, kelvin)
    const response = apply3(xyzToCamera, xyToXyz(xy))
    // White balanced camera → linear sRGB, inverted: the identity for a placeholder. Measured matrices are 0.3 or more off.
    const toSrgb = mul3(diag3(response.map(v => 1 / v)), mul3(xyzToCamera, mul3(adaptationMatrix(D65_XY, xy, BRADFORD), SPACES.srgb.toXyz)))
    return { xy, response, placeholder: toSrgb.every((v, i) => Math.abs(v - IDENTITY[i]) < 0.01) }
  })
  if (!sets.every(set => set.placeholder)) return undefined
  const [calibration1, calibration2] = sets.map(({ xy, response }, i) => {
    const reference = apply3(asMat3(i ? PHONE_SENSOR.colorMatrix2 : PHONE_SENSOR.colorMatrix1), xyToXyz(xy))
    // Green is the most sensitive filter of any Bayer sensor, so R = G = B says nothing about it: keep the stand-in's own.
    return cast(response) < Math.log(1.1) ? IDENTITY : diag3(response.map((v, c) => v / reference[c]))
  })
  // A white given as a chromaticity means camera values through the file's own matrices.
  const { asShotWhiteXy } = profile
  const asShotNeutral = profile.asShotNeutral ?? (asShotWhiteXy && apply3(profileAt(profile, xyToCct(asShotWhiteXy).cct).xyzToCamera, xyToXyz(asShotWhiteXy)))
  return { ...PHONE_SENSOR, calibration1, calibration2, asShotNeutral }
}

/** The profile for a scene white of `kelvin`: the two calibrations are interpolated linearly in 1/T and clamped outside. */
function profileAt(p: CameraProfile, kelvin: number): { xyzToCamera: Mat3; calibration: Mat3; forward?: Mat3 } {
  const t1 = ILLUMINANT_KELVIN[p.illuminant1], t2 = ILLUMINANT_KELVIN[p.illuminant2 ?? 0]
  // Share of the second set; a single set or an unknown illuminant leaves only the first.
  const share = p.colorMatrix2 && t1 && t2 && t1 !== t2 ? Math.min(1, Math.max(0, (1 / kelvin - 1 / t1) / (1 / t2 - 1 / t1))) : 0
  const mix = (a: ArrayLike<number>, b: ArrayLike<number> = a) => asMat3(Array.from(a, (v, i) => v + share * (b[i] - v)))
  // AnalogBalance · CameraCalibration: from the reference camera of the matrices to this unit.
  const calibration = mul3(diag3(p.analogBalance ?? [1, 1, 1]), mix(p.calibration1 ?? IDENTITY, p.calibration2))
  return {
    xyzToCamera: mul3(calibration, mix(p.colorMatrix1, p.colorMatrix2)),
    calibration,
    forward: p.forwardMatrix1 && mix(p.forwardMatrix1, p.forwardMatrix2),
  }
}

/** The matrix depends on the colour temperature of the white, which depends on the matrix: iterate, as the DNG SDK does. */
function neutralToXy(p: CameraProfile, neutral: Vec3): Xy {
  let xy = D50_XY
  for (let i = 0; i < 30; i++) {
    const XYZ = apply3(inv3(profileAt(p, xyToCct(xy).cct).xyzToCamera), neutral)
    if (!(XYZ[0] + XYZ[1] + XYZ[2] > 0 && XYZ[1] > 0)) throw new Error(`camera profile: white ${neutral.join(' ')} has no chromaticity`)
    const next = xyzToXy(XYZ)
    const change = Math.abs(next[0] - xy[0]) + Math.abs(next[1] - xy[1])
    // Without convergence the last two passes oscillate around the answer.
    if (i === 29) return [(xy[0] + next[0]) / 2, (xy[1] + next[1]) / 2]
    xy = next
    if (change < 1e-7) break
  }
  return xy
}

/** Camera RGB → scene XYZ (not adapted) for the white the camera measured. The white maps to luminance 1. */
export function sourceColorFromMatrices(given: CameraProfile): SourceColor {
  const profile = calibrationRepeatsWhite(given) ? { ...given, calibration1: undefined, calibration2: undefined } : given
  const { asShotNeutral, asShotWhiteXy } = profile
  if (!asShotNeutral && !asShotWhiteXy) throw new Error('camera profile: needs asShotNeutral or asShotWhiteXy')
  const whiteXy = asShotNeutral ? neutralToXy(profile, asShotNeutral) : asShotWhiteXy!
  const { xyzToCamera, calibration, forward } = profileAt(profile, xyToCct(whiteXy).cct)
  const camera = asShotNeutral ?? apply3(xyzToCamera, xyToXyz(whiteXy))
  const top = Math.max(...camera)
  // As in the DNG SDK: no channel of the white below 0.001, so that balancing by it stays finite with broken metadata.
  const neutral = Array.from(camera, v => Math.max(0.001, v / top)) as Vec3

  let toXyz: Mat3
  if (forward) {
    // White-balance in the reference camera, go to D50 with the forward matrix, and undo the adaptation to get scene colours.
    const toReference = inv3(calibration)
    const balance = diag3(apply3(toReference, neutral).map(v => 1 / v))
    toXyz = mul3(adaptationMatrix(D50_XY, whiteXy, BRADFORD), mul3(forward, mul3(balance, toReference)))
  } else toXyz = inv3(xyzToCamera)
  const Y = apply3(toXyz, neutral)[1]
  return { toXyz: asMat3(toXyz.map(v => v / Y)), whiteXy, neutral }
}

/** For pictures that already are RGB. Decode their transfer function first (`decodeTransfer`): the matrix takes linear values. */
export function sourceColorFromSpace(space: Exclude<OutputSpace, 'xyz-d50'>): SourceColor {
  const { toXyz, white } = SPACES[space]
  return { toXyz, whiteXy: white, neutral: [1, 1, 1] }
}

/** Tint in the units of the DNG SDK and Lightroom: 1 = 1/3000 in CIE 1960 uv, positive = magenta. Useful range about ±60. */
export const DUV_PER_TINT = -1 / 3000

/**
 * The white the scene is adapted to in `corrected` mode: the film's balance light, shifted by the user.
 * `warmth` in mired (1e6 / K), positive = warmer picture: the white gets a lower colour temperature than the film expects.
 * About ±10 is subtle, ±100 covers the step from daylight to halfway to tungsten.
 */
function targetWhite(balanceKelvin: number, warmth: number, tint: number): Xy {
  const balance = chromaticity(balanceIlluminant(balanceKelvin))
  if (!warmth && !tint) return balance
  const { cct, duv } = xyToCct(balance)
  // 25 … 600 mired (40000 … 1667 K): beyond that the white leaves anything a lamp or sky produces.
  const mired = Math.min(600, Math.max(25, 1e6 / cct + warmth))
  return cctToXy(1e6 / mired, duv + tint * DUV_PER_TINT)
}

/** `ExposeParams.toXyz`: camera RGB → XYZ in which a grey card of the scene has Y = 0.18. Exposure compensation is not part of it. */
export function exposeMatrix(source: Pick<SourceImage, 'color' | 'midGrey'>, exposure: ExposureSettings, balanceKelvin: number): Mat3 {
  const { toXyz, whiteXy } = source.color
  // The grey card has camera values midGrey · neutral, and toXyz · neutral has Y = 1.
  const scene = asMat3(toXyz.map(v => (v * 0.18) / source.midGrey))
  if (exposure.white === 'film') return scene
  return mul3(adaptationMatrix(whiteXy, targetWhite(balanceKelvin, exposure.warmth ?? 0, exposure.tint ?? 0)), scene)
}
