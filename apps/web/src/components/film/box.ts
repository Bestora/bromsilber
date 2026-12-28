/**
 * The numbers behind a film box: which colours the film really has and how much of each. Nothing here is chosen by eye.
 *
 * * Colour film: one band per emulsion, top layer first (as they lie on the base). The colour is the layer's dye seen in D50 light
 *   with the CIE 1931 observer, the height follows the most density that layer can form.
 * * Black and white: a step wedge. Each step is the film itself, base included, after the exposure of that step, so a hard film
 *   jumps from clear to black and a soft one fades slowly.
 */
import { SPACES } from '@bromsilber/engine/color/spaces'
import { xyzToDisplay } from '@bromsilber/engine/color/gamut'
import { energySensitivity, photonFlux } from '@bromsilber/engine/film/compile'
import { couplerCapacity, dyeAmount } from '@bromsilber/engine/film/coupler'
import { populationLimit, populationResponse, type PopulationNumbers } from '@bromsilber/engine/film/latent'
import { integrate, onGrid } from '@bromsilber/engine/spectral/grid'
import { balanceIlluminant, illuminant, observer } from '@bromsilber/engine/spectral/tables'
import type { Points, Vec3 } from '@bromsilber/engine/types/common'
import type { Emulsion, FilmStock } from '@bromsilber/engine/types/film'

/** Dye amount at which the hue of a dye is shown: a solid, medium-dense patch of it. */
export const SWATCH_AMOUNT = 1.2
/** Exposures of the black-and-white step wedge, in stops around mid grey. */
export const WEDGE_STOPS = [-3, -1.5, 0, 1.5, 3, 4.5]

export interface Band {
  /** sRGB hex. */
  color: string
  /** Share of the band area along the stacking direction, 0..1; the bands of a film add up to 1. */
  share: number
}

export interface BoxDesign {
  /** Front of the box. */
  main: string
  /** So dark that a shade of it cannot be told from it. */
  black: boolean
  /** Text on the front, at least 4.5:1 against `main`. */
  ink: string
  /** `layers`: horizontal bands stacked like the emulsion. `wedge`: vertical steps side by side. */
  arrangement: 'layers' | 'wedge'
  bands: Band[]
  /** Height of the whole band block in units of the box (100 wide, 140 high). */
  bandHeight: number
}

const D50 = illuminant('D50')
const WHITE_Y = integrate(D50, observer.y)

const hex = (rgb: Vec3): string => {
  const encode = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
  return `#${rgb.map(v => Math.round(Math.min(1, Math.max(0, encode(v))) * 255).toString(16).padStart(2, '0')).join('')}`
}

/** What a filter with this spectral density (on GRID) looks like when white D50 light shines through it, as sRGB hex. */
export function colourOfDensity(density: ArrayLike<number>): string {
  const through = Float64Array.from(D50, (light, i) => light * 10 ** -density[i])
  const xyz: Vec3 = [integrate(through, observer.x) / WHITE_Y, integrate(through, observer.y) / WHITE_Y, integrate(through, observer.z) / WHITE_Y]
  return hex(xyzToDisplay(xyz, 'srgb'))
}

/** Colour of a dye or silver image of the given amount (density at its peak). */
export const imageColour = (spectrum: Points, amount = SWATCH_AMOUNT): string => colourOfDensity(onGrid(spectrum).map(d => d * amount))

/** Colour of the unexposed, processed film: base, fog and mask. The orange of a colour negative comes out of this. */
export const baseColour = (stock: FilmStock): string => colourOfDensity(onGrid(stock.base.dmin))

/** The crystals of a layer as the latent image model wants them, for daylight-short exposures and normal development. */
export function populationNumbers(stock: FilmStock, emulsion: Emulsion): PopulationNumbers[] {
  const flux = photonFlux(energySensitivity(emulsion.sensitivity), balanceIlluminant(stock.balanceKelvin))
  return emulsion.crystals.map(c => ({
    coverage: c.coveragePerUm2,
    medianUm: c.diameterUm,
    spread: c.sizeSpread,
    efficiencySpread: c.efficiencySpread,
    scale: (flux * c.quantumEfficiency * Math.PI) / 4,
    threshold: c.threshold,
    ratio: 0,
    density: c.densityPerCrystal,
  }))
}

/** What the coupler next to the crystals of each population makes of the oxidised developer they give (silver: the same). */
const formed = (emulsion: Emulsion, potential: number[]): number =>
  potential.reduce((sum, S, i) => {
    const c = emulsion.crystals[i]!
    const all = populationLimit({ coverage: c.coveragePerUm2, density: c.densityPerCrystal, spread: c.sizeSpread }).mean
    return sum + dyeAmount(S, couplerCapacity(all, emulsion.image.type === 'dye' ? emulsion.image.couplerRatio ?? 0 : 0))
  }, 0)

const allCrystals = (emulsion: Emulsion): number[] =>
  emulsion.crystals.map(c => populationLimit({ coverage: c.coveragePerUm2, density: c.densityPerCrystal, spread: c.sizeSpread }).mean)

/** Density the layer reaches when every one of its crystals forms an image. */
export const maxDensity = (emulsion: Emulsion): number => formed(emulsion, allCrystals(emulsion))

/**
 * Density all image layers together add at an exposure given in stops around mid grey, normally developed. Even area, no edge effects.
 * Reversal film forms its image from the crystals that are left over, so it gets clearer with more light.
 */
export function densityAtStops(stock: FilmStock, stops: number): number {
  const H = (8.125 / stock.iso) * 2 ** stops
  let density = 0
  for (const e of stock.emulsions) {
    const developed = 1 - Math.exp(-(stock.process.completion[e.lane] || 3))
    const exposed = populationNumbers(stock, e).map(p => populationResponse(p, H).mean)
    const image = stock.kind.endsWith('reversal') ? allCrystals(e).map((all, i) => Math.max(0, all - exposed[i]!)) : exposed
    density += formed(e, image.map(S => S * developed))
  }
  return density
}

/* ------------------------------------------------------------------ text colour */

/** WCAG relative luminance of `#rgb`, `#rrggbb` or `rgb(r, g, b)`; undefined for anything else. */
export function luminance(css: string): number | undefined {
  const s = css.trim().toLowerCase()
  let channels: number[] | undefined
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s)
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(s)
  const fn = /^rgb\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*\)$/.exec(s)
  if (short) channels = short.slice(1).map(c => parseInt(c + c, 16))
  else if (long) channels = long.slice(1).map(c => parseInt(c, 16))
  else if (fn) channels = fn.slice(1).map(Number)
  if (!channels) return undefined
  const [r, g, b] = channels.map(v => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  return SPACES.srgb.toXyz[3] * r + SPACES.srgb.toXyz[4] * g + SPACES.srgb.toXyz[5] * b
}

export function contrast(a: string, b: string): number {
  const x = luminance(a), y = luminance(b)
  if (x === undefined || y === undefined) return 1
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** The film's second packaging colour if it can be read on the first, otherwise black or white. */
export function readableInk(main: string, preferred?: string): string {
  if (preferred && contrast(main, preferred) >= 4.5) return preferred
  return contrast(main, '#000000') >= contrast(main, '#ffffff') ? '#000000' : '#ffffff'
}

/** Front colour and text colour of the box. A film without packaging gets the colour of its own clear base. */
export function boxColours(stock: FilmStock): { main: string; ink: string } {
  const main = stock.packaging?.colors[0] ?? baseColour(stock)
  return { main, ink: readableInk(main, stock.packaging?.colors[1]) }
}

/* ------------------------------------------------------------------ the box */

/** Band height in box units per unit of density, and the room the bands may take. */
const UNITS_PER_DENSITY = 4.6
const BAND_ROOM = { min: 16, max: 46 }
const room = (density: number): number => Math.min(BAND_ROOM.max, Math.max(BAND_ROOM.min, density * UNITS_PER_DENSITY))

const designs = new WeakMap<FilmStock, BoxDesign>()

/** Everything FilmBox draws. Cached per film object: the shelf asks often. */
export function boxDesign(stock: FilmStock): BoxDesign {
  let design = designs.get(stock)
  if (design) return design
  const front = { ...boxColours(stock), black: false }
  front.black = (luminance(front.main) ?? 1) < 0.02
  const layers = stock.emulsions
  const total = layers.reduce((sum, e) => sum + maxDensity(e), 0) || 1
  if (stock.kind.startsWith('bw')) {
    const base = onGrid(stock.base.dmin)
    const steps = WEDGE_STOPS.map(stops => {
      const image = densityAtStops(stock, stops)
      return colourOfDensity(base.map(d => d + image))
    })
    design = { ...front, arrangement: 'wedge', bands: steps.map(color => ({ color, share: 1 / steps.length })), bandHeight: room(total * 3) }
  } else {
    design = {
      ...front,
      arrangement: 'layers',
      bands: layers.map(e => ({ color: imageColour(e.image.density), share: maxDensity(e) / total })),
      bandHeight: room(total),
    }
  }
  designs.set(stock, design)
  return design
}
