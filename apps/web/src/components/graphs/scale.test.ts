import { describe, expect, it } from 'vitest'
import { extent, formatNumber, linearScale, logFromStops, niceDomain, niceStep, stopsFrom, ticks } from './scale.ts'

describe('linear scale', () => {
  it('maps and inverts, also with a flipped range as on a y axis', () => {
    const y = linearScale([0, 3], [200, 20])
    expect(y(0)).toBe(200)
    expect(y(3)).toBe(20)
    expect(y.invert(y(1.234))).toBeCloseTo(1.234, 10)
  })
  it('does not divide by zero for a flat domain', () => {
    expect(Number.isFinite(linearScale([1, 1], [0, 100])(1))).toBe(true)
  })
})

describe('ticks', () => {
  it('uses round steps and stays inside the domain', () => {
    expect(ticks(-3.44, 0.85, 5)).toEqual([-3, -2, -1, 0])
    expect(ticks(0, 3.2, 4)).toEqual([0, 1, 2, 3])
    expect(ticks(380, 730, 4)).toEqual([400, 500, 600, 700])
  })
  it('has no binary noise and no negative zero', () => {
    expect(ticks(-0.3, 0.3, 6)).toEqual([-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3])
    expect(Object.is(ticks(-0.5, 0.5, 2)[1], 0)).toBe(true)
  })
  it('never returns more than maxCount + 1 values', () => {
    for (const span of [0.07, 0.9, 3.7, 12, 350, 9999]) expect(ticks(0, span, 5).length).toBeLessThanOrEqual(6)
  })
  it('picks 1, 2, 2.5, 5 steps', () => {
    expect(niceStep(10, 4)).toBe(2.5)
    expect(niceStep(3, 2)).toBe(2)
    expect(niceStep(0, 5)).toBe(1)
  })
})

describe('domains and stops', () => {
  it('widens to whole ticks', () => {
    expect(niceDomain(0.17, 2.93, 6)).toEqual([0, 3])
    expect(niceDomain(2, 2)).toEqual([1.5, 2.5])
  })
  it('ignores values that are not numbers', () => {
    expect(extent([NaN, 2, Infinity, -1])).toEqual([-1, 2])
    expect(extent([])).toEqual([0, 1])
  })
  it('counts stops from mid grey', () => {
    expect(stopsFrom(-1 + Math.log10(4), -1)).toBeCloseTo(2, 10)
    expect(logFromStops(-3, -1)).toBeCloseTo(-1 - Math.log10(8), 10)
  })
})

describe('numbers', () => {
  it('uses the decimal mark of the language and a real minus', () => {
    expect(formatNumber(-1.25, 'de', 2)).toBe('−1,25')
    expect(formatNumber(2, 'en', 0, { sign: true })).toBe('+2')
    expect(formatNumber(-0.0001, 'en', 2)).toBe('0.00')
    expect(formatNumber(1.5, 'en', 2, { trim: true })).toBe('1.5')
  })
})
