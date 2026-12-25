/** A film by id or from a film file, such as the emulsion lab writes. */
import { readFile } from 'node:fs/promises'
import { film, films } from '@bromsilber/engine/film/library'
import { validateFilm } from '@bromsilber/engine/film/validate'
import type { FilmIssue } from '@bromsilber/engine/contracts'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { CliError, messageOf, usage } from './io.ts'
import { unknown } from './options.ts'

export async function readJson(path: string, what: string): Promise<unknown> {
  let content: string
  try {
    content = await readFile(path, 'utf8')
  } catch (error) {
    throw new CliError(`Cannot read the ${what} "${path}": ${messageOf(error)}`)
  }
  try {
    return JSON.parse(content)
  } catch (error) {
    throw new CliError(`${path} is not valid JSON: ${messageOf(error)}`)
  }
}

const points: [number, number][] = [[0, 0]]
const lanes: [number, number, number, number] = [0, 0, 0, 0]

/** Every entry a film must have; the type checker keeps this list complete. Optional entries are left to `validateFilm`. */
const REQUIRED: FilmStock = {
  schema: 'film/1', id: '', name: '', kind: 'color-negative', iso: 0, balanceKelvin: 0,
  base: { material: 'acetate', thicknessUm: 0, refractiveIndex: 0, dmin: points },
  emulsions: [{
    id: '', label: '', lane: 0, thicknessUm: 0, sensitivity: points,
    crystals: [{
      label: '', coveragePerUm2: 0, diameterUm: 0, sizeSpread: 0, aspectRatio: 0, habit: 'cubic', quantumEfficiency: 0, threshold: 0,
      stateLifetimeS: 0, densityPerCrystal: 0,
    }],
    image: { type: 'dye', name: '', density: points, cloudUm: 0 },
    scatter: { coreUm: 0, wideUm: 0, wideWeight: 0 },
  }],
  process: { id: '', minutes: 0, celsius: 0, completion: lanes, q10: 0, fog: lanes, thresholdGain: 0, exhaustion: 0 },
  interimage: { inhibition: [lanes, lanes, lanes, lanes], diffusionUm: 0, lifetime: 0 },
  halation: { layer: 'none', transmittance: 0, gain: lanes },
}

const ENUMS: Record<string, readonly string[]> = {
  schema: ['film/1'],
  kind: ['color-negative', 'color-reversal', 'bw-negative', 'bw-reversal'],
  habit: ['cubic', 'octahedral', 'tabular', 'irregular'],
  type: ['dye', 'silver'],
}

/** The first place where `value` is not built like `pattern`, so that the physics is never handed holes. */
function shapeProblem(value: unknown, pattern: unknown, path: string, key: string): string | undefined {
  if (Array.isArray(pattern)) {
    if (!Array.isArray(value)) return `${path} must be a list`
    // Pairs and lane vectors have a fixed length.
    const fixed = typeof pattern[0] === 'number' || key === 'inhibition'
    if (fixed && value.length !== pattern.length) return `${path} needs ${pattern.length} entries, not ${value.length}`
    for (let i = 0; i < value.length; i++) {
      const wrong = shapeProblem(value[i], pattern[0], `${path}[${i}]`, '')
      if (wrong) return wrong
    }
  } else if (typeof pattern === 'object') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return `${path || 'the file'} must be an object`
    for (const [name, inner] of Object.entries(pattern as object)) {
      const found = (value as Record<string, unknown>)[name]
      const at = path ? `${path}.${name}` : name
      if (found === undefined) return `${at} is missing`
      const wrong = shapeProblem(found, inner, at, name)
      if (wrong) return wrong
    }
  } else {
    if (typeof value !== typeof pattern) return `${path} must be a ${typeof pattern}`
    if (ENUMS[key] && !ENUMS[key].includes(value as string)) return `${path} must be one of ${ENUMS[key].join(', ')}`
  }
  return undefined
}

/** A film file that has the right shape, with what `validateFilm` thinks of it. */
export async function readFilmFile(path: string): Promise<{ stock: FilmStock; issues: FilmIssue[] }> {
  const json = await readJson(path, 'film file')
  const wrong = shapeProblem(json, REQUIRED, '', '')
  if (wrong) throw new CliError(`${path} is not a film file (film/1): ${wrong}`)
  const stock = json as FilmStock
  return { stock, issues: validateFilm(stock) }
}

export async function loadFilm(spec: string): Promise<FilmStock> {
  if (!spec) throw usage('No film: give --film <id or film.json>')
  if (spec.endsWith('.json')) {
    const { stock, issues } = await readFilmFile(spec)
    const error = issues.find(i => i.severity === 'error')
    if (error) throw new CliError(`${spec} cannot exist: ${error.path}: ${error.message} (see \`bromsilber film check\`)`)
    return stock
  }
  if (!films.some(f => f.id === spec)) throw unknown('film', spec, films.map(f => f.id), 'films')
  return film(spec)
}
