import { describe, expect, it } from 'vitest'
import { sampleNegative } from '@bromsilber/engine/testing/sample-films'
import type { FilmStock } from '@bromsilber/engine/types/film'
import films from '../../../../../data/films/index.ts'
import { axisStops, estimatesOf, loadSheets, ownSheet, publishedCurves, trustOf } from './datasheet.ts'

const builtIn = (id: string) => (films as FilmStock[]).find(f => f.id === id)!

describe('published numbers', () => {
  it('draws the curves of a fitted film, one line per channel', async () => {
    for (const [id, lines] of [['kodak-portra-400', ['red', 'green', 'blue']], ['kodak-tri-x-400', ['visual']]] as const) {
      const film = builtIn(id)
      const sheet = ownSheet(film, await loadSheets(film))!
      const curves = await publishedCurves(film, sheet, channel => channel)
      expect(curves.map(c => c.id)).toEqual(lines)
      for (const { points } of curves) {
        expect(points.length).toBeGreaterThan(20)
        expect(points.every(([x, d]) => Number.isFinite(x) && d >= 0 && d < 5)).toBe(true)
      }
    }
  })
  it('claims no published numbers for a film built from another one', async () => {
    const film = builtIn('mittagsglut-50d')
    const sheets = await loadSheets(film)
    expect(sheets).not.toEqual([])
    expect(ownSheet(film, sheets)).toBeUndefined()
    expect(await loadSheets(sampleNegative)).toEqual([])
  })
  it('says what was filled in', async () => {
    const [portra] = await loadSheets(builtIn('kodak-portra-400'))
    expect(estimatesOf(portra!)).toEqual(['dyes', 'grainIndex', 'crystals'])
    const [triX] = await loadSheets(builtIn('kodak-tri-x-400'))
    expect(estimatesOf(triX!)).toEqual(['crystals'])
  })
  it('reads the shift of the exposure axis and the trust from the film', () => {
    const film: FilmStock = { ...sampleNegative, provenance: { origin: 'fitted', notes: 'Exposure axis moved by -0.30 log H so that …' } }
    expect(axisStops(film)).toBeCloseTo(-1, 1)
    expect(axisStops(sampleNegative)).toBe(0)
    expect(trustOf(film)).toBeUndefined()
    expect(trustOf({ ...film, provenance: { ...film.provenance!, confidence: 'low' } as FilmStock['provenance'] })).toBe('low')
  })
})
