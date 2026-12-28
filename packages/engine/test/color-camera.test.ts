import { describe, expect, it } from 'vitest'
import { cctToXy, xyToCct, xyToXyz, xyzToXy } from '../src/color/cat.ts'
import { exposeMatrix, sourceColorFromMatrices, sourceColorFromSpace, standInForSrgbMatrices, type CameraProfile } from '../src/color/camera.ts'
import { adaptationMatrix, BRADFORD } from '../src/color/cat.ts'
import { D65_XY, SPACES } from '../src/color/spaces.ts'
import { apply3, diag3, inv3, mul3 } from '../src/math/linalg.ts'
import { balanceIlluminant } from '../src/spectral/tables.ts'
import { chromaticity } from '../src/spectral/upsample.ts'
import { maxDiff } from '../src/testing/index.ts'
import type { Mat3, Vec3, Xy } from '../src/types/common.ts'
import type { ExposureSettings } from '../src/types/recipe.ts'

// Canon EOS R5, XYZ → camera for illuminant A and D65 (docs/research/camera-colour.md).
const CM1: Mat3 = [1.16, -0.6048, 0.0405, -0.3331, 1.0643, 0.3113, -0.0007, 0.0513, 0.6109]
const CM2: Mat3 = [0.9766, -0.2953, -0.1254, -0.4276, 1.2116, 0.2433, -0.0437, 0.1336, 0.5131]
const R5: CameraProfile = { colorMatrix1: CM1, illuminant1: 17, colorMatrix2: CM2, illuminant2: 21 }
const DAYLIGHT: Vec3 = [0.515, 1, 0.546]

/** The camera values of a white, computed forwards: the matrix in use depends only on the temperature of that white. */
function neutralOf(xy: Xy): Vec3 {
  const { cct } = xyToCct(xy)
  const g = Math.min(1, Math.max(0, (1 / cct - 1 / 6500) / (1 / 2850 - 1 / 6500)))
  const m = CM1.map((v, i) => g * v + (1 - g) * CM2[i]) as Mat3
  const n = apply3(m, xyToXyz(xy))
  return n.map(v => v / Math.max(...n)) as Vec3
}

/** Chromaticity and luminance the matrix gives to camera values. */
const seen = (toXyz: Mat3, camera: Vec3) => { const XYZ = apply3(toXyz, camera); return { xy: xyzToXy(XYZ), Y: XYZ[1] } }

describe('camera matrices', () => {
  it.each([2000, 2850, 3400, 4500, 5500, 6500, 9000])('recovers a white of %i K from its camera values', kelvin => {
    const xy = cctToXy(kelvin, 0.002)
    const color = sourceColorFromMatrices({ ...R5, asShotNeutral: neutralOf(xy) })
    expect(maxDiff(color.whiteXy, xy)).toBeLessThan(1e-5)
    const white = seen(color.toXyz, color.neutral)
    expect(maxDiff(white.xy, xy)).toBeLessThan(1e-5)
    expect(white.Y).toBeCloseTo(1, 9)
    expect(Math.max(...color.neutral)).toBe(1)
  })

  it('reads the R5 daylight white balance as daylight', () => {
    const { cct, duv } = xyToCct(sourceColorFromMatrices({ ...R5, asShotNeutral: DAYLIGHT }).whiteXy)
    expect(cct).toBeGreaterThan(5100)
    expect(cct).toBeLessThan(5600)
    expect(Math.abs(duv)).toBeLessThan(0.006)
  })

  it('gives the same result for the white as camera values or as chromaticity, and for either order of the illuminants', () => {
    const fromNeutral = sourceColorFromMatrices({ ...R5, asShotNeutral: DAYLIGHT })
    const fromXy = sourceColorFromMatrices({ ...R5, asShotWhiteXy: fromNeutral.whiteXy })
    expect(maxDiff(fromXy.neutral, DAYLIGHT)).toBeLessThan(1e-5)
    expect(maxDiff(fromXy.toXyz, fromNeutral.toXyz)).toBeLessThan(1e-5)
    const swapped = sourceColorFromMatrices({ colorMatrix1: CM2, illuminant1: 21, colorMatrix2: CM1, illuminant2: 17, asShotNeutral: DAYLIGHT })
    expect(maxDiff(swapped.toXyz, fromNeutral.toXyz)).toBeLessThan(1e-9)
  })

  it('inverts a single matrix, scaled so that the white has luminance 1', () => {
    const color = sourceColorFromMatrices({ colorMatrix1: CM2, illuminant1: 21, asShotNeutral: DAYLIGHT })
    const inverse = inv3(CM2)
    const Y = apply3(inverse, DAYLIGHT)[1]
    expect(maxDiff(color.toXyz, inverse.map(v => v / Y))).toBeLessThan(1e-12)
  })

  it('applies calibration and analog balance between the matrix and the camera', () => {
    const k = [0.8, 1, 0.5]
    const plain = sourceColorFromMatrices({ ...R5, asShotNeutral: DAYLIGHT })
    const scaled: Vec3 = [DAYLIGHT[0] * k[0], DAYLIGHT[1] * k[1], DAYLIGHT[2] * k[2]]
    const calibration = [k[0], 0, 0, 0, k[1], 0, 0, 0, k[2]]
    for (const extra of [{ analogBalance: k }, { calibration1: calibration }]) {
      const color = sourceColorFromMatrices({ ...R5, ...extra, asShotNeutral: scaled })
      expect(maxDiff(color.whiteXy, plain.whiteXy)).toBeLessThan(1e-6)
    }
  })

  // The Google Pixel DNGs write no calibration signatures, so the specification says to apply these (diagonals as stored).
  const pixel = (cm1: Mat3, cm2: Mat3, cc1: Vec3, cc2: Vec3, asShotNeutral: Vec3) => {
    const diagonal = ([r, g, b]: Vec3): Mat3 => [r, 0, 0, 0, g, 0, 0, 0, b]
    const plain: CameraProfile = { colorMatrix1: cm1, illuminant1: 17, colorMatrix2: cm2, illuminant2: 21, asShotNeutral }
    const tint = (p: CameraProfile) => xyToCct(sourceColorFromMatrices(p).whiteXy).duv
    return { with: tint({ ...plain, calibration1: diagonal(cc1), calibration2: diagonal(cc2) }), without: tint(plain) }
  }

  it('ignores a calibration that repeats the white response of its matrix (Pixel 6 Pro)', () => {
    const tint = pixel([1.5158, -1.049, -0.2662, -0.936, 1.904, -0.0067, 0.0622, -0.1462, 1.3165], [1.2093, -0.5736, -0.186, -0.9935, 1.9229, 0.0426, 0.0425, -0.1558, 0.8076],
      [0.6572, 1, 0.4072], [0.4531, 1, 0.7285], [0.4512, 1, 0.6776])
    expect(tint.with).toBe(tint.without)
    expect(Math.abs(tint.with)).toBeLessThan(0.005) // applied, it gave -0.032
  })

  it('applies the calibration that carries the white response its matrix lacks (Pixel 7 Pro)', () => {
    const tint = pixel([1.1356, -0.7859, -0.1995, -0.4186, 0.8515, -0.003, 0.0622, -0.1463, 1.3165], [2.7546, -1.3066, -0.4238, -0.824, 1.5947, 0.0354, 0.0473, -0.1734, 0.8987],
      [0.8594, 1, 0.3408], [0.6162, 1, 0.5703], [0.6426, 1, 0.5591])
    expect(Math.abs(tint.with)).toBeLessThan(0.005)
    expect(tint.without).toBeGreaterThan(0.025)
  })

  it('uses a forward matrix for the colours and keeps the white', () => {
    // A forward matrix that agrees exactly with the colour matrix must give the same white and the same scale.
    const plain = sourceColorFromMatrices({ colorMatrix1: CM2, illuminant1: 21, asShotNeutral: DAYLIGHT })
    const fm: Mat3 = [0.6, 0.2, 0.1642, 0.25, 0.65, 0.1, 0.05, 0.1, 0.6749] // rows sum to D50
    const color = sourceColorFromMatrices({ colorMatrix1: CM2, illuminant1: 21, forwardMatrix1: fm, asShotNeutral: DAYLIGHT })
    expect(color.whiteXy).toEqual(plain.whiteXy)
    const white = seen(color.toXyz, color.neutral)
    expect(maxDiff(white.xy, color.whiteXy)).toBeLessThan(1e-4)
    expect(white.Y).toBeCloseTo(1, 9)
    expect(maxDiff(color.toXyz, plain.toXyz)).toBeGreaterThan(0.01)
  })

  it('stays finite when a channel of the white is zero, with and without forward matrix', () => {
    const fm: Mat3 = [0.6, 0.2, 0.1642, 0.25, 0.65, 0.1, 0.05, 0.1, 0.6749]
    for (const extra of [{}, { forwardMatrix1: fm }]) {
      const color = sourceColorFromMatrices({ ...R5, ...extra, asShotNeutral: [0, 1, 0.5] })
      expect(color.neutral).toEqual([0.001, 1, 0.5])
      expect(color.toXyz.every(Number.isFinite)).toBe(true)
    }
  })

  it('refuses a profile without a white', () => {
    expect(() => sourceColorFromMatrices(R5)).toThrow(/asShot/)
  })

  it('takes RGB pictures as light of their own white', () => {
    const color = sourceColorFromSpace('srgb')
    const white = seen(color.toXyz, [1, 1, 1])
    expect(maxDiff(white.xy, [0.3127, 0.329])).toBeLessThan(1e-9)
    expect(white.Y).toBeCloseTo(1, 9)
    expect(color.toXyz[0]).toBeCloseTo(0.4124, 3) // unadapted, not the D50 matrix
  })
})

describe('expose matrix', () => {
  const tungsten = cctToXy(2900)
  const source = { color: sourceColorFromMatrices({ ...R5, asShotWhiteXy: tungsten }), midGrey: 0.128 }
  const grey = source.color.neutral.map(v => v * source.midGrey) as Vec3
  const settings = (white: ExposureSettings['white'], more?: Partial<ExposureSettings>): ExposureSettings => ({ ev: 0, white, ...more })

  it('gives a grey card Y = 0.18 in both modes, independent of the exposure compensation', () => {
    for (const mode of ['film', 'corrected'] as const) {
      expect(seen(exposeMatrix(source, settings(mode), 5500), grey).Y).toBeCloseTo(0.18, 9)
      expect(exposeMatrix(source, settings(mode, { ev: 2 }), 5500)).toEqual(exposeMatrix(source, settings(mode), 5500))
    }
  })

  it('keeps tungsten light orange on daylight film, or filters it to the film balance', () => {
    expect(maxDiff(seen(exposeMatrix(source, settings('film'), 5500), grey).xy, tungsten)).toBeLessThan(1e-5)
    for (const kelvin of [5500, 3200]) {
      const balance = chromaticity(balanceIlluminant(kelvin))
      expect(maxDiff(seen(exposeMatrix(source, settings('corrected'), kelvin), grey).xy, balance)).toBeLessThan(1e-5)
    }
  })

  it('shifts the white by warmth in mired and tint in 1/3000 Duv', () => {
    const white = (more: Partial<ExposureSettings>) => xyToCct(seen(exposeMatrix(source, settings('corrected', more), 5500), grey).xy)
    const neutral = white({}), warm = white({ warmth: 40 }), magenta = white({ tint: 30 })
    expect(1e6 / warm.cct - 1e6 / neutral.cct).toBeCloseTo(40, 2)
    expect(warm.duv).toBeCloseTo(neutral.duv, 5)
    expect(magenta.duv - neutral.duv).toBeCloseTo(-0.01, 5)
    expect(magenta.cct / neutral.cct).toBeCloseTo(1, 4)
    // Both are ignored when the film keeps the colour of the light.
    expect(exposeMatrix(source, settings('film', { warmth: 40, tint: 30 }), 5500)).toEqual(exposeMatrix(source, settings('film'), 5500))
  })
})

describe('matrices that only hold sRGB (Google HDR+, Pixel 6 Pro and 7 Pro)', () => {
  const A: Xy = [0.44757, 0.40745]
  // A sensor's response to illuminant A and to D65, and XYZ → linear sRGB as the placeholder has it for each.
  const whites: Vec3[] = [[0.52, 0.87, 0.39], [0.37, 1.02, 0.76]]
  const srgb = [A, D65_XY].map(xy => mul3(inv3(SPACES.srgb.toXyz), adaptationMatrix(xy, D65_XY, BRADFORD)))
  const [cm1, cm2] = srgb.map((m, i) => mul3(diag3(whites[i]), m))
  const file: CameraProfile = { colorMatrix1: cm1, illuminant1: 17, colorMatrix2: cm2, illuminant2: 21, asShotNeutral: [0.45, 1, 0.68] }

  it.each([
    ['the matrix holds the response and the calibration repeats it', file],
    ['the calibration holds the response', { ...file, colorMatrix1: srgb[0], colorMatrix2: srgb[1] }],
  ])('keeps the measured white response where %s', (_, profile) => {
    const out = standInForSrgbMatrices({ ...profile, calibration1: diag3(whites[0]), calibration2: diag3(whites[1]) })!
    const response = (calibration: ArrayLike<number>, matrix: ArrayLike<number>, xy: Xy) => apply3(mul3(Array.from(calibration) as Mat3, Array.from(matrix) as Mat3), xyToXyz(xy))
    expect(maxDiff(response(out.calibration1!, out.colorMatrix1, A), whites[0])).toBeLessThan(5e-3)
    expect(maxDiff(response(out.calibration2!, out.colorMatrix2!, D65_XY), whites[1])).toBeLessThan(5e-3)
    const color = sourceColorFromMatrices(out)
    expect(maxDiff(color.neutral, file.asShotNeutral!)).toBeLessThan(1e-9)
    expect(seen(color.toXyz, color.neutral).Y).toBeCloseTo(1, 9)
  })

  it('takes the response of the stand-in where the file has none', () => {
    const out = standInForSrgbMatrices({ ...file, colorMatrix1: srgb[0], colorMatrix2: srgb[1] })!
    expect(maxDiff(Array.from(out.calibration1!), diag3([1, 1, 1]))).toBe(0)
    expect(maxDiff(Array.from(out.calibration2!), diag3([1, 1, 1]))).toBe(0)
  })

  it('separates the colours: a red of the sensor comes out redder than through the placeholder', () => {
    const red: Vec3 = [0.45, 0.4, 0.3]
    const chromaOf = (profile: CameraProfile) => {
      const color = sourceColorFromMatrices(profile)
      const rgb = apply3(mul3(inv3(SPACES.srgb.toXyz), adaptationMatrix(color.whiteXy, D65_XY, BRADFORD)), apply3(color.toXyz, red))
      return (Math.max(...rgb) - Math.min(...rgb)) / Math.max(...rgb)
    }
    expect(chromaOf(standInForSrgbMatrices(file)!)).toBeGreaterThan(chromaOf(file) * 1.2)
  })

  it('leaves measured matrices alone, and profiles with a single matrix', () => {
    expect(standInForSrgbMatrices({ ...R5, asShotNeutral: DAYLIGHT })).toBeUndefined()
    expect(standInForSrgbMatrices({ ...file, colorMatrix2: undefined })).toBeUndefined()
  })
})
