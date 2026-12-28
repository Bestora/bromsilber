/**
 * Turns measurements published by a manufacturer (`datasheet/1`, data/datasheets) into a film (`film/1`) whose simulated
 * behaviour reproduces them. Nothing here is a look: every number either comes from the datasheet, from docs/research, or is
 * solved so that the engine's own forward model gives the published result. Method and results: docs/research/fit.md.
 *
 *  1. unmix       densities of the curves → dye amount q(log H) of every lane
 *  2. crystals    size and number of three log-normal populations per lane, from the film's class and speed
 *  3. curves      sensitivity, size spread and dye per crystal of every population, so that compileFilm + developEven give q(log H)
 *  4. interimage  strength of the inhibitor: gamma ratio (negative), interimage shift (reversal)
 *  5. grain       coupler ratio of each lane (colour), crystal numbers with silver per crystal ∝ area (black and white)
 *  6. kinetics    rate, induction and threshold gain, where a sheet publishes other development times
 *  7. the rest    reciprocity, inhibitor diffusion and scatter (MTF), layers, base, halation
 */
import { LOG_H, POPULATION_STRIDE, type CompiledFilm } from '../contracts.ts'
import { lerpPoints, monotoneCubic } from '../math/interp.ts'
import { nnls, solve } from '../math/linalg.ts'
import { clamp, normalNodes } from '../math/special.ts'
import { defaultHalation } from '../optics/halation.ts'
import { mtfOf, scatterFromMtf, type Scatter } from '../optics/scatter.ts'
import { GRID, integrate, onGrid } from '../spectral/grid.ts'
import { balanceIlluminant, densitometer } from '../spectral/tables.ts'
import { LANES, POPULATIONS_PER_LANE, type Points, type Vec4 } from '../types/common.ts'
import type { CrystalHabit, CrystalPopulation, Emulsion, FilmKind, FilmStock, Halation, Packaging, Provenance } from '../types/film.ts'
import { compileFilm, energySensitivity, photonFlux } from './compile.ts'
import { couplerCapacity, dyeAmount } from './coupler.ts'
import { filmCurves, granularityOf, isoSpeed } from './curves.ts'
import { readDensity, spectralDensity } from './density.ts'
import { developableSlow, logHAt, populationResponse } from './latent.ts'
import { atExposure, developEven, developStep, developStepLengths, laneAmount, laneMoments } from './neutral.ts'
import { describeFilm } from './validate.ts'

/* ------------------------------------------------------------------ input */

/** The part of data/datasheets/*.json (see the README there) that the fit reads. Designed films write one by hand. */
export interface Datasheet {
  id: string
  name: string
  manufacturer?: string
  kind: FilmKind
  process: string
  iso: number
  balanceKelvin: number
  densitometry: 'status-M' | 'status-A' | 'visual'
  curves: { red?: Points; green?: Points; blue?: Points; visual?: Points }
  curvesNote?: string
  spectralSensitivity?: { red?: Points; green?: Points; blue?: Points; pan?: Points }
  dyeDensity?: { cyan?: Points; magenta?: Points; yellow?: Points; midscale?: Points; dmin?: Points }
  mtf?: Record<string, Points | undefined>
  granularity?: { rms?: number | null; printGrainIndex?: string | null; rmsVsLogH?: Partial<Record<'red' | 'green' | 'blue' | 'visual', Points>> | null }
  reciprocity?: { seconds: number; stops: number | null }[]
  developers?: { name: string; minutes?: number | null; celsius?: number | null }[]
  physical?: { baseMaterial?: string | null; baseThicknessUm?: number | null; antihalation?: string | null }
  character?: string
  /** The same film developed for other times or in other developers. */
  curveFamily?: { label: string; minutes?: number; curves: { red?: Points; green?: Points; blue?: Points; visual?: Points } }[]
  /** How each block was obtained: vector, raster, dataset, estimated or missing. */
  quality?: Record<string, string>
}

export interface FitOptions {
  /** Cyan, magenta and yellow shapes used when the datasheet has only a midscale neutral: a product of the same family. */
  dyeFamily?: [Points, Points, Points]
  /** Spectral sensitivity to use when the datasheet has none. */
  sensitivity?: Points
  /** RMS granularity ×1000 to use when the datasheet publishes neither RMS nor a print grain index. */
  rms?: number
  /** Overrides of the class defaults. */
  filmClass?: Partial<FilmClass>
  packaging?: Packaging
}

/* ------------------------------------------------------------------ film classes */

/** What cannot be read from a datasheet and follows from the kind and generation of a film. */
export interface FilmClass {
  /** k·t_std after the induction period: (t_N − t0) / τ with the time constants of docs/research/development.md section 3. */
  completion: number
  /** Induction period t0 in minutes of the standard process (black and white: at most a quarter of the time). */
  induction: number
  /** ρ: strongly exposed crystals develop faster. Slides clear their highlights with it. */
  exposureGain: number
  fog: number
  q10: number
  /** Photons of threshold per doubling of the development time: push processing. */
  thresholdGain: number
  exhaustion: number
  /** Useful photons for a developable crystal. */
  threshold: number
  /** ln-sigma of the crystal diameter within one population: lower bound, start, upper bound (docs/research/crystals.md). */
  sigma: [number, number, number]
  /** ln-sigma of the quantum efficiency between crystals (docs/research/latent-image.md: about 0.4 in log10 for real films). */
  efficiencySpread: number
  /** Quantum efficiency expected of the fast population; the slower ones are sensitised less. */
  efficiency: number
  /**
   * Colour negative: gamma of a separation exposure over gamma of a neutral one. Reversal: interimage shift in log H at a dye
   * amount of 0.5 (docs/research/dir-couplers.md). Black and white: strength of the inhibitor.
   */
  interimage: number
  /** Coupler ratio of the red, green and blue lane relative to each other (the fit scales all three). */
  couplerShape: [number, number, number]
  habit: CrystalHabit
  /** RMS granularity ×1000 if nothing at all is known. */
  rms: number
}

/**
 * Modern tabular colour negative film of a portrait kind; the other classes say where they differ. C-41 development: rate and
 * induction from the push curves of Portra 800, within the range of the research (τ 2.5 to 14 min, t0 0.5 to 1.5 min).
 */
const COLOUR_NEGATIVE: FilmClass = {
  completion: 0.56, induction: 1, exposureGain: 0, fog: 0.015, q10: 2.6, thresholdGain: 1.5, exhaustion: 0.1, threshold: 4, sigma: [0.18, 0.28, 0.4], efficiencySpread: 1,
  efficiency: 0.2, interimage: 1.25, couplerShape: [1, 1, 0.6], habit: 'tabular', rms: 5,
}
/** The first developer of E-6 runs much further than a negative developer; the colour developer then uses all that is left. */
const REVERSAL: FilmClass = {
  completion: 2.5, induction: 1, exposureGain: 2, fog: 0.008, q10: 2.6, thresholdGain: 1.5, exhaustion: 0.08, threshold: 4, sigma: [0.12, 0.18, 0.35], efficiencySpread: 0,
  efficiency: 0.2, interimage: 0.15, couplerShape: [1, 1, 0.7], habit: 'cubic', rms: 9,
}
/** τ = 1.8·(t_N − 0.5 min) gives completion 0.56 at every published time. */
const BLACK_AND_WHITE: FilmClass = {
  completion: 0.56, induction: 0.5, exposureGain: 0, fog: 0.02, q10: 2.4, thresholdGain: 1, exhaustion: 0.2, threshold: 3.5, sigma: [0.15, 0.32, 0.55], efficiencySpread: 0.8,
  efficiency: 0.15, interimage: 0.3, couplerShape: [1, 1, 1], habit: 'irregular', rms: 12,
}

const VIVID = /ektar|velvia|vivid|e100vs|elite-chrome-extra|agfa-ultra|ultra-color|elite-color/
/** Kodak's Portra VC ("vivid color") is left out: its sheets print the sensitivities of the NC, so the interimage effect has to make the difference. */
const PORTRAIT = /portra(?!-\d+vc)|pro-160|pro-400|vericolor|astia|verita/
/** More than this and the published curves of Velvia 50 and E100VS cannot be met: their RMS error grows from 0.016 to 0.026 at 0.25. */
const VIVID_SLIDE = 0.18
const TABULAR_BW = /t-max|delta|acros|xp2/
const INSTANT = /instax|fp-100|polaroid/
/**
 * Black-and-white instant print (diffusion transfer): the silver halide that the negative leaves undeveloped makes the positive.
 * As in any reversal film the development runs far, so the densest black is what was left unexposed.
 */
const DIFFUSION_TRANSFER: FilmClass = {
  ...BLACK_AND_WHITE, completion: 2.5, exposureGain: 2, fog: 0.008, sigma: [0.15, 0.25, 0.45], efficiencySpread: 0,
}

export function filmClass(sheet: Pick<Datasheet, 'id' | 'kind' | 'process'>): FilmClass {
  const { id, kind, process } = sheet
  if (kind === 'color-reversal') {
    const interimage = INSTANT.test(id) ? 0.08 : VIVID.test(id) ? VIVID_SLIDE : PORTRAIT.test(id) ? 0.07 : /aerochrome/.test(id) ? 0.05 : 0.15
    return { ...REVERSAL, interimage, efficiency: INSTANT.test(id) ? 0.12 : REVERSAL.efficiency }
  }
  if (kind === 'bw-reversal') return DIFFUSION_TRANSFER
  if (kind === 'bw-negative') {
    const cls: FilmClass = TABULAR_BW.test(id) ? { ...BLACK_AND_WHITE, habit: 'tabular', efficiency: 0.2, threshold: 4, sigma: [0.15, 0.25, 0.5] } : BLACK_AND_WHITE
    // Chromogenic black and white runs in the colour negative process and forms dye in coupler-limited layers.
    if (process !== 'C-41') return cls
    const { completion, induction, q10, thresholdGain, exhaustion } = COLOUR_NEGATIVE
    return { ...cls, completion, induction, q10, thresholdGain, exhaustion }
  }
  const interimage = VIVID.test(id) ? 1.55 : PORTRAIT.test(id) ? 1.25 : /aerocolor|phoenix/.test(id) ? 1.1 : process === 'ECN-2' ? 1.3 : 1.35
  const efficiency = /phoenix|5247|exr/.test(id) ? 0.1 : COLOUR_NEGATIVE.efficiency
  // ECN-2: 3 minutes with t0 0.75 and τ 4.
  return { ...COLOUR_NEGATIVE, interimage, efficiency, ...(process === 'ECN-2' ? { induction: 0.75 } : {}) }
}

/* ------------------------------------------------------------------ crystal recipes */

/** One population as it is coated: the fit does not change these. */
export interface CrystalSlot {
  diameterUm: number
  coveragePerUm2: number
}

/** [ISO, diameter µm, crystals per µm²], interpolated in the logarithms and continued with the end slopes. */
type Anchors = [number, number, number][]

/** docs/research/crystals.md section 9.3: tabular, per lane (red, green, blue) fast, medium, slow. Blue's middle one is split off. */
const NEGATIVE_RECIPE: Anchors[][] = [
  [[[100, 0.72, 2.2], [400, 1.45, 0.6]], [[100, 0.47, 8.1], [400, 0.95, 2.2]], [[100, 0.29, 17], [400, 0.6, 5]]],
  [[[100, 0.6, 2.7], [400, 1.2, 0.8]], [[100, 0.45, 8.4], [400, 0.9, 2.3]], [[100, 0.3, 19], [400, 0.6, 5.4]]],
  [[[100, 0.6, 2.2], [400, 1.2, 0.6]], [[100, 0.4, 6], [400, 0.8, 1.6]], [[100, 0.26, 11], [400, 0.52, 3.2]]],
]
/** Section 9.4: isometric crystals, the same three for every colour; the count falls slowly with speed. */
const REVERSAL_RECIPE: Anchors[] = [
  [[50, 0.46, 1.6], [100, 0.55, 1.3], [400, 1.1, 0.37]],
  [[50, 0.34, 4.3], [100, 0.4, 3.5], [400, 0.8, 1]],
  [[50, 0.21, 17], [100, 0.25, 14], [400, 0.5, 4]],
]
/** Section 9.2: median of the whole layer. */
const CUBIC_RECIPE: Anchors = [[40, 0.25, 77], [112, 0.4, 16], [400, 0.6, 4.8]]
const TABULAR_RECIPE: Anchors = [[100, 0.7, 22], [400, 1.2, 6.6]]
/** A black-and-white layer as three populations: [diameter relative to the median, share of the crystals]. */
const BW_SPLIT = [[1.4, 0.17], [1, 0.38], [0.7, 0.45]] as const
/** No emulsion is finer than that of the slowest films in the research. */
const SLOWEST_ISO = 20

function fromAnchors(anchors: Anchors, iso: number): CrystalSlot {
  const x = Math.log(Math.max(iso, SLOWEST_ISO))
  let i = 0
  while (i < anchors.length - 2 && x > Math.log(anchors[i + 1][0])) i++
  const [a, b] = [anchors[i], anchors[i + 1]]
  const t = (x - Math.log(a[0])) / (Math.log(b[0]) - Math.log(a[0]))
  const at = (k: 1 | 2) => a[k] * (b[k] / a[k]) ** t
  return { diameterUm: at(1), coveragePerUm2: at(2) }
}

/** Size and number of the crystals of every lane, fastest population first. */
export function crystalRecipe(kind: FilmKind, habit: CrystalHabit, iso: number): CrystalSlot[][] {
  if (kind === 'color-negative') return NEGATIVE_RECIPE.map(lane => lane.map(a => fromAnchors(a, iso)))
  if (kind === 'color-reversal') return [0, 1, 2].map(() => REVERSAL_RECIPE.map(a => fromAnchors(a, iso)))
  const median = fromAnchors(habit === 'tabular' ? TABULAR_RECIPE : CUBIC_RECIPE, iso)
  return [BW_SPLIT.map(([size, share]) => ({ diameterUm: median.diameterUm * size, coveragePerUm2: median.coveragePerUm2 * share }))]
}

/* ------------------------------------------------------------------ measurements */

const COLOURS = ['red', 'green', 'blue'] as const
const DYES = ['cyan', 'magenta', 'yellow'] as const
const DYE_NAMES = ['cyan dye', 'magenta dye', 'yellow dye']

const channelsOf = (sheet: Datasheet): readonly ('red' | 'green' | 'blue' | 'visual')[] => (sheet.curves.red ? COLOURS : ['visual'])

/** Sensitometry is exposed for 1/100 s on still film and 1/50 s on motion picture film. */
export const sensitometryShutter = (sheet: Datasheet): number => (sheet.process === 'ECN-2' ? 1 / 50 : 1 / 100)

/** Published log H range in which every channel is measured. */
function publishedRange(sheet: Datasheet): [number, number] {
  const curves = channelsOf(sheet).map(c => sheet.curves[c]!)
  return [Math.max(...curves.map(p => p[0][0])), Math.min(...curves.map(p => p[p.length - 1][0]))]
}

/**
 * Some published exposure axes are only relative, or disagree with the box speed. If the ISO speed measured on the curves is more
 * than a third of a stop off, the axis is moved so that it agrees: metering uses the box speed. Returns the shift in log H.
 */
export function axisShift(sheet: Datasheet): number {
  // The slide standard does not give the speed of an instant print. Polaroid plots relative exposures, which its datasheets
  // here place by the print density of mid grey instead.
  if (sheet.id.startsWith('polaroid-') && sheet.kind.endsWith('reversal')) return 0
  const [min, max] = publishedRange(sheet)
  const logH = Array.from({ length: 400 }, (_, i) => min + ((max - min) * i) / 399)
  const density = channelsOf(sheet).map(c => logH.map(monotoneCubic(sheet.curves[c]!)))
  if (sheet.kind === 'color-reversal' && density.length === 3) density.unshift(density[1])
  const measured = isoSpeed(sheet.kind, logH, density)
  if (!(measured > 0) || Math.abs(Math.log2(measured / sheet.iso)) <= 1 / 3) return 0
  return Math.log10(measured / sheet.iso)
}

/* ------------------------------------------------------------------ spectra */

/** Film spectra are stored every 10 nm, exactly the points the GPU uses. */
const NM = Array.from({ length: 36 }, (_, i) => 380 + i * 10)
const round = (v: number, digits = 5) => Number(v.toPrecision(digits))
const points = (value: (nm: number) => number): Points => NM.map(nm => [nm, round(value(nm), 4)])
const normalised = (curve: Points): Points => {
  const peak = Math.max(...onGrid(curve))
  return points(nm => Math.max(0, lerpPoints(curve, nm)) / peak)
}

/** Small Levenberg–Marquardt with a numeric Jacobian: minimises |residual(p)|². */
function leastSquares(residual: (p: number[]) => number[], start: number[], iterations: number): number[] {
  let p = [...start]
  let r = residual(p)
  const cost = (v: number[]) => v.reduce((s, x) => s + x * x, 0)
  let best = cost(r)
  let lambda = 1e-2
  for (let it = 0; it < iterations && lambda < 1e8; it++) {
    const J = p.map((v, j) => {
      const q = [...p]
      q[j] = v + 1e-4
      return residual(q).map((x, i) => (x - r[i]) / 1e-4)
    })
    const A = J.map(a => J.map(b => a.reduce((s, x, i) => s + x * b[i], 0)))
    const g = J.map(a => a.reduce((s, x, i) => s + x * r[i], 0))
    const step = solve(A.map((row, i) => row.map((x, j) => (i === j ? x * (1 + lambda) + lambda * 1e-3 : x))), g)
    const next = p.map((v, j) => v - step[j])
    const rNext = residual(next)
    const c = cost(rNext)
    if (c < best) {
      const gain = best - c
      p = next
      r = rNext
      best = c
      lambda /= 4
      if (gain < best * 1e-5) break
    } else lambda *= 6
  }
  return p
}

/**
 * Dye shapes for a film that publishes only a midscale neutral: the dyes of a related product, each shifted and widened a little,
 * so that together they match midscale minus D-min.
 */
function fitDyes(family: [Points, Points, Points], midscale: Points, dmin: Points): [Points, Points, Points] {
  const peaks = family.map(d => d.reduce((a, b) => (b[1] > a[1] ? b : a))[0])
  const shaped = (c: number, shift: number, width: number) => (nm: number) => Math.max(0, lerpPoints(family[c], peaks[c] + (nm - peaks[c] - shift) / width))
  // From 410 nm on: below, both curves rise so steeply that a small error of reading turns skin by ten degrees of hue.
  const nms = Array.from({ length: 30 }, (_, i) => 410 + i * 10)
  const target = nms.map(nm => lerpPoints(midscale, nm) - lerpPoints(dmin, nm))
  const p = leastSquares(
    p => {
      const dyes = [0, 1, 2].map(c => shaped(c, p[3 * c + 1], p[3 * c + 2]))
      return [
        ...nms.map((nm, i) => dyes.reduce((s, d, c) => s + p[3 * c] * d(nm), 0) - target[i]),
        // Stay close to the family: 10 nm of shift or 15 % of width cost as much as 0.02 density at every wavelength.
        ...[0, 1, 2].flatMap(c => [(p[3 * c + 1] / 10) * 0.1, ((p[3 * c + 2] - 1) / 0.15) * 0.1]),
      ]
    },
    [0.8, 0, 1, 0.8, 0, 1, 0.8, 0, 1],
    40,
  )
  return [0, 1, 2].map(c => normalised(points(shaped(c, p[3 * c + 1], p[3 * c + 2])))) as [Points, Points, Points]
}

/** Dye or silver curves of the lanes. */
function imageSpectra(sheet: Datasheet, options: FitOptions): Points[] {
  const d = sheet.dyeDensity ?? {}
  if (sheet.kind.startsWith('bw')) {
    // Chromogenic black and white forms a brownish neutral dye; silver is nearly flat and slightly stronger in the blue.
    return [sheet.process === 'C-41' ? normalised([[380, 0.8], [450, 1], [550, 0.95], [650, 0.85], [730, 0.72]]) : normalised([[380, 1], [550, 0.96], [730, 0.92]])]
  }
  if (d.cyan && d.magenta && d.yellow) return DYES.map(c => normalised(d[c]!))
  const family = options.dyeFamily
  if (!family) throw new Error(`${sheet.id}: no single dye curves and no dye family given`)
  return d.midscale && publishedDminFits(sheet) ? fitDyes(family, d.midscale, d.dmin!) : family.map(normalised)
}

/** The toe of each published curve: base, fog and mask as the densitometer reads them. */
const toes = (sheet: Datasheet): number[] => channelsOf(sheet).map(c => Math.min(...sheet.curves[c]!.map(p => p[1])))

/**
 * A published D-min spectrum belongs to these curves only if the densitometer reads about their toe from it. If not, it was
 * digitised from something else, and it and the midscale that goes with it are left out.
 */
function publishedDminFits(sheet: Datasheet): boolean {
  const dmin = sheet.dyeDensity?.dmin
  if (!dmin) return false
  const read = readDensity(onGrid(dmin), sheet.densitometry)
  return toes(sheet).every((toe, c) => Math.abs(read[c] - toe) < 0.35)
}

/** D-min spectrum: the published one, corrected smoothly so that the densitometer reads the toe of the published curves. */
function fitDmin(sheet: Datasheet, target: number[]): Points {
  const published = publishedDminFits(sheet) ? sheet.dyeDensity!.dmin : undefined
  const hat = (k: number, nm: number) => {
    const x = clamp((nm - 450) / 95, 0, 2)
    return Math.max(0, 1 - Math.abs(x - k))
  }
  const spectrum = (b: number[]) => points(nm => Math.max(0, (published ? lerpPoints(published, nm) : 0) + b.reduce((s, v, k) => s + v * (target.length === 1 ? 1 / 3 : hat(k, nm)), 0)))
  const b = leastSquares(
    b => {
      const read = readDensity(onGrid(spectrum(b)), sheet.densitometry)
      return target.map((t, c) => read[c] - t)
    },
    target.length === 1 ? [published ? 0 : target[0] * 3] : published ? [0, 0, 0] : [target[2], target[1], target[0]],
    30,
  )
  return spectrum(b)
}

/**
 * Lane amounts from densities: solve read(D-min + Σ q_c·d_c) = measured with q ≥ 0 by Newton's method. `weights` are the
 * densitometer channels, one per lane.
 */
export function unmix(dmin: Float64Array, dyes: Float64Array[], weights: Float64Array[], density: number[], start?: number[]): number[] {
  let q = start ? [...start] : density.map(() => 0.5)
  for (let it = 0; it < 40; it++) {
    const T = GRID.map((_, i) => 10 ** -(dmin[i] + dyes.reduce((s, d, c) => s + q[c] * d[i], 0)))
    const totals = weights.map(w => integrate(w, T))
    const r = totals.map((t, k) => -Math.log10(t) - density[k])
    if (Math.max(...r.map(Math.abs)) < 1e-7) break
    const J = weights.map((w, k) => dyes.map(d => integrate(w, T, d) / totals[k]))
    const step = solve(J, r)
    const next = q.map((v, c) => Math.max(0, v - step[c]))
    if (next.every((v, c) => Math.abs(v - q[c]) < 1e-9)) break
    q = next
  }
  return q
}

/* ------------------------------------------------------------------ model */

/** What the fit solves for in one population; size and number come from the recipe. */
interface Population {
  /** Crystals × density·µm² of the median one: its density if all developed (or dye, with coupler to spare). */
  amplitude: number
  /** µ = H · speed for the median crystal. */
  speed: number
  sigma: number
  /** Lifetime of the one-atom state, seconds. */
  lifetime: number
  ts?: number
}

interface Lane {
  slots: CrystalSlot[]
  /** Speed per unit of quantum efficiency of every slot: photons per lux·s on the median crystal. */
  unitSpeed: number[]
  /** Coupler ratio; 0 for silver. */
  ratio: number
  pops: Population[]
}

interface Model {
  reversal: boolean
  cls: FilmClass
  /** Induction period as a share of the standard time, and that time. */
  minutes: number
  /** Exposure time of the sensitometry, seconds. */
  shutterS: number
  inhibition: [Vec4, Vec4, Vec4, Vec4]
  lanes: Lane[]
}

interface Sample {
  logH: number
  /** Published densities, undefined outside the published range. */
  density?: number[]
  /** Target lane amounts. */
  q: number[]
  weight: number
}

const INHIBITOR_LIFETIME = 0.6
/** Lifetime in seconds as long as nothing is known about reciprocity: no speed loss at exposures of a second. */
const LIFETIME_UNKNOWN = 60
const EFFICIENCY_RANGE: [number, number] = [0.01, 0.5]
/** Efficiency from which a population counts as held back by the size of its crystals, and the step in diameter that helps. */
const STARVED = 0.42
const ENLARGE = 1.2
/** Sensitisation of the medium and slow population relative to the fast one (docs/research/crystals.md). */
const EFFICIENCY_SHARE = [1, 0.35, 0.12]
/** A layer with every crystal developed should not form more density than this. */
const MAX_LAYER_DENSITY = 4
const neutral = (lanes: number, H: number): Vec4 => [0, 1, 2, 3].map(c => (c < lanes ? H : 0)) as Vec4

const response = (m: Model, p: Population, H: number) =>
  populationResponse({ coverage: p.amplitude, medianUm: 1, spread: p.sigma, efficiencySpread: m.cls.efficiencySpread, scale: p.speed, threshold: m.cls.threshold, ratio: m.shutterS / p.lifetime, density: 1 }, H).mean

/**
 * `response` on the LOG_H axis, remembered: a step of the least squares changes one population at a time, and this is by far the
 * most expensive part of a trial.
 */
const RESPONSES = new Map<string, Float64Array>()
function responseAt(m: Model, p: Population, k: number): number {
  const key = `${p.amplitude} ${p.speed} ${p.sigma} ${p.lifetime} ${m.cls.threshold} ${m.cls.efficiencySpread} ${m.shutterS}`
  let table = RESPONSES.get(key)
  if (!table) {
    if (RESPONSES.size > 20000) RESPONSES.clear()
    RESPONSES.set(key, (table = new Float64Array(LOG_H.count).fill(NaN)))
  }
  if (Number.isNaN(table[k])) table[k] = response(m, p, 10 ** logHAt(k))
  return table[k]
}

const developable = (m: Model, pops: Population[], H: number): number => pops.reduce((s, p) => s + response(m, p, H), 0)
const potential = (p: Population): number => p.amplitude * Math.exp(2 * p.sigma * p.sigma)

/** Dye of one lane at a developed fraction g: `laneAmount` of film/neutral.ts for one lane, cheap enough to solve with. */
function laneDye(m: Model, ratio: number, pops: Population[], H: number, g: number): number {
  const fog = m.cls.fog
  return pops.reduce((sum, p) => {
    const max = potential(p)
    const Q = couplerCapacity(max, ratio)
    const X = response(m, p, H)
    if (m.reversal) return sum + dyeAmount((1 - fog) * (max - g * X), Q)
    return sum + dyeAmount((1 - fog) * g * X + fog * max, Q) - dyeAmount(fog * max, Q)
  }, 0)
}

/**
 * The engine's own development of an even area (`developEven`), fed with latent tables that are filled only where they are
 * read. So the fit sees exactly what compileFilm + developEven will see, a thousand times faster.
 */
function simulation(m: Model): (exposure: Vec4) => { developed: Vec4; amount: Vec4 } {
  const lanes = m.lanes.length
  const columns = LANES * POPULATIONS_PER_LANE
  const latent = new Float32Array(LOG_H.count * LANES)
  const populationLatent = new Float32Array(LOG_H.count * columns)
  const rateFactor = new Float32Array(LOG_H.count * LANES).fill(1)
  const done = new Uint8Array(LOG_H.count * LANES)
  const populations = new Float32Array(columns * POPULATION_STRIDE)
  const latentMax: Vec4 = [0, 0, 0, 0]
  const fogOffset: Vec4 = [0, 0, 0, 0]
  m.lanes.forEach(({ ratio, pops }, c) => {
    pops.forEach((p, k) => {
      const max = potential(p)
      const Q = couplerCapacity(max, ratio)
      latentMax[c] += max
      if (!m.reversal) fogOffset[c] += dyeAmount(m.cls.fog * max, Q)
      // Coverage × density = amplitude; that is all the mean needs.
      const at = (c * POPULATIONS_PER_LANE + k) * POPULATION_STRIDE
      populations[at] = p.amplitude
      populations[at + 2] = p.sigma
      populations[at + 6] = 1
      populations[at + 13] = Q
    })
  })
  // log10 of the exposure at which half of a lane is developable: faster development starts there.
  const half = m.lanes.map(({ pops }, c) => {
    let lo: number = LOG_H.min, hi: number = LOG_H.max
    for (let i = 0; i < 24 && m.cls.exposureGain > 0; i++) {
      const mid = (lo + hi) / 2
      if (developable(m, pops, 10 ** mid) < latentMax[c] / 2) lo = mid
      else hi = mid
    }
    return lo
  })
  const fog = [0, 1, 2, 3].map(c => (c < lanes ? m.cls.fog : 0))
  const film = {
    latent, latentMax, populations, populationLatent,
    populationVariance: new Float32Array(LOG_H.count * columns),
    reversal: m.reversal,
    development: {
      time: 1,
      rate: [0, 1, 2, 3].map(() => m.cls.completion),
      rateFactor,
      partial: false,
      fog,
      fogOffset,
      inhibition: m.inhibition,
      inhibitorLifetime: INHIBITOR_LIFETIME,
    },
  } as unknown as CompiledFilm
  return exposure => {
    for (let c = 0; c < lanes; c++) {
      const x = ((Math.log10(Math.max(exposure[c], 1e-30)) - LOG_H.min) / (LOG_H.max - LOG_H.min)) * (LOG_H.count - 1)
      const i = Math.min(LOG_H.count - 2, Math.max(0, Math.floor(x)))
      for (const k of [i, i + 1]) {
        if (done[k * LANES + c]) continue
        done[k * LANES + c] = 1
        m.lanes[c].pops.forEach((p, s) => {
          const value = responseAt(m, p, k)
          populationLatent[k * columns + c * POPULATIONS_PER_LANE + s] = value
          latent[k * LANES + c] += value
        })
        rateFactor[k * LANES + c] = 1 + m.cls.exposureGain * Math.max(0, logHAt(k) - half[c])
      }
    }
    return developEven(film, exposure)
  }
}

/* ------------------------------------------------------------------ curves */

const logistic = (v: number) => 1 / (1 + Math.exp(-v))
const logit = (t: number) => Math.log(t / (1 - t))
const squeeze = (value: number, lo: number, hi: number) => logit(clamp((value - lo) / (hi - lo), 0.02, 0.98))

/** Least squares parameters of a lane: ln amplitude, quantum efficiency and sigma squeezed into their ranges. */
function toParams(m: Model, lane: Lane, pops = lane.pops): number[] {
  const [lo, , hi] = m.cls.sigma
  const [eLo, eHi] = EFFICIENCY_RANGE.map(Math.log10)
  return pops.flatMap((p, k) => [Math.log(p.amplitude), squeeze(Math.log10(p.speed / lane.unitSpeed[k]), eLo, eHi), squeeze(p.sigma, lo, hi)])
}

function fromParams(m: Model, lane: Lane, v: number[]): Population[] {
  const [lo, , hi] = m.cls.sigma
  const [eLo, eHi] = EFFICIENCY_RANGE.map(Math.log10)
  return lane.pops.map((p, k) => ({
    amplitude: Math.exp(clamp(v[3 * k], -12, 4)),
    speed: lane.unitSpeed[k] * 10 ** (eLo + (eHi - eLo) * logistic(v[3 * k + 1])),
    sigma: lo + (hi - lo) * logistic(v[3 * k + 2]),
    lifetime: p.lifetime,
  }))
}

/**
 * Weak knowledge that settles what the curves leave open: sigma and efficiency near their class values, a faster population
 * before a slower one, and no more dye than a layer can hold.
 */
function priors(m: Model, lane: Lane, v: number[]): number[] {
  const pops = fromParams(m, lane, v)
  const [lo, mid, hi] = m.cls.sigma
  const speeds = pops.map(p => Math.log10(p.speed))
  return [
    ...pops.map((_, k) => 0.012 * (v[3 * k + 2] - squeeze(mid, lo, hi))),
    ...pops.map((p, k) => 0.004 * (Math.log10(p.speed / lane.unitSpeed[k]) - Math.log10(m.cls.efficiency * EFFICIENCY_SHARE[k]))),
    0.3 * Math.max(0, speeds[1] - speeds[0] + 0.15),
    0.3 * Math.max(0, speeds[2] - speeds[1] + 0.15),
    0.1 * Math.max(0, pops.reduce((s, p) => s + dyeAmount(potential(p), couplerCapacity(potential(p), lane.ratio)), 0) - MAX_LAYER_DENSITY),
  ]
}

/** Dye per unit of potential when a population is developed about half way: how much more silver coupler limitation costs. */
const dyeShare = (ratio: number): number => (ratio > 0 ? -Math.expm1(-ratio / 2) / (ratio / 2) : 1)

/** Two starting points: the class sensitisation, and sensitivities spread over the measured exposures. */
function startingPoints(m: Model, lane: Lane, samples: Sample[], c: number): Population[][] {
  const sigma = m.cls.sigma[1]
  const top = Math.max(...samples.map(s => s.q[c]))
  const amplitude = top / 3 / dyeShare(lane.ratio) / Math.exp(2 * sigma * sigma)
  const population = (speed: number): Population => ({ amplitude, speed, sigma, lifetime: LIFETIME_UNKNOWN })
  const [min, max] = [samples[0].logH, samples[samples.length - 1].logH]
  return [
    lane.unitSpeed.map((u, k) => population(u * m.cls.efficiency * EFFICIENCY_SHARE[k])),
    lane.unitSpeed.map((u, k) => population(clamp(m.cls.threshold / 10 ** (min + (max - min) * [0.25, 0.5, 0.75][k]), u * 0.02, u * 0.4))),
  ]
}

/** Refine the three populations of one lane against its dye amounts, at the developed fractions of the current kinetics. */
function refine(m: Model, lane: Lane, start: Population[], samples: Sample[], c: number, g: number[]): { pops: Population[]; error: number } {
  const trial = { ...lane, pops: start }
  const residual = (v: number[]) => {
    const pops = fromParams(m, trial, v)
    return [...samples.map((s, i) => s.weight * (laneDye(m, lane.ratio, pops, 10 ** s.logH, g[i]) - s.q[c])), ...priors(m, trial, v)]
  }
  const v = leastSquares(residual, toParams(m, trial), 30)
  return { pops: fromParams(m, trial, v), error: residual(v).reduce((s, x) => s + x * x, 0) }
}

/** The developed fraction of every sample and lane with the current crystals and inhibitor. */
function developedAt(m: Model, samples: Sample[]): number[][] {
  const simulate = simulation(m)
  return samples.map(s => simulate(neutral(m.lanes.length, 10 ** s.logH)).developed)
}

/**
 * Kinetics and crystals belong together: how much develops depends on the inhibitor, which depends on the crystals. So:
 * refit the crystals at the developed fractions of the current model, develop again, repeat.
 */
function fitCrystals(m: Model, samples: Sample[], rounds: number): void {
  const fresh = m.lanes.some(lane => !lane.pops.length)
  let g = fresh ? samples.map(() => neutral(m.lanes.length, -Math.expm1(-0.8 * m.cls.completion)) as number[]) : developedAt(m, samples)
  for (let round = 0; round < rounds; round++) {
    m.lanes.forEach((lane, c) => {
      const starts = lane.pops.length ? [lane.pops] : startingPoints(m, lane, samples, c)
      lane.pops = starts.map(start => refine(m, lane, start, samples, c, g.map(v => v[c]))).sort((a, b) => a.error - b.error)[0].pops
    })
    if (round === rounds - 1) return
    const next = developedAt(m, samples)
    g = round === 0 ? next : next.map((row, i) => row.map((v, c) => (v + g[i][c]) / 2))
  }
}

/** Last step: all lanes together, against the densities themselves, including a small correction of D-min. */
function polish(m: Model, samples: Sample[], sheet: Datasheet, dmin: Points, dyes: Float64Array[]): Points {
  const lanes = dyes.length
  const exposures = samples.map(s => neutral(lanes, 10 ** s.logH))
  const clear = onGrid(dmin)
  const offsetBasis = (k: number, nm: number) => (lanes === 1 ? 1 : Math.max(0, 1 - Math.abs(clamp((nm - 450) / 95, 0, 2) - k)))
  const basis = Array.from({ length: lanes }, (_, k) => Float64Array.from(GRID, nm => offsetBasis(k, nm)))
  const unpack = (v: number[]) => ({
    model: { ...m, lanes: m.lanes.map((lane, c) => ({ ...lane, pops: fromParams(m, lane, v.slice(c * 9, c * 9 + 9)) })) },
    offsets: v.slice(lanes * 9),
  })
  const stiffness = m.reversal ? 1.5 : 4
  // What readDensity does, with the densitometer's weights looked up once: this runs a hundred thousand times.
  const weights = densitometer(sheet.densitometry).slice(0, lanes)
  const p = leastSquares(
    v => {
      const { model, offsets } = unpack(v)
      const simulate = simulation(model)
      const base = clear.map((d, i) => Math.max(0, d + offsets.reduce((s, o, k) => s + o * basis[k][i], 0)))
      const r: number[] = []
      samples.forEach((s, i) => {
        const { amount } = simulate(exposures[i])
        if (s.density) {
          const T = spectralDensity({ dminGrid: base, dyesGrid: dyes }, amount).map(d => 10 ** -d)
          s.density.forEach((d, k) => r.push(-Math.log10(integrate(weights[k], T)) - d))
        } else for (let c = 0; c < lanes; c++) r.push(s.weight * (amount[c] - s.q[c]))
      })
      model.lanes.forEach((lane, c) => r.push(...priors(m, lane, v.slice(c * 9, c * 9 + 9))))
      for (const o of offsets) r.push(stiffness * o)
      return r
    },
    [...m.lanes.flatMap(lane => toParams(m, lane)), ...new Array<number>(lanes).fill(0)],
    40,
  )
  const { model, offsets } = unpack(p)
  m.lanes = model.lanes
  return points(nm => Math.max(0, lerpPoints(dmin, nm) + offsets.reduce((s, o, k) => s + o * offsetBasis(k, nm), 0)))
}

/* ------------------------------------------------------------------ interimage */

/** Inhibition between records per unit of developed density: own, adjacent, and red–blue (docs/research/dir-couplers.md). */
const KAPPA = [
  [0.15, 0.23, 0.12],
  [0.26, 0.15, 0.26],
  [0.12, 0.23, 0.15],
]

const inhibitionMatrix = (lanes: number, strength: number): [Vec4, Vec4, Vec4, Vec4] =>
  [0, 1, 2, 3].map(i => [0, 1, 2, 3].map(j => (i < lanes && j < lanes ? round(strength * (lanes === 1 ? 1 : KAPPA[i][j]), 4) : 0))) as [Vec4, Vec4, Vec4, Vec4]

/** Mean over the lanes of gamma(separation exposure) / gamma(neutral exposure) around mid grey. */
function gammaRatio(m: Model, midLogH: number): number {
  const simulate = simulation(m)
  const ends = [10 ** (midLogH - 0.5), 10 ** (midLogH + 1)]
  const lanes = m.lanes.length
  const together = ends.map(H => simulate(neutral(lanes, H)).amount)
  let sum = 0
  for (let c = 0; c < lanes; c++) {
    const alone = ends.map(H => simulate([0, 1, 2, 3].map(j => (j === c ? H : 0)) as Vec4).amount)
    sum += (alone[1][c] - alone[0][c]) / (together[1][c] - together[0][c])
  }
  return sum / lanes
}

/**
 * Interimage effect of a slide as the patents state it: how much less exposure the red and green record need for a dye amount
 * of 0.5 when they are exposed alone than in a neutral, in log H.
 */
function interimageShift(m: Model, midLogH: number): number {
  const simulate = simulation(m)
  const lanes = m.lanes.length
  const reach = (c: number, alone: boolean) => {
    let lo = midLogH - 3, hi = midLogH + 3
    for (let i = 0; i < 16; i++) {
      const x = (lo + hi) / 2
      const H = 10 ** x
      const exposure = alone ? ([0, 1, 2, 3].map(j => (j === c ? H : 0)) as Vec4) : neutral(lanes, H)
      if (simulate(exposure).amount[c] > 0.5) lo = x
      else hi = x
    }
    return lo
  }
  return (reach(0, false) - reach(0, true) + reach(1, false) - reach(1, true)) / 2
}

/** Scale the inhibitor until the interimage effect has the size of the film's class, refitting the crystals as it changes. */
function fitInterimage(m: Model, samples: Sample[], midLogH: number): void {
  const lanes = m.lanes.length
  if (lanes === 1) return
  const target = m.reversal ? m.cls.interimage : m.cls.interimage - 1
  for (let it = 0; it < 3; it++) {
    const found = m.reversal ? interimageShift(m, midLogH) : gammaRatio(m, midLogH) - 1
    if (Math.abs(found / target - 1) < 0.08) return
    const factor = clamp(target / Math.max(0.03 * (m.reversal ? 0.5 : 1), found), 0.4, 2.5)
    m.inhibition = m.inhibition.map(row => row.map(v => round(Math.min(12, v * factor), 4))) as [Vec4, Vec4, Vec4, Vec4]
    fitCrystals(m, samples, 3)
  }
}

/* ------------------------------------------------------------------ targets */

/** Sample the unmixed curves over the published range and continue them a little beyond, with less weight. */
function sampleTargets(sheet: Datasheet, shift: number, dmin: Points, dyes: Float64Array[]): Sample[] {
  const [min, max] = publishedRange(sheet)
  const curves = channelsOf(sheet).map(c => monotoneCubic(sheet.curves[c]!))
  const weights = densitometer(sheet.densitometry).slice(0, dyes.length)
  const clear = onGrid(dmin)
  const count = Math.min(48, Math.ceil((max - min) / 0.1) + 1)
  const samples: Sample[] = []
  let q: number[] | undefined
  for (let i = 0; i < count; i++) {
    const x = min + ((max - min) * i) / (count - 1)
    const density = curves.map(f => f(x))
    q = unmix(clear, dyes, weights, density, q)
    samples.push({ logH: x + shift, density, q, weight: 1 })
  }
  // Beyond the data the curve carries on with its end slope and levels off. Without this the crystals could do anything there.
  const extend = (end: Sample, inner: Sample, direction: 1 | -1) => {
    const slope = end.q.map((v, c) => (v - inner.q[c]) / (end.logH - inner.logH))
    for (let k = 1; k <= 5; k++) {
      const d = 0.3 * k
      const q = end.q.map((v, c) => Math.max(0, v + direction * slope[c] * 0.7 * (1 - Math.exp(-d / 0.7))))
      samples.push({ logH: end.logH + direction * d, q, weight: direction > 0 ? Number(process.env.EXT ?? 0.25) : 0.25 })
    }
  }
  const step = Math.min(count - 1, Math.max(2, Math.round(count / 10)))
  extend(samples[0], samples[step], -1)
  extend(samples[count - 1], samples[count - 1 - step], 1)
  return samples.sort((a, b) => a.logH - b.logH)
}

/* ------------------------------------------------------------------ grain */

/** Area of the microdensitometer aperture and its radius, µm. */
const APERTURE_RADIUS = 24
const APERTURE_AREA = Math.PI * APERTURE_RADIUS ** 2

/**
 * σ_D of every densitometer channel on an evenly, neutrally exposed patch through the 48 µm aperture, and the density there.
 * The same moments as `rmsGranularity` of film/curves.ts, which only reads visual density (small clouds lose 2σ/√πR at the edge).
 */
export function channelGrain(film: CompiledFilm, exposure: number, densitometry: Datasheet['densitometry']): { density: number[]; sigma: number[] } {
  const H: Vec4 = [exposure, exposure, exposure, exposure]
  const { developed, amount } = developEven(film, H)
  const { variance } = laneMoments(film, H, developed)
  const transmittance = spectralDensity(film, amount).map(d => 10 ** -d)
  const channels = densitometer(densitometry).slice(0, densitometry === 'visual' ? 1 : 3)
  const sigma = channels.map(weights => {
    const total = integrate(weights, transmittance)
    let sum = 0
    for (let lane = 0; lane < LANES; lane++) {
      const slope = integrate(weights, transmittance, film.dyesGrid[lane]) / total
      sum += slope * slope * variance[lane] * (1 - (2 * film.cloudUm[lane]) / (Math.sqrt(Math.PI) * APERTURE_RADIUS))
    }
    return Math.sqrt(sum / APERTURE_AREA)
  })
  return { density: readDensity(spectralDensity(film, amount), densitometry), sigma }
}

interface GrainPoint {
  logH: number
  sigma: number
  weight: number
}

/** Published granularity curves per densitometer channel, on the exposure axis of the fit. The D-min floor counts little. */
function grainCurves(sheet: Datasheet, shift: number): GrainPoint[][] | undefined {
  const published = sheet.granularity?.rmsVsLogH
  const names = channelsOf(sheet)
  if (!published || sheet.kind === 'bw-negative' || !names.every(c => published[c])) return undefined
  const [min, max] = publishedRange(sheet)
  return names.map(name => {
    const curve = monotoneCubic(sheet.curves[name]!)
    const toe = Math.min(...sheet.curves[name]!.map(p => p[1]))
    return published[name]!
      .filter(([x]) => x > min - 0.3 && x < max + 0.3)
      .map(([x, sigma]) => ({ logH: x + shift, sigma, weight: curve(clamp(x, min, max)) - toe > 0.1 ? 1 : 0.25 }))
  })
}

/** ln(simulated / published) of one channel, and the factor on the crystal number that removes its weighted mean. */
function grainMisfit(film: CompiledFilm, sheet: Datasheet, channel: number, points: GrainPoint[]): { error: number; crystals: number } {
  const ratios = points.map(p => Math.log(channelGrain(film, 10 ** p.logH, sheet.densitometry).sigma[channel] / p.sigma))
  const total = points.reduce((s, p) => s + p.weight, 0)
  const mean = ratios.reduce((s, v, i) => s + points[i].weight * v, 0) / total
  // σ_D goes with 1/√N.
  const crystals = clamp(Math.exp(2 * mean), ...CRYSTAL_RANGE)
  const error = ratios.reduce((s, v, i) => s + points[i].weight * (v - Math.log(crystals) / 2) ** 2, 0) / total
  return { error, crystals }
}

/** How far the number of crystals may leave the research value of the class to meet a granularity. */
const CRYSTAL_RANGE: [number, number] = [0.4, 6]
/**
 * A measured RMS value or curve outranks the class value: the number of crystals follows it this far. Fast films with very fine grain need it
 * (Fuji Eterna 500 Vivid about 12 times the research value, T-Max 400 8 times). More crystals carry the same curve.
 */
const MEASURED_RANGE: [number, number] = [0.1, 16]
const MAX_COUPLER_RATIO = 6
const RATIOS = [0, 0.8, 1.5, 2.2, 3, 3.8, 4.6, 5.5]

const scaleCrystals = (lane: Lane, factor: number): void => {
  lane.slots = lane.slots.map(s => ({ ...s, coveragePerUm2: s.coveragePerUm2 * factor }))
}

const copy = (m: Model): Model => ({ ...m, lanes: m.lanes.map(l => ({ ...l })) })

/**
 * Change the coupler ratio of a lane: the same dye then needs more developed silver, and each unit of that silver must
 * release correspondingly less inhibitor.
 */
function setRatio(m: Model, c: number, ratio: number): void {
  const lane = m.lanes[c]
  const factor = dyeShare(lane.ratio) / dyeShare(ratio)
  lane.ratio = ratio
  lane.pops = lane.pops.map(p => ({ ...p, amplitude: p.amplitude * factor }))
  m.inhibition = m.inhibition.map(row => row.map((v, j) => (j === c ? round(v / factor, 4) : v))) as [Vec4, Vec4, Vec4, Vec4]
}

/** Refit one lane with everything else as it is; returns the RMS error of its dye amounts. */
function refitLane(m: Model, samples: Sample[], c: number): number {
  const g = developedAt(m, samples).map(row => row[c])
  const { pops, error } = refine(m, m.lanes[c], m.lanes[c].pops, samples, c, g)
  m.lanes[c].pops = pops
  return Math.sqrt(error / samples.length)
}

interface GrainTarget {
  /** Published or estimated RMS granularity ×1000 (visual, D = 1). */
  rms: number
  curves?: GrainPoint[][]
  /** Whether the curves also give the level; reversal sheets plot theirs from other equipment than the RMS value. */
  curveLevel: boolean
}

/** Coupler ratio of every lane so that the grain has the published shape or size. */
function chooseRatios(m: Model, samples: Sample[], sheet: Datasheet, target: GrainTarget, build: (m: Model) => CompiledFilm): void {
  if (target.curves) {
    target.curves.forEach((points, c) => {
      const trials = RATIOS.map(ratio => {
        const trial = copy(m)
        setRatio(trial, c, ratio)
        const curveError = refitLane(trial, samples, c)
        const grain = grainMisfit(build(trial), sheet, c, points)
        // A coupler ratio that spoils the characteristic curve is no use.
        return { trial, grain, cost: grain.error + 0.05 * (Math.max(0, curveError - 0.008) / 0.01) ** 2 + 0.01 * Math.log(grain.crystals) ** 2 }
      })
      const best = trials.sort((a, b) => a.cost - b.cost)[0]
      scaleCrystals(best.trial.lanes[c], best.grain.crystals)
      m.lanes = best.trial.lanes
      m.inhibition = best.trial.inhibition
    })
    return
  }
  // One number for the whole film: the lanes keep the relation of their class, the strength is solved.
  const trial = (base: number) => {
    const t = copy(m)
    t.lanes.forEach((_, c) => setRatio(t, c, Math.min(MAX_COUPLER_RATIO, base * m.cls.couplerShape[c])))
    const error = Math.max(...t.lanes.map((_, c) => refitLane(t, samples, c)))
    return { t, base, error, grain: granularityOf(build(t)) }
  }
  let previous = trial(0.6)
  let chosen = previous
  for (const base of [1.4, 2.2, 3, 3.8, 4.6, 5.5]) {
    if (previous.grain <= target.rms) break
    const next = trial(base)
    // Finer grain at the price of the characteristic curve is no use; the number of crystals has to do the rest.
    if (next.error > previous.error + 0.02) break
    chosen = next
    if (next.grain <= target.rms) {
      const t = Math.log(previous.grain / target.rms) / Math.log(previous.grain / next.grain)
      chosen = trial(previous.base + t * (next.base - previous.base))
    }
    previous = next
  }
  m.lanes = chosen.t.lanes
  m.inhibition = chosen.t.inhibition
}

/** The last step costs the curves nothing: more or fewer crystals carry the same density with smaller or larger grain. */
function matchCrystals(m: Model, sheet: Datasheet, target: GrainTarget, build: (m: Model) => CompiledFilm, range: [number, number], recipe: CrystalSlot[][]): void {
  const limited = (lane: Lane, c: number, factor: number) => {
    const now = lane.slots[0].coveragePerUm2 / recipe[c][0].coveragePerUm2
    scaleCrystals(lane, clamp(now * factor, ...range) / now)
  }
  if (target.curves) {
    const film = build(m)
    target.curves.forEach((points, c) => limited(m.lanes[c], c, grainMisfit(film, sheet, c, points).crystals))
  }
  if (target.curves && target.curveLevel) return
  const factor = (granularityOf(build(m)) / target.rms) ** 2
  m.lanes.forEach((lane, c) => limited(lane, c, factor))
}

/**
 * Silver: what a developed crystal covers goes with its area (w ∝ δ², as within a population). The curve fixes crystals × w of
 * every population, so their numbers are known but for one common factor, and the published granularity fixes that one.
 * Without this law the fit can give small crystals more silver than large ones.
 */
function sizeSilver(m: Model, rms: number, build: (m: Model) => CompiledFilm): void {
  const lane = m.lanes[0]
  const area = lane.slots.map(s => (s.diameterUm / lane.slots[0].diameterUm) ** 2)
  /** `fast` is w of the fast population, density·µm². */
  const set = (fast: number): void => {
    lane.slots = lane.slots.map((s, k) => ({ ...s, coveragePerUm2: lane.pops[k].amplitude / (fast * area[k]) }))
  }
  const first = lane.pops[0].amplitude / lane.slots[0].coveragePerUm2
  set(first)
  // The mean stays as it is, and σ_D goes with √w.
  set(first * (rms / granularityOf(build(m))) ** 2)
}

/* ------------------------------------------------------------------ development times */

/** Development time factor per stop of push, as film/compile.ts counts it. */
const timePerStop = (process: string): number => ({ 'C-41': 1.18, 'ECN-2': 1.25, 'E-6': 1.35, 'K-14': 1.35 })[process] ?? 1.4

interface FamilyMember {
  pushStops: number
  /** Published points of every channel, on the exposure axis of the fit. */
  curves: Points[]
}

/** The curves of the same developer at other times (push processing of colour film). */
export function familyOf(sheet: Datasheet): FamilyMember[] {
  const { minutes, developerName } = processNumbers(sheet)
  const shift = axisShift(sheet)
  const sameBath = (label: string) =>
    sheet.process !== 'BW' || (!!developerName && label.toLowerCase().includes(developerName.toLowerCase()) && !/ RS|rotary|120|AD 74|24 °C/.test(label))
  return (sheet.curveFamily ?? [])
    .filter(f => f.minutes && Math.abs(f.minutes / minutes - 1) > 0.02 && sameBath(f.label))
    .map(f => ({
      pushStops: Math.log(f.minutes! / minutes) / Math.log(timePerStop(sheet.process)),
      curves: channelsOf(sheet).map(c => f.curves[c]!.map(([x, d]) => [x + shift, d] as [number, number])),
    }))
}

/** RMS density difference between the simulated and the published curves of other development times. */
export function familyError(stock: FilmStock, sheet: Datasheet): number {
  let sum = 0, count = 0
  for (const member of familyOf(sheet)) {
    const film = compileFilm(stock, { development: { pushStops: member.pushStops, celsiusOffset: 0, agitation: 'normal' }, shutterS: sensitometryShutter(sheet) })
    member.curves.forEach((points, channel) => {
      for (const [x, density] of points) {
        const H = 10 ** x
        sum += (readDensity(spectralDensity(film, developEven(film, [H, H, H, H]).amount), sheet.densitometry)[channel] - density) ** 2
        count++
      }
    })
  }
  return Math.sqrt(sum / count)
}

const KINETICS = {
  completion: [0.2, 0.3, 0.42, 0.56, 0.75, 1, 1.4],
  /** Share of the standard time. */
  induction: [0.02, 0.1, 0.2, 0.3, 0.4, 0.5],
  thresholdGain: [0, 0.5, 1, 1.5, 2, 3],
} as const

/**
 * Rate, induction period and threshold gain for a film whose sheet shows other development times: greedy search, one
 * constant at a time, on a film fitted afresh for every trial.
 */
function fitKinetics(cls: FilmClass, minutes: number, score: (cls: FilmClass) => number): FilmClass {
  const grids = { ...KINETICS, induction: KINETICS.induction.map(v => v * minutes) }
  const keys = ['completion', 'induction', 'thresholdGain'] as const
  const nearest = (key: (typeof keys)[number], v: number) => grids[key].reduce((b, x, i) => (Math.abs(x - v) < Math.abs(grids[key][b] - v) ? i : b), 0)
  const at = keys.map(key => nearest(key, cls[key]))
  const build = (index: number[]) => ({ ...cls, ...Object.fromEntries(keys.map((key, k) => [key, grids[key][index[k]]])) })
  let best = score(build(at))
  for (let moved = true; moved; ) {
    moved = false
    keys.forEach((key, k) => {
      for (const step of [1, -1]) {
        for (let i = at[k] + step; i >= 0 && i < grids[key].length; i += step) {
          const trial = at.map((v, j) => (j === k ? i : v))
          const value = score(build(trial))
          if (value > best - 0.0005) break
          best = value
          at[k] = i
          moved = true
        }
      }
    })
  }
  return build(at)
}

/* ------------------------------------------------------------------ reciprocity */

const { z: Z, w: W } = normalNodes(11, 3)

/** Developable density of a lane after an exposure of t seconds; population k (0 = fastest) has lifetime τ·r^(1−k). */
function developableAt(pops: Population[], threshold: number, H: number, seconds: number, tau: number, r: number): number {
  return pops.reduce((sum, p, k) => {
    let mean = 0
    for (let i = 0; i < Z.length; i++) {
      const area = Math.exp(2 * p.sigma * Z[i])
      mean += W[i] * area * developableSlow(H * p.speed * area, threshold, seconds / (tau * r ** (1 - k)))
    }
    return sum + p.amplitude * mean
  }, 0)
}

/** Lifetime of the one-atom state per population so that the speed loss at long exposures matches the published corrections. */
function fitReciprocity(sheet: Datasheet, m: Model, midExposure: number): number[] {
  const table = (sheet.reciprocity ?? []).filter((e): e is { seconds: number; stops: number } => e.stops !== null && e.seconds >= 0.5 && e.seconds <= 240)
  if (!table.some(e => e.stops > 0)) {
    // No loss published: keep it below a tenth of a stop up to the longest time that says so.
    const longest = Math.max(1, ...table.map(e => e.seconds))
    return [0, 1, 2].map(() => Math.max(LIFETIME_UNKNOWN, 30 * longest))
  }
  const entries = table.length > 5 ? table.filter((_, i) => i % Math.ceil(table.length / 5) === 0 || i === table.length - 1) : table
  const lane = Math.min(1, m.lanes.length - 1)
  const { pops } = m.lanes[lane]
  // Corrections are meant to keep the tones that matter: just above the toe on negative film, mid grey on a slide.
  let speedExposure = midExposure
  if (!m.reversal) {
    const simulate = simulation(m)
    let lo = -7, hi = 4
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2
      if (simulate(neutral(m.lanes.length, 10 ** mid)).amount[lane] < 0.15) lo = mid
      else hi = mid
    }
    speedExposure = 10 ** lo
  }
  const speedPoint = developable(m, pops, speedExposure)
  const solveLogH = (target: number, seconds: number, tau: number, r: number) => {
    let lo = -7, hi = 4
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2
      if (developableAt(pops, m.cls.threshold, 10 ** mid, seconds, tau, r) < target) lo = mid
      else hi = mid
    }
    return (lo + hi) / 2
  }
  const reference = solveLogH(speedPoint, m.shutterS, LIFETIME_UNKNOWN, 1)
  const error = (logTau: number, r: number) =>
    entries.reduce((s, e) => s + ((solveLogH(speedPoint, e.seconds, 10 ** logTau, r) - reference) / Math.log10(2) - e.stops) ** 2, 0)
  let best = { error: Infinity, logTau: 1, r: 1 }
  for (const r of [0.25, 1, 4]) {
    let lo = -1.5, hi = 3.5
    for (let i = 0; i < 9; i++) {
      const a = lo + 0.382 * (hi - lo)
      const b = lo + 0.618 * (hi - lo)
      if (error(a, r) < error(b, r)) hi = b
      else lo = a
    }
    const logTau = (lo + hi) / 2
    const e = error(logTau, r)
    if (e < best.error) best = { error: e, logTau, r }
  }
  return [0, 1, 2].map(k => round(10 ** best.logTau * best.r ** (1 - k), 3))
}

/* ------------------------------------------------------------------ sharpness */

/** Pixels of one period of the test pattern. */
const PERIOD = 16

/**
 * What development does to a fine sinusoidal exposure pattern around mid grey: the modulation of every lane's dye at a
 * spatial frequency, relative to that of a very coarse pattern. Above 1: the inhibitor leaves dense places and sharpens
 * their edges. The same steps as stages/develop.ts, along one line.
 */
function adjacency(film: CompiledFilm, cyclesPerMm: number): number[] {
  const d = film.development
  const modulation = (cyclesPerUm: number) => {
    const wave = Array.from({ length: PERIOD }, (_, i) => Math.cos((2 * Math.PI * i) / PERIOD))
    const exposures = wave.map(w => film.midExposure * (1 + 0.1 * w))
    const X = exposures.map(H => [0, 1, 2, 3].map(c => atExposure(film.latent, H, c)))
    const k = exposures.map(H => [0, 1, 2, 3].map(c => d.rate[c] * atExposure(d.rateFactor, H, c)))
    const g = exposures.map(() => [0, 0, 0, 0])
    const inhibitor = exposures.map(() => [0, 0, 0, 0])
    const lengths = developStepLengths(d.time)
    lengths.forEach((dt, s) => {
      for (let i = 0; i < PERIOD; i++) developStep(d, X[i], k[i].map(v => v * dt), dt, g[i], inhibitor[i])
      if (s === lengths.length - 1) return
      // Periodic Gaussian diffusion: every harmonic of the line is damped on its own.
      const sigma = d.inhibitorUm * Math.sqrt((dt + lengths[s + 1]) / 2)
      const damping = Array.from({ length: PERIOD / 2 + 1 }, (_, h) => Math.exp(-2 * (Math.PI * sigma * h * cyclesPerUm) ** 2))
      const kernel = wave.map((_, j) =>
        damping.reduce((sum, a, h) => sum + (h === 0 || h === PERIOD / 2 ? 1 : 2) * a * Math.cos((2 * Math.PI * h * j) / PERIOD), 0) / PERIOD)
      const spread = inhibitor.map((_, i) => [0, 1, 2, 3].map(c => kernel.reduce((sum, w, j) => sum + w * inhibitor[(i + j) % PERIOD][c], 0)))
      spread.forEach((v, i) => inhibitor[i].splice(0, 4, ...v))
    })
    const amounts = exposures.map((H, i) => laneAmount(film, [H, H, H, H], g[i]))
    return [0, 1, 2, 3].map(c => amounts.reduce((sum, q, i) => sum + q[c] * wave[i], 0))
  }
  const coarse = modulation(0)
  return modulation(cyclesPerMm / 1000).map((v, c) => (coarse[c] !== 0 ? v / coarse[c] : 1))
}

/** Scatter of the layers when no MTF is published: the lower the layer, the softer (cyan below magenta below yellow). */
const SCATTER: Scatter[] = [
  { coreUm: 5, wideUm: 18, wideWeight: 0.12 },
  { coreUm: 3.5, wideUm: 14, wideWeight: 0.12 },
  { coreUm: 2.5, wideUm: 10, wideWeight: 0.12 },
]
/** A single published curve stands for the green layer; the red one below it is softer, the blue one above it sharper. */
const DEPTH = [1.25, 1, 0.8]
/** Inhibitor diffusion lengths the fit chooses from, µm over the whole standard time, and what it takes without a curve. */
const DIFFUSION = [15, 21, 28, 36, 44, 54, 65, 80]
const DEFAULT_DIFFUSION = { 'color-negative': 44, 'color-reversal': 28, 'bw-negative': 36, 'bw-reversal': 36 }

const roundScatter = (s: Scatter, depth = 1): Scatter => ({ coreUm: round(s.coreUm * depth, 3), wideUm: round(s.wideUm * depth, 3), wideWeight: round(s.wideWeight, 3) })

/** Published MTF of a lane as [cycles/mm, percent] and how much the layer's depth scales it if it is not the lane's own. */
function mtfCurve(sheet: Datasheet, lane: number): { curve?: Points; depth: number } {
  const own = sheet.mtf?.[COLOURS[lane]]
  if (!sheet.kind.startsWith('bw') && own?.length) return { curve: own, depth: 1 }
  const shared = sheet.mtf?.visual ?? sheet.mtf?.green
  return { curve: shared?.length ? shared : undefined, depth: sheet.kind.startsWith('bw') ? 1 : DEPTH[lane] }
}

/** Modulation transfer of a film as a whole: scatter of the light and adjacency effect of development. */
export function simulatedMtf(stock: FilmStock, cyclesPerMm: number, lane = 1): number {
  const film = compileAsMeasured(stock, 1 / 100)
  const emulsion = stock.emulsions.find(e => e.lane === lane) ?? stock.emulsions[0]
  return mtfOf(emulsion.scatter, cyclesPerMm) * adjacency(film, cyclesPerMm)[emulsion.lane]
}

/**
 * Inhibitor diffusion length and light scatter so that both together give the published MTF, its peak above 100 % included.
 * For every length the scatter is fitted to what is left of the published curve after the adjacency effect.
 */
function fitSharpness(sheet: Datasheet, film: CompiledFilm): { diffusionUm: number; scatter: Scatter[] } {
  const lanes = film.stock.emulsions.length === 1 ? [0] : [0, 1, 2]
  const fallback = DEFAULT_DIFFUSION[sheet.kind]
  const curves = lanes.map(c => mtfCurve(sheet, c))
  const plain = lanes.map(c => SCATTER[sheet.kind.startsWith('bw') ? 1 : c])
  if (!curves.every(({ curve }) => curve && curve.length >= 3)) return { diffusionUm: fallback, scatter: plain.map(s => roundScatter(s)) }

  const candidates = DIFFUSION.map(diffusionUm => {
    const trial = { ...film, development: { ...film.development, inhibitorUm: diffusionUm } }
    const known = new Map<number, number[]>()
    const at = (f: number) => known.get(f) ?? (known.set(f, adjacency(trial, f)), known.get(f)!)
    let error = 0.002 * Math.log(diffusionUm / fallback) ** 2
    const scatter = lanes.map((c, i) => {
      const { curve, depth } = curves[i]
      const target = curve!.map(([f, percent]) => [f, Math.min(100, percent / at(f)[c])] as [number, number])
      const fitted = scatterFromMtf(target)
      const simulated = curve!.map(([f]) => mtfOf(fitted, f) * at(f)[c])
      const published = curve!.map(([, percent]) => percent / 100)
      const peak = Math.max(...published)
      error += simulated.reduce((s, v, k) => s + (v - published[k]) ** 2, 0) / curve!.length / lanes.length
      if (peak > 1.02) error += (Math.max(...simulated) - peak) ** 2 / lanes.length
      return roundScatter(fitted, depth)
    })
    return { diffusionUm, scatter, error }
  })
  return candidates.sort((a, b) => a.error - b.error)[0]
}

/* ------------------------------------------------------------------ construction */

const LABELS = ['fast', 'medium', 'slow']

/** Thickness of a tabular silver halide grain, µm (docs/research/crystals.md: 0.08 to 0.15), thicker in faster film. */
const tabletUm = (iso: number): number => clamp(0.11 + 0.025 * (Math.log(iso / 100) / Math.log(4)), 0.09, 0.15)

/** A layer keeps its usual thickness, or grows until the crystals fill no more than 30 % of it. */
function makeRoom(stock: FilmStock): void {
  describeFilm(stock).emulsions.forEach(({ volumeFraction }, i) => {
    const e = stock.emulsions[i]
    e.thicknessUm = round(e.thicknessUm * Math.max(1, volumeFraction / 0.3), 3)
  })
}

function halationOf(sheet: Datasheet, stock: Pick<FilmStock, 'base' | 'emulsions'>): Halation {
  // An instant print is exposed in front of an opaque sheet: on its paper base nothing comes back.
  const stated = INSTANT.test(sheet.id) && sheet.kind.endsWith('reversal') ? 'none' : sheet.physical?.antihalation
  const layer = (['undercoat', 'remjet', 'dyed-base', 'none'] as const).find(l => l === stated) ?? (sheet.kind.startsWith('bw') ? 'dyed-base' : 'undercoat')
  const halation = defaultHalation(stock, layer)
  return { ...halation, gain: halation.gain.map(v => round(v, 3)) as Vec4 }
}

/** Developer named in a curve's caption → id in data/developers (or its own slug). ID-11 is the same formula as D-76. */
const DEVELOPERS: Record<string, string> = {
  'D-76': 'd-76', 'ID-11': 'd-76', XTOL: 'xtol', Microphen: 'microphen', 'ILFOTEC HC': 'hc-110-b', 'HC-110': 'hc-110-b', Rodinal: 'rodinal-1-25',
  'DD-X': 'dd-x', 'D-96': 'd-96', Microfine: 'microfine', Adotech: 'adotech', 'T-Max': 't-max', 'G 74': 'rollei-supergrain',
}

/** Time, temperature and developer of the published curves. */
function processNumbers(sheet: Datasheet): { minutes: number; celsius: number; developer?: string; developerName?: string } {
  const colour: Record<string, [number, number]> = { 'C-41': [3.25, 37.8], 'ECN-2': [3, 41.1], 'E-6': [6, 38], 'K-14': [6, 38], instant: [1.5, 25] }
  // Polaroid sheets state the time the print is left in the camera; it differs from film to film.
  const inside = sheet.id.startsWith('polaroid-') ? sheet.developers?.[0] : undefined
  if (inside?.minutes && inside.celsius) return { minutes: inside.minutes, celsius: inside.celsius }
  if (sheet.process !== 'BW') {
    const [minutes, celsius] = colour[sheet.process] ?? colour['C-41']
    return { minutes, celsius }
  }
  const note = sheet.curvesNote ?? ''
  // The developer the curves were made with is the one the caption names first; later ones are only mentioned.
  const at = (name: string) => note.toLowerCase().indexOf(name.toLowerCase())
  const developerName = Object.keys(DEVELOPERS).filter(n => at(n) >= 0).sort((a, b) => at(a) - at(b))[0]
  const developer = developerName ? DEVELOPERS[developerName] : (sheet.developers?.[0]?.name ?? 'D-76').toLowerCase().replace(/[^a-z0-9]+/g, '-')
  const seconds = /(?<![/\d.])(\d+) s\b/.exec(note)?.[1]
  const minutes = Number(/(\d+(?:\.\d+)?)\s*min/.exec(note)?.[1] ?? (seconds ? (Number(seconds) / 60).toFixed(3) : (sheet.developers?.[0]?.minutes ?? 8)))
  const celsius = Number(/(\d{2})\s*°?\s*C\b/.exec(note)?.[1] ?? sheet.developers?.[0]?.celsius ?? 20)
  return { minutes, celsius, developer, developerName }
}

/**
 * Print grain index → RMS granularity. Kodak's patents give PGI = 80·log10(visual granularity of the print) + const, so ratios
 * translate, but only among colour films: Kodak gives black-and-white dye films of the same index an RMS of 9. Anchor: Portra 400, PGI 59 at 8×10 (37 at 4×6) from 35 mm ≙ RMS 6 (docs/research/granularity.md, estimate).
 */
export function rmsFromPrintGrainIndex(text: string): number | undefined {
  const big = /(?:\/\s*(\d+)\s*\/)|(\d+) at 8x10/.exec(text)
  if (big) return round(6 * 10 ** ((Number(big[1] ?? big[2]) - 59) / 80), 3)
  // A leading number comes last: "135 (24x36 mm): 42 at 4x6 in" starts with the size of the film.
  const small = /PGI\s*(\d+)/.exec(text) ?? /(\d+) at 4x6/.exec(text) ?? /^(\d+) \(/.exec(text)
  return small ? round(6 * 10 ** ((Number(small[1]) - 37) / 80), 3) : undefined
}

function baseOf(sheet: Datasheet, dmin: Points): FilmStock['base'] {
  const stated = (sheet.physical?.baseMaterial ?? '').toLowerCase()
  const material = INSTANT.test(sheet.id) && sheet.kind.endsWith('reversal') ? 'paper' : /pet|estar|polyester/.test(stated) ? 'pet' : 'acetate'
  return {
    material,
    thicknessUm: sheet.physical?.baseThicknessUm ?? (material === 'pet' ? 100 : 127),
    refractiveIndex: material === 'pet' ? 1.57 : 1.49,
    dmin,
  }
}

export type Confidence = 'low' | 'medium' | 'high'

/** Films whose datasheets are known to be weak: third-party tests, estimates or very thin sheets (see their "quality"). */
const WEAK_SHEETS = /kentmere|cms-20|fomapan|phoenix/

/** How far the measurements behind a film can be trusted. */
export function confidenceOf(sheet: Datasheet): Confidence {
  const quality = sheet.quality ?? {}
  const unknown = (block: string) => quality[block] === 'estimated' || quality[block] === 'missing'
  if (WEAK_SHEETS.test(sheet.id) || unknown('curves') || unknown('spectralSensitivity')) return 'low'
  const exact = (block: string) => quality[block] === 'vector' || quality[block] === 'dataset'
  const grain = sheet.granularity?.rms != null || !!sheet.granularity?.printGrainIndex
  return exact('curves') && exact('spectralSensitivity') && (sheet.kind.startsWith('bw') || exact('dyeDensity')) && grain ? 'high' : 'medium'
}

/* ------------------------------------------------------------------ fit */

export function fitFilm(sheet: Datasheet, options: FitOptions = {}): FilmStock {
  const cls = { ...filmClass(sheet), ...options.filmClass }
  const colour = !sheet.kind.startsWith('bw')
  const reversal = sheet.kind.endsWith('reversal')
  // Black and white grain follows from the crystals; dye images are limited by their coupler.
  const dye = colour || sheet.process === 'C-41'
  const lanes = colour ? 3 : 1
  const shift = axisShift(sheet)
  const shutterS = sensitometryShutter(sheet)
  const { minutes, celsius, developer } = processNumbers(sheet)

  const images = imageSpectra(sheet, options)
  const dyes = images.map(p => onGrid(p))
  // D-min of the curves. Reversal film keeps a little dye even in the brightest light, the final correction takes care of it.
  const floor = toes(sheet).map(toe => toe - (reversal ? 0.02 : 0))
  const dmin = fitDmin(sheet, floor)
  const samples = sampleTargets(sheet, shift, dmin, dyes)
  const midLogH = Math.log10(8.125 / sheet.iso)
  const reference = balanceIlluminant(sheet.balanceKelvin)
  const sensitivity = sensitivities(sheet, options)
  const recipe = crystalRecipe(sheet.kind, cls.habit, sheet.iso).map(l => l.map((s, k) => ({ ...s, diameterUm: l[0].diameterUm * 0.8 / 1.55 ** k })))

  const newModel = (cls: FilmClass): Model => ({
    reversal, cls, minutes, shutterS,
    inhibition: inhibitionMatrix(lanes, colour ? (reversal ? 1 : 1.2) : cls.interimage),
    lanes: recipe.map((slots, c) => {
      const flux = photonFlux(energySensitivity(sensitivity[c]), reference)
      return { slots: [...slots], unitSpeed: slots.map(s => (flux * Math.PI * s.diameterUm ** 2) / 4), ratio: dye ? Math.min(6, 2.5 * cls.couplerShape[c]) : 0, pops: [] }
    }),
  })

  const stockOf = (m: Model, clear: Points, sharpness?: ReturnType<typeof fitSharpness>): FilmStock => {
    const emulsionOf = (lane: number): Emulsion => {
      const { pops, slots, unitSpeed, ratio } = m.lanes[lane]
      const crystals: CrystalPopulation[] = pops.map((p, k) => {
        const { diameterUm, coveragePerUm2 } = slots[k]
        // Tabular grains are thin plates whatever their width; old-style emulsions are chunky, their finest one cubic.
        const tabular = m.cls.habit === 'tabular'
        const irregular = m.cls.habit === 'irregular' && k < 2
        return {
          label: LABELS[k],
          coveragePerUm2: round(coveragePerUm2, 4),
          diameterUm: round(diameterUm, 4),
          sizeSpread: round(p.sigma, 3),
          aspectRatio: tabular ? round(clamp(diameterUm / tabletUm(sheet.iso), 2, 25), 3) : irregular ? 1.2 : 1,
          habit: tabular ? 'tabular' : irregular ? 'irregular' : 'cubic',
          quantumEfficiency: round(p.speed / unitSpeed[k], 4),
          efficiencySpread: m.cls.efficiencySpread,
          threshold: m.cls.threshold,
          stateLifetimeS: p.lifetime,
          densityPerCrystal: round(p.amplitude / coveragePerUm2, 4),
        }
      })
      // Dye clouds grow with their crystals.
      const cloudUm = colour ? clamp(0.35 + 0.35 * slots[1].diameterUm, 0.4, 1.6) : sheet.process === 'C-41' ? 1.2 : 0
      return {
        id: colour ? COLOURS[lane] : 'pan',
        label: colour ? `${['Red', 'Green', 'Blue'][lane]}-sensitive` : 'Panchromatic',
        lane,
        thicknessUm: colour ? [7, 6, 5][lane] : m.cls.habit === 'tabular' ? 7 : 11,
        sensitivity: sensitivity[lane],
        crystals,
        image: {
          type: dye ? 'dye' : 'silver',
          name: colour ? DYE_NAMES[lane] : dye ? 'neutral dye' : 'silver',
          density: images[lane],
          cloudUm: round(cloudUm, 3),
          ...(dye ? { couplerRatio: round(ratio, 3) } : {}),
        },
        scatter: sharpness?.scatter[lane] ?? SCATTER[colour ? lane : 1],
      }
    }
    // Developed silver per dye: it is what uses up the developer.
    const share = m.lanes.reduce((s, l) => s + dyeShare(l.ratio), 0) / lanes
    const perLane = (v: number) => [0, 1, 2, 3].map(c => (c < lanes ? v : 0)) as Vec4
    const stock: FilmStock = {
      schema: 'film/1',
      id: sheet.id,
      name: sheet.name,
      maker: sheet.manufacturer,
      description: sheet.character,
      kind: sheet.kind,
      iso: sheet.iso,
      balanceKelvin: sheet.balanceKelvin,
      base: baseOf(sheet, clear),
      // Top to bottom: blue, green, red.
      emulsions: (colour ? [2, 1, 0] : [0]).map(emulsionOf),
      process: {
        id: sheet.process,
        ...(developer ? { developer } : {}),
        minutes,
        celsius,
        completion: perLane(m.cls.completion),
        q10: m.cls.q10,
        fog: perLane(m.cls.fog),
        thresholdGain: m.cls.thresholdGain,
        exhaustion: round(m.cls.exhaustion * share, 3),
        inductionMinutes: round(Math.min(m.cls.induction, (dye ? 0.8 : 0.5) * minutes), 3),
        ...(m.cls.exposureGain ? { exposureGain: m.cls.exposureGain } : {}),
      },
      interimage: { inhibition: m.inhibition, diffusionUm: sharpness?.diffusionUm ?? DEFAULT_DIFFUSION[sheet.kind], lifetime: INHIBITOR_LIFETIME },
      halation: { layer: 'none', transmittance: 1, gain: [0, 0, 0, 0] },
      packaging: options.packaging,
    }
    stock.halation = halationOf(sheet, stock)
    return stock
  }

  const misfit = (m: Model, clear: Points): number => measureFit(stockOf(m, clear), sheet).rms
  const solve = (m: Model, rounds: number): Points => {
    fitCrystals(m, samples, rounds)
    fitInterimage(m, samples, midLogH)
    let clear = polish(m, samples, sheet, dmin, dyes)
    // A layer at the limit of what its crystals can catch has larger ones in reality. They stay only if the curves gain by it.
    for (let i = 0; i < 3; i++) {
      const starved = m.lanes.map(lane => lane.pops.some((p, k) => p.speed / lane.unitSpeed[k] > STARVED))
      if (!starved.includes(true)) break
      const trial = copy(m)
      trial.lanes.filter((_, c) => starved[c]).forEach(lane => {
        lane.slots = lane.slots.map(slot => ({ ...slot, diameterUm: slot.diameterUm * ENLARGE }))
        lane.unitSpeed = lane.unitSpeed.map(u => u * ENLARGE ** 2)
      })
      fitCrystals(trial, samples, 2)
      const trialClear = polish(trial, samples, sheet, dmin, dyes)
      if (misfit(trial, trialClear) > misfit(m, clear)) break
      m.lanes = trial.lanes
      clear = trialClear
    }
    return clear
  }

  // Rate, induction and threshold gain, where the sheet shows more than one development time.
  let constants = cls
  if (familyOf(sheet).length) {
    constants = fitKinetics(cls, minutes, trial => {
      const m = newModel(trial)
      const stock = stockOf(m, solve(m, 4))
      // compileFilm needs the lifetimes of the finished film only; without reciprocity failure any long one will do.
      return familyError(stock, sheet) + 0.5 * measureFit(stock, sheet).rms
    })
  }

  const model = newModel(constants)
  let clear = solve(model, 6)

  const published = sheet.granularity?.printGrainIndex
  const rms = sheet.granularity?.rms ?? (published && colour ? rmsFromPrintGrainIndex(published) : undefined) ?? options.rms ?? constants.rms
  const build = (m: Model) => compileAsMeasured(stockOf(m, clear), shutterS)
  const curves = grainCurves(sheet, shift)
  const target: GrainTarget = { rms, curves, curveLevel: !reversal }
  const measured = sheet.granularity?.rms != null
  const range: [number, number] = curves || measured ? MEASURED_RANGE : CRYSTAL_RANGE
  if (dye) {
    chooseRatios(model, samples, sheet, target, build)
    clear = solve(model, 3)
  }
  const grain = (): void => dye ? matchCrystals(model, sheet, target, build, range, recipe) : sizeSilver(model, rms, build)
  grain()

  // A short lifetime costs speed already at the sensitometric exposure time, so the crystals are corrected once more with it.
  const lifetimes = fitReciprocity(sheet, model, 10 ** midLogH)
  for (const lane of model.lanes) lane.pops = lane.pops.map((p, k) => ({ ...p, lifetime: lifetimes[k] }))
  clear = polish(model, samples, sheet, dmin, dyes)
  grain()

  const sharpness = fitSharpness(sheet, compileAsMeasured(stockOf(model, clear), shutterS))
  const stock = stockOf(model, clear, sharpness)
  makeRoom(stock)
  const provenance: Provenance & { confidence: Confidence } = {
    datasheets: [sheet.id], origin: 'fitted', notes: notesOf(sheet, shift), confidence: confidenceOf(sheet), fitError: round(measureFit(stock, sheet).rms, 3),
  }
  return { ...stock, provenance }
}

/** Spectral sensitivity per lane. Curves that start just inside the grid are held flat down to 380 nm. */
function sensitivities(sheet: Datasheet, options: FitOptions): Points[] {
  const s = sheet.spectralSensitivity ?? {}
  const curves = sheet.kind.startsWith('bw') ? [s.pan ?? options.sensitivity] : COLOURS.map(c => s[c])
  return curves.map((curve, lane) => {
    if (!curve?.length) throw new Error(`${sheet.id}: no spectral sensitivity for lane ${lane}`)
    const [first, value] = curve[0]
    const extended: Points = first > 380 && first <= 405 ? [[380, value], ...curve] : curve
    return extended.map(([nm, v]) => [round(nm, 5), round(v, 4)])
  })
}

function notesOf(sheet: Datasheet, shift: number): string {
  const notes: string[] = []
  const d = sheet.dyeDensity ?? {}
  if (d.dmin && !publishedDminFits(sheet)) notes.push('The published D-min spectrum does not agree with the curves and was not used.')
  if (!sheet.kind.startsWith('bw') && d.cyan && sheet.quality?.dyeDensity === 'estimated') notes.push('Dye curves taken from a related product.')
  if (!sheet.kind.startsWith('bw') && !(d.cyan && d.magenta && d.yellow)) {
    notes.push(d.midscale && publishedDminFits(sheet) ? 'Dye curves of a related product, shifted and widened to match the published midscale neutral.' : 'Dye curves taken from a related product.')
  }
  if (!sheet.spectralSensitivity?.pan && sheet.kind.startsWith('bw')) notes.push('Spectral sensitivity not published; taken from a related product.')
  if (shift) notes.push(`Exposure axis moved by ${shift.toFixed(2)} log H so that the curves give the box speed.`)
  if (sheet.granularity?.rms == null) notes.push(sheet.granularity?.printGrainIndex ? 'Granularity converted from the print grain index.' : 'Granularity is an estimate.')
  notes.push('Crystal sizes and numbers, development constants and inhibitor strength follow from the film class, not from measurements.')
  return notes.join(' ')
}

const compileAsMeasured = (stock: FilmStock, shutterS: number): CompiledFilm =>
  compileFilm(stock, { development: { pushStops: 0, celsiusOffset: 0, agitation: 'normal' }, shutterS })

export interface FitQuality {
  /** RMS difference in density over the published range, all channels and per channel. */
  rms: number
  channelRms: number[]
  /** Exposures (axis as fitted), published and simulated densities per channel. */
  logH: number[]
  published: number[][]
  simulated: number[][]
}

/** Compare a film with its datasheet, using the same forward model as everything else: compileFilm and developEven. */
export function measureFit(stock: FilmStock, sheet: Datasheet): FitQuality {
  const film = compileAsMeasured(stock, sensitometryShutter(sheet))
  const [min, max] = publishedRange(sheet)
  const shift = axisShift(sheet)
  const x = Array.from({ length: 80 }, (_, i) => min + ((max - min) * i) / 79)
  const curves = channelsOf(sheet).map(c => monotoneCubic(sheet.curves[c]!))
  const published = curves.map(f => x.map(f))
  const read = x.map(v => {
    const H = 10 ** (v + shift)
    return readDensity(spectralDensity(film, developEven(film, [H, H, H, H]).amount), sheet.densitometry)
  })
  const simulated = curves.map((_, c) => read.map(r => r[c]))
  const channelRms = simulated.map((s, c) => Math.sqrt(s.reduce((sum, v, i) => sum + (v - published[c][i]) ** 2, 0) / x.length))
  return { rms: Math.sqrt(channelRms.reduce((s, v) => s + v * v, 0) / channelRms.length), channelRms, logH: x.map(v => v + shift), published, simulated }
}
