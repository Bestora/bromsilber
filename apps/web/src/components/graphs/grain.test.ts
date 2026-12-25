import { describe, expect, it } from 'vitest'
import type { CrystalPopulation } from '@bromsilber/engine/types/film'
import { areaShare, crystalOutline, diameterLimit, distribution, outlineArea } from './grain.ts'

const p: CrystalPopulation = {
  label: 'fast', coveragePerUm2: 2, diameterUm: 1, sizeSpread: 0.3, aspectRatio: 8, habit: 'tabular',
  quantumEfficiency: 0.2, threshold: 4, stateLifetimeS: 40, densityPerCrystal: 0.1,
}

describe('size distribution', () => {
  const limit = diameterLimit([p])
  const curve = distribution(p, limit, 2000)
  const step = limit / 2000
  it('integrates to the coverage', () => {
    expect(curve.reduce((s, [, n]) => s + n * step, 0)).toBeCloseTo(2, 1)
  })
  it('gives the covered share of the film', () => {
    const numeric = curve.reduce((s, [d, n]) => s + n * step * (Math.PI / 4) * d * d, 0)
    expect(areaShare(p)).toBeCloseTo(numeric, 1)
  })
  it('ends at a round diameter past the largest crystals', () => {
    expect(limit).toBeGreaterThan(Math.exp(2.4 * 0.3))
    expect(limit % 0.5).toBeCloseTo(0)
    expect(diameterLimit([])).toBe(1)
  })
})

describe('crystal outlines', () => {
  it('have the area of the circle with the same diameter', () => {
    for (const habit of ['cubic', 'octahedral', 'tabular', 'irregular'] as const)
      expect(outlineArea(crystalOutline(habit, 2, 7))).toBeCloseTo(Math.PI, 8)
  })
  it('keep their form for the same seed', () => {
    expect(crystalOutline('irregular', 1, 3)).toEqual(crystalOutline('irregular', 1, 3))
    expect(crystalOutline('irregular', 1, 3)).not.toEqual(crystalOutline('irregular', 1, 4))
  })
})
