/**
 * The recipe of one photo: the usual way to treat this film, then what the recipe file says, then what the options say.
 * The usual way is the same as in the app (apps/web/src/stores/recipe.ts).
 */
import { developers } from '@bromsilber/engine/film/developers'
import { papers } from '@bromsilber/engine/print/papers'
import { scanners } from '@bromsilber/engine/scan/scanners'
import { listFilters } from '@bromsilber/engine/spectral/library'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { PaperStock } from '@bromsilber/engine/types/paper'
import { FORMAT_MM, type FilmFormat, type Recipe } from '@bromsilber/engine/types/recipe'
import { CliError, usage } from './io.ts'
import { unknown } from './options.ts'

/** What the options may change. */
export interface Choices {
  format?: FilmFormat
  push?: number
  developer?: string
  paper?: string
  grade?: number
  scanner?: string
  view?: 'lightbox' | 'projection'
  seed?: number
}

export type RecipeFile = { [K in keyof Recipe]?: K extends 'schema' | 'filmId' | 'seed' ? Recipe[K] : Record<string, unknown> }

type Check = (value: unknown, path: string) => void

const wrong = (path: string, what: string) => new CliError(`Recipe: ${path} must be ${what}`)
const number: Check = (v, path) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw wrong(path, 'a number') }
const string: Check = (v, path) => { if (typeof v !== 'string') throw wrong(path, 'a text') }
const oneOf = (...values: unknown[]): Check => (v, path) => { if (!values.includes(v)) throw wrong(path, `one of ${values.join(', ')}`) }
const triple: Check = (v, path) => {
  if (!Array.isArray(v) || v.length !== 3) throw wrong(path, 'three numbers')
  v.forEach((x, i) => number(x, `${path}[${i}]`))
}
const object = (fields: Record<string, Check>, required: string[] = []): Check => (v, path) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw wrong(path || 'the file', 'an object')
  const at = (key: string) => (path ? `${path}.${key}` : key)
  for (const key of required) if (!(key in v)) throw new CliError(`Recipe: ${at(key)} is missing`)
  for (const [key, value] of Object.entries(v)) {
    if (!Object.hasOwn(fields, key)) throw new CliError(`Recipe: unknown entry "${at(key)}"`)
    fields[key](value, at(key))
  }
}
const list = (item: Check): Check => (v, path) => {
  if (!Array.isArray(v)) throw wrong(path, 'a list')
  v.forEach((x, i) => item(x, `${path}[${i}]`))
}

const shape = object({
  schema: oneOf('recipe/1'),
  filmId: string,
  seed: number,
  frame: object({
    format: oneOf(...Object.keys(FORMAT_MM)),
    crop: object({ x: number, y: number, width: number, height: number }, ['x', 'y', 'width', 'height']),
    turns: oneOf(0, 1, 2, 3),
  }),
  exposure: object({ ev: number, white: oneOf('film', 'corrected'), warmth: number, tint: number, filterId: string, shutterS: number, vignetteStops: number, lamps: number }),
  development: object({ pushStops: number, celsiusOffset: number, agitation: oneOf('continuous', 'normal', 'reduced', 'stand'), developerId: string, bleachBypass: number }),
  output: object({
    mode: oneOf('scan', 'print', 'direct'),
    scannerId: string, inversion: oneOf('profiled', 'basic'), brightness: number, contrast: number, balance: triple, black: number, white: number, saturation: number,
    paperId: string, exposure: number, filters: triple, grade: number, preflash: number,
    local: list(object({ shape: oneOf('circle', 'gradient'), x: number, y: number, size: number, angle: number, feather: number, stops: number }, ['shape', 'x', 'y', 'size', 'feather', 'stops'])),
    view: oneOf('lightbox', 'projection'),
  }),
})

/** A recipe file may name only what it wants to set. */
export function checkRecipe(json: unknown): RecipeFile {
  shape(json, '')
  return json as RecipeFile
}

/** A stable number from a text (FNV-1a), so that a photo always gets the same crystals. */
export function seedFrom(id: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193)
  return hash >>> 0
}

export const isBw = (film: FilmStock): boolean => film.kind.startsWith('bw')
export const isReversal = (film: FilmStock): boolean => film.kind.endsWith('reversal')

/** Reversal paper makes prints from slides: more light, less dye. */
const printsPositives = (paper: PaperStock): boolean => {
  const curve = paper.emulsions[0].curve
  return curve[0][1] > curve[curve.length - 1][1]
}

/** Negatives go on negative paper, slides on reversal paper; black and white on black and white paper. */
export const paperFits = (film: FilmStock, paper: PaperStock): boolean =>
  (paper.kind === 'bw-paper') === isBw(film) && printsPositives(paper) === isReversal(film)

const multigrade = (paper: PaperStock) => paper.kind === 'bw-paper' && paper.emulsions.length > 1

/** Motion picture negative is printed on print film, stills negative on paper. Slides are not printed unless asked for. */
function usualPaper(film: FilmStock): PaperStock | undefined {
  if (isReversal(film)) return undefined
  const fitting = papers.filter(p => paperFits(film, p))
  const cine = film.process.id.startsWith('ECN')
  return fitting.find(p => (p.kind === 'print-film') === cine) ?? fitting[0]
}

function usualMode(film: FilmStock): 'scan' | 'print' | 'direct' {
  if (isReversal(film)) return 'direct'
  const paper = usualPaper(film)
  return paper && (isBw(film) || paper.kind === 'print-film') ? 'print' : 'scan'
}

function defaultOutput(mode: 'scan' | 'print' | 'direct', film: FilmStock): Record<string, unknown> {
  if (mode === 'direct') return { mode, view: 'lightbox', brightness: 0 }
  if (mode === 'print') return { mode, paperId: usualPaper(film)?.id ?? '', exposure: 0, filters: [0, 0, 0] }
  return { mode, scannerId: 'minilab', inversion: 'profiled', brightness: 0, contrast: 1, balance: [0, 0, 0], black: 0, white: 1 }
}

/** The output of the recipe file, completed, with the options applied. */
function outputOf(film: FilmStock, file: RecipeFile, choices: Choices): Recipe['output'] {
  const given = file.output ?? {}
  const asked = choices.paper ? 'print' : choices.scanner ? 'scan' : choices.view ? 'direct' : undefined
  const fileMode = (given.mode as Recipe['output']['mode'] | undefined) ?? usualMode(film)
  const mode = asked ?? fileMode
  // Settings of another kind of output mean nothing here.
  const output = { ...defaultOutput(mode, film), ...(mode === fileMode ? given : {}), mode }

  if (mode === 'scan') {
    const id = choices.scanner ?? (output as Record<string, unknown>).scannerId as string
    if (!scanners.some(s => s.id === id)) throw unknown('scanner', id, scanners.map(s => s.id), 'scanners')
    Object.assign(output, { scannerId: id })
  }
  if (mode === 'direct' && choices.view) Object.assign(output, { view: choices.view })
  if (mode === 'print') {
    const print = output as Record<string, unknown>
    const id = choices.paper ?? (print.paperId as string)
    const fitting = papers.filter(p => paperFits(film, p)).map(p => p.id)
    const paper = papers.find(p => p.id === id)
    const usable = fitting.length ? `Papers for it: ${fitting.join(', ')}` : 'No paper takes it.'
    if (!id) throw usage(`There is no usual paper for ${film.name}. ${usable}`)
    if (!paper) throw unknown('paper', id, papers.map(p => p.id), 'papers')
    if (!paperFits(film, paper)) throw usage(`${film.name} cannot be printed on ${paper.name}. ${usable}`)
    print.paperId = id
    const grade = choices.grade ?? (print.grade as number | undefined) ?? 2
    if (multigrade(paper)) print.grade = grade
    else if (choices.grade !== undefined) throw usage(`--grade needs variable contrast paper; ${paper.name} has one contrast`)
    else delete print.grade
  } else if (choices.grade !== undefined) throw usage('--grade is for darkroom prints: add --print <paper>')
  return output as unknown as Recipe['output']
}

/**
 * The complete recipe for `film`. `ev` is left at 0 unless the file sets it: the caller meters the photo and adds what was asked for.
 */
export function buildRecipe(film: FilmStock, file: RecipeFile, choices: Choices, seed: number): Recipe {
  const bwDeveloper = isBw(film) ? film.process.developer : undefined
  if (choices.developer && !isBw(film)) throw usage(`--developer is for black and white film; ${film.name} is developed in ${film.process.id}`)

  const development: Recipe['development'] = {
    pushStops: 0,
    celsiusOffset: 0,
    agitation: film.process.id === 'BW' ? 'normal' : 'continuous',
    ...(bwDeveloper ? { developerId: bwDeveloper } : {}),
    ...(file.development as Partial<Recipe['development']>),
  }
  // A recipe made for another film may name a developer that means nothing for this one.
  if (!isBw(film)) delete development.developerId
  if (choices.push !== undefined) development.pushStops = choices.push
  if (choices.developer) development.developerId = choices.developer
  if (development.developerId && !developers.some(d => d.id === development.developerId)) {
    throw unknown('developer', development.developerId, developers.map(d => d.id), 'developers')
  }

  const exposure = { ev: 0, white: 'corrected' as const, ...(file.exposure as Partial<Recipe['exposure']>) }
  if (exposure.filterId && !listFilters().some(f => f.id === exposure.filterId)) {
    throw new CliError(`Recipe: unknown filter "${exposure.filterId}". Filters: ${listFilters().map(f => f.id).join(', ')}`)
  }

  // The paper of a recipe made for another film cannot take this one; then this film gets its usual output.
  const otherFilm = file.filmId !== undefined && file.filmId !== film.id
  const filePaper = papers.find(p => p.id === file.output?.paperId)
  const output = otherFilm && filePaper && !paperFits(film, filePaper) ? undefined : file.output

  return {
    schema: 'recipe/1',
    filmId: film.id,
    frame: { format: '35mm', ...(file.frame as Partial<Recipe['frame']>), ...(choices.format ? { format: choices.format } : {}) },
    exposure,
    development,
    output: outputOf(film, { ...file, output }, choices),
    seed: (choices.seed ?? file.seed ?? seed) >>> 0,
  }
}
