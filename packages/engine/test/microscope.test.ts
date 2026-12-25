import { describe, expect, it } from 'vitest'
import type { CompiledFilm, MicroscopeView, Region } from '../src/contracts.ts'
import { compileFilm } from '../src/film/compile.ts'
import { pcg } from '../src/math/rng.ts'
import { maxDiff, meanAndVariance, testGpu } from '../src/testing/index.ts'
import { sampleBlackAndWhite, sampleNegative, sampleReversal } from '../src/testing/sample-films.ts'
import type { CrystalHabit, FilmStock } from '../src/types/film.ts'
import { crystalShape } from '../src/stages/crystals.reference.ts'
import { CrystalStage } from '../src/stages/crystals.ts'
import { CLEAR_LEVEL, GELATIN, MicroscopeStage, VIGNETTE } from '../src/stages/microscope.ts'
import { clumpArms, clumpDistance, microscopeReference } from '../src/stages/microscope.reference.ts'

const compile = (stock: FilmStock): CompiledFilm =>
  compileFilm(stock, { development: { pushStops: 0, celsiusOffset: 0, agitation: 'normal' }, shutterS: 0.01 })

const um = 3
const region: Region = { frameWidth: 6000, frameHeight: 4000, x: 100, y: 200, scale: 1, umPerPixel: um }

/** A view in the middle of a uniformly exposed field of 24×24 cells. */
const view = (show: 'crystals' | 'clouds', widthUm: number, outputWidth: number, outputHeight: number, extra: Partial<MicroscopeView> = {}): MicroscopeView =>
  ({ centerXUm: 112 * um, centerYUm: 212 * um, widthUm, outputWidth, outputHeight, seed: 4, show, lanes: [true, true, true, true], ...extra })

const N = 24
const field = (value: number) => new Float32Array(N * N * 4).fill(value)

async function render(film: CompiledFilm, v: MicroscopeView, logE = 0, at: Region = region) {
  const gpu = await testGpu()
  const H = field(film.midExposure * 10 ** logE), g = field(0.92)
  const enc = gpu.encoder()
  const image = new MicroscopeStage(gpu).encode(enc, gpu.upload(H, N, N), gpu.upload(g, N, N), at, film, v)
  gpu.submit(enc)
  const data = await gpu.read(image)
  gpu.release(image)
  return { data, H, g }
}

const habit = (h: CrystalHabit): FilmStock => ({
  ...sampleNegative,
  emulsions: sampleNegative.emulsions.map(e => ({ ...e, crystals: e.crystals.map(c => ({ ...c, habit: h, aspectRatio: 1.5 })) })),
})

const mean = (data: Float32Array, channel: number) => meanAndVariance(data, 4, channel).mean

/** The eyepiece darkening at an output pixel. */
const vignette = (i: number, j: number, w: number, h: number) => 1 - VIGNETTE * (((i + 0.5 - w / 2) ** 2 + (j + 0.5 - h / 2) ** 2) / ((w * w + h * h) / 4)) ** 2

async function expectParity(film: CompiledFilm, v: MicroscopeView, at: Region) {
  const { data, H, g } = await render(film, v, 0, at)
  const reference = microscopeReference(film, at, v, H, g, N)
  let sum = 0
  for (let i = 0; i < data.length; i++) sum += Math.abs(data[i] - reference[i])
  expect(sum / data.length).toBeLessThan(2e-5)
  expect(maxDiff(data, reference)).toBeLessThan(2e-3)
}

describe('MicroscopeStage against the double-precision reference', () => {
  const cases: [string, FilmStock, 'crystals' | 'clouds', number][] = [
    ['tablets', sampleNegative, 'crystals', 5], ['cubes', habit('cubic'), 'crystals', 5], ['octahedra', habit('octahedral'), 'crystals', 5],
    ['irregular', sampleBlackAndWhite, 'crystals', 5], ['dye clouds', sampleNegative, 'clouds', 12], ['reversal', sampleReversal, 'clouds', 12],
    ['silver grains', sampleBlackAndWhite, 'clouds', 8], ['far away', sampleNegative, 'crystals', 40],
  ]
  for (const [name, stock, show, width] of cases) {
    it(name, async () => {
      const film = compile(stock)
      await expectParity(film, view(show, width, 96, 72), region)
    })
  }

  it('far from the corner of the frame, where f32 µm are coarse', async () => {
    const at = { ...region, x: 20000, y: 13000 }
    await expectParity(compile(sampleNegative), view('crystals', 5, 96, 72, { centerXUm: (at.x + 12) * um, centerYUm: (at.y + 12) * um }), at)
  })
})

describe('what the microscope shows', () => {
  /** A film with one colourless (flat) emulsion on a clear base: its pictures can be read back as densities. */
  const grey = (stock: FilmStock, type: 'dye' | 'silver'): FilmStock => ({
    ...stock,
    base: { ...stock.base, dmin: [[380, 0], [730, 0]] },
    emulsions: [{ ...stock.emulsions[0], lane: 0, image: { ...stock.emulsions[0].image, type, name: 'grey', density: [[380, 1], [730, 1]], cloudUm: type === 'dye' ? 1.4 : 0 } }],
  })

  /** Lane amount the CrystalStage computes for the cells under a square view of 16×16 cells. */
  async function crystalStageMean(film: CompiledFilm, seed: number, logE = 0) {
    const gpu = await testGpu()
    const at = { ...region, x: 104, y: 204 }
    const enc = gpu.encoder()
    const q = new CrystalStage(gpu).encode(enc, gpu.upload(new Float32Array(1024).fill(film.midExposure * 10 ** logE), 16, 16), gpu.upload(new Float32Array(1024).fill(0.92), 16, 16), at, film, { seed, mode: 'explicit' })
    gpu.submit(enc)
    return mean(await gpu.read(q), 0)
  }

  /** Brightness relative to the clear film without the darkening of the eyepiece. */
  const transmission = (data: Float32Array, size: number) => Float32Array.from({ length: size * size }, (_, k) => data[k * 4 + 1] / CLEAR_LEVEL / vignette(k % size, k / size | 0, size, size))

  it('dye clouds and the veil under them hold exactly the dye the CrystalStage counts', async () => {
    const film = compile(grey(sampleNegative, 'dye'))
    const size = 192
    for (const logE of [0, 1.2]) {
      const { data } = await render(film, view('clouds', 16 * um, size, size), logE)
      const density = Array.from(transmission(data, size), t => -Math.log10(t))
      const expected = await crystalStageMean(film, 4, logE)
      expect(expected).toBeGreaterThan(0.2)
      expect(Math.abs(meanAndVariance(density).mean / expected - 1)).toBeLessThan(0.02)
    }
  })

  it('with little coupler the clouds in dense areas are fainter and sit on a veil', async () => {
    const size = 192
    const spread = async (couplerRatio: number) => {
      const stock = grey(sampleNegative, 'dye')
      stock.emulsions = stock.emulsions.map(e => ({ ...e, image: { ...e.image, couplerRatio } }))
      const { data } = await render(compile(stock), view('clouds', 16 * um, size, size), 1.2)
      const s = meanAndVariance(Array.from(transmission(data, size), t => -Math.log10(t)))
      return Math.sqrt(s.variance) / s.mean
    }
    // Relative noise of the picture: the veil adds density without structure.
    expect(await spread(3)).toBeLessThan(0.5 * await spread(0))
  })

  it("opaque silver grains give the density of Nutting's law", async () => {
    const film = compile(grey(sampleBlackAndWhite, 'silver'))
    const size = 384
    const { data } = await render(film, view('clouds', 16 * um, size, size))
    const expected = await crystalStageMean(film, 4)
    const measured = -Math.log10(meanAndVariance(transmission(data, size)).mean)
    expect(Math.abs(measured / expected - 1)).toBeLessThan(0.05)
  })

  it('zooming out keeps the brightness of silver: grains smaller than a pixel cover their share of it', async () => {
    const film = compile(grey(sampleBlackAndWhite, 'silver'))
    const expected = await crystalStageMean(film, 4)
    // 1 µm per pixel: most grains are smaller than that.
    const size = 96
    const { data } = await render(film, view('clouds', 96, size, size))
    expect(Math.abs(-Math.log10(meanAndVariance(transmission(data, size)).mean) / expected - 1)).toBeLessThan(0.08)
  })

  it('silver clumps have the opaque area they were asked for', () => {
    let covered = 0, total = 0
    for (let k = 0; k < 300; k++) {
      const clump = clumpArms(crystalShape(pcg(k)), 1)
      for (let y = -1.2; y < 1.2; y += 0.03) {
        for (let x = -1.2; x < 1.2; x += 0.03) if (clumpDistance(clump, [x, y]) < 0) covered += 0.03 * 0.03
      }
      total++
    }
    expect(Math.abs(covered / total - 1)).toBeLessThan(0.03)
  })

  it('zooming in shows the same crystals', async () => {
    const film = compile(sampleNegative)
    for (const show of ['crystals', 'clouds'] as const) {
      const size = 160
      const wide = (await render(film, view(show, 16, size, size))).data
      const close = (await render(film, view(show, 8, size, size))).data
      const other = (await render(film, view(show, 8, size, size, { seed: 5 }))).data
      /** Correlation of the middle of the wide view with a view of half the width, scaled down. */
      const correlation = (zoomed: Float32Array) => {
        const a: number[] = [], b: number[] = []
        for (let j = 0; j < size / 2; j++) {
          for (let i = 0; i < size / 2; i++) {
            a.push(wide[((j + size / 4) * size + i + size / 4) * 4 + 1] / vignette(i + size / 4, j + size / 4, size, size))
            let sum = 0
            for (let k = 0; k < 4; k++) sum += zoomed[((2 * j + (k >> 1)) * size + 2 * i + (k & 1)) * 4 + 1] / vignette(2 * i + (k & 1), 2 * j + (k >> 1), size, size)
            b.push(sum / 4)
          }
        }
        const ma = meanAndVariance(a), mb = meanAndVariance(b)
        return a.reduce((s, x, i) => s + (x - ma.mean) * (b[i] - mb.mean), 0) / (a.length - 1) / Math.sqrt(ma.variance * mb.variance)
      }
      expect(correlation(close), show).toBeGreaterThan(0.95)
      expect(Math.abs(correlation(other)), show).toBeLessThan(0.3)
    }
  })

  it('more light leaves more dark crystals; without lanes there is only the bare preparation', async () => {
    const film = compile(sampleNegative)
    const v = view('crystals', 12, 96, 96)
    const dim = (await render(film, v, -1)).data, bright = (await render(film, v, 1)).data
    expect(mean(bright, 1)).toBeLessThan(0.7 * mean(dim, 1))
    const empty = (await render(film, { ...v, lanes: [false, false, false, false] })).data
    const centre = (48 * 96 + 48) * 4
    for (let c = 0; c < 3; c++) expect(empty[centre + c]).toBeCloseTo(GELATIN[c], 3)
  })

  it('refuses a preview-resolution field', async () => {
    const gpu = await testGpu()
    const f = gpu.upload(field(0), N, N)
    expect(() => new MicroscopeStage(gpu).encode(gpu.encoder(), f, f, { ...region, scale: 2 }, compile(sampleNegative), view('clouds', 10, 32, 32))).toThrow(/full-resolution/)
  })
})
