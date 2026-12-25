import { describe, expect, it } from 'vitest'
import { hash, unit } from '../src/math/rng.ts'
import { MeterStage } from '../src/stages/meter.ts'
import { histogram, histogramBin } from '../src/stages/meter.reference.ts'
import { testGpu } from '../src/testing/index.ts'

describe('histogram', () => {
  it('puts known values into known bins', async () => {
    const gpu = await testGpu()
    // log2 = 0 → bin (0 + 12)·16 = 192; ¼ → 160; values beyond the range and non-positive ones go to the ends.
    const values = [1, 0.25, 2 ** -20, 0, -3, 1000, 2 ** -12, 2 ** 3.99]
    const field = gpu.upload(new Float32Array(values), values.length, 1, 1)
    const counts = await new MeterStage(gpu).histogram(field)
    const bin = (i: number) => counts[i * 4]
    expect(bin(192)).toBe(1)
    expect(bin(160)).toBe(1)
    expect(bin(0)).toBe(4)
    expect(bin(255)).toBe(2)
    expect(counts.reduce((a, b) => a + b, 0)).toBe(values.length)
  })

  it('matches the reference and counts every pixel once per channel', async () => {
    const gpu = await testGpu()
    const width = 131, height = 77
    // Values in the middle of bins: float and double log2 must agree on them.
    const data = Float32Array.from({ length: width * height * 4 }, (_, i) => 2 ** (-12 + (Math.floor(unit(hash(7, i)) * (i % 4 === 3 ? 4 : 256)) + 0.5) / 16))
    const stage = new MeterStage(gpu)
    const counts = await stage.histogram(gpu.upload(data, width, height))
    expect(counts).toEqual(histogram(data, 4))
    for (let c = 0; c < 4; c++) {
      let sum = 0
      for (let b = 0; b < 256; b++) sum += counts[b * 4 + c]
      expect(sum).toBe(width * height)
    }
    // The pooled buffer must be cleared again.
    expect(await stage.histogram(gpu.upload(data, width, height))).toEqual(counts)
  })

  it('reference clamps to the end bins', () => {
    expect([0, -1, 2 ** -30, 1, 2 ** 4, Infinity, NaN].map(histogramBin)).toEqual([0, 0, 0, 192, 255, 255, 0])
  })
})
