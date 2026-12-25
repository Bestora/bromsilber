import { describe, expect, it } from 'vitest'
import { cutOf, fitStage, hasCut, sheetOf, ticks } from './geometry.ts'
import { defaultSetup, layoutOptions, mediumOf, type PrintSetup } from './options.ts'

const film = { format: '35mm', firstNumber: 1 } as const
const sheet = (change: Partial<PrintSetup>) => {
  const setup = { ...defaultSetup(), ...change }
  return sheetOf(layoutOptions(setup, mediumOf(setup), [{ width: 4000, height: 6000 }], film))
}

describe('what borderless printing cuts off', () => {
  it('is the same area whether the layout keeps clear of it or not', () => {
    const kept = sheet({ allowTrim: true })
    const full = sheet({ allowTrim: false })
    expect(full.printed).toEqual(kept.printed)
    expect(full.cut).toEqual(kept.cut)
    expect(hasCut(kept.cut)).toBe(true)
    // The SELPHY postcard loses at least its stated overscan on every side.
    expect(kept.cut.top).toBeGreaterThanOrEqual(2.8)
    expect(kept.cut.left).toBeGreaterThanOrEqual(2.8)
  })

  it('is nothing for paper with margins', () => {
    const bordered = sheet({ media: { 'canon-selphy-cp1500': 'postcard-bordered' } })
    expect(hasCut(bordered.cut)).toBe(false)
    expect(bordered.printed.width).toBeLessThan(bordered.layout.widthMm)
  })

  it('ignores rounding noise', () => {
    expect(cutOf({ x: -0.01, y: 0, width: 100.02, height: 148 }, 100, 148)).toEqual({ left: 0, right: 0, top: 0, bottom: 0 })
  })
})

describe('ruler', () => {
  it('thins out as the sheet gets smaller on screen', () => {
    expect(ticks(0, 10, 4)).toHaveLength(11)
    expect(ticks(0, 100, 1.5).map((t) => t.mm)).toEqual(Array.from({ length: 21 }, (_, i) => i * 5))
    expect(ticks(0, 500, 0.5)).toHaveLength(51)
  })

  it('labels round numbers with room between them and starts at the paper edge', () => {
    const marks = ticks(-6, 30, 4)
    expect(marks.filter((t) => t.level === 3).map((t) => t.mm)).toEqual([0, 10, 20, 30])
    expect(Object.is(marks.find((t) => t.mm === 0)!.mm, 0)).toBe(true)
  })

  it('centres the printed area beside the rulers', () => {
    const fit = fitStage({ x: -5, y: -5, width: 110, height: 110 }, 542, 442, 22, 10)
    expect(fit.pxPerMm).toBeCloseTo(400 / 110)
    expect(fit.y + -5 * fit.pxPerMm).toBeCloseTo(32)
  })
})
