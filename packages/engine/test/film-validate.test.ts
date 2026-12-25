import { describe, expect, it } from 'vitest'
import { describeFilm, validateFilm } from '../src/film/validate.ts'
import { readDensity, spectralDensity } from '../src/film/density.ts'
import { GRID } from '../src/spectral/grid.ts'
import { sampleBlackAndWhite, sampleNegative, SAMPLE_FILMS } from '../src/testing/sample-films.ts'
import type { FilmStock } from '../src/types/film.ts'

/** A film with one thing changed, and the issues found for it. */
function broken(change: (f: FilmStock) => void, base = sampleNegative) {
  const f = structuredClone(base)
  change(f)
  return validateFilm(f)
}

describe('validateFilm', () => {
  it('accepts the sample films', () => {
    for (const f of SAMPLE_FILMS) expect(validateFilm(f), f.id).toEqual([])
  })

  const errors: [string, string, (f: FilmStock) => void][] = [
    ['impossible quantum efficiency', 'emulsions[0].crystals[0].quantumEfficiency', f => { f.emulsions[0].crystals[0].quantumEfficiency = 1.3 }],
    ['crystals that do not fit', 'emulsions[0].crystals', f => { f.emulsions[0].crystals[0].coveragePerUm2 = 100 }],
    ['a crystal thicker than the layer', 'emulsions[0].crystals[0].diameterUm', f => { Object.assign(f.emulsions[0].crystals[0], { diameterUm: 8, aspectRatio: 1, coveragePerUm2: 0.001 }) }],
    ['threshold below one photon', 'emulsions[1].crystals[0].threshold', f => { f.emulsions[1].crystals[0].threshold = 0.5 }],
    ['absurd size spread', 'emulsions[1].crystals[0].sizeSpread', f => { f.emulsions[1].crystals[0].sizeSpread = 2 }],
    ['a lane used twice', 'emulsions[1].lane', f => { f.emulsions[1].lane = f.emulsions[0].lane }],
    ['no sensitivity where light is', 'emulsions[0].sensitivity', f => { f.emulsions[0].sensitivity = [[800, 0], [900, -1]] }],
    ['missing D-min', 'base.dmin', f => { f.base.dmin = [] }],
    ['four populations', 'emulsions[0].crystals', f => { const c = f.emulsions[0].crystals; c.push({ ...c[0], coveragePerUm2: 0.01 }) }],
    ['negative coverage', 'emulsions[2].crystals[1].coveragePerUm2', f => { f.emulsions[2].crystals[1].coveragePerUm2 = -1 }],
    ['not a number', 'iso', f => { f.iso = NaN }],
    ['negative dye density', 'emulsions[0].image.density', f => { f.emulsions[0].image.density = [[400, -0.1], [500, 1]] }],
    ['a layer that never develops', 'process.completion[0]', f => { f.process.completion[0] = 0 }],
    ['a negative coupler ratio', 'emulsions[0].image.couplerRatio', f => { f.emulsions[0].image.couplerRatio = -1 }],
    ['an unknown kind of development', 'process.development', f => { f.process.development = 'physical' as never }],
    ['an induction period as long as the process', 'process.inductionMinutes', f => { f.process.inductionMinutes = f.process.minutes }],
    ['slower development of strong exposures', 'process.exposureGain', f => { f.process.exposureGain = -0.5 }],
  ]
  for (const [what, path, change] of errors) {
    it(`reports ${what}`, () => {
      const found = broken(change).filter(i => i.severity === 'error')
      expect(found.map(i => i.path)).toContain(path)
      for (const i of found) expect(i.message.length).toBeGreaterThan(10)
    })
  }

  it('ignores a coupler next to silver, and says so', () => {
    const found = broken(f => { f.emulsions[0].image.couplerRatio = 2 }, sampleBlackAndWhite)
    expect(found.map(i => [i.severity, i.path])).toEqual([['warning', 'emulsions[0].image.couplerRatio']])
  })

  it('looks at the sensitivity between the points of the curve', () => {
    expect(broken(f => { f.emulsions[0].sensitivity = [[350, 0], [750, 0]] }, sampleBlackAndWhite)).toEqual([])
    const ultraviolet = broken(f => { f.emulsions[0].sensitivity = [[300, 2], [370, 2], [400, 0], [700, 0]] }, sampleBlackAndWhite)
    expect(ultraviolet.map(i => i.severity)).toEqual(['warning'])
  })

  it('knows that chromogenic black-and-white film forms dye', () => {
    const chromogenic = broken(f => { f.kind = 'bw-negative'; f.process.id = 'C-41'; f.emulsions = [{ ...f.emulsions[2], lane: 0 }] })
    expect(chromogenic).toEqual([])
  })

  it('warns when the box speed does not fit the crystals', () => {
    const slow = broken(f => { f.iso = 25600 })
    expect(slow.every(i => i.severity === 'warning')).toBe(true)
    expect(slow[0].message).toMatch(/slower than its box speed/)
    expect(broken(f => { f.iso = 0.5 })[0].message).toMatch(/faster than its box speed/)
  })
})

describe('describeFilm', () => {
  it('weighs the silver and counts the crystals', () => {
    const f = structuredClone(sampleBlackAndWhite)
    Object.assign(f.emulsions[0], { crystals: [{ ...f.emulsions[0].crystals[0], habit: 'tabular', coveragePerUm2: 5, diameterUm: 1, aspectRatio: 10, sizeSpread: 0, quantumEfficiency: 0.05 }] })
    const d = describeFilm(f)
    // 5 discs of 1 µm × 0.1 µm per µm² = 0.393 µm of AgBr, 6.473 g/cm³ with 57.4 % silver.
    const volume = 5 * (Math.PI / 4) * 0.1
    expect(d.silverGm2).toBeCloseTo(volume * 6.473 * (107.87 / 187.77), 2)
    expect(d.emulsions[0].volumeFraction).toBeCloseTo(volume / 12, 6)
    expect(d.crystalsPerUm2).toBe(5)
    expect(d.crystalsPerFrame).toBe(5 * 36000 * 24000)
    expect(d.emulsionThicknessUm).toBe(12)
    // Mid grey of an ISO 400 film is 8.125/400 lux·s; a panchromatic layer counts very roughly 7000 photons per µm² and lux·s.
    const photons = d.emulsions[0].populations[0].photonsAtMidGrey
    expect(photons).toBeGreaterThan((8.125 / 400) * 4000 * 0.05 * (Math.PI / 4))
    expect(photons).toBeLessThan((8.125 / 400) * 11000 * 0.05 * (Math.PI / 4))
  })
})

describe('density', () => {
  it('adds dyes to D-min and reads them like a densitometer', () => {
    const flat = (v: number) => new Float64Array(GRID.length).fill(v)
    const film = { dminGrid: flat(0.2), dyesGrid: [flat(1), flat(0.5), flat(0), flat(0)] }
    const d = spectralDensity(film, [0.8, 0.4, 0, 0])
    expect(d[0]).toBeCloseTo(0.2 + 0.8 + 0.2, 12)
    for (const channel of readDensity(d, 'status-M')) expect(channel).toBeCloseTo(1.2, 10)
  })
})
