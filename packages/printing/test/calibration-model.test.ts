import { describe, expect, it } from 'vitest'
import type { Vec3 } from '../../engine/src/types/common.ts'
import { deltaE2000, srgbToXyz, xyzToLab } from '../src/calibration/color.ts'
import { inverter } from '../src/calibration/gamut.ts'
import { fitForward, modelLab, type Sample, toModelSpace } from '../src/calibration/model.ts'

const levels = [0, 0.25, 0.5, 0.75, 1]
const grid = levels.flatMap(r => levels.flatMap(g => levels.map(b => [r, g, b] as Vec3)))
/** A printer that happens to be a perfect screen. */
const samples: Sample[] = grid.map(rgb => ({ rgb, xyz: srgbToXyz(rgb) }))

describe('printer model', () => {
  it('interpolates between patches and can be inverted', () => {
    const model = fitForward(samples, 0.05)
    const invert = inverter(model)
    for (const rgb of [[0.3, 0.6, 0.4], [0.9, 0.2, 0.1], [0.55, 0.5, 0.6]] as Vec3[]) {
      const truth = xyzToLab(srgbToXyz(rgb))
      expect(deltaE2000(modelLab(model(...rgb)), truth)).toBeLessThan(2)
      const found = invert(modelLab(toModelSpace(srgbToXyz(rgb))))
      expect(found.error).toBeLessThan(0.1)
      expect(deltaE2000(xyzToLab(srgbToXyz(found.rgb)), truth)).toBeLessThan(2)
    }
  })

  it('keeps the neutral axis rising although a measured grey step goes backwards', () => {
    const steps = Array.from({ length: 17 }, (_, i) => i / 16)
    // The grey at 0.5625 reads darker than the one below it, as under a shadow.
    const greys = steps.map(v => ({ rgb: [v, v, v] as Vec3, xyz: srgbToXyz([v, v, v]).map(c => c * (v === 0.5625 ? 0.6 : 1)) as Vec3 }))
    const model = fitForward([...samples, ...greys, ...greys, ...greys], 0.01)
    for (let i = 1; i <= 64; i++) {
      expect(model(i / 64, i / 64, i / 64)[1]).toBeGreaterThan(model((i - 1) / 64, (i - 1) / 64, (i - 1) / 64)[1] - 1e-3)
    }
  })

  it('refuses too few patches', () => {
    expect(() => fitForward(samples.slice(0, 10), 0.05)).toThrow(/24/)
  })
})
