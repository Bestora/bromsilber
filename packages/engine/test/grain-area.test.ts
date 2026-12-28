/** A picture made smaller: the dye clouds and the scanner's spot average grain away before the pixels are put together. */
import { describe, expect, it } from 'vitest'
import { grainArea } from '../src/stages/crystals.ts'

describe('area a pixel collects its grain over', () => {
  it('is the pixel itself at the resolution of the negative', () => {
    expect(grainArea(0.6, 6, 10.6, 1)).toBeCloseTo(10.6 ** 2, 6)
  })

  it('takes the grain that a 6 µm spot takes from a picture made four times smaller', () => {
    // Rendered Portra 400: sigma of L* 1.06 in the full picture box-averaged 4 × 4, 1.27 rendered small without this.
    const sigmaRatio = (4 * 10.6) / Math.sqrt(grainArea(0.6, 6, 10.6, 4))
    expect(sigmaRatio).toBeGreaterThan(0.81)
    expect(sigmaRatio).toBeLessThan(0.87)
  })

  it('changes little where clouds are far smaller than the pixel and nothing blurs', () => {
    expect(Math.sqrt(grainArea(0.6, 0, 40, 4)) / 160).toBeCloseTo(1, 2)
  })
})
