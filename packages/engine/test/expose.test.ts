import { describe, expect, it } from 'vitest'
import type { ExposeParams, Region } from '../src/contracts.ts'
import { exposeReference, lookupChroma } from '../src/stages/expose.reference.ts'
import { ExposeStage } from '../src/stages/expose.ts'
import { buildChromaLut } from '../src/spectral/chroma-lut.ts'
import { integrate, onGrid } from '../src/spectral/grid.ts'
import { balanceIlluminant, planck } from '../src/spectral/tables.ts'
import { tristimulus } from '../src/spectral/upsample.ts'
import { sampleNegative } from '../src/testing/sample-films.ts'
import { testGpu } from '../src/testing/index.ts'
import { IDENTITY } from '../src/math/linalg.ts'
import { hash, unit } from '../src/math/rng.ts'

const reference = balanceIlluminant(sampleNegative.balanceKelvin)
const sensitivities = [0, 1, 2].map(lane => onGrid(sampleNegative.emulsions.find(e => e.lane === lane)!.sensitivity, -12).map(v => 10 ** v))
const chroma = buildChromaLut([...sensitivities, new Float64Array(71)], reference)

const midExposure = 8.125 / sampleNegative.iso
const params = (more: Partial<ExposeParams> = {}): ExposeParams => ({ toXyz: IDENTITY, gain: midExposure / 0.18, chroma, vignetteStops: 0, lamps: 0, ...more })
const whole = (width: number, height: number): Region => ({ frameWidth: width, frameHeight: height, x: 0, y: 0, scale: 1, umPerPixel: 6 })

/** XYZ of light with this spectrum at mid grey luminance. */
const grey = (spectrum: Float64Array, stops = 0) => {
  const xyz = tristimulus(spectrum)
  return xyz.map(v => (v / xyz[1]) * 0.18 * 2 ** stops)
}
/** Exposure of one pixel of colour XYZ (the matrix is the identity). */
const expose = (xyz: number[], p = params()) => [...exposeReference([...xyz, 0], 1, 1, whole(1, 1), p)]

describe('exposure', () => {
  it('a neutral of the balance illuminant gives H_mid · 2^EV in every lane', () => {
    for (const ev of [-3, 0, 2]) {
      const H = expose(grey(reference), params({ gain: (midExposure * 2 ** ev) / 0.18 }))
      for (let lane = 0; lane < 3; lane++) expect(H[lane] / (midExposure * 2 ** ev)).toBeCloseTo(1, 2)
      expect(H[3]).toBe(0)
    }
  })

  it('twice the light is twice the exposure', () => {
    const colour = [0.21, 0.12, 0.05]
    const one = expose(colour), two = expose(colour.map(v => 2 * v))
    for (let lane = 0; lane < 3; lane++) expect(two[lane]).toBeCloseTo(2 * one[lane], 12)
  })

  it('3200 K light on daylight film is +0.6 stops in red and -1.1 stops in blue', () => {
    const tungsten = planck(3200)
    const stops = expose(grey(tungsten)).slice(0, 3).map(H => Math.log2(H / midExposure))
    console.log(`3200 K on ${sampleNegative.balanceKelvin} K film, stops per lane: ${stops.map(s => s.toFixed(2)).join(' ')}`)
    expect(stops[0]).toBeGreaterThan(0.45)
    expect(stops[0]).toBeLessThan(0.75)
    expect(Math.abs(stops[1])).toBeLessThan(0.3)
    expect(stops[2]).toBeGreaterThan(-1.3)
    expect(stops[2]).toBeLessThan(-0.9)
    // The smooth spectrum found for that chromaticity exposes the layers like the blackbody itself.
    sensitivities.forEach((s, lane) => expect(Math.abs(stops[lane] - Math.log2(integrate(tungsten, s) / integrate(reference, s)))).toBeLessThan(0.08))
  })

  it('light cannot be negative and noise in the shadows stays small', () => {
    for (const black of [[0, 0, 0], [-0.01, -0.02, -0.01], [0.3, 0, 0.2], [0.1, -0.001, -0.4]]) expect(expose(black)).toEqual([0, 0, 0, 0])
    // Far below the noise floor the colour fades to white, whatever the ratio of the channels says.
    const Y = 1e-7
    for (const colour of [[0, Y, 0], [3 * Y, Y, -Y], [-Y, Y, 8 * Y]]) {
      const H = expose(colour)
      for (let lane = 0; lane < 3; lane++) expect(Math.abs(Math.log2(H[lane] / ((midExposure * Y) / 0.18)))).toBeLessThan(0.3)
    }
  })

  it('vignetting loses the given stops in the corners and nothing in the centre, also tile by tile', () => {
    const [W, H] = [101, 67]
    const p = params({ vignetteStops: 2 })
    const rgb = Array.from({ length: W * H }, () => [...grey(reference), 0]).flat()
    const out = exposeReference(rgb, W, H, whole(W, H), p)
    const flat = exposeReference(rgb, W, H, whole(W, H), params())
    const lost = (x: number, y: number) => Math.log2(flat[(y * W + x) * 4 + 1] / out[(y * W + x) * 4 + 1])
    expect(lost(50, 33)).toBeCloseTo(0, 10)
    // The outermost pixel centre sits half a pixel inside the corner.
    expect(lost(0, 0)).toBeGreaterThan(1.95)
    expect(lost(0, 0)).toBeLessThanOrEqual(2)
    expect(lost(100, 66)).toBeCloseTo(lost(0, 0), 10)
    const corner = exposeReference([...grey(reference), 0], 1, 1, { ...whole(W, H), x: -0.5, y: -0.5 }, p)
    expect(Math.log2(flat[1] / corner[1])).toBeCloseTo(2, 10)
    const tile = exposeReference(rgb.slice(0, 16), 2, 2, { ...whole(W, H), x: 40, y: 20 }, p)
    expect(tile[(1 * 2 + 1) * 4]).toBeCloseTo(out[(21 * W + 41) * 4], 12)
  })

  it('interpolates the table with a cubic that is exact for parabolas and cut off at 0', () => {
    const size = 8
    const parabola = (i: number, j: number) => 30 + i * i - 4 * j + 0.5 * i * j
    const data = Float32Array.from({ length: size * size * 4 }, (_, k) => (k % 4 === 0 ? parabola((k / 4) % size, Math.floor(k / 4 / size)) : 0))
    // One bright texel: the cubic undershoots next to it.
    data[(3 * size + 3) * 4 + 1] = 1
    const table = { size, uvMax: 0.7, data }
    for (const [x, y] of [[1.25, 2.5], [3.7, 4.1], [5.5, 1.9]]) expect(lookupChroma(table, x / 10, y / 10)[0]).toBeCloseTo(parabola(x, y), 5)
    expect(lookupChroma(table, 0.3, 0.3)[1]).toBeCloseTo(1, 10)
    expect(lookupChroma(table, 0.45, 0.3)[1]).toBe(0)
  })

  it('the GPU matches the reference', async () => {
    const gpu = await testGpu()
    const [width, height] = [67, 45]
    const rgb = new Float32Array(width * height * 4)
    for (let i = 0; i < width * height; i++) {
      // Camera values over 16 stops, some channels below zero, a few highlights above 1 and a few black pixels.
      const level = i % 97 === 0 ? 0 : 2 ** (unit(hash(1, i)) * 16 - 13)
      for (let c = 0; c < 3; c++) rgb[i * 4 + c] = level * (unit(hash(2, i, c)) * 1.2 - 0.1)
      if (i % 5 === 0) rgb[i * 4 + 3] = level * unit(hash(3, i)) * 2
    }
    const region: Region = { frameWidth: 6000, frameHeight: 4000, x: -48, y: 1200, scale: 3.5, umPerPixel: 6 }
    const p = params({ toXyz: [0.66, 0.25, 0.09, 0.27, 0.68, 0.05, 0.02, -0.12, 1.19], gain: (midExposure * 2) / 0.18, vignetteStops: 1.5, lamps: 30 })
    const input = gpu.upload(rgb, width, height)
    const stage = new ExposeStage(gpu)
    const encoder = gpu.encoder()
    const output = stage.encode(encoder, input, region, p)
    gpu.submit(encoder)
    const actual = await gpu.read(output)
    const expected = exposeReference(rgb, width, height, region, p)
    // Relative error, with a floor far below the toe of any film for pixels where the matrix nearly cancels.
    let worst = 0
    for (let i = 0; i < expected.length; i++) worst = Math.max(worst, Math.abs(actual[i] - expected[i]) / Math.max(expected[i], midExposure * 1e-4))
    console.log(`expose: GPU against reference, largest relative error ${worst.toExponential(1)}`)
    // 0.007 stops: where the cubic runs steeply towards 0, the f32 position in the table limits a small response.
    expect(worst).toBeLessThan(5e-3)
    expect(actual.every(v => Number.isFinite(v) && v >= 0)).toBe(true)
  })

  it('raises light sources by their share of the light, so that averages stay exact', () => {
    const p = params({ lamps: 2 ** 6 - 1 })
    const sum = (rgb: number[]) => rgb[0] + rgb[1] + rgb[2]
    const lamp = [0.9, 1, 1.1], wall = [0.018, 0.02, 0.022]
    const [bright, dark] = [exposeReference([...lamp, sum(lamp)], 1, 1, whole(1, 1), p), exposeReference([...wall, 0], 1, 1, whole(1, 1), p)]
    const plain = exposeReference([...lamp, 0], 1, 1, whole(1, 1), p)
    // one lamp in a block of eight pixels, averaged before the exposure
    const mean = [0, 1, 2].map(c => (lamp[c] + 7 * wall[c]) / 8)
    const block = exposeReference([...mean, sum(lamp) / 8], 1, 1, whole(1, 1), p)
    for (let lane = 0; lane < 3; lane++) {
      expect(bright[lane] / plain[lane]).toBeCloseTo(64, 6)
      expect(block[lane] / ((bright[lane] + 7 * dark[lane]) / 8)).toBeCloseTo(1, 6)
    }
  })

  it('the GPU interpolates a rough table with negative values like the reference', async () => {
    const gpu = await testGpu()
    const [width, height, size] = [64, 48, 12]
    const table = { size, uvMax: 0.65, data: Float32Array.from({ length: size * size * 4 }, (_, k) => unit(hash(3, k)) * 2 - 0.5) }
    // XYZ straight from the field: chromaticities all over the table and beyond its edges.
    const rgb = Float32Array.from({ length: width * height * 4 }, (_, k) => unit(hash(4, k)) ** 4)
    const p = params({ chroma: table })
    const input = gpu.upload(rgb, width, height)
    const encoder = gpu.encoder()
    const output = new ExposeStage(gpu).encode(encoder, input, whole(width, height), p)
    gpu.submit(encoder)
    const actual = await gpu.read(output)
    const expected = exposeReference(rgb, width, height, whole(width, height), p)
    let worst = 0, zeros = 0
    for (let i = 0; i < expected.length; i++) {
      worst = Math.max(worst, Math.abs(actual[i] - expected[i]) / midExposure)
      if (expected[i] === 0) zeros++
      expect(actual[i]).toBeGreaterThanOrEqual(0)
    }
    expect(zeros).toBeGreaterThan(100)
    expect(worst).toBeLessThan(1e-3)
  })
})
