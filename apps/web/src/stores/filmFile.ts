/**
 * Film files, also from strangers: is it complete enough for the physics to look at it, and free of anything but data? Whether it
 * could exist is then the engine's `validateFilm`.
 */
import type { FilmStock } from '@bromsilber/engine/types/film'
import { FORMAT_MM } from '@bromsilber/engine/types/recipe'

type Check = (value: unknown, path: string) => string | undefined

const number: Check = (v, path) => (typeof v === 'number' && Number.isFinite(v) ? undefined : path)
const positive: Check = (v, path) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? undefined : path)
const text: Check = (v, path) => (typeof v === 'string' && v.trim() !== '' && v.length <= 2000 ? undefined : path)
/** Text that may be left out or left empty. */
const optionalText: Check = (v, path) => (v === undefined || (typeof v === 'string' && v.length <= 2000) ? undefined : path)
const oneOf = (...values: string[]): Check => (v, path) => (values.includes(v as string) ? undefined : path)
const list = (item: Check, min: number, max = 10_000): Check => (v, path) => {
  if (!Array.isArray(v) || v.length < min || v.length > max) return path
  for (let i = 0; i < v.length; i++) {
    const wrong = item(v[i], `${path}[${i}]`)
    if (wrong) return wrong
  }
  return undefined
}
const object = (fields: Record<string, Check>): Check => (v, path) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return path || 'file'
  for (const [key, check] of Object.entries(fields)) {
    const wrong = check((v as Record<string, unknown>)[key], path ? `${path}.${key}` : key)
    if (wrong) return wrong
  }
  return undefined
}

const quad = list(number, 4, 4)
const points = list(list(number, 2, 2), 2)

const film = object({
  schema: oneOf('film/1'),
  id: text,
  name: text,
  maker: optionalText,
  description: optionalText,
  kind: oneOf('color-negative', 'color-reversal', 'bw-negative', 'bw-reversal'),
  iso: positive,
  balanceKelvin: positive,
  base: object({ material: oneOf('acetate', 'pet', 'glass', 'paper'), thicknessUm: positive, refractiveIndex: positive, dmin: points }),
  emulsions: list(object({
    id: text,
    label: text,
    lane: oneOf(0 as never, 1 as never, 2 as never, 3 as never),
    thicknessUm: positive,
    sensitivity: points,
    crystals: list(object({
      label: text, coveragePerUm2: positive, diameterUm: positive, sizeSpread: number, aspectRatio: positive,
      habit: oneOf('cubic', 'octahedral', 'tabular', 'irregular'), quantumEfficiency: number, threshold: positive,
      stateLifetimeS: positive, densityPerCrystal: positive,
    }), 1, 3),
    image: object({ type: oneOf('dye', 'silver'), name: text, density: points, cloudUm: number }),
    scatter: object({ coreUm: number, wideUm: number, wideWeight: number }),
  }), 1, 4),
  process: object({ id: text, minutes: positive, celsius: number, completion: quad, q10: positive, fog: quad, thresholdGain: number, exhaustion: number }),
  interimage: object({ inhibition: list(quad, 4, 4), diffusionUm: number, lifetime: positive }),
  halation: object({ layer: oneOf('undercoat', 'remjet', 'dyed-base', 'none'), transmittance: number, gain: quad }),
})

/** The first part of the file that is missing or of the wrong kind, or undefined. */
export const filmShapeProblem = (value: unknown): string | undefined => film(value, '')

const COLOUR = /^(#[0-9a-f]{3,8}|[a-z]+|(rgb|hsl|hwb|lab|lch|oklab|oklch)a?\([\d\s.,%/+-]+\))$/i

/** Box colours are put into styles: only colours get through. */
export function withSafePackaging(stock: FilmStock): FilmStock {
  if (!stock.packaging) return stock
  const { colors, edgeText, dx, format } = stock.packaging
  const safe = (Array.isArray(colors) ? colors : []).filter(c => typeof c === 'string' && COLOUR.test(c.trim())).slice(0, 4)
  return { ...stock, packaging: { colors: safe, ...(typeof edgeText === 'string' ? { edgeText: edgeText.slice(0, 80) } : {}), ...(typeof dx === 'string' ? { dx: dx.slice(0, 8) } : {}), ...(format && Object.hasOwn(FORMAT_MM, format) ? { format } : {}) } }
}

/** `id`, or `id-2`, `id-3` … until it is free. */
export function uniqueId(wanted: string, taken: (id: string) => boolean): string {
  const base = wanted.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'film'
  let id = base
  for (let n = 2; taken(id); n++) id = `${base}-${n}`
  return id
}
