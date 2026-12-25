/**
 * Refits the colour matrix of every scanner and writes it into data/scanners:  node packages/engine/src/scan/optimise.run.ts
 * To be run again when the films used here, the tone curve or a scanner's light or sensors change.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { compileFilm } from '../film/compile.ts'
import { neutralScale } from '../film/neutral.ts'
import type { FilmStock } from '../types/film.ts'
import { fitMatrix, type FitFilm } from './optimise.ts'
import { scanners } from './scanners.ts'

const DATA = new URL('../../../../data/', import.meta.url)
/** Colour negative films people know, soft and saturated, daylight and tungsten. */
const FILMS = [
  'kodak-portra-160', 'kodak-portra-400', 'kodak-gold-200', 'kodak-ektar-100', 'kodak-ultramax-400',
  'fuji-c200', 'fuji-superia-x-tra-400', 'fuji-pro-400h', 'kodak-vision3-250d-5207', 'kodak-vision3-500t-5219',
]

const films: FitFilm[] = FILMS.map(id => {
  const stock = JSON.parse(readFileSync(new URL(`films/${id}.json`, DATA), 'utf8')) as FilmStock
  const film = compileFilm(stock, { development: { pushStops: 0, celsiusOffset: 0, agitation: 'normal' }, shutterS: 0.008 })
  return { film, neutral: neutralScale(film) }
})

for (const scanner of scanners) {
  const { matrix, errors } = fitMatrix({ ...scanner, matrix: undefined }, films)
  const rounded = matrix.map(v => Math.round(v * 1e4) / 1e4)
  const path = new URL(`scanners/${scanner.id}.json`, DATA)
  writeFileSync(path, readFileSync(path, 'utf8').replace(/"matrix": \[[^\]]*\]/, `"matrix": [${rounded.join(', ')}]`))
  console.log(scanner.id.padEnd(14), 'matrix', rounded.join(' '), '| mean ΔE per film', errors.map(e => e.toFixed(1)).join(' '))
}
