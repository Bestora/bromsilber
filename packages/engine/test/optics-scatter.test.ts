import { describe, expect, it } from 'vitest'
import pro160c from '../../../data/datasheets/fuji-pro-160c.json' with { type: 'json' }
import fomapan from '../../../data/datasheets/fomapan-200.json' with { type: 'json' }
import { mtfOf, scatterFromMtf } from '../src/optics/scatter.ts'
import type { Points } from '../src/types/common.ts'

const frequencies = [2, 4, 6, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 130]
const truth = { coreUm: 2.2, wideUm: 9, wideWeight: 0.3 }
const curve = (bump = 0): Points => frequencies.map(f => [f, 100 * mtfOf(truth, f) + bump * Math.exp(-((f - 5) ** 2) / 20)])

describe('scatter from MTF', () => {
  it('has MTF 1 at zero frequency and falls from there', () => {
    expect(mtfOf(truth, 0)).toBe(1)
    expect(mtfOf(truth, 40)).toBeLessThan(mtfOf(truth, 10))
  })

  it('recovers the model from its own curve', () => {
    const fit = scatterFromMtf(curve())
    expect(fit.coreUm).toBeCloseTo(truth.coreUm, 2)
    expect(fit.wideUm).toBeCloseTo(truth.wideUm, 1)
    expect(fit.wideWeight).toBeCloseTo(truth.wideWeight, 2)
  })

  it('ignores the adjacency bump above 100 %', () => {
    const bumped = curve(25)
    expect(bumped.some(([, v]) => v > 105)).toBe(true)
    const fit = scatterFromMtf(bumped)
    for (const f of [20, 40, 80]) expect(mtfOf(fit, f)).toBeCloseTo(mtfOf(truth, f), 2)
  })

  it('follows published curves', () => {
    for (const points of [pro160c.mtf.visual, fomapan.mtf.visual] as Points[]) {
      const fit = scatterFromMtf(points)
      const used = points.filter(([f, v]) => v <= 100 && f > 8)
      const rms = Math.sqrt(used.reduce((s, [f, v]) => s + (mtfOf(fit, f) - v / 100) ** 2, 0) / used.length)
      expect(rms).toBeLessThan(0.035)
      expect(fit.coreUm).toBeLessThanOrEqual(fit.wideUm)
      // Emulsions blur over micrometres: neither sharp like glass nor tens of µm wide.
      expect(fit.wideUm).toBeGreaterThan(2)
      expect(fit.wideUm).toBeLessThan(15)
    }
  })

  it('refuses a curve without enough points at or below 100 %', () => {
    expect(() => scatterFromMtf([[2, 120], [5, 110], [10, 90]])).toThrow(/at least 3/)
  })
})
