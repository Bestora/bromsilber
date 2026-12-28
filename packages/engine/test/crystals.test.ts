import { describe, expect, it } from 'vitest'
import type { CompiledFilm, CompileOptions, Region } from '../src/contracts.ts'
import { compileFilm } from '../src/film/compile.ts'
import { laneMoments } from '../src/film/neutral.ts'
import { film as stockFilm } from '../src/film/library.ts'
import { maxDiff, meanAndVariance, testGpu } from '../src/testing/index.ts'
import { SAMPLE_FILMS, sampleBlackAndWhite, sampleNegative, sampleReversal } from '../src/testing/sample-films.ts'
import type { FilmStock } from '../src/types/film.ts'
import { CrystalStage, resolveMode, type CrystalMode } from '../src/stages/crystals.ts'
import { COMMON } from '../src/gpu/wgsl.ts'
import { CRYSTAL_WGSL, SIZE_BINS, countBound, populationsOf, sizeTable } from '../src/stages/crystal-wgsl.ts'
import { cellKey, crystalCount, crystalShape, crystalWord, explicitPixel, statisticalPixel } from '../src/stages/crystals.reference.ts'

const compile = (stock: FilmStock, shutterS = 0.01, pushStops = 0): CompiledFilm =>
  compileFilm(stock, { development: { pushStops, celsiusOffset: 0, agitation: 'normal' }, shutterS } satisfies CompileOptions)

const region = (umPerPixel: number, x = 0, y = 0, scale = 1): Region => ({ frameWidth: 6000, frameHeight: 4000, x, y, scale, umPerPixel })

/** Exposure and developed fraction as functions of the field pixel and lane. */
type PerPixel = (i: number, j: number, lane: number) => number

const fill = (width: number, height: number, f: PerPixel) => {
  const data = new Float32Array(width * height * 4)
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) for (let lane = 0; lane < 4; lane++) data[(j * width + i) * 4 + lane] = f(i, j, lane)
  return data
}

async function run(film: CompiledFilm, at: Region, width: number, height: number, H: Float32Array, g: Float32Array, mode: CrystalMode, seed = 1, budget?: number) {
  const gpu = await testGpu()
  const stage = new CrystalStage(gpu)
  if (budget) stage.dispatchBudget = budget
  const exposure = gpu.upload(H, width, height), developed = gpu.upload(g, width, height)
  const enc = gpu.encoder()
  const out = stage.encode(enc, exposure, developed, at, film, { seed, mode })
  gpu.submit(enc)
  const data = await gpu.read(out)
  gpu.release(out)
  return data
}

const uniform = (film: CompiledFilm, umPerPixel: number, size: number, logE: number, g: number, mode: CrystalMode, seed = 1) =>
  run(film, region(umPerPixel), size, size, fill(size, size, () => film.midExposure * 10 ** logE), fill(size, size, () => g), mode, seed)

/** Single silver atoms that decay after 20 ms: at exposures of minutes the weights of the first two gaps run into the thousands. */
const shortLived: FilmStock = {
  ...sampleNegative,
  emulsions: sampleNegative.emulsions.map(e => ({ ...e, crystals: e.crystals.map(c => ({ ...c, stateLifetimeS: 0.02 })) })),
}

const developing = (stock: FilmStock, development: 'partial' | 'granular'): FilmStock => ({ ...stock, process: { ...stock.process, development } })

const coupled = (stock: FilmStock, couplerRatio: number): FilmStock => ({ ...stock, emulsions: stock.emulsions.map(e => ({ ...e, image: { ...e.image, couplerRatio } })) })

const lanesOf = (film: CompiledFilm) => [...new Set(populationsOf(film).map(p => p.lane))].sort()

describe('crystal generator', () => {
  it('size table has the moments of the log-normal distribution', () => {
    const film = compile(sampleNegative)
    const table = sizeTable(film)
    for (const p of populationsOf(film)) {
      const bins = table.subarray(p.index * SIZE_BINS, (p.index + 1) * SIZE_BINS)
      const mean = bins.reduce((s, a) => s + a, 0) / SIZE_BINS
      const square = bins.reduce((s, a) => s + a * a, 0) / SIZE_BINS
      // sigma of ln(diameter) is 0.28 in the sample films; area = diameter².
      expect(mean / Math.exp(2 * 0.28 ** 2)).toBeCloseTo(1, 5)
      expect(square / Math.exp(8 * 0.28 ** 2)).toBeCloseTo(1, 2)
    }
  })

  it('counts are Poisson distributed on both sides of the switch to the normal approximation', () => {
    for (const mean of [0.3, 4, 31.9, 32.1, 600]) {
      const counts = Array.from({ length: 100_000 }, (_, i) => crystalCount(cellKey(7, i % 317, i / 317 | 0, 3), mean))
      const s = meanAndVariance(counts)
      expect(Math.abs(s.mean - mean)).toBeLessThan(4 * Math.sqrt(mean / counts.length))
      expect(s.variance / mean).toBeGreaterThan(0.97)
      expect(s.variance / mean).toBeLessThan(1.03)
      expect(Math.max(...counts)).toBeLessThanOrEqual(countBound(mean))
    }
  })

  it('counts stay finite for the largest hashes, where the rounded f32 sum may never reach u', async () => {
    // With the bound of the statistical mode a sum that stops below u would loop for billions of steps and hang the GPU.
    const code = `${COMMON}${CRYSTAL_WGSL}
@group(0) @binding(0) var<storage, read_write> counts: array<u32>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let mean = 0.25 * f32(id.x + 1u);
  counts[id.y * 128u + id.x] = poissonCount(0xffffffffu - (id.y << 9u), mean, 100000u);
}`
    const gpu = await testGpu()
    const out = gpu.field(128, 8, 1)
    const enc = gpu.encoder()
    gpu.compute(enc, code, [out], [16, 1])
    gpu.submit(enc)
    const counts = new Uint32Array(await gpu.readBuffer(out.buffer, 128 * 8 * 4))
    counts.forEach((k, i) => expect(k, `mean ${0.25 * ((i % 128) + 1)}`).toBeLessThan(countBound(0.25 * ((i % 128) + 1))))
  })

  it('positions, sizes and fates of consecutive crystals and neighbouring cells are independent', () => {
    const rows: number[][] = []
    for (let cell = 0; cell < 2000; cell++) {
      const key = cellKey(1, cell % 50, cell / 50 | 0, 0), right = cellKey(1, (cell % 50) + 1, cell / 50 | 0, 0)
      for (let k = 0; k < 100; k++) {
        const w = crystalWord(key, k), s = crystalShape(w)
        rows.push([s.atX, s.atY, s.depth, s.angle / (2 * Math.PI), (w & 1023) / 1024, (w >>> 14) / 262144, (crystalWord(key, k + 1) >>> 10) / 4194304, (crystalWord(right, k) >>> 10) / 4194304])
      }
    }
    const n = rows.length
    const columns = rows[0].map((_, c) => { const v = rows.map(r => r[c]); const s = meanAndVariance(v); return v.map(x => (x - s.mean) / Math.sqrt(s.variance)) })
    for (let a = 0; a < columns.length; a++) {
      for (let b = a + 1; b < columns.length; b++) {
        const r = columns[a].reduce((s, x, i) => s + x * columns[b][i], 0) / n
        expect(Math.abs(r), `columns ${a},${b}`).toBeLessThan(4.5 / Math.sqrt(n))
      }
    }
    // Positions fill the cell evenly: chi-square over 16×16 bins (255 degrees of freedom, mean 255, sigma 23).
    const bins = new Array<number>(256).fill(0)
    for (const r of rows) bins[Math.floor(r[0] * 16) * 16 + Math.floor(r[1] * 16)]++
    expect(bins.reduce((s, c) => s + (c - n / 256) ** 2 / (n / 256), 0)).toBeLessThan(350)
  })
})

describe('CrystalStage against the double-precision reference', () => {
  const cases = [
    ...SAMPLE_FILMS.map(stock => ({ name: stock.id, film: compile(stock), at: region(3, -3, 5) })),
    { name: 'long exposure (reciprocity)', film: compile(sampleNegative, 200), at: region(3, 100, 7) },
    { name: 'very long exposure (powers underflow f32)', film: compile(shortLived, 600), at: region(3, 9, 9) },
    { name: 'push (fractional threshold)', film: compile(sampleNegative, 0.01, 1), at: region(3) },
    { name: 'two cells per pixel', film: compile(sampleReversal), at: region(2, -4, 8, 2) },
    { name: 'granular colour negative', film: compile(developing(sampleNegative, 'granular')), at: region(3, 4, 4) },
    { name: 'granular reversal', film: compile(developing(sampleReversal, 'granular')), at: region(3, 4, 4) },
  ]
  const width = 12, height = 9
  const H: (film: CompiledFilm) => PerPixel = film => (i, j, lane) => (i === 0 && j === 0 ? 0 : film.midExposure * 10 ** (-1.5 + (3 * ((i + lane) % width)) / width + j / height))
  const g: PerPixel = (i, j, lane) => [0.95, 0.8, 0.4, 0.6][lane] * (j === 1 ? 0 : 1 - i / (4 * width))

  for (const mode of ['explicit', 'statistical', 'mean'] as const) {
    it(mode, async () => {
      for (const { name, film, at } of cases) {
        const h = fill(width, height, H(film)), d = fill(width, height, g)
        const gpu = await run(film, at, width, height, h, d, mode, 99)
        const cpu = new Float32Array(gpu.length)
        for (let j = 0; j < height; j++) {
          for (let i = 0; i < width; i++) {
            const o = (j * width + i) * 4
            const px = [h.subarray(o, o + 4), d.subarray(o, o + 4)] as const
            cpu.set(mode === 'explicit' ? explicitPixel(film, at, 99, i, j, ...px) : statisticalPixel(film, at, 99, i, j, ...px, mode === 'statistical'), o)
          }
        }
        expect(maxDiff(gpu, cpu), `${name} ${mode}`).toBeLessThan(mode === 'explicit' ? 2e-5 : 2e-4)
      }
    })
  }
})

describe('statistics', () => {
  // 16384 pixels of 3×3 µm (750 to 1700 crystals each) per exposure.
  const size = 128, um = 3
  for (const stock of SAMPLE_FILMS) {
    it(`explicit, statistical and theory agree in mean and variance: ${stock.id}`, async () => {
      const film = compile(stock)
      const table: string[] = []
      for (const logE of [-0.6, -0.2, 0.2, 0.7, 1.3]) {
        const explicit = await uniform(film, um, size, logE, 0.9, 'explicit')
        const statistical = await uniform(film, um, size, logE, 0.9, 'statistical', 2)
        const H = film.midExposure * 10 ** logE
        const theory = laneMoments(film, [H, H, H, H], [0.9, 0.9, 0.9, 0.9])
        for (const lane of lanesOf(film)) {
          const e = meanAndVariance(explicit, 4, lane), s = meanAndVariance(statistical, 4, lane)
          const offset = film.development.fogOffset[lane]
          const mean = theory.mean[lane], variance = theory.variance[lane] / um ** 2
          // Sampling error of a mean over all pixels, relative; small except in the toe.
          const noise = Math.sqrt(variance) / size / mean
          const me = (e.mean + offset) / mean - 1, ms = (s.mean + offset) / mean - 1
          const ve = e.variance / variance - 1, vs = s.variance / variance - 1
          table.push(`lane ${lane} logE ${logE}: q ${mean.toFixed(4)}  mean err explicit ${(100 * me).toFixed(2)} % statistical ${(100 * ms).toFixed(2)} % (noise ${(100 * noise).toFixed(2)} %)  variance err ${(100 * ve).toFixed(1)} / ${(100 * vs).toFixed(1)} %`)
          expect(Math.abs(me - ms), `${stock.id} mean, lane ${lane} at ${logE}`).toBeLessThan(0.005 + 3 * noise)
          expect(Math.abs(me), `${stock.id} explicit mean, lane ${lane} at ${logE}`).toBeLessThan(0.005 + 2.5 * noise)
          expect(Math.abs(ve), `${stock.id} explicit variance, lane ${lane} at ${logE}`).toBeLessThan(0.05)
          expect(Math.abs(vs), `${stock.id} statistical variance, lane ${lane} at ${logE}`).toBeLessThan(0.05)
          expect(Math.abs(e.variance / s.variance - 1), `${stock.id} variance ratio, lane ${lane} at ${logE}`).toBeLessThan(0.06)
        }
      }
      if (process.env.CRYSTAL_REPORT) console.log(`${stock.id}\n${table.join('\n')}`)
    })
  }

  it('long exposures lose developed crystals as the latent image table predicts', async () => {
    const short = compile(sampleNegative, 0.01), long = compile(sampleNegative, 4000)
    const H = short.midExposure
    const a = await uniform(short, um, size, 0, 0.9, 'explicit'), b = await uniform(long, um, size, 0, 0.9, 'explicit')
    for (const lane of [0, 1, 2]) {
      const predicted = laneMoments(long, [H, H, H, H], [0.9, 0.9, 0.9, 0.9]).mean[lane]
      const measured = meanAndVariance(b, 4, lane).mean + long.development.fogOffset[lane]
      expect(Math.abs(measured / predicted - 1)).toBeLessThan(0.01)
      expect(measured).toBeLessThan(0.8 * meanAndVariance(a, 4, lane).mean)
    }
  })

  it('very long exposures in bright light still match the latent image table', async () => {
    const film = compile(shortLived, 600)
    for (const logE of [1, 1.7, 2.4]) {
      const H = film.midExposure * 10 ** logE
      const predicted = laneMoments(film, [H, H, H, H], [0.9, 0.9, 0.9, 0.9]).mean[1]
      const measured = meanAndVariance(await uniform(film, um, size, logE, 0.9, 'explicit'), 4, 1).mean + film.development.fogOffset[1]
      expect(Math.abs(measured / predicted - 1), `logE ${logE}`).toBeLessThan(0.015)
    }
  })

  it('unexposed film: fog only, which is zero for a negative and nearly all dye for reversal film', async () => {
    for (const stock of [sampleNegative, sampleReversal]) {
      const film = compile(stock)
      const q = await run(film, region(um), size, size, fill(size, size, () => 0), fill(size, size, () => 0.9), 'explicit')
      // Negative film: exactly the standard fog, which D-min already contains. Reversal: nearly all the dye there can be.
      const expected = laneMoments(film, [0, 0, 0, 0], [0.9, 0.9, 0.9, 0.9]).mean[1] - film.development.fogOffset[1]
      expect(Math.abs(meanAndVariance(q, 4, 1).mean - expected)).toBeLessThan(0.002 * film.latentMax[1])
    }
  })

  it('RMS granularity through a 48 µm aperture is that of a compound Poisson process', async () => {
    const film = compile(sampleBlackAndWhite)
    const n = 384, p = 3, radius = 24 / p
    const disc: number[] = []
    for (let y = -radius; y <= radius; y++) for (let x = -radius; x <= radius; x++) if (x * x + y * y <= radius * radius) disc.push(y * n + x)
    const report: string[] = []
    for (const logE of [-0.3, 0.6]) {
      const q = await uniform(film, p, n, logE, 0.9, 'explicit')
      const readings: number[] = []
      for (let y = radius; y < n - radius; y += 6) {
        for (let x = radius; x < n - radius; x += 6) readings.push(disc.reduce((s, o) => s + q[(y * n + x + o) * 4], 0) / disc.length)
      }
      const H = film.midExposure * 10 ** logE
      const predicted = Math.sqrt(laneMoments(film, [H, H, H, H], [0.9, 0.9, 0.9, 0.9]).variance[0] / (disc.length * p * p))
      const measured = Math.sqrt(meanAndVariance(readings).variance)
      report.push(`density ${meanAndVariance(readings).mean.toFixed(3)}: RMS×1000 ${(1000 * measured).toFixed(2)}, predicted ${(1000 * predicted).toFixed(2)}`)
      expect(Math.abs(measured / predicted - 1)).toBeLessThan(0.1)
    }
    if (process.env.CRYSTAL_REPORT) console.log(report.join('\n'))
  })

  it('the grain has no spatial pattern, and lanes and frames are independent', async () => {
    const film = compile(sampleNegative)
    const a = await uniform(film, um, size, 0.2, 0.9, 'explicit', 1), b = await uniform(film, um, size, 0.2, 0.9, 'explicit', 2)
    const s = await uniform(film, um, size, 0.2, 0.9, 'statistical', 1)
    const standard = (data: Float32Array, lane: number) => {
      const v = Array.from({ length: size * size }, (_, i) => data[i * 4 + lane])
      const m = meanAndVariance(v)
      return v.map(x => (x - m.mean) / Math.sqrt(m.variance))
    }
    const correlation = (u: number[], v: number[], dx: number, dy: number) => {
      let sum = 0, count = 0
      for (let y = 0; y < size - dy; y++) for (let x = 0; x < size - dx; x++) { sum += u[y * size + x] * v[(y + dy) * size + x + dx]; count++ }
      return sum / count
    }
    const limit = 4 / size
    for (const data of [a, s]) {
      const u = standard(data, 1)
      for (let dy = 0; dy <= 8; dy++) for (let dx = 0; dx <= 8; dx++) if (dx || dy) expect(Math.abs(correlation(u, u, dx, dy)), `lag ${dx},${dy}`).toBeLessThan(limit * 1.2)
    }
    expect(Math.abs(correlation(standard(a, 0), standard(a, 1), 0, 0))).toBeLessThan(limit)
    expect(Math.abs(correlation(standard(a, 1), standard(a, 2), 0, 0))).toBeLessThan(limit)
    expect(Math.abs(correlation(standard(a, 1), standard(b, 1), 0, 0))).toBeLessThan(limit)
  })
})

describe('pixels that hold billions of grains', () => {
  // Large formats in a small picture: one pixel is most of a square millimetre, and in the highlights the number of
  // equal grains that would give the noise passes what a u32 can count.
  it('keep their density in the highlights instead of turning thin', async () => {
    const film = compile(stockFilm('kodak-ektar-100'))
    const quiet = await uniform(film, 800, 8, 2.5, 1, 'mean')
    const noisy = await uniform(film, 800, 8, 2.5, 1, 'statistical')
    expect(Math.max(...quiet)).toBeGreaterThan(0.5)
    expect(maxDiff(noisy, quiet)).toBeLessThan(0.005)
    const H = [0, 1, 2, 3].map(() => film.midExposure * 10 ** 2.5)
    const reference = statisticalPixel(film, region(800), 1, 0, 0, H, [1, 1, 1, 1])
    expect(maxDiff(reference, statisticalPixel(film, region(800), 1, 0, 0, H, [1, 1, 1, 1], false))).toBeLessThan(0.005)
  })
})

describe('coupler and partial development', () => {
  /** Mean dye (with the fog) and variance × pixel area of the green lane, every crystal simulated, on `size`² pixels. */
  async function measure(film: CompiledFilm, um: number, size: number, logE: number, g = 0.9) {
    const s = meanAndVariance(await uniform(film, um, size, logE, g, 'explicit'), 4, 1)
    return { mean: s.mean + film.development.fogOffset[1], variance: s.variance * um * um }
  }

  it('grain falls towards high density when the coupler runs short, and only rises without', async () => {
    const exposures = [-0.4, 0.3, 1.3]
    for (const ratio of [3, 0]) {
      const film = compile(coupled(sampleNegative, ratio))
      const [low, middle, high] = await Promise.all(exposures.map(logE => measure(film, 3, 128, logE)))
      expect(middle.mean).toBeGreaterThan(1.1 * low.mean)
      expect(high.mean).toBeGreaterThan(middle.mean)
      if (ratio) {
        expect(high.variance).toBeLessThan(0.7 * middle.variance)
        expect(high.variance).toBeLessThan(0.7 * low.variance)
      } else {
        expect(middle.variance).toBeGreaterThan(1.1 * low.variance)
        expect(high.variance).toBeGreaterThan(1.1 * middle.variance)
      }
    }
  })

  it('does not depend on the pixel size: the coupler sees the local mean, not the crystals of one pixel', async () => {
    // 1.5 µm pixels hold a handful of fast crystals: d(S) of each pixel's own crystals would lose several per cent of the dye.
    const film = compile(coupled(sampleNegative, 3))
    const fine = await measure(film, 1.5, 192, 0.3), coarse = await measure(film, 6, 64, 0.3)
    const H = film.midExposure * 10 ** 0.3
    const theory = laneMoments(film, [H, H, H, H], [0.9, 0.9, 0.9, 0.9])
    for (const m of [fine, coarse]) {
      expect(Math.abs(m.mean / theory.mean[1] - 1)).toBeLessThan(0.008)
      expect(Math.abs(m.variance / theory.variance[1] - 1)).toBeLessThan(0.1)
    }
  })

  it('partial development gives the same dye with less noise than granular development', async () => {
    const g = 0.5
    const [partial, granular] = await Promise.all((['partial', 'granular'] as const).map(d => measure(compile(developing(coupled(sampleNegative, 0), d)), 3, 128, 0.3, g)))
    expect(Math.abs(partial.mean / granular.mean - 1)).toBeLessThan(0.01)
    // Every developable crystal by g (variance g²·V) against a share g of them completely (g·V); the fog adds a little to both.
    expect(partial.variance / granular.variance).toBeGreaterThan(0.95 * g)
    expect(partial.variance / granular.variance).toBeLessThan(1.15 * g)
  })

  it('colour defaults to partial development and silver to granular', () => {
    expect(compile(sampleNegative).development.partial).toBe(true)
    expect(compile(sampleReversal).development.partial).toBe(true)
    expect(compile(sampleBlackAndWhite).development.partial).toBe(false)
  })
})

describe('tiles', () => {
  it('different origins give identical pixels where they overlap, and splitting the work changes nothing', async () => {
    const film = compile(sampleNegative)
    // Exposure depends on the absolute position only.
    const H = (x0: number, y0: number): PerPixel => (i, j) => film.midExposure * (0.2 + ((x0 + i + 100) % 17) / 8 + ((y0 + j + 100) % 5) / 4)
    for (const mode of ['explicit', 'statistical'] as const) {
      const tile = (x: number, y: number, w: number, h: number, budget?: number) =>
        run(film, region(3, x, y), w, h, fill(w, h, H(x, y)), fill(w, h, () => 0.9), mode, 5, budget)
      const a = await tile(-8, -8, 48, 40), b = await tile(13, 7, 32, 24), c = await tile(-8, -8, 48, 40, 1)
      expect(maxDiff(a, c)).toBe(0)
      for (let j = 0; j < 24; j++) {
        const start = ((j + 15) * 48 + 21) * 4
        expect(maxDiff(a.subarray(start, start + 27 * 4), b.subarray(j * 32 * 4, j * 32 * 4 + 27 * 4))).toBe(0)
      }
    }
  })

  it('splits a picture with very many crystals per pixel into several submits, with the same grain', async () => {
    const film = compile(sampleNegative)
    const gpu = await testGpu()
    const stage = new CrystalStage(gpu)
    const exposure = gpu.upload(fill(24, 24, () => film.midExposure), 24, 24), developed = gpu.upload(fill(24, 24, () => 0.9), 24, 24)
    const develop = async (split: boolean) => {
      let submits = 1
      let enc = gpu.encoder()
      const next = () => (gpu.submit(enc), submits++, (enc = gpu.encoder()))
      const out = stage.encode(enc, exposure, developed, region(3), film, { seed: 5, mode: 'explicit', ...(split && { next }) })
      gpu.submit(enc)
      const data = await gpu.read(out)
      gpu.release(out)
      return { data, submits }
    }
    const whole = await develop(false)
    // Less than one row of one population: every row of every population goes on its own.
    stage.dispatchBudget = stage.submitBudget = 1
    const split = await develop(true)
    expect(split.submits).toBe(24 * populationsOf(film).length)
    expect(maxDiff(split.data, whole.data)).toBe(0)
  })

  it('auto simulates single crystals only while a pixel holds few enough of them', async () => {
    const film = compile(sampleNegative)
    expect(resolveMode(film, region(3), 'auto')).toBe('explicit')
    expect(resolveMode(film, region(6), 'auto')).toBe('statistical')
    expect(resolveMode(film, region(3, 0, 0, 4), 'auto')).toBe('statistical')
    expect(resolveMode(film, region(6), 'explicit')).toBe('explicit')
    expect(maxDiff(await uniform(film, 3, 16, 0, 0.9, 'auto'), await uniform(film, 3, 16, 0, 0.9, 'explicit'))).toBe(0)
  })
})
