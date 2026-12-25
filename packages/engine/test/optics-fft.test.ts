import { describe, expect, it } from 'vitest'
import type { Gpu } from '../src/gpu/gpu.ts'
import { hash, unit } from '../src/math/rng.ts'
import { dftReference } from '../src/stages/fft.reference.ts'
import { FftStage } from '../src/stages/fft.ts'
import { testGpu } from '../src/testing/index.ts'

const noise = (w: number, h: number) => Float32Array.from({ length: w * h * 4 }, (_, i) => unit(hash(11, i)) - 0.5)

const transform = async (gpu: Gpu, data: Float32Array, w: number, h: number, steps: boolean[]) => {
  const stage = new FftStage(gpu)
  const input = gpu.upload(data, w, h)
  const enc = gpu.encoder()
  let field = input
  for (const inverse of steps) {
    const next = stage.encode(enc, field, inverse)
    if (field !== input) gpu.release(field)
    field = next
  }
  gpu.submit(enc)
  const out = await gpu.read(field)
  expect(await gpu.read(input)).toEqual(data)
  gpu.release(field)
  return out
}

const rms = (v: ArrayLike<number>) => Math.sqrt(Array.from(v).reduce((s, x) => s + x * x, 0) / v.length)

describe('FftStage', () => {
  it('matches the discrete Fourier transform for every mix of radix 2 and 4', async () => {
    const gpu = await testGpu()
    for (const [w, h] of [[64, 32], [8, 128], [2, 16], [32, 1]]) {
      const data = noise(w, h)
      for (const inverse of [false, true]) {
        const out = await transform(gpu, data, w, h, [inverse])
        const expected = dftReference(data, w, h, inverse)
        const error = out.reduce((m, v, i) => Math.max(m, Math.abs(v - expected[i])), 0)
        expect(error / rms(expected), `${w}×${h}`).toBeLessThan(2e-6)
      }
    }
  })

  it('returns width·height times the input after forward and inverse', async () => {
    const gpu = await testGpu()
    for (const [w, h] of [[128, 128], [512, 16]]) {
      const data = noise(w, h)
      const out = await transform(gpu, data, w, h, [false, true])
      const error = out.reduce((m, v, i) => Math.max(m, Math.abs(v / (w * h) - data[i])), 0)
      expect(error).toBeLessThan(2e-6)
    }
  })

  it('turns a shifted impulse into the right phase ramp at the largest size', async () => {
    const gpu = await testGpu()
    for (const [w, h] of [[4096, 4], [4, 4096], [2048, 8]]) {
      const data = new Float32Array(w * h * 4)
      const [x0, y0] = [w - 3, h > w ? 1234 : 1]
      data[(y0 * w + x0) * 4] = 1 // lane 0 real
      data[(y0 * w + x0) * 4 + 3] = 1 // lane 3: imaginary part of the second number
      const out = await transform(gpu, data, w, h, [false])
      let error = 0
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const phase = -2 * Math.PI * (((x * x0) % w) / w + ((y * y0) % h) / h)
          const i = (y * w + x) * 4
          error = Math.max(error, Math.hypot(out[i] - Math.cos(phase), out[i + 1] - Math.sin(phase)), Math.hypot(out[i + 2] + Math.sin(phase), out[i + 3] - Math.cos(phase)))
        }
      }
      expect(error, `${w}×${h}`).toBeLessThan(5e-6)
    }
  })

  it('rejects sizes that are not powers of two', async () => {
    const gpu = await testGpu()
    const field = gpu.field(48, 32)
    expect(() => new FftStage(gpu).encode(gpu.encoder(), field)).toThrow(/not a supported size/)
  })
})
