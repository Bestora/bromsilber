import { describe, expect, it } from 'vitest'
import { D50_XYZ, encodeTransfer, SPACES } from '../src/color/spaces.ts'
import type { Gpu } from '../src/gpu/gpu.ts'
import { apply3 } from '../src/math/linalg.ts'
import { hash } from '../src/math/rng.ts'
import { dither, encodeReference, linearReference } from '../src/stages/encode.reference.ts'
import { EncodeStage, type EncodeParams } from '../src/stages/encode.ts'
import { maxDiff, meanAndVariance, testGpu } from '../src/testing/index.ts'
import type { OutputSpace } from '../src/types/image.ts'

const names = Object.keys(SPACES) as OutputSpace[]

async function run(gpu: Gpu, data: Float32Array, width: number, height: number, p: EncodeParams) {
  const field = gpu.upload(data, width, height)
  const enc = gpu.encoder()
  const buffer = new EncodeStage(gpu).encode(enc, field, p)
  gpu.submit(enc)
  const bytes = await gpu.readBuffer(buffer, width * height * 4 * (p.bits / 8))
  buffer.destroy()
  field.buffer.destroy()
  return p.bits === 8 ? new Uint8Array(bytes) : new Uint16Array(bytes)
}

/** XYZ values all over: greys, saturated and impossible colours, highlights, black, white. */
function testField(width: number, height: number): Float32Array {
  const data = new Float32Array(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const u = (k: number) => (hash(1, i, k) >>> 0) / 2 ** 32
    const Y = i % 7 === 0 ? 1 + u(0) : u(0) ** 2 * 1.05
    const colour = i % 3 === 0 ? [D50_XYZ[0], 1, D50_XYZ[2]] : [u(1) * 2, 1, u(2) * 2.5]
    data.set([colour[0] * Y, Y, colour[2] * Y, 1], i * 4)
  }
  data.set([0, 0, 0, 1, ...D50_XYZ, 1, -0.01, 0, 0.02, 1, 0.3, 1e-6, 0.3, 1])
  // Exposure ramps of saturated red, yellow and blue from inside the cube to white. Not quite the primaries: Adobe RGB shares some
  // of them, and f32 noise around an exact zero is a visible step of its pure gamma curve at 16 bit.
  const corners = [[1, 0.01, 0.01], [1, 1, 0.01], [0.01, 0.01, 1]] as const
  corners.forEach((corner, row) => {
    for (let i = 0; i < width; i++) {
      const gain = 2 ** (i / 12 - 1)
      data.set([...apply3(SPACES.srgb.toXyzD50, [corner[0] * gain, corner[1] * gain, corner[2] * gain]), 1], (width * (row + 1) + i) * 4)
    }
  })
  // Almost ProPhoto's blue, above its cube: one of Oklab's cone responses is negative there, which pow() does not take.
  for (let i = 0; i < width; i++) data.set([...apply3(SPACES.prophoto.toXyzD50, [0.01, 0.01, 2 ** (i / 12 - 1)]), 1], (width * 4 + i) * 4)
  return data
}

describe('encode stage', () => {
  const width = 61, height = 40
  const data = testField(width, height)

  it.each(names)('%s: GPU matches the reference at 8 and 16 bit', async space => {
    const gpu = await testGpu()
    for (const [bits, tolerance] of [[8, 1], [16, 3]] as const) {
      const p = { space, bits, seed: 12345 }
      const out = await run(gpu, data, width, height, p)
      expect(maxDiff(out, encodeReference(data, width, height, p))).toBeLessThanOrEqual(tolerance)
    }
  })

  it('packs RGBA in order with opaque alpha, black and white exact', async () => {
    const gpu = await testGpu()
    const patches = new Float32Array([0, 0, 0, 1, ...D50_XYZ, 1, ...apply3(SPACES.srgb.toXyzD50, [0.6, 0.3, 0.1]), 1])
    for (const bits of [8, 16] as const) {
      const top = 2 ** bits - 1
      const out = await run(gpu, patches, 3, 1, { space: 'srgb', bits, seed: 1 })
      expect([...out.slice(0, 8)]).toEqual([0, 0, 0, top, top, top, top, top])
      const orange = [0.6, 0.3, 0.1].map(v => encodeTransfer(SPACES.srgb.trc, v) * top)
      for (let c = 0; c < 3; c++) expect(Math.abs(out[8 + c] - orange[c])).toBeLessThan(2)
    }
  })

  it('keeps the primaries of the output space pure', async () => {
    const gpu = await testGpu()
    const corners: [number, number, number][] = [[1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1], [1, 0, 1]]
    const patches = new Float32Array(corners.flatMap(c => [...apply3(SPACES['display-p3'].toXyzD50, c), 1]))
    const out = await run(gpu, patches, corners.length, 1, { space: 'display-p3', bits: 8, seed: 1 })
    expect([...out]).toEqual(corners.flatMap(c => [...c.map(v => v * 255), 255]))
  })

  // Pure black once came out as 1 now and then at 16 bit, where a gamma curve was evaluated as pow(1e-20, 1/2.2).
  it.each(names)('%s: large black and white areas carry no noise at all', async space => {
    const gpu = await testGpu()
    const size = 256, half = size * size / 2
    const flat = new Float32Array(size * size * 4)
    for (let i = 0; i < size * size; i++) flat.set(i < half ? [0, 0, 0, 1] : [...D50_XYZ, 1], i * 4)
    for (const bits of [8, 16] as const) {
      const top = 2 ** bits - 1
      const out = await run(gpu, flat, size, size, { space, bits, seed: 3 })
      // XYZ output is not an RGB space: its white is (0.9642, 1, 0.8249).
      const stray = out.filter((v, i) => i % 4 !== 3 && (i < half * 4 ? v !== 0 : v !== top && space !== 'xyz-d50'))
      expect(stray.length).toBe(0)
    }
  })

  it('gives tiles, also 1 pixel wide or starting outside the picture, the same pixels as the whole', async () => {
    const gpu = await testGpu()
    const whole = { space: 'srgb', bits: 16, seed: 9 } as const
    const full = await run(gpu, data, width, height, whole)
    for (const [left, top, w, h] of [[8, 16, 24, 9], [60, 0, 1, 40], [-3, -5, 12, 11]]) {
      const tile = new Float32Array(w * h * 4)
      const inside = (i: number) => { const x = left + (i % w), y = top + Math.floor(i / w); return x >= 0 && y >= 0 ? (y * width + x) * 4 : -1 }
      for (let i = 0; i < w * h; i++) if (inside(i) >= 0) tile.set(data.subarray(inside(i), inside(i) + 4), i * 4)
      const p: EncodeParams = { ...whole, origin: [left, top] }
      const out = await run(gpu, tile, w, h, p)
      expect(maxDiff(out, encodeReference(tile, w, h, p))).toBeLessThanOrEqual(3)
      for (let i = 0; i < w * h; i++) if (inside(i) >= 0) expect([...out.slice(i * 4, i * 4 + 4)]).toEqual([...full.slice(inside(i), inside(i) + 4)])
    }
  })

  it('dithers with zero mean and triangular noise', async () => {
    const gpu = await testGpu()
    const size = 128, n = size * size
    const { trc, toXyzD50 } = SPACES.srgb
    // Grey levels exactly on, between and near the ends of the 8-bit steps.
    for (const step of [0.25, 0.7, 100, 100.5, 180.25, 254.6]) {
      const linear = step / 255 <= trc.d ? (step / 255) * trc.c : (trc.a * (step / 255) + trc.b) ** trc.g
      const xyz = apply3(toXyzD50, [linear, linear, linear])
      const flat = new Float32Array(n * 4)
      for (let i = 0; i < n; i++) flat.set([...xyz, 1], i * 4)
      const out = await run(gpu, flat, size, size, { space: 'srgb', bits: 8, seed: 7 })
      const green = meanAndVariance(out, 4, 1)
      // Standard error of the mean is below 0.005 steps.
      expect(Math.abs(green.mean - step)).toBeLessThan(0.02)
      if (step === 100) {
        // Triangular noise on an exact level: one step down or up with probability 1/8 each.
        const count = (v: number) => Array.from(out).filter((x, i) => i % 4 === 1 && x === v).length / n
        expect(count(99)).toBeCloseTo(0.125, 1.8)
        expect(count(100)).toBeCloseTo(0.75, 1.8)
        expect(count(101)).toBeCloseTo(0.125, 1.8)
      }
      // Total error variance of triangular dither plus rounding: 1/4 step², whatever the value.
      if (step > 1 && step < 254) expect(green.variance).toBeCloseTo(0.25, 1)
    }
  })

  it('has noise that depends on seed, position and channel', async () => {
    const gpu = await testGpu()
    const flat = new Float32Array(64 * 64 * 4)
    for (let i = 0; i < 64 * 64; i++) flat.set([D50_XYZ[0] * 0.2, 0.2, D50_XYZ[2] * 0.2, 1], i * 4)
    const a = await run(gpu, flat, 64, 64, { space: 'srgb', bits: 8, seed: 1 })
    const again = await run(gpu, flat, 64, 64, { space: 'srgb', bits: 8, seed: 1 })
    const b = await run(gpu, flat, 64, 64, { space: 'srgb', bits: 8, seed: 2 })
    expect(maxDiff(a, again)).toBe(0)
    const differing = (x: ArrayLike<number>, y: ArrayLike<number>) => Array.from(x).filter((v, i) => v !== y[i]).length
    expect(differing(a, b)).toBeGreaterThan(1000)
    const channel = (c: number) => Array.from(a).filter((_, i) => i % 4 === c)
    expect(differing(channel(0), channel(1))).toBeGreaterThan(300)
  })

  it('keeps the reference unbiased at every level', () => {
    for (const x of [0, 0.1, 0.5, 0.99, 1.3, 2, 127.37, 65534.2, 65535]) {
      let sum = 0
      const n = 200000
      for (let i = 0; i < n; i++) sum += dither(x / 65535, 65535, hash(3, i))
      expect(Math.abs(sum / n - x)).toBeLessThan(0.006)
    }
  })

  it('gives linear RGB without gamut mapping', async () => {
    const gpu = await testGpu()
    for (const space of ['srgb', 'rec2020', 'xyz-d50'] as const) {
      const field = gpu.upload(data, width, height)
      const enc = gpu.encoder()
      const linear = new EncodeStage(gpu).linear(enc, field, space)
      gpu.submit(enc)
      const out = await gpu.read(linear)
      expect(maxDiff(out, linearReference(data, space))).toBeLessThan(2e-5)
      if (space === 'srgb') expect(out.some(v => v < -0.01)).toBe(true)
      expect(out.some(v => v > 1.2)).toBe(true)
      gpu.release(linear)
    }
  })
})
