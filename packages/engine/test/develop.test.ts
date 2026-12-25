import { describe, expect, it } from 'vitest'
import ektar from '../../../data/films/kodak-ektar-100.json' with { type: 'json' }
import type { CompiledFilm, Region } from '../src/contracts.ts'
import { compileFilm } from '../src/film/compile.ts'
import { developEven, laneAmount, neutralScale } from '../src/film/neutral.ts'
import { hash, unit } from '../src/math/rng.ts'
import { DevelopStage } from '../src/stages/develop.ts'
import { developReference, diffuse, discreteGaussian, type Plane } from '../src/stages/develop.reference.ts'
import { maxDiff, testGpu } from '../src/testing/index.ts'
import { sampleBlackAndWhite, sampleNegative, sampleReversal } from '../src/testing/sample-films.ts'
import type { Vec4 } from '../src/types/common.ts'
import type { FilmStock } from '../src/types/film.ts'

const compile = (stock: FilmStock) => compileFilm(stock, { development: { pushStops: 0, celsiusOffset: 0, agitation: 'normal' }, shutterS: 0.01 })
const region = (width: number, height: number, umPerPixel: number): Region => ({ frameWidth: width, frameHeight: height, x: 0, y: 0, scale: 1, umPerPixel })
const plane = (width: number, height: number, value: (x: number, y: number, c: number) => number): Plane => ({
  data: Float32Array.from({ length: width * height * 4 }, (_, i) => value((i >> 2) % width, Math.floor((i >> 2) / width), i % 4)),
  width,
  height,
})
const grey = (H: number): Vec4 => [H, H, H, H]

/** Sample negative with numbers from docs/research: C-41 stops near k·t = 1, stronger couplers, inhibitor reaching further. */
const couplerNegative: FilmStock = {
  ...sampleNegative,
  process: { ...sampleNegative.process, completion: [1, 1, 1, 0] },
  interimage: { inhibition: [[0.9, 1.4, 0.7, 0], [1.6, 0.9, 1.6, 0], [0.7, 1.4, 0.9, 0], [0, 0, 0, 0]], diffusionUm: 40, lifetime: 0.6 },
}

/** Lane amounts along one line of exposures, developed with fresh developer everywhere. */
function developLine(film: CompiledFilm, width: number, pitch: number, H: (x: number) => number): (x: number, lane: number) => number {
  const exposure = plane(width, 1, x => H(x))
  const g = developReference(film, exposure, region(width, 1, pitch), plane(width, 1, () => 1), region(width, 1, pitch))
  return (x, lane) => laneAmount(film, exposure.data.subarray(4 * x, 4 * x + 4), g.subarray(4 * x, 4 * x + 4))[lane]
}

/** Response of the green record to a faint neutral sine pattern, relative to very coarse detail. */
function adjacencyMtf(film: CompiledFilm, cyclesPerMm: number): number {
  const lane = 1, contrast = 0.1, mid = film.midExposure
  const period = 1000 / cyclesPerMm
  const n = Math.round(period / Math.min(2, period / 16))
  const width = n * Math.max(2, Math.ceil(400 / n))
  const wave = (x: number) => Math.cos((2 * Math.PI * (x + 0.5)) / n)
  const q = developLine(film, width, period / n, x => mid * (1 + contrast * wave(x)))
  let amplitude = 0
  for (let x = 0; x < width; x++) amplitude += (2 / width) * q(x, lane) * wave(x)
  const even = (f: number) => developEven(film, grey(mid * f)).amount[lane]
  return amplitude / ((even(1 + contrast) - even(1 - contrast)) / 2)
}

async function runGpu(film: CompiledFilm, exposure: Plane, at: Region, tau: Plane, bathRegion: Region): Promise<Float32Array> {
  const gpu = await testGpu()
  const input = gpu.upload(exposure.data as Float32Array, exposure.width, exposure.height)
  const bath = gpu.upload(tau.data as Float32Array, tau.width, tau.height)
  const enc = gpu.encoder()
  const g = new DevelopStage(gpu).encode(enc, input, at, bath, bathRegion, film)
  gpu.submit(enc)
  const result = await gpu.read(g)
  gpu.release(g, input, bath)
  return result
}

describe('inhibitor diffusion', () => {
  it('the discrete Gaussian has sum 1 and variance t from 0.01 to 400 px², and t adds up over steps', () => {
    for (const t of [0.01, 0.17, 1.6, 24, 400]) {
      const k = discreteGaussian(t)
      const sum = k.reduce((s, v, n) => s + (n ? 2 : 1) * v, 0)
      const variance = k.reduce((s, v, n) => s + 2 * n * n * v, 0)
      expect(sum).toBeCloseTo(1, 12)
      expect(Math.abs(variance / t - 1)).toBeLessThan(0.01)
    }
    const a = discreteGaussian(3), b = discreteGaussian(5), c = discreteGaussian(8)
    const at = (k: Float64Array, n: number) => k[Math.abs(n)] ?? 0
    for (let n = 0; n < 8; n++) {
      let sum = 0
      for (let m = -30; m <= 30; m++) sum += at(a, m) * at(b, n - m)
      expect(sum).toBeCloseTo(at(c, n), 3)
    }
  })

  it('mirrored borders keep the total, also when the kernel is 20 times wider than the field', () => {
    const field = { data: Float64Array.from({ length: 7 * 3 }, (_, i) => unit(hash(1, i))), width: 7, height: 3 }
    const out = diffuse(field, 1, discreteGaussian(400))
    const total = (v: ArrayLike<number>) => Array.from(v).reduce((s, x) => s + x, 0)
    expect(total(out)).toBeCloseTo(total(field.data), 10)
  })
})

describe('DevelopStage', () => {
  it('matches the double-precision reference within 2e-4 at 0.5, 5 and 60 µm per pixel, with the bath sampled through its region', async () => {
    const width = 40, height = 24
    for (const stock of [sampleNegative, sampleReversal]) {
      const film = compile(stock)
      const exposure = plane(width, height, (x, y, c) => film.midExposure * 10 ** (4 * unit(hash(2, x >> 2, y >> 2, c)) - 2))
      const bath = plane(9, 7, (x, y, c) => 0.6 + 0.6 * unit(hash(3, x, y, c)))
      for (const um of [0.5, 5, 60]) {
        const at: Region = { frameWidth: 400, frameHeight: 300, x: 100, y: -10, scale: 2, umPerPixel: um / 2 }
        const bathRegion: Region = { frameWidth: 400, frameHeight: 300, x: 0, y: 0, scale: 50, umPerPixel: um / 2 }
        const expected = developReference(film, exposure, at, bath, bathRegion)
        expect(maxDiff(await runGpu(film, exposure, at, bath, bathRegion), expected)).toBeLessThan(2e-4)
      }
    }
  })

  it('matches the reference with four lanes and a one-sided inhibition matrix, on fields 1 pixel wide or high', async () => {
    const film = compile({
      ...sampleNegative,
      emulsions: [...sampleNegative.emulsions, { ...sampleNegative.emulsions[0], id: 'fourth', lane: 3 }],
      process: { ...sampleNegative.process, completion: [1, 2, 3, 4], fog: [0.02, 0.02, 0.02, 0.02] },
      // Each lane is slowed by the next one only, so a transposed matrix cannot pass.
      interimage: { inhibition: [[0, 2, 0, 0], [0, 0, 3, 0], [0, 0, 0, 4], [5, 0, 0, 0]], diffusionUm: 30, lifetime: 0.6 },
    })
    for (const [width, height] of [[24, 16], [1, 40], [40, 1]]) {
      const exposure = plane(width, height, (x, y, c) => film.midExposure * 10 ** (4 * unit(hash(4, x, y, c)) - 2))
      const bath = plane(1, 1, () => 1)
      const at = region(width, height, 6), whole = { ...at, scale: 40 }
      expect(maxDiff(await runGpu(film, exposure, at, bath, whole), developReference(film, exposure, at, bath, whole))).toBeLessThan(2e-4)
    }
  })

  it('a tile with an apron of twice the inhibitor length matches the whole field within 2e-4: no seams', async () => {
    const film = compile(couplerNegative)
    const um = 8, width = 128, height = 8
    const apron = Math.ceil((2 * film.development.inhibitorUm) / um), from = 48, inner = 32
    // Texture everywhere: in an even area a mirrored tile border would be invisible.
    const value = (x: number, c: number) => film.midExposure * 10 ** (3 * unit(hash(6, x >> 2, c)) - 1)
    const bath = plane(1, 1, () => 1), whole = { ...region(width, height, um), scale: width }
    const full = await runGpu(film, plane(width, height, (x, _, c) => value(x, c)), region(width, height, um), bath, whole)
    const tileWidth = inner + 2 * apron
    const at: Region = { ...region(width, height, um), x: from - apron, y: -apron }
    const tile = await runGpu(film, plane(tileWidth, height + 2 * apron, (x, _, c) => value(x + from - apron, c)), at, bath, whole)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < inner; x++)
        for (let c = 0; c < 4; c++) expect(Math.abs(tile[((y + apron) * tileWidth + x + apron) * 4 + c] - full[(y * width + x + from) * 4 + c])).toBeLessThan(2e-4)
  })

  it('an even field reproduces developEven within 0.2 % from 0.5 to 60 µm per pixel', async () => {
    for (const stock of [sampleNegative, sampleBlackAndWhite, sampleReversal]) {
      const film = compile(stock)
      for (const um of [0.5, 6, 60]) {
        for (const stops of [-4, 0, 5]) {
          const H = film.midExposure * 2 ** stops
          const g = await runGpu(film, plane(16, 16, () => H), region(16, 16, um), plane(2, 2, () => 0.9), { ...region(2, 2, um), scale: 8 })
          const even = developEven(film, grey(H), grey(0.9)).developed
          g.forEach((v, i) => expect(Math.abs(v - even[i % 4])).toBeLessThanOrEqual(0.002 * even[i % 4]))
        }
      }
    }
  })
})

describe('kinetics', () => {
  /** Much silver and much inhibitor (fitted to Ektar 100), and strong exposures develop faster still: as stiff as films get. */
  const stiff = { ...(ektar as unknown as FilmStock), process: { ...(ektar as unknown as FilmStock).process, exposureGain: 2 } }

  it('24 steps are within 0.003 of the converged solution, also strongly inhibited and overexposed', () => {
    for (const stock of [sampleNegative, sampleReversal, sampleBlackAndWhite, stiff]) {
      const film = compile(stock)
      for (const stops of [-2, 0, 3, 6, 9]) {
        for (const lit of [[1, 1, 1], [1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
          const H = [0, 1, 2, 3].map(c => film.midExposure * (lit[c] ? 2 ** stops : 1 / 16)) as Vec4
          const coarse = developEven(film, H).amount, converged = developEven(film, H, [1, 1, 1, 1], 600).amount
          expect(maxDiff(coarse, converged), `${stock.id} ${stops} stops, lanes ${lit}`).toBeLessThan(0.003)
        }
      }
    }
  })

  it('an induction period makes push stronger', () => {
    const gain = (inductionMinutes: number) => {
      const stock = { ...sampleBlackAndWhite, process: { ...sampleBlackAndWhite.process, inductionMinutes } }
      const contrast = (pushStops: number) => {
        const film = compileFilm(stock, { development: { pushStops, celsiusOffset: 0, agitation: 'normal' }, shutterS: 0.01 })
        const q = (stops: number) => developEven(film, grey(film.midExposure * 2 ** stops)).amount[0]
        return q(2) - q(-2)
      }
      return contrast(1) / contrast(0)
    }
    expect(gain(1.5)).toBeGreaterThan(gain(0) + 0.02)
  })

  it('slide film with strong interimage effects reaches clear highlights only when strong exposures develop faster', () => {
    const highlights = (exposureGain: number) => {
      const film = compile({ ...sampleReversal, process: { ...sampleReversal.process, exposureGain } })
      return developEven(film, grey(film.midExposure * 2 ** 6)).amount.slice(0, 3)
    }
    for (const dye of highlights(0)) expect(dye).toBeGreaterThan(0.1)
    for (const dye of highlights(sampleReversal.process.exposureGain!)) expect(dye).toBeLessThan(0.02)
    // The inhibition is what holds the dye back without it.
    const free = compile({ ...sampleReversal, process: { ...sampleReversal.process, exposureGain: 0 }, interimage: { ...sampleReversal.interimage, inhibition: [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]] } })
    for (const dye of developEven(free, grey(free.midExposure * 2 ** 6)).amount.slice(0, 3)) expect(dye).toBeLessThan(0.02)
  })
})

describe('what the inhibitor does', () => {
  it('Mackie lines: an 8:1 step overshoots by 0.02–0.08 D on the dense side and dips 0.002–0.02 D on the thin side, both under 20 µm wide', () => {
    const film = compile(sampleNegative)
    const width = 400, um = 2, lane = 1
    const q = developLine(film, width, um, x => film.midExposure * (x < width / 2 ? 1 : 8))
    const thin = q(0, lane), dense = q(width - 1, lane)
    const over = Array.from({ length: width / 2 }, (_, i) => q(width / 2 + i, lane) - dense)
    const under = Array.from({ length: width / 2 }, (_, i) => thin - q(i, lane))
    const fullWidthHalfMax = (v: number[]) => v.filter(d => d > Math.max(...v) / 2).length * um
    expect(Math.max(...over)).toBeGreaterThan(0.02)
    expect(Math.max(...over)).toBeLessThan(0.08)
    expect(Math.max(...under)).toBeGreaterThan(0.002)
    expect(Math.max(...under)).toBeLessThan(0.02)
    for (const side of [over, under]) expect(fullWidthHalfMax(side)).toBeLessThanOrEqual(20)
  })

  it('adjacency MTF rises to 1.05–1.25 at 10 cycles/mm with coupler numbers from the literature (datasheets: median 1.09, maximum 1.41)', () => {
    const film = compile(couplerNegative)
    expect(adjacencyMtf(film, 1)).toBeCloseTo(1, 1)
    expect(adjacencyMtf(film, 10)).toBeGreaterThan(1.05)
    expect(adjacencyMtf(film, 10)).toBeLessThan(1.25)
  })

  /** The film without the couplings between layers; every layer keeps its own inhibitor. */
  const independent = (film: CompiledFilm): CompiledFilm => ({
    ...film,
    development: { ...film.development, inhibition: film.development.inhibition.map((row, i) => row.map((v, j) => (i === j ? v : 0))) as CompiledFilm['development']['inhibition'] },
  })

  it('interimage: a red exposure leaves 1–10 % less magenta and less yellow than independent layers would (sample film)', () => {
    const film = compile(sampleNegative)
    const H: Vec4 = [8 * film.midExposure, 0.8 * film.midExposure, 0.3 * film.midExposure, 0]
    const coupled = developEven(film, H).amount
    const alone = developEven(independent(film), H).amount
    expect(coupled[1]).toBeLessThan(0.99 * alone[1])
    expect(coupled[1]).toBeGreaterThan(0.9 * alone[1])
    expect(coupled[2]).toBeLessThan(alone[2])
  })

  it('interimage: separation/neutral gamma ratios of 1.15–1.45 with literature coupler numbers (patents: 1.15–1.65)', () => {
    const film = compile(couplerNegative)
    const mid = Math.log10(film.midExposure)
    for (const lane of [0, 1, 2]) {
      const q = (logH: number, separation: boolean) => developEven(film, [0, 1, 2, 3].map(c => (!separation || c === lane ? 10 ** logH : 0)) as Vec4).amount[lane]
      const gamma = (separation: boolean) => q(mid + 0.5, separation) - q(mid - 0.5, separation)
      expect(gamma(true) / gamma(false)).toBeGreaterThan(1.15)
      expect(gamma(true) / gamma(false)).toBeLessThan(1.45)
    }
  })

  it('the neutral scale over 9 log units is monotone, rising for negative and falling for reversal film', () => {
    for (const stock of [sampleNegative, sampleReversal]) {
      const film = compile(stock)
      const scale = neutralScale(film)
      const sign = film.reversal ? -1 : 1
      for (const q of scale.amount.slice(0, 3)) for (let i = 1; i < q.length; i++) expect(sign * (q[i] - q[i - 1])).toBeGreaterThan(-1e-6)
    }
  })
})
