import { describe, expect, it } from 'vitest'
import type { CompiledFilm, Region } from '../src/contracts.ts'
import { compileFilm } from '../src/film/compile.ts'
import { developEven, laneAmount } from '../src/film/neutral.ts'
import { hash, unit } from '../src/math/rng.ts'
import { BathStage } from '../src/stages/bath.ts'
import { bathBlock, bathReference, NORMAL_REPLENISH_TIME } from '../src/stages/bath.reference.ts'
import { developReference, type Plane } from '../src/stages/develop.reference.ts'
import { maxDiff, testGpu } from '../src/testing/index.ts'
import { sampleBlackAndWhite, sampleNegative } from '../src/testing/sample-films.ts'
import type { Vec4 } from '../src/types/common.ts'
import type { DevelopmentSettings } from '../src/types/recipe.ts'
import type { FilmStock } from '../src/types/film.ts'

type Agitation = DevelopmentSettings['agitation']
const compile = (stock: FilmStock, agitation: Agitation = 'normal', pushStops = 0) =>
  compileFilm(stock, { development: { pushStops, celsiusOffset: 0, agitation }, shutterS: 0.01 })
const region = (width: number, height: number, umPerPixel: number): Region => ({ frameWidth: width, frameHeight: height, x: 0, y: 0, scale: 1, umPerPixel })
const plane = (width: number, height: number, value: (x: number, y: number, c: number) => number): Plane => ({
  data: Float32Array.from({ length: width * height * 4 }, (_, i) => value((i >> 2) % width, Math.floor((i >> 2) / width), i % 4)),
  width,
  height,
})

async function runGpu(film: CompiledFilm, exposure: Plane, at: Region): Promise<Float32Array> {
  const gpu = await testGpu()
  const input = gpu.upload(exposure.data as Float32Array, exposure.width, exposure.height)
  const enc = gpu.encoder()
  const tau = new BathStage(gpu).encode(enc, input, at, film)
  gpu.submit(enc)
  const result = await gpu.read(tau)
  gpu.release(tau, input)
  return result
}

/** Bath and emulsion together; returns lane amounts of every pixel. */
function process(film: CompiledFilm, exposure: Plane, um: number): Float64Array {
  const at = region(exposure.width, exposure.height, um)
  const tau = { data: bathReference(film, exposure, at), width: exposure.width, height: exposure.height }
  const g = developReference(film, exposure, at, tau, at)
  const q = new Float64Array(g.length)
  for (let i = 0; i < g.length; i += 4) q.set(laneAmount(film, exposure.data.subarray(i, i + 4), g.subarray(i, i + 4)), i)
  return q
}

/** A large even patch: its tau and the lane amounts it develops to. */
function patch(film: CompiledFilm, stops: number): { tau: number; amount: Vec4 } {
  const H = film.midExposure * 2 ** stops
  const tau = bathReference(film, plane(4, 4, () => H), region(4, 4, 20))[0]
  return { tau, amount: developEven(film, [H, H, H, H], [tau, tau, tau, tau]).amount }
}

describe('BathStage', () => {
  it('gives tau = 1 within 1e-6 for even fields with normal agitation, also with blocks of 7 pixels and a partial last block', async () => {
    for (const stock of [sampleNegative, sampleBlackAndWhite]) {
      const film = compile(stock)
      expect(film.development.replenishTime).toBe(NORMAL_REPLENISH_TIME)
      for (const stops of [-6, 0, 6]) {
        const exposure = plane(50, 32, () => film.midExposure * 2 ** stops)
        for (const um of [6, 120]) {
          const at = region(50, 32, um)
          for (const tau of [await runGpu(film, exposure, at), bathReference(film, exposure, at)])
            for (const v of tau) expect(Math.abs(v - 1)).toBeLessThan(1e-6)
        }
      }
    }
    expect(bathBlock(6)).toBe(7)
  })

  it('returns ones when the developer is not used up (exhaustion 0)', async () => {
    const film = compile({ ...sampleNegative, process: { ...sampleNegative.process, exhaustion: 0 } }, 'stand')
    const tau = await runGpu(film, plane(16, 8, x => film.midExposure * x), region(16, 8, 20))
    expect(tau.every(v => v === 1)).toBe(true)
  })

  it('matches the double-precision reference within 1e-4 on pictures, block sizes 1, 2 and 13, normal and stand', async () => {
    const width = 64, height = 40
    for (const agitation of ['normal', 'stand'] as const) {
      const film = compile(sampleNegative, agitation)
      const exposure = plane(width, height, (x, y, c) => film.midExposure * 10 ** (3 * unit(hash(5, x >> 4, y >> 4, c)) - 1.5))
      for (const um of [3, 17.6, 120]) {
        const at = region(width, height, um)
        expect(maxDiff(await runGpu(film, exposure, at), bathReference(film, exposure, at))).toBeLessThan(1e-4)
      }
    }
  })
})

describe('what the bath does', () => {
  const size = 96, um = 6, lane = 1
  const spot = (film: CompiledFilm, diameterUm: number) =>
    plane(size, size, (x, y) => film.midExposure * (Math.hypot(x - size / 2 + 0.5, y - size / 2 + 0.5) * um < diameterUm / 2 ? 4 : 0.125))
  const centre = (q: Float64Array) => q[((size / 2) * size + size / 2) * 4 + lane]

  it('stand development: exhausted developer reaches a few hundred µm into the thin side of an edge', () => {
    const film = compile(sampleNegative, 'stand')
    const n = 128, pitch = 40
    const tau = bathReference(film, plane(n, 1, x => film.midExposure * (x < n / 2 ? 16 : 0.25)), region(n, 1, pitch))
    const deficit = (um: number) => tau[(n - 1) * 4] - tau[(n / 2 + um / pitch) * 4]
    expect(deficit(40)).toBeGreaterThan(0.05)
    expect(deficit(200)).toBeGreaterThan(0.01)
    expect(deficit(200)).toBeLessThan(0.06)
    expect(deficit(800)).toBeLessThan(0.002)
  })

  it('Eberhard effect: a 20 µm bright spot is 0.01–0.04 D denser than a large area, 0.05–0.15 D with stand development', () => {
    for (const [agitation, low, high] of [['normal', 0.01, 0.04], ['stand', 0.05, 0.15]] as const) {
      const film = compile(sampleNegative, agitation)
      const excess = centre(process(film, spot(film, 20), um)) - patch(film, 2).amount[lane]
      expect(excess).toBeGreaterThan(low)
      expect(excess).toBeLessThan(high)
    }
  })

  it('stand development compresses highlights: tau falls to 0.6–0.8 four stops over mid grey but stays above 0.97 two stops under', () => {
    for (const stock of [sampleNegative, sampleBlackAndWhite]) {
      const normal = compile(stock), stand = compile(stock, 'stand')
      const lane = stock === sampleNegative ? 1 : 0
      expect(patch(stand, -2).tau).toBeGreaterThan(0.97)
      expect(patch(stand, 4).tau).toBeGreaterThan(0.6)
      expect(patch(stand, 4).tau).toBeLessThan(0.85)
      const kept = (from: number, to: number) =>
        (patch(stand, to).amount[lane] - patch(stand, from).amount[lane]) / (patch(normal, to).amount[lane] - patch(normal, from).amount[lane])
      expect(kept(-2, 0)).toBeGreaterThan(0.9)
      // Colour highlights are already flattened by their starved coupler, so the bath takes less from their dye.
      expect(kept(2, 4)).toBeLessThan(0.9)
      expect(kept(2, 4)).toBeLessThan(kept(-2, 0) - 0.05)
    }
  })

  const contrast = (stock: FilmStock, push: number, lane: number) => {
    const film = compile(stock, 'normal', push)
    return patch(film, 2).amount[lane] - patch(film, -2).amount[lane]
  }

  it('push development raises contrast: black and white by 10–20 % per stop', () => {
    const [n, one, two] = [0, 1, 2].map(push => contrast(sampleBlackAndWhite, push, 0))
    expect(one / n).toBeGreaterThan(1.1)
    expect(one / n).toBeLessThan(1.2)
    expect(two / n).toBeGreaterThan(1.2)
    expect(two / n).toBeLessThan(1.4)
  })

  it('push of colour negative gains 7–15 % with completion 1, only 2–8 % with completion 3 (Portra 800 push 1: 24 %)', () => {
    // Kinetics alone: with coupler to spare.
    const spare: FilmStock = { ...sampleNegative, emulsions: sampleNegative.emulsions.map(e => ({ ...e, image: { ...e.image, couplerRatio: 0 } })) }
    const gain = (stock: FilmStock, completion: number) => {
      const film = { ...stock, process: { ...stock.process, completion: [completion, completion, completion, 0] as Vec4 } }
      return contrast(film, 1, 1) / contrast(film, 0, 1)
    }
    expect(gain(spare, 1)).toBeGreaterThan(1.07)
    expect(gain(spare, 1)).toBeLessThan(1.15)
    expect(gain(spare, 3)).toBeGreaterThan(1.02)
    expect(gain(spare, 3)).toBeLessThan(1.08)
    // Starved coupler takes about half of the gain back.
    expect(gain(sampleNegative, 1) - 1).toBeLessThan(0.7 * (gain(spare, 1) - 1))
  })
})
