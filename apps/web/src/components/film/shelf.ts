/** Searching, filtering, grouping and moving around on the film shelf. No Vue, no DOM. */
import type { FilmStock } from '@bromsilber/engine/types/film'
import { CLASSICS, familyOf, SHELVES, shelfOf, traitsOf, type Family, type ShelfId, type Trait } from './traits.ts'

export type SpeedRange = 'all' | 'slow' | 'medium' | 'fast'

export interface ShelfFilter {
  query: string
  speed: SpeedRange
  /** A film has to have all of these. */
  traits: Trait[]
  favouritesOnly: boolean
}

export const emptyFilter = (): ShelfFilter => ({ query: '', speed: 'all', traits: [], favouritesOnly: false })

export const isFiltered = (f: ShelfFilter): boolean => f.query.trim() !== '' || f.speed !== 'all' || f.traits.length > 0 || f.favouritesOnly

export const speedRange = (iso: number): Exclude<SpeedRange, 'all'> => (iso <= 100 ? 'slow' : iso <= 400 ? 'medium' : 'fast')

/** Lower case, without accents, hyphens and spaces: "trix" finds Tri-X, "portra400" finds Portra 400. */
export const fold = (s: string): string => s.normalize('NFKD').toLowerCase().replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '')

/** `about`: the description as it is shown, which may be a translation. */
export function matches(film: FilmStock, query: string, about = film.description ?? ''): boolean {
  const haystack = fold([film.name, film.maker ?? '', film.process.id, `iso${film.iso}`, about].join(' '))
  return query.split(/\s+/).map(fold).filter(Boolean).every(word => haystack.includes(word))
}

export interface ShelfGroup {
  id: ShelfId
  films: FilmStock[]
}

/** The shelves with the films that pass the filter; empty shelves are left out. Films stand by maker, then speed; the classics in their own order. */
export function arrange(
  films: FilmStock[], filter: ShelfFilter, isOwn: (id: string) => boolean, favourites: string[],
  about?: (film: FilmStock) => string,
): ShelfGroup[] {
  const kept = films.filter(film =>
    matches(film, filter.query, about?.(film))
    && (filter.speed === 'all' || speedRange(film.iso) === filter.speed)
    && (!filter.favouritesOnly || favourites.includes(film.id))
    && filter.traits.every(t => traitsOf(film).includes(t)))
  return SHELVES.map(id => ({
    id,
    films: kept
      .filter(film => shelfOf(film, isOwn(film.id)) === id)
      .sort((a, b) => (id === 'classic' ? CLASSICS.indexOf(a.id) - CLASSICS.indexOf(b.id) : 0) || (a.maker ?? '').localeCompare(b.maker ?? '') || a.iso - b.iso || a.name.localeCompare(b.name)),
  })).filter(group => group.films.length)
}

/** The first `count` boxes, shelf by shelf from the top. */
export function firstBoxes(groups: ShelfGroup[], count: number): ShelfGroup[] {
  const out: ShelfGroup[] = []
  for (const group of groups) {
    if (count <= 0) break
    out.push(group.films.length <= count ? group : { id: group.id, films: group.films.slice(0, count) })
    count -= group.films.length
  }
  return out
}

/**
 * Films worth a try instead of the loaded one: favourites and recently used first, then the closest relatives (same family,
 * nearest speed), and always a few very different ones, because that is where the surprises are.
 */
export function tryOns(films: FilmStock[], loadedId: string | undefined, favourites: string[], recent: string[], isOwn: (id: string) => boolean, count = 6): FilmStock[] {
  const loaded = films.find(f => f.id === loadedId)
  const rest = films.filter(f => f.id !== loadedId)
  const picked: FilmStock[] = []
  const take = (candidates: FilmStock[], limit: number) => {
    for (const film of candidates) {
      if (picked.length >= count || limit <= 0) return
      if (!picked.includes(film)) { picked.push(film); limit-- }
    }
  }
  const byId = (ids: string[]) => ids.flatMap(id => rest.find(f => f.id === id) ?? [])
  const family = (film: FilmStock) => familyOf(film, isOwn(film.id))
  const distance = (film: FilmStock) => Math.abs(Math.log2(film.iso / (loaded?.iso ?? 400)))
  const nearest = [...rest].sort((a, b) => distance(a) - distance(b) || a.name.localeCompare(b.name))

  take(byId(favourites), 2)
  take(byId(recent), 1)
  take(loaded ? nearest.filter(f => family(f) === family(loaded)) : nearest, 2)
  // One film from every other family, then fill up with whatever is closest in speed.
  const families: Family[] = SHELVES.filter(id => id !== 'classic')
  for (const id of families) if (!loaded || id !== family(loaded)) take(nearest.filter(f => family(f) === id && !picked.includes(f)), picked.some(f => family(f) === id) ? 0 : 1)
  take(nearest, count)
  return picked
}

/**
 * Where the focus goes on a grid of shelves. `sizes`: films per shelf, `columns`: boxes per row, `index`: position counted
 * over all shelves. Up and down keep the column, also from one shelf to the next.
 */
export function move(key: string, index: number, sizes: number[], columns: number, ctrl = false): number {
  const total = sizes.reduce((a, b) => a + b, 0)
  const rows: number[][] = []
  const shelfStarts: number[] = []
  let at = 0
  for (const size of sizes) {
    shelfStarts.push(at)
    for (let i = 0; i < size; i += columns) rows.push(Array.from({ length: Math.min(columns, size - i) }, (_, k) => at + i + k))
    at += size
  }
  const row = rows.findIndex(r => r.includes(index))
  if (row < 0) return 0
  const column = rows[row]!.indexOf(index)
  const inRow = (r: number) => rows[r]![Math.min(column, rows[r]!.length - 1)]!
  switch (key) {
    case 'ArrowLeft': return Math.max(0, index - 1)
    case 'ArrowRight': return Math.min(total - 1, index + 1)
    case 'ArrowUp': return row > 0 ? inRow(row - 1) : index
    case 'ArrowDown': return row < rows.length - 1 ? inRow(row + 1) : index
    case 'Home': return ctrl ? 0 : rows[row]![0]!
    case 'End': return ctrl ? total - 1 : rows[row]!.at(-1)!
    case 'PageUp': return [...shelfStarts].reverse().find(s => s < index) ?? 0
    case 'PageDown': return shelfStarts.find(s => s > index) ?? index
    default: return index
  }
}
