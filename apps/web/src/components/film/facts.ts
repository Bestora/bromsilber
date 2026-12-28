/** Numbers and words about one film for its data sheet. */
import type { FilmStock } from '@bromsilber/engine/types/film'

export type FitLevel = 'veryClose' | 'close' | 'rough' | 'loose'

/** How far the simulated curves are from the published ones (root mean square, in density), in words. */
export const fitLevel = (error: number): FitLevel => (error <= 0.03 ? 'veryClose' : error <= 0.07 ? 'close' : error <= 0.15 ? 'rough' : 'loose')

/** A film of your own, starting as a copy of this one. The id is made unique by the library when it is saved. */
export function variationOf(film: FilmStock, name: string): FilmStock {
  const copy = JSON.parse(JSON.stringify(film)) as FilmStock
  copy.id = `${film.id}-variation`
  copy.name = name
  // Nobody else made it: neither the maker nor the edge print of the original belong on its box.
  delete copy.maker
  if (copy.packaging) copy.packaging.edgeText = name.toUpperCase()
  delete copy.packaging?.dx
  // The copy will be changed by hand: it is no longer a measured film.
  copy.provenance = { origin: 'derived', notes: `Copy of ${film.name}`, license: film.provenance?.license }
  return copy
}

export const fileName = (film: FilmStock): string => `${film.id.replace(/[^a-z0-9-]+/gi, '-')}.film.json`

/**
 * The film that takes the place of one that is being deleted: the usual one for new photos if it stays, else the first choice
 * that is there.
 */
export function replacementFor(deleted: string, films: FilmStock[], usual: string): string | undefined {
  const others = films.filter(f => f.id !== deleted).map(f => f.id)
  return [usual, 'kodak-portra-400'].find(id => others.includes(id)) ?? others[0]
}

/** Which light a lane mainly sees, from where its sensitivity peaks. */
export function layerColour(sensitivity: [number, number][], kind: FilmStock['kind']): 'blue' | 'green' | 'red' | 'pan' {
  if (kind.startsWith('bw')) return 'pan'
  const [peak] = sensitivity.reduce((best, p) => (p[1] > best[1] ? p : best))
  return peak < 500 ? 'blue' : peak < 590 ? 'green' : 'red'
}

/** Curve for the sensitivity graph: relative to its own peak (only the shape is meaningful), cut 4 decades below it. */
export function relativeSensitivity(points: [number, number][]): [number, number][] {
  const peak = Math.max(...points.map(p => p[1]))
  return points.map(([nm, s]) => [nm, Math.max(-4, s - peak)])
}

/** "1.8 billion" or "60 million": the number and which word goes with it. */
export function bigCount(n: number): { unit: 'billion' | 'million'; value: number; digits: number } {
  const unit = n >= 0.95e9 ? 'billion' : 'million'
  const value = n / (unit === 'billion' ? 1e9 : 1e6)
  return { unit, value, digits: value >= 20 ? 0 : 1 }
}
