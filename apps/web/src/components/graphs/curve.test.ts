import { describe, expect, it } from 'vitest'
import type { FilmCurves } from '@bromsilber/engine/contracts'
import { curveDomains, labelSide, movePoint, seriesFromCurves, stopTicks, summarize, activeRange } from './curve.ts'
import type { XyPoints } from './types.ts'

const curves = (density: number[][]): FilmCurves => ({ logH: [-3, -2, -1], density, midLogH: -2, speedIso: 400, gamma: [0.6], rmsGranularity: 8, crystalsPerFrame: 1e9 })

describe('lines from film curves', () => {
  it('names colour channels after the measuring light', () => {
    const series = seriesFromCurves(curves([[0, 1, 2], [0, 1, 2], [0, 1, 2]]), c => c.toUpperCase())
    expect(series.map(s => [s.label, s.color])).toEqual([['RED', 'red'], ['GREEN', 'green'], ['BLUE', 'blue']])
    expect(series[0].points).toEqual([[-3, 0], [-2, 1], [-1, 2]])
  })
  it('draws black and white in ink', () => {
    expect(seriesFromCurves(curves([[0, 1, 2]]), c => c)).toMatchObject([{ id: 'visual', color: 'ink' }])
  })
})

describe('axes', () => {
  it('starts density at zero and leaves headroom', () => {
    expect(curveDomains([[[-3.4, 0.2], [0.8, 2.9]]])).toEqual({ x: [-3.4, 0.8], y: [0, 3.5] })
  })
  it('leaves room around control points and ends on round values', () => {
    expect(curveDomains([[[-3.4, 0.2], [0.4, 2.05]]], true)).toEqual({ x: [-4, 1], y: [0, 2.5] })
  })
  it('places whole stops', () => {
    const marks = stopTicks([-3, 0], -1.5, 6)
    expect(marks.map(m => m.stops)).toContain(0)
    expect(marks.every(m => Number.isInteger(m.stops))).toBe(true)
    expect(marks.find(m => m.stops === 0)!.logH).toBeCloseTo(-1.5)
    expect(marks.length).toBeLessThanOrEqual(7)
  })
})

describe('dragging control points', () => {
  const points: XyPoints = [[-3, 0.2], [-2, 0.8], [-1, 1.5]]
  const bounds = { x: [-4, 0] as [number, number], y: [0, 3] as [number, number] }
  it('keeps exposure strictly increasing', () => {
    expect(movePoint(points, 1, 5, 1, bounds)[1][0]).toBeCloseTo(-1.05)
    expect(movePoint(points, 1, -5, 1, bounds)[1][0]).toBeCloseTo(-2.95)
    expect(movePoint(points, 0, -9, 9, bounds)[0]).toEqual([-4, 3])
  })
  it('can lock exposure and does not change the input', () => {
    expect(movePoint(points, 1, -1.5, 2, bounds, true)[1]).toEqual([-2, 2])
    expect(points[1]).toEqual([-2, 0.8])
  })
})

describe('description', () => {
  it('reads range, mid grey and direction', () => {
    expect(summarize([[-3, 0.2], [-1, 2]], -2)).toEqual({ min: 0.2, max: 2, mid: 1.1, rises: true })
    expect(summarize([[-3, 3], [-1, 0.2]], undefined).rises).toBe(false)
  })
  it('labels a slide film at the dense left end', () => {
    expect(labelSide([[[0, 3.6], [1, 0.2]], [[0, 3.0], [1, 0.2]]])).toBe('start')
    expect(labelSide([[[0, 0.2], [1, 1.5]], [[0, 0.6], [1, 2.5]]])).toBe('end')
  })
})

describe('activeRange', () => {
  // The engine's neutral scale: nine log units around mid grey, flat for most of it.
  const line = (mid: number, falls = false): [number, number][] => Array.from({ length: 256 }, (_, i) => {
    const h = mid - 4.5 + (9 * i) / 255
    const d = Math.min(2.2, Math.max(0.2, 0.8 + 0.65 * (h - mid)))
    return [h, falls ? 2.4 - d : d]
  })

  it('cuts the flat tails and keeps two stops of them', () => {
    // The straight part runs from mid − 0.92 to mid + 2.15.
    for (const falls of [false, true]) expect(activeRange([line(-1.7, falls)], -1.7)).toEqual([-3.5, 1.5])
  })

  it('never cuts mid grey or goes beyond the data', () => {
    expect(activeRange([line(-1.7)], 2)[1]).toBeGreaterThanOrEqual(2)
    expect(activeRange([[[0, 0.1], [1, 1], [2, 2]]])).toEqual([0, 2])
  })

  it('shows everything of a flat line and of control points being edited', () => {
    expect(activeRange([[[-3, 0.2], [3, 0.2]]])).toEqual([-3, 3])
    expect(curveDomains([line(-1.7)], true).x[0]).toBeLessThan(-6)
  })
})
