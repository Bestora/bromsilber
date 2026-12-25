import { describe, expect, it } from 'vitest'
import { BASE_SECONDS, nudge, printSeconds, stepName, stopCount, stopsText } from './timing.ts'

describe('f-stop timing', () => {
  it('doubles the time with every stop', () => {
    expect(printSeconds(0)).toBe(BASE_SECONDS)
    expect(printSeconds(1)).toBe(2 * BASE_SECONDS)
    expect(printSeconds(-1)).toBe(BASE_SECONDS / 2)
  })
  it('comes back to zero after mixed step sizes', () => {
    let stops = 0
    for (const [step, direction] of [[1 / 3, 1], [1 / 12, 1], [1 / 6, 1], [1 / 2, -1], [1 / 12, -1]] as const) stops = nudge(stops, step, direction)
    expect(stops).toBe(0)
  })
  it('stays within four stops', () => {
    expect(nudge(3.9, 0.5, 1)).toBe(4)
    expect(nudge(-4, 0.5, -1)).toBe(-4)
  })
  it('names the steps as photographers write them', () => {
    expect([1 / 2, 1 / 3, 1 / 6, 1 / 12].map(stepName)).toEqual(['½', '⅓', '⅙', '1/12'])
  })
})

describe('stops in writing', () => {
  it('counts up to one stop as a single one', () => {
    expect([1 / 3, -1, 1 + 1 / 6, -2].map(stopCount)).toEqual([1, 1, 2, 2])
  })
  it('knows thirds, halves and sixths', () => {
    expect([0, 1 / 3, -1 / 2, 5 / 6, -7 / 6].map(stopsText)).toEqual(['0', '+⅓', '−½', '+⅚', '−1⅙'])
  })
})
