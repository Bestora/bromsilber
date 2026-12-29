/** Everything about recipes that is plain logic: defaults, deep merge, what a change of film does to the rest. */
import { usualPaper } from '@bromsilber/engine/print/pairing'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { SourceExif } from '@bromsilber/engine/types/image'
import type { PaperStock } from '@bromsilber/engine/types/paper'
import { mainFormat, type DevelopmentSettings, type ExposureSettings, type Recipe } from '@bromsilber/engine/types/recipe'
import type { DeepPartial } from '../contracts.ts'

export type OutputMode = Recipe['output']['mode']

export interface RecipeContext {
  seed?: number
  /** Metered exposure compensation in stops. */
  ev?: number
  exif?: SourceExif
  papers?: PaperStock[]
}

export const DEFAULT_SCANNER = 'minilab'

/** A stable number from a string (FNV-1a), so that a photo always gets the same crystals. */
export function seedFrom(id: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193)
  return hash >>> 0
}

/** Metering is not more precise than a sixth of a stop, and a round number reads better on the dial. */
export const roundEv = (ev: number): number => Math.round(ev * 6) / 6

const isBw = (film: FilmStock) => film.kind.startsWith('bw')
const isReversal = (film: FilmStock) => film.kind.endsWith('reversal')

/** Reversal paper makes prints from slides: more light, less dye. */
const printsPositives = (paper: PaperStock): boolean => {
  const curve = paper.emulsions[0]?.curve
  return !!curve && curve[0][1] > curve[curve.length - 1][1]
}

/** Papers that can print this negative. Slides are not printed here. */
export function papersFor(film: FilmStock, papers: PaperStock[]): PaperStock[] {
  if (isReversal(film)) return []
  return papers.filter(p => (p.kind === 'bw-paper') === isBw(film) && !printsPositives(p))
}

const preferredPaper = (film: FilmStock, papers: PaperStock[]) => usualPaper(film, papersFor(film, papers))

/**
 * The usual way to look at each kind of film: slides on the light table, black and white printed in the darkroom (scanned when
 * there is no paper), colour negative scanned, cine negative printed on print film.
 */
export function defaultMode(film: FilmStock, papers: PaperStock[] = []): OutputMode {
  // An instant print is looked at as it is. A slide is made for a dark room: on a screen it is dark and dull, so it opens as the scan a lab hands out.
  if (isReversal(film)) return film.process.id === 'instant' ? 'direct' : 'scan'
  const paper = preferredPaper(film, papers)
  if (!paper) return 'scan'
  return isBw(film) || paper.kind === 'print-film' ? 'print' : 'scan'
}

export function defaultOutput(mode: OutputMode, film: FilmStock, papers: PaperStock[] = []): Recipe['output'] {
  if (mode === 'direct') return { mode, view: 'lightbox', brightness: 0 }
  if (mode === 'print') {
    const paper = preferredPaper(film, papers)
    return { mode, paperId: paper?.id ?? '', exposure: 0, filters: [0, 0, 0], ...(paper?.kind === 'bw-paper' && paper.emulsions.length > 1 ? { grade: 2 } : {}) }
  }
  return { mode, scannerId: DEFAULT_SCANNER, inversion: 'profiled', brightness: 0, contrast: 1, balance: [0, 0, 0], black: 0, white: 1 }
}

export function defaultExposure({ ev = 0, exif }: Pick<RecipeContext, 'ev' | 'exif'>): ExposureSettings {
  // Scene light is corrected to the film's balance by default, as a lens filter would: most digital photos are not made for tungsten film.
  return { ev: roundEv(ev), white: 'corrected', ...(exif?.shutterS ? { shutterS: exif.shutterS } : {}) }
}

export function defaultDevelopment(film: FilmStock): DevelopmentSettings {
  const developerId = isBw(film) ? film.process.developer : undefined
  return { pushStops: 0, celsiusOffset: 0, agitation: film.process.id === 'BW' ? 'normal' : 'continuous', ...(developerId ? { developerId } : {}) }
}

export function defaultRecipe(film: FilmStock, context: RecipeContext = {}): Recipe {
  return {
    schema: 'recipe/1',
    filmId: film.id,
    frame: { format: mainFormat(film) },
    exposure: defaultExposure(context),
    development: defaultDevelopment(film),
    output: defaultOutput(defaultMode(film, context.papers), film, context.papers),
    seed: context.seed ?? 1,
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Plain JSON copy. Recipes are JSON by definition; this also strips Vue's proxies. */
export const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

/** Objects merge key by key, arrays and values replace, an explicit `undefined` removes the key. Returns a new object. */
export function deepMerge<T>(target: T, patch: DeepPartial<T>): T {
  const out = { ...(target as Record<string, unknown>) }
  for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
    if (value === undefined) delete out[key]
    else if (isObject(value)) out[key] = deepMerge(isObject(out[key]) ? out[key] : {}, value)
    else out[key] = Array.isArray(value) ? copy(value) : value
  }
  return out as T
}

export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => equal(v, b[i]))
  if (!isObject(a) || !isObject(b)) return false
  const keys = Object.keys(a).filter(k => a[k] !== undefined)
  return keys.length === Object.keys(b).filter(k => b[k] !== undefined).length && keys.every(k => equal(a[k], b[k]))
}

export interface MergeContext {
  film: (id: string) => FilmStock | undefined
  papers: PaperStock[]
}

/**
 * A patch applied to a recipe. Two changes pull others with them: a new output mode starts from that mode's defaults, and a new
 * film that cannot be developed or shown the way the old one was gets the defaults of its kind.
 */
export function mergeRecipe(recipe: Recipe, patch: DeepPartial<Recipe>, { film, papers }: MergeContext): Recipe {
  const next = copy(recipe)
  const oldFilm = film(recipe.filmId)
  const newFilm = film(patch.filmId ?? recipe.filmId)

  if (newFilm && patch.filmId && patch.filmId !== recipe.filmId) adaptToFilm(next, oldFilm, newFilm, papers)

  const mode = (patch.output as { mode?: OutputMode } | undefined)?.mode
  if (mode && mode !== next.output.mode && newFilm) next.output = defaultOutput(mode, newFilm, papers)

  return deepMerge(next, patch)
}

/** Keeps every choice that still means something for the new film and replaces the others. Changes `recipe` in place. */
function adaptToFilm(recipe: Recipe, from: FilmStock | undefined, to: FilmStock, papers: PaperStock[]): void {
  const sameFamily = from && isBw(from) === isBw(to) && isReversal(from) === isReversal(to)

  if (!from || from.process.id !== to.process.id) {
    const fresh = defaultDevelopment(to)
    recipe.development = { ...fresh, pushStops: recipe.development.pushStops }
  } else if (isBw(to) && recipe.development.developerId === from.process.developer && to.process.developer) {
    recipe.development.developerId = to.process.developer
  }

  // A film comes in the size it is mainly sold in, unless another size was chosen for the one before. An instant film has no other.
  if (to.process.id === 'instant' || (from && recipe.frame.format === mainFormat(from))) recipe.frame.format = mainFormat(to)

  const output = recipe.output
  const usualBefore = from && defaultMode(from, papers)
  const wasUsual = output.mode === usualBefore
  const untouched = from && usualBefore && equal(output, defaultOutput(usualBefore, from, papers))
  const paperFits = output.mode !== 'print' || papersFor(to, papers).some(p => p.id === output.paperId)
  // Someone who looked at the film the usual way wants the new film's usual way; a deliberate choice stays if it still works.
  // A cinema film is usually seen as a cinema print, a stills negative as a scan: whoever has not touched the output gets that.
  const otherWay = untouched && usualBefore !== defaultMode(to, papers)
  // A slide on the light table is a picture; the negative in its place would be orange and inside out.
  const onTable = from && isReversal(from) && output.mode === 'direct'
  if (!paperFits || (!sameFamily && (wasUsual || onTable || output.mode === 'print')) || otherWay) recipe.output = keepingLocal(defaultOutput(defaultMode(to, papers), to, papers), output)
  // In the darkroom the material that went with the old film makes way for the one that goes with the new.
  else if (from && output.mode === 'print' && output.paperId === preferredPaper(from, papers)?.id) output.paperId = preferredPaper(to, papers)!.id
}

/** Dodging and burning are drawn on one picture: they stay with it when the rest of a print's settings are replaced. */
function keepingLocal(next: Recipe['output'], before: Recipe['output']): Recipe['output'] {
  if (next.mode !== 'print') return next
  delete next.local
  if (before.mode === 'print' && before.local) next.local = before.local
  return next
}

export type RecipeSection = 'exposure' | 'development' | 'output'

export function resetSection(recipe: Recipe, section: RecipeSection | undefined, film: FilmStock, context: RecipeContext): Recipe {
  const next = copy(recipe)
  if (!section || section === 'exposure') next.exposure = defaultExposure(context)
  if (!section || section === 'development') next.development = defaultDevelopment(film)
  if (!section || section === 'output') next.output = defaultOutput(defaultMode(film, context.papers), film, context.papers)
  return next
}

/**
 * The part of a recipe that makes sense on another picture: film, format, exposure compensation, development and output.
 * Crop, rotation, dodging and burning belong to one picture; exposure time and seed to one frame.
 */
export function pasteOnto(target: Recipe, source: Recipe): Recipe {
  const next = copy(target)
  const from = copy(source)
  next.filmId = from.filmId
  next.frame.format = from.frame.format
  next.exposure = { ...from.exposure }
  delete next.exposure.shutterS
  if (target.exposure.shutterS !== undefined) next.exposure.shutterS = target.exposure.shutterS
  next.development = from.development
  next.output = keepingLocal(from.output, next.output)
  return next
}
