import { describe, expect, it } from 'vitest'
import { spokenStops, stopsAmount, stopsPlural, toSixth } from './stops.ts'

describe('stops in words', () => {
  it('rounds to the thirds and halves photographers say', () => {
    expect(stopsAmount(1.61)).toBe('1⅔')
    expect(stopsAmount(-0.49)).toBe('½')
    expect(stopsAmount(2)).toBe('2')
    expect(spokenStops(0.3)).toBeCloseTo(1 / 3)
  })
  it('gives a button the same number as the sentence beside it', () => {
    for (const stops of [1.75, 3.98, 0.3, 5.2]) expect(stopsAmount(spokenStops(stops))).toBe(stopsAmount(stops))
  })
  it('is singular up to one stop', () => {
    expect(stopsPlural(0.5)).toBe(1)
    expect(stopsPlural(-1)).toBe(1)
    expect(stopsPlural(1.5)).toBe(2)
    expect(stopsPlural(0)).toBe(2)
  })
  it('keeps exposure values on the metering grid', () => expect(toSixth(0.34)).toBeCloseTo(1 / 3))
})
