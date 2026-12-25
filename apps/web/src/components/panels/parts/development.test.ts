import { describe, expect, it } from 'vitest'
import { compileFilm } from '@bromsilber/engine/film/compile'
import { developers } from '@bromsilber/engine/film/developers'
import { sampleBlackAndWhite, sampleNegative } from '@bromsilber/engine/testing/sample-films'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { Developer, DevelopmentSettings } from '@bromsilber/engine/types/recipe'
import films from '../../../../../../data/films/index.ts'
import { clock, developmentMinutes, isEstimated, pushSteps, temperatureStops } from './development.ts'

const normal: DevelopmentSettings = { pushStops: 0, celsiusOffset: 0, agitation: 'normal' }
const developer = (over: Partial<Developer>): Developer => ({
  schema: 'developer/1', id: 'x', name: 'X', description: '', activity: 1, thresholdShift: 0, solvent: 0, exhaustion: 1, acutance: 1, fog: 1, ...over,
})

describe('development time', () => {
  it('follows the process for push and pull', () => {
    expect(clock(developmentMinutes(sampleNegative, normal))).toBe('3:15')
    expect(clock(developmentMinutes(sampleNegative, { ...normal, pushStops: 1 }))).toBe('3:50')
    expect(clock(developmentMinutes(sampleNegative, { ...normal, pushStops: -1 }))).toBe('2:45')
  })
  it('uses the published time of a developer and says when it had to estimate', () => {
    const published = developer({ times: { 'sample-bw': 9.5 }, activity: 0.5 })
    expect(developmentMinutes(sampleBlackAndWhite, normal, published)).toBeCloseTo(9.5, 10)
    expect(isEstimated(sampleBlackAndWhite, published)).toBe(false)
    expect(isEstimated(sampleBlackAndWhite, developer({}))).toBe(true)
    // The film's own developer: its curves were measured at the film's time, whatever another table says.
    const own = developer({ id: 'd-76', times: { 'sample-bw': 9 } })
    expect(developmentMinutes(sampleBlackAndWhite, normal, own)).toBe(7)
    expect(isEstimated(sampleBlackAndWhite, own)).toBe(false)
  })
  // The panel asks the engine about a film without its emulsions: that must never give another time than the whole film.
  it('is the time the engine simulates, for every film and developer', () => {
    const development: DevelopmentSettings = { pushStops: 1.5, celsiusOffset: 2, agitation: 'stand' }
    const wrong: string[] = []
    for (const film of films as FilmStock[]) {
      // Colour film takes no developer: one is enough to see that it is ignored.
      const choices = film.kind.startsWith('bw') ? [undefined, ...developers] : [undefined, developers[1]]
      for (const chosen of choices) {
        const whole = compileFilm(film, { development, developer: chosen, shutterS: 1 / 125 }).development.minutes
        if (developmentMinutes(film, development, chosen) !== whole) wrong.push(`${film.id} in ${chosen?.id}`)
      }
    }
    expect(wrong).toEqual([])
  }, 60_000)
  it('says how much a warmer bath acts like a push', () => {
    expect(temperatureStops(sampleNegative, 0)).toBe(0)
    expect(temperatureStops(sampleNegative, 1.9)).toBeCloseTo(1, 1)
    expect(temperatureStops(sampleNegative, -2)).toBeLessThan(0)
  })
  it('keeps an odd push value on the dial', () => {
    expect(pushSteps(1)).toHaveLength(11)
    expect(pushSteps(0.33)).toContain(0.33)
  })
  it('counts seconds like a timer', () => {
    expect(clock(6.999)).toBe('7:00')
    expect(clock(0.5)).toBe('0:30')
  })
})
