import { describe, expect, it } from 'vitest'
import { areaPath, linePath, smoothPath, spread, valueAt } from './paths.ts'
import type { XyPoints } from './types.ts'

const id = (v: number) => v

describe('paths', () => {
  it('writes lines and closes areas on the baseline', () => {
    expect(linePath([[0, 1], [2, 3]], id, id)).toBe('M0 1L2 3')
    expect(areaPath([[0, 1], [2, 3]], id, id, 9)).toBe('M0 1L2 3L2 9L0 9Z')
    expect(areaPath([], id, id, 9)).toBe('')
  })
  it('interpolates and holds the ends', () => {
    const p: XyPoints = [[0, 0], [1, 2], [3, 4]]
    expect(valueAt(p, 0.5)).toBe(1)
    expect(valueAt(p, 2)).toBe(3)
    expect(valueAt(p, -1)).toBe(0)
    expect(valueAt(p, 9)).toBe(4)
  })
  it('does not overshoot between control points', () => {
    const d = smoothPath([[0, 0], [1, 0], [2, 10], [3, 10]], id, id)
    const ys = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(m => Number(m[2]))
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...ys)).toBeLessThanOrEqual(10)
  })
})

describe('label spreading', () => {
  it('leaves labels that do not touch alone', () => {
    expect(spread([10, 50, 90], 14, 0, 100)).toEqual([10, 50, 90])
  })
  it('separates a cluster around its centre and keeps the order of the input', () => {
    const out = spread([52, 50, 51], 14, 0, 200)
    expect(out[1]).toBeLessThan(out[2])
    expect(out[2]).toBeLessThan(out[0])
    expect(out[0] - out[1]).toBeCloseTo(28)
    expect(out[2]).toBeCloseTo(51)
  })
  it('stays inside the bounds', () => {
    const out = spread([99, 100, 100], 14, 0, 100)
    expect(Math.max(...out)).toBeLessThanOrEqual(100)
    expect(spread([-5, -5], 14, 0, 100)).toEqual([0, 14])
  })
})
