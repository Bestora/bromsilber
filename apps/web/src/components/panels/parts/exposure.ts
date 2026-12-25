/** What the exposure controls mean to a photographer, computed from the film itself. No DOM. */
import { energySensitivity, photonFlux } from '@bromsilber/engine/film/compile'
import { populationResponse, type PopulationNumbers } from '@bromsilber/engine/film/latent'
import { integrate } from '@bromsilber/engine/spectral/grid'
import { filter as filterTransmittance, listFilters } from '@bromsilber/engine/spectral/library'
import { balanceIlluminant, observer } from '@bromsilber/engine/spectral/tables'
import type { FilmStock } from '@bromsilber/engine/types/film'

/* ------------------------------------------------------------------ speed */

/** The third-stop series of ISO speeds, one decade. */
const SERIES = [100, 125, 160, 200, 250, 320, 400, 500, 640, 800]

/** The speed a photographer would dial in: nearest number of the ISO series. */
export function nominalIso(iso: number): number {
  if (!(iso > 0)) return 0
  const decade = 10 ** (Math.floor(Math.log10(iso)) - 2)
  const value = [...SERIES, 1000]
    .map(n => n * decade)
    .reduce((best, n) => (Math.abs(Math.log(n / iso)) < Math.abs(Math.log(best / iso)) ? n : best))
  // The series itself rounds 6.4 and 12.5.
  return Math.abs(value - 6.4) < 0.01 ? 6 : Math.abs(value - 12.5) < 0.01 ? 12 : Math.round(value * 10) / 10
}

/** The speed the film is effectively exposed at when it gets `stopsOver` stops more light than the meter asks for. */
export const ratedIso = (boxIso: number, stopsOver: number): number => nominalIso(boxIso / 2 ** stopsOver)

/* ------------------------------------------------------------------ filters on the lens */

export interface LensFilter {
  id: string
  /** Wratten number, as engraved on the filter. */
  code: string
  /** The engine's name, for a filter this file knows nothing more about. */
  name: string
  /** Key below `develop.filter`. */
  key?: string
  /** `bw`: contrast filter for black-and-white film. `colour`: conversion or warming filter for colour film. */
  use?: 'bw' | 'colour'
  /** Colour temperature of the light the filter is made for: its filter factor is quoted there. */
  kelvin: number
}

/** What a photographer knows about the filters, in the order of the camera bag. Which ones there are says the engine. */
const KNOWN: Record<string, Partial<LensFilter> & { key: string }> = {
  wratten_8: { key: 'yellow', use: 'bw' },
  wratten_15: { key: 'deepYellow', use: 'bw' },
  wratten_21: { key: 'orange', use: 'bw' },
  wratten_25: { key: 'red', use: 'bw' },
  wratten_29: { key: 'deepRed', use: 'bw' },
  wratten_11: { key: 'yellowGreen', use: 'bw' },
  wratten_58: { key: 'green', use: 'bw' },
  wratten_47: { key: 'blue', use: 'bw' },
  wratten_85b: { key: 'f85b', use: 'colour' },
  wratten_80a: { key: 'f80a', use: 'colour', kelvin: 3200 },
  wratten_81a: { key: 'f81a', use: 'colour' },
  wratten_2b: { key: 'uv' },
}

const ORDER = Object.keys(KNOWN)
const rank = (id: string): number => (id in KNOWN ? ORDER.indexOf(id) : ORDER.length)

export const LENS_FILTERS: LensFilter[] = listFilters()
  .map(({ id, name }) => ({ id, name, code: id.replace('wratten_', '').toUpperCase(), kelvin: 5500, ...KNOWN[id] }))
  .sort((a, b) => rank(a.id) - rank(b.id))

export const isBlackAndWhite = (film: FilmStock): boolean => film.kind.startsWith('bw')

/**
 * Filters that make sense on this film, plus the one already chosen (kept visible after a change of film).
 * `all`: every filter there is, the usual ones first.
 */
export function filtersFor(film: FilmStock, chosen?: string, all = false): LensFilter[] {
  const mine = isBlackAndWhite(film) ? 'bw' : 'colour'
  const usual = LENS_FILTERS.filter(f => f.use === mine)
  return [...usual, ...LENS_FILTERS.filter(f => f.use !== mine && (all || f.id === chosen))]
}

/** A black-and-white contrast filter on colour film: it tints the picture instead of changing the greys. */
export const tints = (film: FilmStock, filter: LensFilter): boolean => !isBlackAndWhite(film) && filter.use === 'bw'

/**
 * Light the filter swallows on this film, in stops: the filter factor. Read on the green layer of a colour film, on the only
 * layer of a black-and-white film. A tinting filter leaves some layer of a colour film next to nothing, so there the factor is
 * what a light meter (the eye's sensitivity) reads through the glass.
 */
export function filterStops(film: FilmStock, filter: LensFilter): number {
  const emulsion = film.emulsions.find(e => e.lane === (isBlackAndWhite(film) ? 0 : 1)) ?? film.emulsions[0]!
  const sensitivity = tints(film, filter) ? observer.y : energySensitivity(emulsion.sensitivity)
  const light = balanceIlluminant(filter.kelvin)
  const through = integrate(light, filterTransmittance(filter.id), sensitivity) / integrate(light, sensitivity)
  return Math.min(12, -Math.log2(Math.max(through, 2 ** -12)))
}

/* ------------------------------------------------------------------ reciprocity failure */

export interface Reciprocity {
  /** Speed lost at mid grey, mean of the layers, in stops. */
  stops: number
  /** Difference between the layers that lose the most and the least: the colour shift of a long exposure. */
  spread: number
}

/** From this loss on a photographer should know about it. */
export const RECIPROCITY_NOTICEABLE = 0.15

function layerPopulations(film: FilmStock, seconds: number): PopulationNumbers[][] {
  const reference = balanceIlluminant(film.balanceKelvin)
  return film.emulsions.map(e => {
    const flux = photonFlux(energySensitivity(e.sensitivity), reference)
    return e.crystals.map(c => ({
      coverage: c.coveragePerUm2,
      medianUm: c.diameterUm,
      spread: c.sizeSpread,
      efficiencySpread: c.efficiencySpread,
      scale: (flux * c.quantumEfficiency * Math.PI) / 4,
      threshold: Math.max(1, c.threshold),
      ratio: seconds / c.stateLifetimeS,
      density: c.densityPerCrystal,
    }))
  })
}

const response = (layer: PopulationNumbers[], exposure: number): number =>
  layer.reduce((sum, p) => sum + populationResponse(p, exposure).mean, 0)

/** Stops of extra light a long exposure needs until mid grey builds up as much latent image as a short one. */
export function reciprocity(film: FilmStock, seconds: number): Reciprocity {
  if (!(seconds > 0)) return { stops: 0, spread: 0 }
  const mid = 8.125 / film.iso
  const slow = layerPopulations(film, seconds)
  const fast = layerPopulations(film, 0)
  const losses = slow.map((layer, i) => {
    const wanted = response(fast[i], mid)
    if (!(wanted > 0)) return 0
    let low = 0, high = 8
    for (let step = 0; step < 24; step++) {
      const half = (low + high) / 2
      if (response(layer, mid * 2 ** half) < wanted) low = half
      else high = half
    }
    return low
  })
  return { stops: losses.reduce((a, b) => a + b, 0) / losses.length, spread: Math.max(...losses) - Math.min(...losses) }
}

/* ------------------------------------------------------------------ exposure times */

const TIMES = [1 / 4000, 1 / 1000, 1 / 250, 1 / 60, 1 / 15, 1 / 4, 1, 2, 4, 8, 15, 30, 60, 120, 240, 600, 1800, 3600]

/** The dial of exposure times, with the camera's own time (and a chosen one) in their places. */
export function exposureTimes(...own: (number | undefined)[]): number[] {
  const times = [...TIMES]
  for (const t of own) if (t && t > 0 && !times.some(x => Math.abs(x / t - 1) < 1e-6)) times.push(t)
  return times.sort((a, b) => a - b)
}
