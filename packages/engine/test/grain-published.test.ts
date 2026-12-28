/** The fitted films have the grain their data sheets publish. */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compileFilm } from '../src/film/compile.ts'
import { granularityOf } from '../src/film/curves.ts'
import { sensitometryShutter, type Datasheet } from '../src/film/fit.ts'
import type { FilmStock } from '../src/types/film.ts'

const data = new URL('../../../data/', import.meta.url)
const read = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, data), 'utf8')) as T

// Colour sheets with per-channel granularity curves are left out: their single number is the green record, not visual density.
const measured = readdirSync(new URL('films/', data))
  .filter(f => f.endsWith('.json') && existsSync(new URL(`datasheets/${f}`, data)))
  .map(f => ({ stock: read<FilmStock>(`films/${f}`), sheet: read<Datasheet>(`datasheets/${f}`) }))
  .filter(({ sheet }) => sheet.granularity?.rms != null && !(sheet.kind !== 'bw-negative' && sheet.granularity.rmsVsLogH))

describe('published RMS granularity', () => {
  it.each(measured.map(m => [m.stock.id, m] as const))('%s', (_, { stock, sheet }) => {
    const film = compileFilm(stock, { development: { pushStops: 0, celsiusOffset: 0, agitation: 'normal' }, shutterS: sensitometryShutter(sheet) })
    expect(Math.abs(granularityOf(film) / sheet.granularity!.rms! - 1)).toBeLessThan(0.08)
  })
})
