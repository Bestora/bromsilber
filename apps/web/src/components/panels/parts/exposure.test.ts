import { describe, expect, it } from 'vitest'
import { listFilters } from '@bromsilber/engine/spectral/library'
import { sampleBlackAndWhite, sampleNegative } from '@bromsilber/engine/testing/sample-films'
import { exposureTimes, filtersFor, filterStops, LENS_FILTERS, nominalIso, ratedIso, reciprocity, tints } from './exposure.ts'
import { filterColor } from './filterColor.ts'

describe('rated speed', () => {
  it('halves for every stop of extra light', () => {
    expect(ratedIso(400, 0)).toBe(400)
    expect(ratedIso(400, 1)).toBe(200)
    expect(ratedIso(400, -2)).toBe(1600)
    expect(ratedIso(400, 1 / 3)).toBe(320)
  })
  it('answers with numbers from the ISO series', () => {
    expect(nominalIso(397)).toBe(400)
    expect(nominalIso(6.3)).toBe(6)
    expect(nominalIso(12.4)).toBe(12)
    expect(nominalIso(50.4)).toBe(50)
    expect(nominalIso(6400)).toBe(6400)
    expect(nominalIso(0)).toBe(0)
  })
})

describe('filters on the lens', () => {
  const byCode = (code: string) => LENS_FILTERS.find(f => f.code === code)!
  const [yellow, orange, red, deepRed] = ['8', '21', '25', '29'].map(byCode)
  it('are the filters the engine lists, all of them known to the panel', () => {
    expect(LENS_FILTERS.map(f => f.id).sort()).toEqual(listFilters().map(f => f.id).sort())
    expect(LENS_FILTERS.filter(f => !f.key)).toEqual([])
  })
  it('offers contrast filters for black and white and conversion filters for colour, and the rest on request', () => {
    expect(filtersFor(sampleBlackAndWhite).map(f => f.code)).toEqual(['8', '15', '21', '25', '29', '11', '58', '47'])
    expect(filtersFor(sampleNegative).map(f => f.code)).toEqual(['85B', '80A', '81A'])
    expect(filtersFor(sampleNegative, 'wratten_25').map(f => f.code)).toEqual(['85B', '80A', '81A', '25'])
    const all = filtersFor(sampleNegative, 'wratten_25', true)
    expect(all).toHaveLength(LENS_FILTERS.length)
    expect(all.slice(0, 3).map(f => f.code)).toEqual(['85B', '80A', '81A'])
  })
  it('has filter factors close to the published ones', () => {
    expect(filterStops(sampleBlackAndWhite, yellow!)).toBeGreaterThan(0.5)
    expect(filterStops(sampleBlackAndWhite, yellow!)).toBeLessThan(1.3)
    expect(filterStops(sampleBlackAndWhite, orange!)).toBeGreaterThan(filterStops(sampleBlackAndWhite, yellow!))
    expect(filterStops(sampleBlackAndWhite, red!)).toBeGreaterThan(filterStops(sampleBlackAndWhite, orange!))
    expect(filterStops(sampleBlackAndWhite, deepRed!)).toBeGreaterThan(filterStops(sampleBlackAndWhite, red!))
    expect(filterStops(sampleNegative, byCode('81A'))).toBeCloseTo(1 / 3, 0)
  })
  it('counts a contrast filter on colour film as a light meter reads it', () => {
    expect(tints(sampleNegative, red!)).toBe(true)
    expect(tints(sampleNegative, byCode('85B'))).toBe(false)
    expect(tints(sampleBlackAndWhite, red!)).toBe(false)
    // The green layer sees next to nothing through red glass, the red layer everything: a meter reads about 3 stops.
    expect(filterStops(sampleNegative, red!)).toBeGreaterThan(2)
    expect(filterStops(sampleNegative, red!)).toBeLessThan(4)
  })
  it('shows each glass in its own colour', () => {
    const rgb = (id: string) => filterColor(id).match(/\d+/g)!.map(Number)
    const [r, g, b] = rgb('wratten_25')
    expect(r).toBeGreaterThan(150)
    expect(g).toBeLessThan(60)
    expect(b).toBeLessThan(60)
    const blue = rgb('wratten_80a')
    expect(blue[2]).toBeGreaterThan(blue[0])
  })
})

describe('reciprocity failure', () => {
  it('is nothing at snapshot speeds and grows with the time', () => {
    expect(reciprocity(sampleNegative, 1 / 250).stops).toBeLessThan(0.02)
    const long = reciprocity(sampleNegative, 30).stops
    const longer = reciprocity(sampleNegative, 600).stops
    expect(long).toBeGreaterThan(0.02)
    expect(longer).toBeGreaterThan(long)
  })
  it('has no time, no loss', () => expect(reciprocity(sampleNegative, 0)).toEqual({ stops: 0, spread: 0 }))
})

describe('exposure times', () => {
  it('puts the camera time in its place without doubling one that is there', () => {
    const times = exposureTimes(1 / 500, 1, undefined)
    expect(times.filter(t => t === 1)).toHaveLength(1)
    expect(times.indexOf(1 / 500)).toBe(times.indexOf(1 / 1000) + 1)
  })
})
