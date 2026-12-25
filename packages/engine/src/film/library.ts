/** The films that come with the engine: data/films, written by tools/fit/fit-all.ts. */
import all from '../../../../data/films/index.ts'
import type { FilmStock } from '../types/film.ts'

const stocks = new Map((all as unknown as FilmStock[]).map(s => [s.id, s]))

/** What one needs to choose a film, without its crystals and spectra. */
export type FilmEntry = Pick<FilmStock, 'id' | 'name' | 'maker' | 'description' | 'kind' | 'iso' | 'balanceKelvin' | 'packaging'> & {
  process: string
  /** fitted to measurements, derived from a fitted film, or invented. */
  origin: 'fitted' | 'derived' | 'designed'
}

/** Sorted by name. */
export const films: readonly FilmEntry[] = [...stocks.values()]
  .map(({ id, name, maker, description, kind, iso, balanceKelvin, packaging, process, provenance }) => ({
    id, name, maker, description, kind, iso, balanceKelvin, packaging, process: process.id, origin: provenance?.origin ?? 'designed',
  }))
  .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))

/** A fresh copy of a film, free to be changed. */
export function film(id: string): FilmStock {
  const stock = stocks.get(id)
  if (!stock) throw new Error(`unknown film "${id}"`)
  return structuredClone(stock)
}
