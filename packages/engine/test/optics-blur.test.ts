import { describe, expect, it } from 'vitest'
import type { Field, Gpu } from '../src/gpu/gpu.ts'
import { hash, unit } from '../src/math/rng.ts'
import { blurDoubleReference, blurReference } from '../src/stages/blur.reference.ts'
import { BlurStage, gaussianWeights } from '../src/stages/blur.ts'
import { testGpu } from '../src/testing/index.ts'
import type { Vec4 } from '../src/types/common.ts'

const noise = (w: number, h: number) => Float32Array.from({ length: w * h * 4 }, (_, i) => unit(hash(3, i)) ** 4 * 10)

const run = async (gpu: Gpu, data: Float32Array, w: number, h: number, encode: (stage: BlurStage, enc: GPUCommandEncoder, input: Field) => Field) => {
  const input = gpu.upload(data, w, h)
  const enc = gpu.encoder()
  const out = encode(new BlurStage(gpu), enc, input)
  gpu.submit(enc)
  const result = await gpu.read(out)
  gpu.release(out)
  return result
}

/** Largest |a − b| relative to the largest |b|. */
const relative = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let diff = 0, scale = 0
  for (let i = 0; i < b.length; i++) { diff = Math.max(diff, Math.abs(a[i] - b[i])); scale = Math.max(scale, Math.abs(b[i])) }
  return diff / scale
}

const total = (v: ArrayLike<number>, lane: number) => { let s = 0; for (let i = lane; i < v.length; i += 4) s += v[i]; return s }

describe('gaussian weights', () => {
  it('are the integrals of the Gaussian over the pixels', () => {
    for (const sigma of [0.1, 0.35, 0.7, 2, 24]) {
      const w = gaussianWeights(sigma)
      expect(w[0] + 2 * w.slice(1).reduce((s, v) => s + v, 0)).toBeCloseTo(1, 12)
      for (const k of [0, 1, 3]) {
        if (k >= w.length) continue
        const n = 4000
        let integral = 0
        for (let i = 0; i < n; i++) integral += Math.exp(-0.5 * ((k - 0.5 + (i + 0.5) / n) / sigma) ** 2)
        // The cut tail beyond 4.5 sigma is redistributed, hence 5 digits.
        expect(w[k]).toBeCloseTo(integral / n / (sigma * Math.sqrt(2 * Math.PI)), 5)
      }
    }
    expect(Array.from(gaussianWeights(0.04))).toEqual([1])
  })
})

describe('BlurStage', () => {
  it('turns an edge into the normal distribution and damps a wave by the Gaussian transfer function', async () => {
    const gpu = await testGpu()
    const w = 128, sigma: Vec4 = [0.6, 1.5, 4, 12], waves = 8
    // Standard normal distribution function, integrated numerically.
    const phi = (x: number) => {
      const from = -12, to = Math.max(from, Math.min(12, x)), n = 4000
      let sum = 0
      for (let i = 0; i < n; i++) sum += Math.exp(-0.5 * (from + ((to - from) * (i + 0.5)) / n) ** 2)
      return (sum * (to - from)) / n / Math.sqrt(2 * Math.PI)
    }
    const edge = await run(gpu, Float32Array.from({ length: w * 4 }, (_, i) => (Math.floor(i / 4) >= 64 ? 1 : 0)), w, 1, (s, e, f) => s.encode(e, f, sigma))
    // cos(πm(x + ½)/w) is an eigenfunction of a symmetric blur with mirrored borders, so the gain is exact everywhere.
    const f = waves / (2 * w)
    const wave = Float32Array.from({ length: w * 4 }, (_, i) => Math.cos(2 * Math.PI * f * (Math.floor(i / 4) + 0.5)))
    const damped = await run(gpu, wave, w, 1, (s, e, field) => s.encode(e, field, sigma))
    sigma.forEach((s, lane) => {
      // The edge lies between pixels 63 and 64, so pixel x collects Φ((x − 63.5)/σ) of the light.
      for (let x = 40; x < 88; x++) expect(Math.abs(edge[x * 4 + lane] - phi((x - 63.5) / s))).toBeLessThan(2e-5)
      // Integrating over pixels multiplies the continuous transfer function by sinc(f).
      const expected = Math.exp(-2 * (Math.PI * s * f) ** 2) * (Math.sin(Math.PI * f) / (Math.PI * f))
      const gain = damped[10 * 4 + lane] / wave[10 * 4]
      expect(Math.abs(gain - expected)).toBeLessThan(2e-4)
    })
  })

  it('matches the CPU reference per lane, also for kernels wider than the field', async () => {
    const gpu = await testGpu()
    const w = 75, h = 49, data = noise(w, h), sigma: Vec4 = [0, 0.6, 3, 24]
    const out = await run(gpu, data, w, h, (s, e, f) => s.encode(e, f, sigma))
    expect(relative(out, blurReference(data, w, h, sigma))).toBeLessThan(2e-6)
    for (let lane = 0; lane < 4; lane++) expect(total(out, lane) / total(data, lane)).toBeCloseTo(1, 5)
  })

  it('double blur is the weighted sum of two blurs and conserves light', async () => {
    const gpu = await testGpu()
    const w = 96, h = 64, data = noise(w, h)
    const core: Vec4 = [0.3, 0, 2, 1], wide: Vec4 = [2.5, 4, 9, 0], weight: Vec4 = [0.15, 0.5, 1, 0]
    const out = await run(gpu, data, w, h, (s, e, f) => s.encodeDouble(e, f, core, wide, weight))
    expect(relative(out, blurDoubleReference(data, w, h, core, wide, weight))).toBeLessThan(2e-6)
    for (let lane = 0; lane < 4; lane++) expect(total(out, lane) / total(data, lane)).toBeCloseTo(1, 5)
  })

  it('leaves no seam where the work is split into several dispatches', async () => {
    const gpu = await testGpu()
    const w = 128, h = 680, data = noise(w, h), sigma: Vec4 = [24, 0.5, 0.5, 0.5]
    const out = await run(gpu, data, w, h, (s, e, f) => s.encode(e, f, sigma))
    expect(relative(out, blurReference(data, w, h, sigma))).toBeLessThan(3e-6)
  })

  it('copies when there is nothing to blur and does not touch the input', async () => {
    const gpu = await testGpu()
    const data = noise(20, 12)
    const input = gpu.upload(data, 20, 12)
    const enc = gpu.encoder()
    const stage = new BlurStage(gpu)
    const copy = stage.encode(enc, input, [0, 0.04, 0, 0])
    const blurred = stage.encodeDouble(enc, input, [1, 1, 1, 1], [3, 3, 3, 3], [0.5, 0.5, 0.5, 0.5])
    gpu.submit(enc)
    expect(await gpu.read(copy)).toEqual(data)
    expect(await gpu.read(input)).toEqual(data)
    gpu.release(copy, blurred)
  })
})
