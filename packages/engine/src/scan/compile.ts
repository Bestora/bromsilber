import { adaptationMatrix, BRADFORD, xyzToXy } from '../color/cat.ts'
import { D50_XY, SPACES } from '../color/spaces.ts'
import type { CompiledFilm, CompiledScan, NeutralScale, Scanner } from '../contracts.ts'
import { apply3, diag3, IDENTITY, mul3 } from '../math/linalg.ts'
import { lerpPoints } from '../math/interp.ts'
import { clamp } from '../math/special.ts'
import { onGrid, weightsForGpu } from '../spectral/grid.ts'
import { lightSource } from '../spectral/library.ts'
import type { Mat3, Vec3, Vec4 } from '../types/common.ts'
import type { ScanSettings } from '../types/recipe.ts'
import { viewSpectrum } from './direct.ts'
import type { ScannerDefinition } from './scanners.ts'
import { spectrumTable, transmitted } from './spectrum.ts'

/** Entries of the density → exposure table, the same number as in the neutral scale. */
export const TABLE_SIZE = 256
/** Slide densities above the clear film that the table covers; no slide film reaches it. */
const SLIDE_RANGE = 5
/**
 * log10 exposure relative to mid grey (6 stops above it) beyond which a channel simply counts as white. Without a limit, one
 * channel running far ahead of the others in a crossed-over highlight would turn the colour matrix inside out. It is meant for
 * the picture as rendered: darkening or flattening it brings more of the negative's highlights back, see compileScan.
 */
const WHITE_EXPOSURE = 1.8
/** All three display channels from the mean of the three: black and white film gives a neutral picture. */
const MONOCHROME: Mat3 = [1 / 3, 1 / 3, 1 / 3, 1 / 3, 1 / 3, 1 / 3, 1 / 3, 1 / 3, 1 / 3]

/** Everything the scan stage and its reference need for one film, scanner and setting. */
export interface ScanProgram extends CompiledScan {
  /** See scan/spectrum.ts; the three channels are the sensor signals relative to an empty gate (XYZ for profiled slides). */
  spectrum: Float32Array
  /**
   * TABLE_SIZE × (scan density red, green, blue, value), densities ascending. The value is what that density stands for:
   * negatives: log10 exposure relative to mid grey; slides: log10 transmittance relative to the clear film.
   */
  table: Float32Array
  /** 10^value per channel → linear Rec.2020. */
  matrix: Mat3
  /** 0 for negatives, which go through the paper curve. Slides only get their exposure set by this factor, see liftSlide. */
  lift: number
  contrast: number
  /** log10 value that contrast leaves alone: mid grey. */
  pivot: number
  /** Brightness and colour balance, log10 per channel. */
  shift: Vec3
  black: number
  white: number
  saturation: number
  /** Optical blur of the scanner on the film in µm (1 sigma). The stage does not blur; whoever renders applies it to the amounts. */
  blurUm: number
}

/** What the scanner's three channels read for these lane amounts, as densities relative to an empty gate. */
export function scanDensities(spectrum: Float32Array, amount: ArrayLike<number>): Vec3 {
  return transmitted(spectrum, amount).map(s => -Math.log10(Math.max(s, 1e-10))) as Vec3
}

/** The film as the scanner's light and sensors meet it. */
export function scanSpectrum(film: CompiledFilm, scanner: Scanner): Float32Array {
  const source = typeof scanner.source === 'string' ? lightSource(scanner.source) : onGrid(scanner.source, 0)
  const weights = scanner.sensors.map(points => {
    const sensor = onGrid(points, 0)
    const w = weightsForGpu(source.map((v, i) => v * sensor[i]))
    const sum = w.reduce((a, b) => a + b, 0)
    return w.map(v => v / sum)
  })
  return spectrumTable(film, weights, scanner.callier)
}

/** Lane amounts of a neutral exposure of 10^logH lux·s. */
function neutralAmount(neutral: NeutralScale, logH: number): Vec4 {
  const x = Array.from(neutral.logH)
  return neutral.amount.map(a => lerpPoints(x.map((v, i): [number, number] => [v, a[i]]), logH)) as Vec4
}

function table(densityAt: (i: number) => Vec3, valueAt: (i: number) => number): Float32Array {
  const out = new Float32Array(TABLE_SIZE * 4)
  const top: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < TABLE_SIZE; i++) {
    // Fog and rounding can make a flat toe wiggle; the search needs densities that never fall.
    densityAt(i).forEach((d, k) => (out[i * 4 + k] = top[k] = Math.max(top[k], d)))
    out[i * 4 + 3] = valueAt(i)
  }
  return out
}

/** `profiled`: the film's own neutral curve, inverted. Greys come out grey at every density. */
function profiledTable(film: CompiledFilm, neutral: NeutralScale, spectrum: Float32Array): Float32Array {
  const mid = Math.log10(film.midExposure)
  return table(
    i => scanDensities(spectrum, neutral.amount.map(a => a[i])),
    i => neutral.logH[i] - mid,
  )
}

/**
 * `profiled` on a lab machine (scanner.gamma): the three channels are still matched to each other with the film's neutral scale,
 * the channel balance a minilab holds for each film type, so greys stay grey. But the picture's tones come from the density
 * itself, through the one slope the machine is set up for:
 *
 *     exposure relative to mid grey = √((10^(2d/γ) − 1) / (10^(2·d_mid/γ) − 1)),   d = green density above the unexposed film
 *
 * The −1 is the black point on the unexposed film; squared, it bends only the last two or three stops above the base (at mid
 * grey it steepens by 1 %). How soft that black point is, is an estimate. A film that is harder than that negative, or was pushed, comes out harder; its toe and shoulder remain.
 */
function labTable(film: CompiledFilm, neutral: NeutralScale, spectrum: Float32Array, gamma: number): Float32Array {
  const green = (amount: Vec4) => scanDensities(spectrum, amount)[1]
  const unexposed = green(neutral.amount.map(a => a[0]) as Vec4)
  const linear = (density: number) => Math.sqrt(Math.max(10 ** ((2 * (density - unexposed)) / gamma) - 1, 0))
  const atMid = Math.max(linear(green(neutralAmount(neutral, Math.log10(film.midExposure)))), 0.1)
  return table(
    i => scanDensities(spectrum, neutral.amount.map(a => a[i])),
    // 1e-4 of mid grey is far below paper black.
    i => Math.log10(Math.max(linear(green(neutral.amount.map(a => a[i]) as Vec4)) / atMid, 1e-4)),
  )
}

/**
 * `basic`: the clear film is subtracted, once as density and once more in linear light (so it prints black), and each channel
 * gets one constant, its contrast, chosen so that mid grey is neutral. Channels whose curves differ in shape drift apart towards
 * shadows and highlights: that crossover is the film's.
 *
 *     exposure relative to mid grey = (10^(c_k·d_k) − 1) / (10^(c_k·d_k,mid) − 1),   d_k = density above the clear film
 *
 * The contrast comes from the film's densities in diffuse light, as a densitometer and a datasheet have them. A scanner with
 * directed light reads silver denser (Callier effect), so silver film comes out harder in this mode; `profiled` knows better.
 */
function basicTable(film: CompiledFilm, neutral: NeutralScale, spectrum: Float32Array, diffuse: Float32Array, slope?: number): Float32Array {
  const mid = Math.log10(film.midExposure)
  const at = (logH: number, through = spectrum): Vec3 => scanDensities(through, neutralAmount(neutral, logH))
  const clear = scanDensities(spectrum, [0, 0, 0, 0])
  const net = at(mid).map((d, k) => Math.max(0.05, d - clear[k])) as Vec3
  // The film's contrast from a stop below mid grey to three above, past the toe.
  const gamma = slope ?? Math.max(0.1, (at(mid + 0.9, diffuse)[1] - at(mid - 0.3, diffuse)[1]) / 1.2)
  // A layer that has barely left its toe at mid grey would otherwise be multiplied out of all proportion.
  const constant = net.map(n => clamp(net[1] / n, 2 / 3, 1.5) / gamma)
  const value = (i: number) => -4.5 + (9 * i) / (TABLE_SIZE - 1)
  return table(i => constant.map((c, k) => clear[k] + Math.log10(1 + 10 ** value(i) * (10 ** (c * net[k]) - 1)) / c) as Vec3, value)
}

/** Signals of the three channels relative to what they read through the clear film. */
function relativeToClear(spectrum: Float32Array, amount: Vec4): Vec3 {
  const clear = transmitted(spectrum, [0, 0, 0, 0])
  return transmitted(spectrum, amount).map((v, k) => v / clear[k]) as Vec3
}

/** Slides: table from density above the clear film to log10 transmittance relative to it, times one constant per channel. */
function slideTable(spectrum: Float32Array, constant: Vec3): Float32Array {
  const clear = scanDensities(spectrum, [0, 0, 0, 0])
  const above = (i: number) => (SLIDE_RANGE * i) / (TABLE_SIZE - 1)
  return table(i => clear.map((c, k) => c + above(i) / constant[k]) as Vec3, i => -above(i))
}

/**
 * `profiled` slides: a scanner with an ideal profile for this film (what an IT8 target approximates) reads the colours the slide
 * has on a light table, relative to its clear parts. Its three signals are therefore XYZ, and this matrix takes XYZ relative to
 * the clear film to linear Rec.2020, with clear film as white. Tone, colours and casts of the slide remain.
 */
function slideColorimetry(view: Float32Array): Mat3 {
  const clear = transmitted(view, [0, 0, 0, 0])
  const relative = clear.map(v => v / clear[1])
  const adapt = adaptationMatrix(xyzToXy(clear), D50_XY, BRADFORD)
  return mul3(SPACES['linear-rec2020'].fromXyzD50, mul3(adapt, diag3(relative)))
}

/** `basic` slides: the scanner's own channels, one constant each, so that mid grey keeps the colour it has on the light table. */
function slideConstants(film: CompiledFilm, spectrum: Float32Array, atMid: Vec4): Vec3 {
  const view = viewSpectrum(film, 'lightbox')
  const seen = apply3(slideColorimetry(view), relativeToClear(view, atMid))
  return relativeToClear(spectrum, atMid).map((v, k) => clamp(Math.log10(seen[k]) / Math.log10(v), 0.6, 1.6) || 1) as Vec3
}

export function compileScan(film: CompiledFilm, neutral: NeutralScale, settings: ScanSettings, scanner: ScannerDefinition): ScanProgram {
  const slide = film.reversal
  const profiled = settings.inversion === 'profiled'
  const monochrome = film.stock.kind.startsWith('bw')
  const colorimetric = slide && profiled && !monochrome
  const spectrum = colorimetric ? viewSpectrum(film, 'lightbox') : scanSpectrum(film, scanner)
  let matrix = scanner.matrix ?? IDENTITY
  if (monochrome) matrix = MONOCHROME
  else if (slide) matrix = colorimetric ? slideColorimetry(spectrum) : IDENTITY

  let densityTable: Float32Array
  // Slides only: what their own mid grey comes out as and the lift that brings it to 18 %.
  let lift = 0
  let pivot = 0
  if (slide) {
    const atMid = neutralAmount(neutral, Math.log10(film.midExposure))
    const constant: Vec3 = colorimetric || monochrome ? [1, 1, 1] : slideConstants(film, spectrum, atMid)
    densityTable = slideTable(spectrum, constant)
    const light = apply3(matrix, relativeToClear(spectrum, atMid).map((v, k) => v ** constant[k]))
    const luma = SPACES['linear-rec2020'].toXyz.slice(3, 6).reduce((s, w, k) => s + w * light[k], 0)
    // The limits are for slides that came out nearly black or nearly clear: a scanner can only open up so far.
    pivot = Math.log10(clamp(luma, 0.01, 0.5))
    lift = (0.18 * (1 - 10 ** pivot)) / (10 ** pivot * (1 - 0.18))
  } else {
    // A lab machine's one slope is for colour negatives; black and white is set up roll by roll.
    const slope = monochrome ? undefined : scanner.gamma
    if (!profiled) densityTable = basicTable(film, neutral, spectrum, scanSpectrum(film, { ...scanner, callier: 1 }), slope)
    else densityTable = slope ? labTable(film, neutral, spectrum, slope) : profiledTable(film, neutral, spectrum)
  }

  const stop = Math.log10(2)
  const shift = settings.balance.map(b => (b + settings.brightness) * stop) as Vec3
  // The limit moves with the controls: an overexposed negative that is printed darker again keeps its highlights.
  if (!slide) {
    const white = (WHITE_EXPOSURE - Math.min(0, ...shift)) / clamp(settings.contrast, 0.25, 1)
    for (let i = 3; i < densityTable.length; i += 4) densityTable[i] = Math.min(densityTable[i], white)
  }
  return {
    kind: 'scan',
    film,
    spectrum,
    table: densityTable,
    matrix,
    lift,
    contrast: settings.contrast,
    pivot,
    shift,
    black: settings.black,
    white: settings.white,
    saturation: settings.saturation ?? 1,
    blurUm: scanner.blurUm,
  }
}
