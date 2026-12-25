/**
 * Finds the fixed colour matrix of a scanner: the one matrix that, over several films and a set of surfaces of the real world,
 * brings the toned scan closest to the colours of the scene. It is deliberately not fitted per film: what one film does
 * differently from the average (saturation, hue shifts, crossover) is its character and stays in the picture.
 */
import { adaptationMatrix, BRADFORD } from '../color/cat.ts'
import { D50_XY, D50_XYZ, SPACES } from '../color/spaces.ts'
import type { CompiledFilm, NeutralScale } from '../contracts.ts'
import { developEven } from '../film/neutral.ts'
import { apply3, solve } from '../math/linalg.ts'
import { balanceIlluminant } from '../spectral/tables.ts'
import { chromaticity } from '../spectral/upsample.ts'
import { lookupChroma } from '../stages/expose.reference.ts'
import { readFilm, renderValues } from '../stages/scan.reference.ts'
import type { Mat3, Vec3, Vec4 } from '../types/common.ts'
import type { ScanSettings } from '../types/recipe.ts'
import { compileScan } from './compile.ts'
import type { ScannerDefinition } from './scanners.ts'
import { paperCurve } from './tone.ts'

/** CIELAB (D50) of surfaces that matter in photographs: the colour checker patches, skin, sky, foliage, earth and paint. */
export const SURFACES: Vec3[] = [
  // ColorChecker 1–18
  [37.5, 14.4, 14.9], [64.7, 19.3, 17.5], [49.3, -3.8, -22.5], [43.5, -12.7, 22.7], [54.9, 9.6, -24.8], [70.5, -32.3, -0.4],
  [62.7, 35.8, 56.5], [39.4, 10.8, -45.2], [50.6, 48.6, 16.7], [30.1, 22.5, -20.9], [71.8, -24.1, 58.2], [71.5, 18.2, 67.4],
  [28.4, 15.4, -49.8], [54.4, -39.7, 32.3], [42.4, 51.1, 28.6], [81.8, 2.7, 80.4], [50.6, 51.3, -14.1], [49.6, -29.7, -28.3],
  // more skin, foliage, sky, earth, fabric, paint
  [70, 15, 20], [50, 18, 22], [80, 9, 15], [50, -30, 35], [35, -15, 18], [70, -5, -28], [55, -3, -38], [70, 3, 22],
  [45, 30, 25], [45, 12, 25], [35, 0, -25], [85, -3, 60], [55, 40, 10], [55, -20, -10], [88, 4, 12], [25, 8, -12],
]
const EXPOSURES = [-1, 0, 1]
/** A print is a little more colourful than the scene; a rendering with exactly the scene's chroma looks dull. */
const CHROMA = 1.15
/** Hue and chroma errors count more than lightness errors, which belong to the tone curve. */
const LIGHTNESS_WEIGHT = 0.4
/**
 * Price of the off-diagonal entries, in ΔE² per sample and unit². Large negative ones buy little accuracy but amplify grain and
 * make saturated colours turn darker with more exposure (the broad filters of the flatbed ask for them).
 */
const RESTRAINT = 30

/**
 * How a surface should look: the scene's own hue, the lightness the tone curve gives a grey of the same luminance, and a
 * chroma a little above the scene's, as far as the display space reaches.
 */
function naturalLook(scene: Vec3): Vec3 {
  const luminance = 10 ** paperCurve(Math.log10(scene[1] / 0.18))
  const [L, a, b] = toLab(scene.map(v => (v * luminance) / scene[1]) as Vec3)
  const { fromXyzD50, toXyzD50 } = SPACES['linear-rec2020']
  const rgb = apply3(fromXyzD50, fromLab([L, a * CHROMA, b * CHROMA]))
  // Bright saturated colours do not exist on a display: move them towards grey until every channel fits.
  const t = Math.min(1, ...rgb.map(v => (v > 1 ? (1 - luminance) / (v - luminance) : v < 0 ? luminance / (luminance - v) : 1)))
  return toLab(apply3(toXyzD50, rgb.map(v => luminance + t * (v - luminance))))
}

export interface FitFilm {
  film: CompiledFilm
  neutral: NeutralScale
}

function toLab(xyz: Vec3): Vec3 {
  const [x, y, z] = xyz.map((v, i) => {
    const t = v / D50_XYZ[i]
    return t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 / 116) * t + 16 / 116
  })
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

export function fromLab([L, a, b]: Vec3): Vec3 {
  const fy = (L + 16) / 116
  return [fy + a / 500, fy, fy - b / 200].map((f, i) => (f ** 3 > 216 / 24389 ? f ** 3 : (116 * f - 16) / (24389 / 27)) * D50_XYZ[i]) as Vec3
}

/** Exposure of the lanes for a surface in light of the film's balance, the way stages/expose.ts computes it. */
function exposureOf(film: CompiledFilm, surface: Vec3, ev: number): Vec4 {
  const white = chromaticity(balanceIlluminant(film.stock.balanceKelvin))
  const xyz = apply3(adaptationMatrix(D50_XY, white, BRADFORD), surface)
  const sum = xyz[0] + 15 * xyz[1] + 3 * xyz[2]
  const response = lookupChroma(film.chroma, (4 * xyz[0]) / sum, (9 * xyz[1]) / sum)
  return response.map(E => film.midExposure * 2 ** ev * (xyz[1] / 0.18) * E) as Vec4
}

export interface MatrixFit {
  matrix: Mat3
  /** Mean colour difference (ΔE*ab, lightness weighted down) per film. */
  errors: number[]
}

const SETTINGS: ScanSettings = { mode: 'scan', scannerId: '', inversion: 'profiled', brightness: 0, contrast: 1, balance: [0, 0, 0], black: 0, white: 1 }

/** Six free numbers: the off-diagonal entries. The diagonal follows from rows summing to 1. */
const toMatrix = ([a, b, c, d, e, f]: number[]): Mat3 => [1 - a - b, a, b, c, 1 - c - d, d, e, f, 1 - e - f]

/** Levenberg–Marquardt over the six off-diagonal entries. Reversal films need no matrix and are not accepted. */
export function fitMatrix(scanner: ScannerDefinition, films: FitFilm[]): MatrixFit {
  const samples = films.flatMap(({ film, neutral }) => {
    if (film.reversal) throw new Error('fitMatrix: negative films only')
    const program = compileScan(film, neutral, SETTINGS, scanner)
    return SURFACES.flatMap(lab => {
      const surface = fromLab(lab)
      return EXPOSURES.map(ev => {
        const value = readFilm(program, developEven(film, exposureOf(film, surface, ev)).amount)
        return { program, value, target: naturalLook(surface.map(v => v * 2 ** ev) as Vec3) }
      })
    })
  })

  const residuals = (p: number[]): number[] => {
    const matrix = toMatrix(p)
    const colour = samples.flatMap(({ program, value, target }) => {
      const lab = toLab(renderValues({ ...program, matrix }, value))
      return lab.map((v, i) => (v - target[i]) * (i === 0 ? LIGHTNESS_WEIGHT : 1))
    })
    return [...colour, ...p.map(v => v * Math.sqrt(RESTRAINT * samples.length))]
  }
  const cost = (r: number[]) => r.reduce((s, v) => s + v * v, 0)

  let p = [0, 0, 0, 0, 0, 0]
  let r = residuals(p)
  let damping = 1e-2
  for (let iteration = 0; iteration < 60 && damping < 1e6; iteration++) {
    const h = 1e-4
    const J = p.map((_, k) => residuals(p.map((v, i) => (i === k ? v + h : v))).map((v, i) => (v - r[i]) / h))
    const normal = J.map((a, i) => J.map((b, j) => a.reduce((s, v, n) => s + v * b[n], 0) * (i === j ? 1 + damping : 1)))
    const step = solve(normal, J.map(a => -a.reduce((s, v, n) => s + v * r[n], 0)))
    const next = p.map((v, i) => v + step[i])
    const nextResiduals = residuals(next)
    if (cost(nextResiduals) < cost(r)) {
      const gain = 1 - cost(nextResiduals) / cost(r)
      p = next
      r = nextResiduals
      damping /= 4
      if (gain < 1e-5) break
    } else damping *= 8
  }

  const perFilm = samples.length / films.length
  const errors = films.map((_, f) => {
    let sum = 0
    for (let n = f * perFilm; n < (f + 1) * perFilm; n++) sum += Math.hypot(r[3 * n], r[3 * n + 1], r[3 * n + 2])
    return sum / perFilm
  })
  return { matrix: toMatrix(p), errors }
}
