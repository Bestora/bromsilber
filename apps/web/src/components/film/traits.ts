/** What a film is like, derived from how it is built. Used to sort the shelf, filter it and pick films to compare. */
import { compileFilm } from '@bromsilber/engine/film/compile'
import { granularityOf } from '@bromsilber/engine/film/curves'
import type { FilmKind, FilmStock } from '@bromsilber/engine/types/film'
import { FORMAT_MM, type FilmFormat } from '@bromsilber/engine/types/recipe'
import { builtInFilms } from '../../stores/data.ts'

/** What kind of film it is. `special`: films nobody can buy, invented by us. */
export type Family = 'negative' | 'slide' | 'bw' | 'cinema' | 'instant' | 'special' | 'own'
export type ShelfId = 'classic' | Family
/** Order of the shelves from top to bottom. */
export const SHELVES: ShelfId[] = ['classic', 'negative', 'slide', 'bw', 'cinema', 'instant', 'special', 'own']

/** The films people know by name even if they never loaded one, in the order they stand on the uppermost shelf. */
export const CLASSICS = [
  'kodak-portra-400', 'kodak-tri-x-400', 'kodachrome-64', 'fuji-velvia-50', 'ilford-hp5-plus', 'cinestill-800t', 'kodak-gold-200', 'kodak-ektar-100',
  'fuji-superia-x-tra-400', 'fuji-provia-100f', 'agfapan-apx-100', 'kodak-plus-x-125', 'fuji-neopan-1600', 'ilford-delta-3200', 'kodak-ektachrome-100d', 'polaroid-600',
]

export type Trait = 'fine' | 'coarse' | 'tungsten' | 'glow' | 'infrared'
export const TRAITS: Trait[] = ['fine', 'coarse', 'tungsten', 'glow', 'infrared']

/** Sensitive beyond what the eye sees: some layer still has at least a tenth of its peak at 720 nm or further out. */
export const isInfrared = (film: FilmStock): boolean =>
  film.emulsions.some(e => {
    const peak = Math.max(...e.sensitivity.map(p => p[1]))
    return e.sensitivity.some(([nm, s]) => nm >= 720 && s - peak > -1)
  })

/** Sold or once sold under this name by somebody else. */
const isReal = (film: FilmStock): boolean => film.maker !== undefined && !/bromsilber/i.test(film.maker)

export function familyOf(film: FilmStock, own: boolean): Family {
  if (own) return 'own'
  // Films built from another one can be real ones (CineStill cuts Kodak's cinema film); ours carry our own name.
  const invented = film.provenance !== undefined && film.provenance.origin !== 'fitted' && !isReal(film)
  if (film.process.id === 'instant') return 'instant'
  if (invented) return 'special'
  if (film.process.id.startsWith('ECN') || film.process.id.startsWith('ECP')) return 'cinema'
  if (film.kind === 'color-negative') return 'negative'
  return film.kind === 'color-reversal' ? 'slide' : 'bw'
}

/** What to call it: an instant print is no slide, although it is developed like one. The Type 55 negative stays a negative. */
export const kindOf = (film: FilmStock): FilmKind | 'instant' => (film.process.id === 'instant' && film.kind.endsWith('reversal') ? 'instant' : film.kind)

/** Every film stands on one shelf: the classics together, all others with their family. */
export const shelfOf = (film: FilmStock, own: boolean): ShelfId => (!own && CLASSICS.includes(film.id) ? 'classic' : familyOf(film, own))

const grains = new WeakMap<FilmStock, number>()

/** RMS granularity ×1000 as the data sheet shows it: the engine's measurement on the film, normally developed. */
export function grainOf(film: FilmStock): number {
  let grain = grains.get(film)
  if (grain === undefined) {
    grain = granularityOf(compileFilm(film, { development: { pushStops: 0, celsiusOffset: 0, agitation: 'normal' }, shutterS: 1 / 125 }))
    grains.set(film, grain)
  }
  return grain
}

export interface GrainLimits {
  /** RMS up to which grain is called fine. */
  fine: number
  /** RMS from which it is called coarse. */
  coarse: number
}

/** "Fine" and "coarse" are relative: the finest third and the coarsest quarter of the films at hand. */
export function grainLimits(rms: number[]): GrainLimits {
  const sorted = [...rms].sort((a, b) => a - b)
  const at = (share: number) => sorted[Math.round(share * (sorted.length - 1))]!
  return { fine: at(1 / 3), coarse: at(3 / 4) }
}

/** Set by the films that come with the app, so that own films do not move the words. Measured when first asked for. */
let libraryLimits: GrainLimits | undefined
const limits = (): GrainLimits => (libraryLimits ??= grainLimits(builtInFilms.map(grainOf)))

const cache = new WeakMap<FilmStock, Trait[]>()

export function traitsOf(film: FilmStock): Trait[] {
  let traits = cache.get(film)
  if (!traits) {
    const grain = grainOf(film)
    const glow = film.halation.gain.reduce((a, b) => a + b, 0)
    traits = [
      ...(grain <= limits().fine ? ['fine' as const] : []),
      ...(grain >= limits().coarse ? ['coarse' as const] : []),
      ...(film.balanceKelvin < 4500 ? ['tungsten' as const] : []),
      ...(glow >= 0.1 ? ['glow' as const] : []),
      ...(isInfrared(film) ? ['infrared' as const] : []),
    ]
    cache.set(film, traits)
  }
  return traits
}

/** Silver halide crystals that lie on one frame of this format. */
export function crystalsOnFrame(film: FilmStock, format: FilmFormat): number {
  const perUm2 = film.emulsions.reduce((sum, e) => sum + e.crystals.reduce((s, c) => s + c.coveragePerUm2, 0), 0)
  const [width, height] = FORMAT_MM[format]
  return perUm2 * width * height * 1e6
}

/** How much finer grain looks on this format than on 35 mm when both fill the same print: the square root of the area ratio. */
export function grainGain(format: FilmFormat): number {
  const [w, h] = FORMAT_MM[format]
  return Math.sqrt((w * h) / (36 * 24))
}
