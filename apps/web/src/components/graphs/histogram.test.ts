import { describe, expect, it } from 'vitest'
import { ceilingOf, columns, shareBelow, visibleRange } from './histogram.ts'

const bins = (fill: [number, number][]) => { const b = new Array<number>(256).fill(0); for (const [i, n] of fill) b[i] = n; return b }
/** Bin of a light level in stops relative to white. */
const at = (stops: number) => Math.floor((stops + 12) * 16)

describe('visible range', () => {
  it('ends at white for a picture that ends there', () => {
    expect(visibleRange(bins([[at(-3), 100]]))).toEqual([-10, 0])
  })
  it('widens for highlights above white but not for a few stray pixels', () => {
    expect(visibleRange(bins([[at(-3), 100], [at(1.5), 50]]))).toEqual([-10, 2])
    expect(visibleRange(bins([[at(-3), 100000], [at(3), 1]]))).toEqual([-10, 0])
  })
})

describe('columns', () => {
  it('keeps every pixel, also those outside the axis', () => {
    const cols = columns(bins([[at(-11.5), 10], [at(-3), 80], [at(2), 10]]), 40, [-10, 0])
    expect(cols.reduce((s, c) => s + c.share, 0)).toBeCloseTo(1)
    expect(cols[0].share).toBeCloseTo(0.1)
    expect(cols[39].share).toBeCloseTo(0.1)
  })
  it('splits a bin that lies in two columns', () => {
    const cols = columns(bins([[at(-5), 1]]), 3, [-5.03125, -4.93750])
    expect(cols.reduce((s, c) => s + c.share, 0)).toBeCloseTo(1)
    expect(cols.filter(c => c.share > 0).length).toBeGreaterThan(1)
  })
  it('is not flattened by a single spike', () => {
    const cols = columns(bins([[at(-9.9), 1000], [at(-4), 20], [at(-3), 20], [at(-2), 20]]), 20, [-10, 0])
    expect(ceilingOf(cols)).toBeLessThan(cols[0].share)
    expect(ceilingOf(cols)).toBeGreaterThan(0)
  })
  it('counts the pixels below a level', () => {
    expect(shareBelow(bins([[at(-6), 25], [at(-1), 75]]), -2.47)).toBeCloseTo(0.25)
  })
})
