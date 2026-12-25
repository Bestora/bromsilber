import { describe, expect, it } from 'vitest'
import { GRID } from '@bromsilber/engine/spectral/grid'
import type { PaperStock } from '@bromsilber/engine/types/paper'
import type { Points } from '@bromsilber/engine/types/common'
import { luminance, paperWedge } from './wedge.ts'

const band = (centre: number): Points => GRID.map(nm => [nm, Math.exp(-(((nm - centre) / 45) ** 2))])
const curve: Points = [[-2, 0], [-1, 0.1], [0, 1.2], [1, 2.2], [2, 2.3]]
const paper = (kind: PaperStock['kind']): PaperStock => ({
  schema: 'paper/1', id: 'x', name: 'X', kind, process: 'RA-4', surface: 'glossy', flare: 0.005,
  dmin: [[380, 0.08], [730, 0.08]],
  emulsions: [650, 550, 450].map(nm => ({ label: String(nm), sensitivity: band(nm), curve, density: band(nm) })),
})

describe('paper wedge', () => {
  it.each(['color-paper', 'bw-paper'] as const)('goes from paper white to black (%s)', kind => {
    const { steps, blackDensity } = paperWedge(paper(kind))
    const y = steps.map(luminance)
    expect(y[0]).toBeGreaterThan(0.75)
    expect(y.every((v, i) => i === 0 || v <= y[i - 1] + 1e-9)).toBe(true)
    expect(blackDensity).toBeGreaterThan(1.2)
  })
  it('lets surface reflection lift the black', () => {
    const matte = paperWedge({ ...paper('color-paper'), flare: 0.03 })
    expect(matte.blackDensity).toBeLessThan(paperWedge(paper('color-paper')).blackDensity)
  })
})
