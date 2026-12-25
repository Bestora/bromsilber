import { describe, expect, it } from 'vitest'
import { hash, unit } from '../src/math/rng.ts'
import { shadingOf } from '../src/source/shading.ts'
import { demosaicReference } from '../src/stages/demosaic.reference.ts'
import { DemosaicStage, type ShadedBayerTile } from '../src/stages/demosaic.ts'
import { maxDiff, testGpu } from '../src/testing/index.ts'
import type { Vec3 } from '../src/types/common.ts'

type Cfa = [number, number, number, number]
type Scene = (x: number, y: number) => Vec3
const PATTERNS: Cfa[] = [[0, 1, 1, 2], [2, 1, 1, 0], [1, 0, 2, 1], [1, 2, 0, 1]]
const NEUTRAL: Vec3 = [0.5, 1, 0.65]
const N = 128

/** Camera RGB of a picture given in white-balanced terms, averaged over each pixel's area. */
function render(scene: Scene): Float64Array {
  const out = new Float64Array(N * N * 3)
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      for (let s = 0; s < 16; s++) {
        const v = scene(x + ((s % 4) + 0.5) / 4, y + (Math.floor(s / 4) + 0.5) / 4)
        for (let c = 0; c < 3; c++) out[(y * N + x) * 3 + c] += (v[c] * NEUTRAL[c]) / 16
      }
    }
  }
  return out
}

function mosaic(truth: ArrayLike<number>, cfa: Cfa = PATTERNS[0]): ShadedBayerTile {
  const samples = new Uint16Array(N * N)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) samples[y * N + x] = Math.round(100 + truth[(y * N + x) * 3 + cfa[(y & 1) * 2 + (x & 1)]] * 16000)
  return { samples, width: N, height: N, cfa, black: [100, 100, 100, 100], white: [16100, 16100, 16100, 16100], neutral: NEUTRAL }
}

function bilinear({ samples, cfa }: ShadedBayerTile): Float64Array {
  const out = new Float64Array(N * N * 4)
  const mirror = (i: number) => (i < 0 ? -i : i >= N ? 2 * N - 2 - i : i)
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const sum = [0, 0, 0]
      const count = [0, 0, 0]
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const c = cfa[((y + dy) & 1) * 2 + ((x + dx) & 1)]
          const w = (2 - Math.abs(dx)) * (2 - Math.abs(dy))
          sum[c] += (w * (samples[mirror(y + dy) * N + mirror(x + dx)] - 100)) / 16000
          count[c] += w
        }
      }
      for (let c = 0; c < 3; c++) out[(y * N + x) * 4 + c] = sum[c] / count[c]
      out[(y * N + x) * 4 + cfa[(y & 1) * 2 + (x & 1)]] = (samples[y * N + x] - 100) / 16000
    }
  }
  return out
}

/** PSNR in a display-like encoding, and the RMS error of R−G and B−G there, which is what false colour looks like. */
function quality(rgba: Float64Array, truth: Float64Array): { psnr: number; fringe: number } {
  let error = 0
  let colour = 0
  let n = 0
  const encode = (v: number, c: number) => Math.min(1, Math.max(0, v / NEUTRAL[c])) ** (1 / 2.2)
  for (let y = 8; y < N - 8; y++) {
    for (let x = 8; x < N - 8; x++) {
      const d = [0, 1, 2].map(c => encode(rgba[(y * N + x) * 4 + c], c) - encode(truth[(y * N + x) * 3 + c], c))
      error += d[0] ** 2 + d[1] ** 2 + d[2] ** 2
      colour += (d[0] - d[1]) ** 2 + (d[2] - d[1]) ** 2
      n++
    }
  }
  return { psnr: -10 * Math.log10(error / (3 * n)), fringe: Math.sqrt(colour / (2 * n)) }
}

/** Sum of five octaves of value noise, roughly the 1/f spectrum of natural pictures. */
function octaves(seed: number): (x: number, y: number) => number {
  const smooth = (t: number) => t * t * (3 - 2 * t)
  return (x, y) => [32, 16, 8, 4, 2].reduce((sum, cell, k) => {
    const i = Math.floor(x / cell)
    const j = Math.floor(y / cell)
    const fx = smooth(x / cell - i)
    const fy = smooth(y / cell - j)
    const v = (di: number, dj: number) => unit(hash(seed, k, i + di + 1000, j + dj + 1000))
    return sum + ((v(0, 0) * (1 - fx) + v(1, 0) * fx) * (1 - fy) + (v(0, 1) * (1 - fx) + v(1, 1) * fx) * fy - 0.5) * [1, 0.7, 0.5, 0.35, 0.25][k]
  }, 0)
}
const luminance = octaves(11)
const red = octaves(41)
const blue = octaves(77)

const zonePlate: Scene = (x, y) => {
  const v = 0.4 + 0.35 * Math.cos((Math.PI * ((x - N / 2) ** 2 + (y - N / 2) ** 2)) / (0.9 * 2 * N))
  return [v, v, v]
}
const slantedEdges: Scene = (x, y) => {
  const a = (x - 32) * Math.cos(0.09) + (y - 32) * Math.sin(0.09)
  const b = (y - 96) * Math.cos(0.11) - (x - 96) * Math.sin(0.11)
  const v = a > 0 !== b > 0 ? 0.7 : 0.12
  return x + 0.13 * y > 80 ? [0.9 * v, 0.7 * v, 0.35 * v] : [v, v, v]
}
const texture: Scene = (x, y) => {
  const l = 0.35 * Math.exp(1.2 * luminance(x, y))
  return [l * (1 + 0.35 * red(x / 3, y / 3)), l, l * (1 + 0.35 * blue(x / 3, y / 3))]
}

async function onGpu(tile: ShadedBayerTile): Promise<Float32Array> {
  const gpu = await testGpu()
  const e = gpu.encoder()
  const field = new DemosaicStage(gpu).encode(e, tile)
  gpu.submit(e)
  const data = await gpu.read(field)
  gpu.release(field)
  return data
}

describe('demosaicing', () => {
  it('GPU equals the double-precision reference for every CFA pattern, with shading and clipped highlights', async () => {
    const width = 45
    const height = 38
    const samples = Uint16Array.from({ length: width * height }, (_, n) => {
      const x = n % width
      const y = Math.floor(n / width)
      // noise, with a block of clipped and nearly clipped samples in the middle
      return x > 14 && x < 30 && y > 9 && y < 25 ? 15600 + Math.floor(400 * unit(hash(5, x, y))) : 100 + Math.floor(12000 * unit(hash(6, x, y)) ** 2)
    })
    const map = shadingOf({
      gainMaps: [0, 1, 2, 3].map(plane => ({ planes: [plane], columns: 3, rows: 2, originX: 0, originY: 0, spacingX: 0.5, spacingY: 1, gains: Float32Array.from({ length: 6 }, (_, i) => 1 + 0.07 * ((i + plane) % 4)) })),
    })
    for (const [k, cfa] of PATTERNS.entries()) {
      const tile: ShadedBayerTile = {
        samples, width, height, cfa, black: [100, 110, 90, 100], white: [16000, 16050, 15950, 16000], neutral: NEUTRAL,
        shading: k % 2 ? { map, x: 7, y: 3, imageWidth: 80, imageHeight: 60 } : undefined,
      }
      expect(maxDiff(await onGpu(tile), demosaicReference(tile))).toBeLessThan(2e-5)
    }
  })

  it.each([
    // scene, least PSNR in dB, least gain over bilinear in dB, false colour as a share of bilinear's at most
    ['zone plate', zonePlate, 44, 17, 0.2],
    ['slanted edges', slantedEdges, 46, 10, 0.35],
    ['natural texture', texture, 52, 10, 0.35],
  ] as const)('beats bilinear interpolation on a %s', (_, scene, psnr, gain, fringe) => {
    const truth = render(scene)
    const ours = quality(demosaicReference(mosaic(truth)), truth)
    const simple = quality(bilinear(mosaic(truth)), truth)
    expect(ours.psnr).toBeGreaterThan(psnr)
    expect(ours.psnr - simple.psnr).toBeGreaterThan(gain)
    expect(ours.fringe).toBeLessThan(fringe * simple.fringe)
  })

  it('works for every CFA pattern', () => {
    const truth = render(texture)
    for (const cfa of PATTERNS) expect(quality(demosaicReference(mosaic(truth, cfa)), truth).psnr).toBeGreaterThan(46)
  })

  it('keeps an even colour even', async () => {
    const even = await onGpu(mosaic(render(() => [0.3, 0.5, 0.4])))
    for (let n = 0; n < even.length; n += 4) [0.3, 0.5, 0.4].forEach((v, c) => expect(even[n + c]).toBeCloseTo(v * NEUTRAL[c], 3))
  })

  it('keeps a lamp far beyond clipping neutral up to its edge, instead of magenta', async () => {
    const lamp = render((x, y) => (Math.hypot(x - 64, y - 64) < 30 ? [3, 3, 3] : [0.2, 0.15, 0.1])).map(v => Math.min(1, v))
    const out = await onGpu(mosaic(lamp))
    for (let y = 30; y < 98; y++) {
      for (let x = 30; x < 98; x++) {
        const radius = Math.hypot(x - 64, y - 64)
        if (radius > 28) continue
        const [r, g, b] = [0, 1, 2].map(c => out[(y * N + x) * 4 + c] / NEUTRAL[c])
        expect((r + b) / 2 / g).toBeLessThan(1.1) // two pixels inside the edge
        if (radius > 24) continue
        expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(0.01)
        expect(g).toBeGreaterThan(1.9)
      }
    }
  })

  it('leaves no dark rim around saturated lights with hard edges', async () => {
    // red, blue, green, orange and two lights beyond clipping, on a dim grey ground
    const lights: Vec3[] = [[0.9, 0.06, 0.03], [0.04, 0.1, 0.9], [0.05, 0.8, 0.1], [0.9, 0.5, 0.02], [3, 0.1, 0.05], [0.05, 0.1, 4]]
    for (const [k, light] of lights.entries()) {
      for (const [cx, cy, radius] of [[64.3, 63.7, 14.3], [63.6, 64.4, 3]]) {
        const truth = render((x, y) => (Math.hypot(x - cx, y - cy) < radius ? light : [0.1, 0.1, 0.1])).map(v => Math.min(1, v))
        const out = await onGpu(mosaic(truth, PATTERNS[k % 4]))
        let darkest = Infinity
        for (let y = 40; y < 88; y++) {
          for (let x = 40; x < 88; x++) {
            // relative to the darker of ground and light in that channel
            for (let c = 0; c < 3; c++) darkest = Math.min(darkest, out[(y * N + x) * 4 + c] / NEUTRAL[c] / Math.min(0.1, light[c]))
          }
        }
        expect(darkest).toBeGreaterThan(0.3)
      }
    }
  })

  it('takes restored mosaics as they are', async () => {
    // Sensor values above the white level in all channels, as data restored elsewhere may hold them.
    const values: Vec3 = [2.4, 1.1, 1.9]
    const tile = { ...mosaic(render(() => values)), highlightsRestored: true }
    const out = await onGpu(tile)
    for (let n = 0; n < out.length; n += 4) values.forEach((v, c) => expect(out[n + c]).toBeCloseTo(v * NEUTRAL[c], 3))
    expect(maxDiff(out, demosaicReference(tile))).toBeLessThan(2e-5)
  })

  it('does not shift the mean of noisy shadows', () => {
    // flat grey six stops below clipping with the noise of about 25 electrons
    const width = 128
    const samples = Uint16Array.from({ length: width * width }, (_, n) => {
      const c = PATTERNS[0][(Math.floor(n / width) & 1) * 2 + (n & 1)]
      const normal = Math.sqrt(-2 * Math.log(unit(hash(3, n)))) * Math.cos(2 * Math.PI * unit(hash(4, n)))
      const electrons = 25 * NEUTRAL[c]
      return Math.round(1000 + ((electrons + Math.sqrt(electrons + 4) * normal) / 25) * 0.01 * 15000)
    })
    const out = demosaicReference({ samples, width, height: width, cfa: PATTERNS[0], black: [1000, 1000, 1000, 1000], white: [16000, 16000, 16000, 16000], neutral: NEUTRAL })
    for (let c = 0; c < 3; c++) {
      let sum = 0
      for (let y = 8; y < width - 8; y++) for (let x = 8; x < width - 8; x++) sum += out[(y * width + x) * 4 + c]
      expect(Math.abs(sum / (width - 16) ** 2 / (0.01 * NEUTRAL[c]) - 1)).toBeLessThan(0.02)
    }
  })
})
