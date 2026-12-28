import { describe, expect, it } from 'vitest'
import eterna from '../../../data/films/fuji-eterna-500.json' with { type: 'json' }
import { D50_XY, D50_XYZ, SPACES } from '../src/color/spaces.ts'
import { adaptationMatrix, BRADFORD, xyzToXy } from '../src/color/cat.ts'
import type { CompiledFilm, NeutralScale } from '../src/contracts.ts'
import { compileFilm } from '../src/film/compile.ts'
import { developEven, neutralScale } from '../src/film/neutral.ts'
import { apply3 } from '../src/math/linalg.ts'
import { hash, unit } from '../src/math/rng.ts'
import { compileScan } from '../src/scan/compile.ts'
import { fromLab, SURFACES } from '../src/scan/optimise.ts'
import { scanner, scanners, type ScannerDefinition } from '../src/scan/scanners.ts'
import { liftSlide } from '../src/scan/tone.ts'
import { DirectStage } from '../src/stages/direct.ts'
import { directReference } from '../src/stages/direct.reference.ts'
import { lookupChroma } from '../src/stages/expose.reference.ts'
import { ScanStage } from '../src/stages/scan.ts'
import { readFilm, renderValues, scanReference } from '../src/stages/scan.reference.ts'
import { balanceIlluminant } from '../src/spectral/tables.ts'
import { chromaticity } from '../src/spectral/upsample.ts'
import { maxDiff, testGpu } from '../src/testing/index.ts'
import { sampleBlackAndWhite, sampleNegative, sampleReversal, sampleTungstenNoRemjet } from '../src/testing/sample-films.ts'
import type { Vec3, Vec4 } from '../src/types/common.ts'
import type { FilmStock } from '../src/types/film.ts'
import type { ScanSettings } from '../src/types/recipe.ts'

interface Film { film: CompiledFilm; neutral: NeutralScale }
const compile = (stock: FilmStock): Film => {
  const film = compileFilm(stock, { development: { pushStops: 0, celsiusOffset: 0, agitation: 'normal' }, shutterS: 0.008 })
  return { film, neutral: neutralScale(film) }
}
const negative = compile(sampleNegative)
const tungsten = compile(sampleTungstenNoRemjet)
const silver = compile(sampleBlackAndWhite)
const slide = compile(sampleReversal)
const negatives = [negative, tungsten, silver]
const all = [...negatives, slide]
const INVERSIONS = ['profiled', 'basic'] as const

const settings = (change: Partial<ScanSettings> = {}): ScanSettings =>
  ({ mode: 'scan', scannerId: 'minilab', inversion: 'profiled', brightness: 0, contrast: 1, balance: [0, 0, 0], black: 0, white: 1, ...change })

const program = (f: Film, change: Partial<ScanSettings> = {}, device: ScannerDefinition = scanner('minilab')) =>
  compileScan(f.film, f.neutral, settings(change), device)

/** Lane amounts of a grey `stops` away from the metered mid grey. */
function grey(f: Film, stops: number): Vec4 {
  const H = f.film.midExposure * 2 ** stops
  return developEven(f.film, [H, H, H, H]).amount
}
const render = (f: Film, amount: Vec4, change: Partial<ScanSettings> = {}, device?: ScannerDefinition): Vec3 => {
  const p = program(f, change, device)
  return renderValues(p, readFilm(p, amount))
}

/** Lane amounts of a surface (XYZ relative to D50 white) in light of the film's balance, `stops` away from metered. */
function expose(f: Film, surface: Vec3, stops = 0): Vec4 {
  const white = chromaticity(balanceIlluminant(f.film.stock.balanceKelvin))
  const xyz = apply3(adaptationMatrix(D50_XY, white, BRADFORD), surface)
  const sum = xyz[0] + 15 * xyz[1] + 3 * xyz[2]
  const E = lookupChroma(f.film.chroma, (4 * xyz[0]) / sum, (9 * xyz[1]) / sum)
  return developEven(f.film, E.map(e => f.film.midExposure * 2 ** stops * (xyz[1] / 0.18) * e) as Vec4).amount
}

/** Distance of a colour's chromaticity from D50 white. */
const cast = (xyz: Vec3) => Math.hypot(...xyzToXy(xyz).map((v, i) => v - D50_XY[i]))

/** Random lane amounts from clear film to beyond the densest the film can reach, the corners first. */
function randomAmounts(f: Film, count: number): Float32Array {
  const lanes = f.film.stock.emulsions.map(e => e.lane)
  const out = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    for (const lane of lanes) {
      const u = i === 0 ? 0 : i === 1 ? 1 : unit(hash(i, lane))
      out[i * 4 + lane] = 1.2 * f.film.latentMax[lane] * u * u
    }
  }
  return out
}

describe('scan stage on the GPU', () => {
  it('matches the reference for every film, scanner, inversion and control', async () => {
    const gpu = await testGpu()
    const stage = new ScanStage(gpu)
    for (const f of all) {
      for (const device of scanners) {
        for (const inversion of INVERSIONS) {
          const changed = device.id === 'drum' ? { brightness: -0.7, contrast: 1.3, balance: [0.3, 0, -0.4] as Vec3, black: 0.1, white: 0.9, saturation: 1.4 } : {}
          const p = program(f, { inversion, ...changed }, device)
          const amount = gpu.upload(randomAmounts(f, 13 * 11), 13, 11)
          const e = gpu.encoder()
          const out = stage.encode(e, amount, p)
          gpu.submit(e)
          const expected = scanReference(await gpu.read(amount), p)
          expect(maxDiff(await gpu.read(out), expected), `${f.film.stock.id} ${device.id} ${inversion}`).toBeLessThan(2e-3)
          gpu.release(out)
        }
      }
    }
  })
})

describe('inversion', () => {
  it('keeps a grey wedge neutral when profiled, on every film and scanner', () => {
    for (const f of negatives) {
      for (const device of scanners) {
        const p = program(f, {}, device)
        for (let stops = -5; stops <= 5; stops += 0.5) {
          expect(cast(renderValues(p, readFilm(p, grey(f, stops)))), `${f.film.stock.id} ${device.id} ${stops}`).toBeLessThan(5e-4)
        }
      }
    }
  })

  it('puts mid grey at 18 % of white in both inversions, neutral', () => {
    for (const f of negatives) {
      for (const inversion of INVERSIONS) {
        const xyz = render(f, grey(f, 0), { inversion })
        expect(xyz[1]).toBeCloseTo(0.18, 2)
        expect(cast(xyz)).toBeLessThan(5e-4)
      }
    }
  })

  it('exposes a slide so that its mid grey is 18 % and its clear film white', () => {
    for (const inversion of INVERSIONS) {
      expect(render(slide, grey(slide, 0), { inversion })[1]).toBeCloseTo(0.18, 2)
      expect(render(slide, [0, 0, 0, 0], { inversion })[1]).toBeCloseTo(1, 3)
    }
  })

  it('renders more exposure brighter, from empty shadows to burnt out highlights', () => {
    for (const f of all) {
      for (const inversion of INVERSIONS) {
        const p = program(f, { inversion })
        let last = -1
        for (let stops = -9; stops <= 9; stops += 0.25) {
          const Y = renderValues(p, readFilm(p, grey(f, stops)))[1]
          expect(Y, `${f.film.stock.id} ${inversion} ${stops}`).toBeGreaterThan(last - 2e-3)
          last = Y
        }
        expect(renderValues(p, readFilm(p, grey(f, -9)))[1]).toBeLessThan(0.01)
        expect(renderValues(p, readFilm(p, grey(f, 9)))[1]).toBeGreaterThan(0.9)
      }
    }
  })

  it('stays finite from clear film to beyond D_max', () => {
    for (const f of all) {
      for (const device of scanners) {
        for (const inversion of INVERSIONS) {
          const out = scanReference(randomAmounts(f, 40), program(f, { inversion }, device))
          // A saturated Rec.2020 red has a slightly negative Z after adaptation to D50.
          const bad = Array.from(out).filter(v => !(Number.isFinite(v) && v > -0.01 && v < 1.2))
          expect(bad, `${f.film.stock.id} ${device.id} ${inversion}`).toEqual([])
        }
      }
    }
  })

  it('shows the crossover of a film only in basic mode', () => {
    const shadows = grey(tungsten, -2), lights = grey(tungsten, 2)
    for (const amount of [shadows, lights]) {
      expect(cast(render(tungsten, amount, { inversion: 'profiled' }))).toBeLessThan(5e-4)
      expect(cast(render(tungsten, amount, { inversion: 'basic' }))).toBeGreaterThan(5e-3)
    }
  })

  it('gives a neutral picture from black and white film', () => {
    for (const device of scanners) {
      for (const inversion of INVERSIONS) {
        for (const q of [0, 0.1, 0.4, 0.9, 1.6]) expect(cast(render(silver, [q, 0, 0, 0], { inversion }, device))).toBeLessThan(1e-4)
      }
    }
  })

  it('makes silver film harder under directed light (Callier effect), except where the scanner is profiled for it', () => {
    const directed = { ...scanner('camera-scan'), callier: 1.3 }
    const range = (device: ScannerDefinition, inversion: 'profiled' | 'basic') =>
      Math.log(render(silver, grey(silver, 1), { inversion }, device)[1] / render(silver, grey(silver, -1), { inversion }, device)[1])
    expect(range(directed, 'basic')).toBeGreaterThan(1.1 * range(scanner('camera-scan'), 'basic'))
    expect(range(directed, 'profiled')).toBeCloseTo(range(scanner('camera-scan'), 'profiled'), 2)
  })
})

describe('lab machine', () => {
  const lab = scanner('minilab')
  const Y = (f: Film, stops: number, device = lab) => render(f, grey(f, stops), {}, device)[1]

  it('keeps the contrast of the film: one slope for every colour negative', () => {
    // The same film read by a machine set up for a much softer negative and by one set up for a much harder one.
    const soft = { ...lab, gamma: 0.45 }, hard = { ...lab, gamma: 0.9 }
    expect(Y(negative, 2, soft)).toBeGreaterThan(Y(negative, 2, hard))
    expect(Y(negative, -2, soft)).toBeLessThan(Y(negative, -2, hard))
    for (const device of [soft, hard]) expect(Y(negative, 0, device)).toBeCloseTo(0.18, 2)
  })

  it('takes black from the unexposed film, in both inversions', () => {
    for (const inversion of INVERSIONS) expect(render(negative, [0, 0, 0, 0], { inversion })[1]).toBeLessThan(0.004)
  })
})

describe('highlights and saturated colours', () => {
  it('gets the highlights of an overexposed negative back when it is rendered darker again', () => {
    // Exact only where each film's own curve is undone, so without the lab machine's one slope.
    const device = { ...scanner('minilab'), gamma: undefined }
    for (const f of negatives) {
      // Exact when profiled: the three extra stops of exposure and of darkening cancel.
      for (const stops of [2, 4, 5]) {
        const darkened = render(f, grey(f, stops + 3), { brightness: -3 }, device)[1]
        expect(darkened, `${f.film.stock.id} ${stops}`).toBeCloseTo(render(f, grey(f, stops), {}, device)[1], 2)
      }
      // A flat rendering still reaches white.
      expect(render(f, grey(f, 9), { contrast: 0.5 }, device)[1]).toBeGreaterThan(0.93)
    }
  })

  it('never turns a colour much darker with more exposure, also with the large coefficients of the flatbed', () => {
    const film = compile(eterna as unknown as FilmStock)
    for (const inversion of INVERSIONS) {
      const p = program(film, { inversion }, scanner('flatbed'))
      // The eighteen coloured patches of a colour checker.
      SURFACES.slice(0, 18).forEach((lab, patch) => {
        let brightest = 0
        for (let stops = -4; stops <= 8; stops += 0.5) {
          const Y = renderValues(p, readFilm(p, expose(film, fromLab(lab), stops)))[1]
          expect(Y, `${inversion} patch ${patch + 1} ${stops}`).toBeGreaterThan(brightest - 0.03)
          brightest = Math.max(brightest, Y)
        }
      })
    }
  })
})

describe('tone controls', () => {
  const amount = developEven(negative.film, [0.03, 0.015, 0.01, 0]).amount
  const Y = (change: Partial<ScanSettings>, stops = 0) => render(negative, grey(negative, stops), change)[1]

  it('brightens with brightness like a brighter scene', () => {
    const device = scanner('film-scanner')
    const at = (brightness: number, stops: number) => render(negative, grey(negative, stops), { brightness }, device)[1]
    expect(at(1, 0)).toBeCloseTo(at(0, 1), 3)
  })

  it('turns contrast around mid grey', () => {
    expect(Y({ contrast: 1.4 })).toBeCloseTo(0.18, 3)
    expect(Y({ contrast: 1.4 }, 2)).toBeGreaterThan(Y({}, 2))
    expect(Y({ contrast: 1.4 }, -2)).toBeLessThan(Y({}, -2))
  })

  it('clips at the black and white points', () => {
    expect(Y({ black: 0.3 }, -3)).toBeLessThan(0.3 * Y({}, -3))
    expect(Y({ white: 0.8 }, 3)).toBeCloseTo(1, 3)
  })

  it('shifts one channel with balance and removes colour with saturation 0', () => {
    const rgb = (change: Partial<ScanSettings>) => apply3(SPACES['linear-rec2020'].fromXyzD50, render(negative, amount, change))
    const before = rgb({}), warmer = rgb({ balance: [0.5, 0, 0] })
    expect(warmer[0]).toBeGreaterThan(before[0] * 1.05)
    expect(warmer[1]).toBeCloseTo(before[1], 6)
    expect(cast(render(negative, amount, { saturation: 0 }))).toBeLessThan(1e-4)
    expect(cast(render(negative, amount))).toBeGreaterThan(0.01)
  })
})

describe('colour', () => {
  /** CIE xy of the render and of the surface itself, as angle and length from the white point. */
  const polar = ([x, y]: number[]) => [Math.atan2(y - D50_XY[1], x - D50_XY[0]), Math.hypot(x - D50_XY[0], y - D50_XY[1])]
  const surfaces: Record<string, Vec3> = {
    skin: [0.38, 0.355, 0.2], foliage: [0.11, 0.135, 0.07], sky: [0.17, 0.19, 0.33], red: [0.2, 0.12, 0.05], yellow: [0.56, 0.6, 0.09],
  }

  it('keeps hues recognisable with the fixed matrix of every scanner', () => {
    for (const [name, surface] of Object.entries(surfaces)) {
      const amount = expose(negative, surface)
      for (const device of scanners) {
        const [angle, chroma] = polar(xyzToXy(render(negative, amount, {}, device)))
        const [angle0, chroma0] = polar(xyzToXy(surface))
        const turn = Math.abs(Math.atan2(Math.sin(angle - angle0), Math.cos(angle - angle0)))
        expect(turn * (180 / Math.PI), `${name} ${device.id}`).toBeLessThan(25)
        expect(chroma / chroma0, `${name} ${device.id}`).toBeGreaterThan(0.6)
        expect(chroma / chroma0, `${name} ${device.id}`).toBeLessThan(2)
      }
    }
  })

  it('shows a profiled slide in the colours it has on the light table, brightened like a scan', () => {
    const amount: Vec4 = [0.6, 0.8, 0.7, 0]
    const onTable = (q: Vec4) => directReference(q, slide.film, 'lightbox').slice(0, 3)
    const clear = Array.from(onTable([0, 0, 0, 0])) as Vec3
    const seen = apply3(adaptationMatrix(xyzToXy(clear), D50_XY, BRADFORD), onTable(amount)).map(v => v / clear[1])
    const { fromXyzD50, toXyzD50 } = SPACES['linear-rec2020']
    const lifted = apply3(fromXyzD50, seen).map(v => 10 ** liftSlide(Math.log10(v), program(slide).lift))
    const expected = apply3(toXyzD50, lifted)
    const got = render(slide, amount)
    expected.forEach((v, i) => expect(got[i]).toBeCloseTo(v, 3))
  })

  it('gives mid grey of a slide the same colour in basic mode as on the light table, with every scanner', () => {
    const expected = xyzToXy(render(slide, grey(slide, 0)))
    for (const device of scanners) {
      const got = xyzToXy(render(slide, grey(slide, 0), { inversion: 'basic' }, device))
      expect(Math.hypot(got[0] - expected[0], got[1] - expected[1]), device.id).toBeLessThan(0.01)
    }
  })

  it('has one fixed matrix per scanner that keeps greys grey', () => {
    for (const device of scanners) {
      const m = device.matrix!
      for (const row of [0, 3, 6]) expect(m[row] + m[row + 1] + m[row + 2]).toBeCloseTo(1, 3)
    }
    expect(() => scanner('nonsense')).toThrow(/unknown scanner/)
  })
})

describe('the film itself', () => {
  const view = (f: Film, amount: Vec4, how: 'lightbox' | 'projection', brightness = 0) =>
    Array.from(directReference(amount, f.film, how, brightness).slice(0, 3)) as Vec3

  it('matches the reference on the GPU', async () => {
    const gpu = await testGpu()
    const stage = new DirectStage(gpu)
    for (const f of all) {
      for (const how of ['lightbox', 'projection'] as const) {
        const amount = gpu.upload(randomAmounts(f, 9 * 10), 9, 10)
        const e = gpu.encoder()
        const out = stage.encode(e, amount, f.film, { view: how, brightness: 0.5 })
        gpu.submit(e)
        expect(maxDiff(await gpu.read(out), directReference(await gpu.read(amount), f.film, how, 0.5)), `${f.film.stock.id} ${how}`).toBeLessThan(1e-5)
        gpu.release(out)
      }
    }
  })

  it('shows the orange mask on the light table and dims as density grows', () => {
    const clear = view(negative, [0, 0, 0, 0], 'lightbox')
    // Orange: much more red than blue than D50 white has.
    expect(clear[0] / clear[2]).toBeGreaterThan((2 * D50_XYZ[0]) / D50_XYZ[2])
    expect(clear[1]).toBeLessThan(0.5)
    expect(view(negative, grey(negative, 2), 'lightbox')[1]).toBeLessThan(view(negative, grey(negative, 0), 'lightbox')[1])
    expect(view(negative, [0, 0, 0, 0], 'lightbox', 1)[1]).toBeCloseTo(2 * clear[1], 6)
  })

  it('projects the clear film as white and silver with more contrast than on the light table', () => {
    for (const f of all) expect(view(f, [0, 0, 0, 0], 'projection')[1]).toBeCloseTo(1, 4)
    const through = (how: 'lightbox' | 'projection') => view(silver, [1, 0, 0, 0], how)[1] / view(silver, [0, 0, 0, 0], how)[1]
    expect(Math.log10(through('projection')) / Math.log10(through('lightbox'))).toBeCloseTo(1.3, 1)
  })
})
