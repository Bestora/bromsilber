/** What the microscope line says, computed from the film's construction. */
import { xyzToDisplay } from '@bromsilber/engine/color/gamut'
import { SPACES } from '@bromsilber/engine/color/spaces'
import { apply3 } from '@bromsilber/engine/math/linalg'
import { GRID, integrate, onGrid } from '@bromsilber/engine/spectral/grid'
import { illuminant, observer } from '@bromsilber/engine/spectral/tables'
import type { Points, Vec3 } from '@bromsilber/engine/types/common'
import type { Emulsion, FilmStock } from '@bromsilber/engine/types/film'

export type Lanes = [boolean, boolean, boolean, boolean]
export const ALL_LANES: Lanes = [true, true, true, true]

const populations = (film: FilmStock, lanes: Lanes) => film.emulsions.filter(e => lanes[e.lane]).flatMap(e => e.crystals)

/** Crystals per µm² of film in the chosen layers. */
export const crystalsPerUm2 = (film: FilmStock, lanes: Lanes = ALL_LANES): number => populations(film, lanes).reduce((sum, c) => sum + c.coveragePerUm2, 0)

/** Standard normal cumulative distribution (Abramowitz & Stegun 26.2.17, error below 1e-7). */
function normalCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x))
  const tail = 0.3989422804014327 * Math.exp(-x * x / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
  return x >= 0 ? 1 - tail : tail
}

interface SizeClass {
  weight: number
  /** Natural log of the median diameter, µm, and the spread of that log. */
  mu: number
  sigma: number
}

/** Median of a mixture of log-normals. */
function medianOf(list: SizeClass[]): number | undefined {
  const total = list.reduce((sum, c) => sum + c.weight, 0)
  if (total <= 0) return undefined
  let lo = Math.log(1e-3)
  let hi = Math.log(1e2)
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2
    const below = list.reduce((sum, c) => sum + c.weight * normalCdf((mid - c.mu) / c.sigma), 0)
    if (below < total / 2) lo = mid
    else hi = mid
  }
  return Math.exp((lo + hi) / 2)
}

/** Median equivalent circular diameter (µm) of all crystals in the chosen layers, counted one by one. */
export const medianDiameter = (film: FilmStock, lanes: Lanes = ALL_LANES): number | undefined =>
  medianOf(populations(film, lanes).map(c => ({ weight: c.coveragePerUm2, mu: Math.log(c.diameterUm), sigma: Math.max(c.sizeSpread, 1e-3) })))

/**
 * Median diameter by area (µm): half of what the crystals cover belongs to larger ones. This is the grain the eye sees, well
 * above the median by count, which the many small crystals decide. Weighting a log-normal by d² moves its median up by e^(2σ²).
 */
export const coveringDiameter = (film: FilmStock): number | undefined =>
  medianOf(populations(film, ALL_LANES).map(c => {
    const sigma = Math.max(c.sizeSpread, 1e-3)
    return { weight: c.coveragePerUm2 * c.diameterUm ** 2 * Math.exp(2 * sigma ** 2), mu: Math.log(c.diameterUm) + 2 * sigma ** 2, sigma }
  }))

export function formatCount(n: number, locale: string): string {
  if (n >= 1e5) return new Intl.NumberFormat(locale, { notation: 'compact', compactDisplay: 'long', maximumSignificantDigits: 2 }).format(n)
  return new Intl.NumberFormat(locale, { maximumSignificantDigits: n >= 100 ? 3 : 2, maximumFractionDigits: 0 }).format(n)
}

const D50 = illuminant('D50')
const WHITE_Y = integrate(D50, observer.y)

const encode = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)))
const css = (linear: Vec3): string => `rgb(${linear.map(encode).join(' ')})`
const xyzOf = (spectrum: Float64Array): Vec3 => [integrate(spectrum, observer.x) / WHITE_Y, integrate(spectrum, observer.y) / WHITE_Y, integrate(spectrum, observer.z) / WHITE_Y]

/** Colour of the layer's image substance as seen on a light table (density 1.2 at its peak, D50 light). CSS rgb(). */
export function imageSwatch(density: Points, amount = 1.2): string {
  const d = onGrid(density)
  return css(xyzToDisplay(xyzOf(Float64Array.from(D50, (light, i) => light * 10 ** (-d[i] * amount))), 'srgb'))
}

/** The light a layer sees: D50 through its spectral sensitivity (log10), shown at full brightness. */
export function sensitivitySwatch(sensitivity: Points): string {
  const s = onGrid(sensitivity, -10)
  const peak = Math.max(...s)
  const rgb = apply3(SPACES.srgb.fromXyzD50, xyzOf(Float64Array.from(D50, (light, i) => light * 10 ** (s[i] - peak))))
  const top = Math.max(...rgb, 1e-9)
  return css([Math.max(0, rgb[0]) / top, Math.max(0, rgb[1]) / top, Math.max(0, rgb[2]) / top])
}

export type DyeName = 'yellow' | 'magenta' | 'cyan'

/** What a photographer calls the dye, from where it absorbs most. Nothing for black dyes. */
export function dyeName(density: Points): DyeName | undefined {
  const d = onGrid(density)
  let peak = -1
  let least = Infinity
  let peakNm = 0
  GRID.forEach((nm, i) => {
    if (nm < 400 || nm > 700) return
    if (d[i] > peak) [peak, peakNm] = [d[i], nm]
    least = Math.min(least, d[i])
  })
  if (!(peak > 0) || least > peak / 2) return undefined
  return peakNm < 500 ? 'yellow' : peakNm < 600 ? 'magenta' : 'cyan'
}

/** Emulsion labels of the built-in films are translated; anything else is shown as its maker wrote it. */
export function layerKey(emulsion: Emulsion): 'red' | 'green' | 'blue' | 'panchromatic' | 'orthochromatic' | undefined {
  const label = emulsion.label.trim().toLowerCase()
  const match = /^(red|green|blue)[- ]sensitive$/.exec(label)
  if (match) return match[1] as 'red' | 'green' | 'blue'
  return label === 'panchromatic' || label === 'orthochromatic' ? label : undefined
}

export const isSilver = (film: FilmStock): boolean => film.emulsions.every(e => e.image.type === 'silver')

/** Toggle a layer, but never switch off the last one. `present` are the lanes the film has. */
export function toggleLane(lanes: Lanes, lane: number, present: number[]): Lanes {
  const next = lanes.map((on, i) => (i === lane ? !on : on)) as Lanes
  return present.some(i => next[i]) ? next : lanes
}
