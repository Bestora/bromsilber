/** What a film laboratory would measure on the simulated film: characteristic curves, ISO speed, contrast, granularity. */
import type { CompiledFilm, FilmCurves } from '../contracts.ts'
import { lerpPoints } from '../math/interp.ts'
import { GRID, integrate, onGrid } from '../spectral/grid.ts'
import { densitometer } from '../spectral/tables.ts'
import { LANES, POPULATIONS_PER_LANE, type Points, type Vec4 } from '../types/common.ts'
import type { FilmKind } from '../types/film.ts'
import { FORMAT_MM, type FilmFormat } from '../types/recipe.ts'
import { readDensity, spectralDensity } from './density.ts'
import { developEven, laneMoments, neutralScale } from './neutral.ts'

/** Diameter of the microdensitometer aperture for RMS granularity, µm. */
export const APERTURE_UM = 48
/** The sensitivity graph ends this many decades below the peak of a lane. */
const SENSITIVITY_FLOOR = -4

/** Status M for colour negative, status A for colour reversal, visual density for black and white. */
export const densitometryOf = (kind: FilmKind): 'status-M' | 'status-A' | 'visual' =>
  kind === 'color-negative' ? 'status-M' : kind === 'color-reversal' ? 'status-A' : 'visual'

/* ------------------------------------------------------------------ speed */

/** Characteristic curve as [log10 exposure, density], turned so that density rises with x: reversal film has x = −log10 H. */
const rising = (logH: ArrayLike<number>, density: ArrayLike<number>, reversal: boolean): Points => {
  const points: Points = Array.from({ length: logH.length }, (_, i) => [reversal ? -logH[i] : logH[i], density[i]])
  return reversal ? points.reverse() : points
}

const minimum = (curve: Points): number => curve.reduce((m, [, d]) => Math.min(m, d), Infinity)
const maximum = (curve: Points): number => curve.reduce((m, [, d]) => Math.max(m, d), -Infinity)

/** x where a rising curve first reaches a density; NaN if it never does. */
function reach(curve: Points, density: number): number {
  const i = curve.findIndex(([, d]) => d >= density)
  if (i < 1) return NaN
  const [x0, d0] = curve[i - 1]
  const [x1, d1] = curve[i]
  return x0 + ((x1 - x0) * (density - d0)) / (d1 - d0)
}

/**
 * ISO speed from the characteristic curves of a neutral scale, `density[channel][i]` at `logH[i]` (log10 lux·s, increasing).
 * Returns 0 if the film never reaches the densities the standard asks for.
 *
 * * colour negative, ISO 5800: status M, H at 0.15 above D-min; Hm = √(H_green · H_slowest), S = √2 / Hm
 * * black and white negative, ISO 6: H at 0.10 above base and fog, S = 0.8 / Hm
 * * reversal, ISO 2240: visual density, T at 0.20 above D-min, S where a straight line from T touches the shoulder (at most 2.0
 *   above D-min); Hm = √(H_T · H_S), S = 10 / Hm
 */
export function isoSpeed(kind: FilmKind, logH: ArrayLike<number>, density: ArrayLike<number>[]): number {
  const reversal = kind.endsWith('reversal')
  const curves = density.map(d => rising(logH, d, reversal))
  const speed = (factor: number, logHm: number) => (Number.isFinite(logHm) ? factor / 10 ** logHm : 0)

  if (reversal) {
    const curve = curves[0]
    const dMin = minimum(curve)
    const xT = reach(curve, dMin + 0.2)
    let slope = 0, xS = NaN, dS = 0
    for (const [x, d] of curve) {
      const s = (d - dMin - 0.2) / (x - xT)
      // ">=" with a tolerance: on a straight curve the line touches everywhere, take the far end.
      if (x > xT && s >= slope - 1e-9) { slope = Math.max(slope, s); xS = x; dS = d }
    }
    if (dS > dMin + 2) xS = reach(curve, dMin + 2)
    return speed(10, -(xT + xS) / 2)
  }

  const points = curves.map(c => reach(c, minimum(c) + (kind === 'color-negative' ? 0.15 : 0.1)))
  if (kind !== 'color-negative') return speed(0.8, points[0])
  // A film with fewer than three layers has channels that only see the unwanted absorption of the other dyes. Those rise a
  // little and late, and must not pass for the slowest layer.
  const ranges = curves.map(c => maximum(c) - minimum(c))
  const reached = points.filter((x, i) => Number.isFinite(x) && ranges[i] > Math.max(...ranges) / 3)
  const slowest = Math.max(...reached)
  const green = reached.includes(points[1]) ? points[1] : slowest
  return reached.length ? speed(Math.SQRT2, (green + slowest) / 2) : 0
}

/* ------------------------------------------------------------------ granularity */

/**
 * Share of the variance that is left when Gaussian dye clouds of sigma s are read through a disc of radius R, because they spill
 * over its edge: 1 − e^−x·(I0(x) + I1(x)) with x = R²/2s², about 1 − 2s/(√π·R) for small clouds. The Bessel functions are taken
 * from their integral (4/π)·∫ cos²φ·exp(−(R·sin φ / s)²) dφ, φ = 0 … π/2, which is over once R·sin φ passes 5 s.
 */
function apertureShare(sigma: number, radius: number): number {
  if (!(sigma > 0)) return 1
  const end = Math.asin(Math.min(1, (5 * sigma) / radius))
  const steps = 32
  let sum = 0
  for (let i = 0; i < steps; i++) {
    const phi = ((i + 0.5) / steps) * end
    sum += Math.cos(phi) ** 2 * Math.exp(-(((radius * Math.sin(phi)) / sigma) ** 2))
  }
  return 1 - ((4 / Math.PI) * sum * end) / steps
}

/**
 * RMS granularity ×1000 of an evenly, neutrally exposed patch: diffuse visual density through a 48 µm aperture.
 *
 * Crystals lie at random (Poisson) and develop independently, so the variance of a lane amount over an area A is the variance
 * sum of what they form over A (compound Poisson, lowered by the coupler; the same numbers the crystal stage renders), and lowered
 * again by what the dye clouds spill over the edge of the aperture. The lanes are independent and add through the slope ∂D/∂q of
 * the densitometer.
 */
export function rmsGranularity(film: CompiledFilm, exposure: number): number {
  const H: Vec4 = [exposure, exposure, exposure, exposure]
  const { developed, amount } = developEven(film, H)
  const { variance } = laneMoments(film, H, developed)
  const weights = densitometer('visual')[0]
  const transmittance = spectralDensity(film, amount).map(d => 10 ** -d)
  const total = integrate(weights, transmittance)
  const radius = APERTURE_UM / 2
  let sum = 0
  for (let lane = 0; lane < LANES; lane++) {
    const slope = integrate(weights, transmittance, film.dyesGrid[lane]) / total
    sum += slope * slope * Math.max(0, variance[lane]) * apertureShare(film.cloudUm[lane], radius)
  }
  return 1000 * Math.sqrt(sum / (Math.PI * radius * radius))
}

/**
 * The granularity a data sheet quotes: at a visual density of 1.0 above the clearest the film gets (or at its densest, if it
 * stays below), found by bisection on the neutral exposure.
 */
export function granularityOf(film: CompiledFilm): number {
  const mid = Math.log10(film.midExposure)
  const density = (logH: number): number => {
    const H = 10 ** logH
    return readDensity(spectralDensity(film, developEven(film, [H, H, H, H]).amount), 'visual')[0]
  }
  // From the clear end of the scale to the dense one; reversal film clears with exposure.
  let clear = mid + (film.reversal ? 4.5 : -4.5)
  let dense = mid + (film.reversal ? -4.5 : 4.5)
  const target = Math.min(density(clear) + 1, density(dense))
  for (let i = 0; i < 20; i++) {
    const middle = (clear + dense) / 2
    if (density(middle) < target) clear = middle
    else dense = middle
  }
  return rmsGranularity(film, 10 ** dense)
}

/* ------------------------------------------------------------------ curves */

/** Silver halide crystals coated on one negative of the format. A property of the film, whatever developer is used on it. */
export function crystalsPerFrame(film: CompiledFilm, format: FilmFormat): number {
  const populations = film.stock.emulsions.flatMap(e => e.crystals.slice(0, POPULATIONS_PER_LANE))
  const perUm2 = populations.reduce((sum, c) => sum + c.coveragePerUm2, 0)
  const [width, height] = FORMAT_MM[format]
  return perUm2 * width * height * 1e6
}

/**
 * The numbers for the film's data sheet, measured on its neutral scale (balance illuminant, exposure time of the compiled film).
 *
 * `gamma` is the magnitude of the average slope per densitometer channel between 1 log unit below and 1.3 above mid grey.
 * For black and white negative film it is the ISO 6 average gradient, over 1.3 log units from the speed point (0.62 = nominal).
 */
export function filmCurves(film: CompiledFilm, format: FilmFormat): FilmCurves {
  const { kind } = film.stock
  const { logH, amount } = neutralScale(film)
  const spectra = Array.from(logH, (_, i) => spectralDensity(film, amount.map(a => a[i])))
  const read = (status: 'status-M' | 'status-A' | 'visual') => {
    const rows = spectra.map(s => readDensity(s, status))
    return (status === 'visual' ? [0] : [0, 1, 2]).map(channel => rows.map(row => row[channel]))
  }
  const status = densitometryOf(kind)
  const density = read(status)
  const visual = status === 'visual' ? density : read('visual')
  const midLogH = Math.log10(film.midExposure)
  const speedIso = isoSpeed(kind, logH, kind === 'color-negative' ? density : visual)

  const [from, to] = kind === 'bw-negative' && speedIso > 0 ? [Math.log10(0.8 / speedIso), Math.log10(0.8 / speedIso) + 1.3] : [midLogH - 1, midLogH + 1.3]
  const gamma = density.map(channel => {
    const curve: Points = channel.map((d, i) => [logH[i], d])
    return Math.abs(lerpPoints(curve, to) - lerpPoints(curve, from)) / (to - from)
  })

  return {
    logH: Array.from(logH),
    density,
    midLogH,
    speedIso,
    gamma,
    rmsGranularity: granularityOf(film),
    crystalsPerFrame: crystalsPerFrame(film, format),
  }
}

/* ------------------------------------------------------------------ spectral graphs */

export interface LaneSpectrum {
  lane: number
  label: string
  values: number[]
}

export interface SensitivityGraph {
  nm: number[]
  /** log10 of the energy sensitivity relative to the peak of each lane (0 = peak). Absolute speed comes from the crystals. */
  lanes: LaneSpectrum[]
}

export interface DyeGraph {
  nm: number[]
  /** Spectral density of each lane's dye or silver at amount 1. */
  lanes: LaneSpectrum[]
  /** The clear film: base, fog and mask. */
  dmin: number[]
  /** A neutral mid grey exposure as a whole. */
  midscale: number[]
}

const byLane = (film: CompiledFilm) => [...film.stock.emulsions].sort((a, b) => a.lane - b.lane)

export function spectralSensitivityOf(film: CompiledFilm): SensitivityGraph {
  return {
    nm: [...GRID],
    lanes: byLane(film).map(({ lane, label, sensitivity }) => {
      const log = onGrid(sensitivity, -12)
      const peak = Math.max(...log)
      return { lane, label, values: Array.from(log, v => Math.max(SENSITIVITY_FLOOR, v - peak)) }
    }),
  }
}

export function dyeCurvesOf(film: CompiledFilm): DyeGraph {
  const H = film.midExposure
  return {
    nm: [...GRID],
    lanes: byLane(film).map(({ lane, image }) => ({ lane, label: image.name, values: Array.from(film.dyesGrid[lane]) })),
    dmin: Array.from(film.dminGrid),
    midscale: Array.from(spectralDensity(film, developEven(film, [H, H, H, H]).amount)),
  }
}
