import { describe, expect, it } from 'vitest'
import { photonsPerNm } from '../src/film/latent.ts'
import { buildChromaLut, uvToXy, UV_MAX } from '../src/spectral/chroma-lut.ts'
import { GRID, integrate, onGrid } from '../src/spectral/grid.ts'
import { filter, lightSource, listFilters, listLightSources } from '../src/spectral/library.ts'
import { balanceIlluminant, daylight, densitometer, illuminant, observer, planck } from '../src/spectral/tables.ts'
import { chromaticity, clampToLocus, LOCUS, spectrumForXy, tristimulus } from '../src/spectral/upsample.ts'
import { lookupChroma } from '../src/stages/expose.reference.ts'
import { sampleNegative } from '../src/testing/sample-films.ts'
import type { Xy } from '../src/types/common.ts'
import { film } from '../src/film/library.ts'
import checker from '../../../tools/scenes/data/colorchecker.json' with { type: 'json' }
import leaves from '../../../tools/scenes/data/leaves.json' with { type: 'json' }
import skin from '../../../tools/scenes/data/skin-reflectance.json' with { type: 'json' }

const largestRatio = (a: Float64Array, b: Float64Array) => Math.max(...a.map((v, i) => Math.abs(v / b[i] - 1)))
const distance = (a: Xy, b: Xy) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** Energy sensitivities of the three layers of the sample negative. */
const emulsions = [0, 1, 2].map(lane => onGrid(sampleNegative.emulsions.find(e => e.lane === lane)!.sensitivity, -12).map(v => 10 ** v))
/** Published CIE chromaticities (2 degree observer). */
const WHITES: Record<string, Xy> = {
  A: [0.44758, 0.40745], D50: [0.34567, 0.3585], D55: [0.33242, 0.34743], D65: [0.31272, 0.32903], E: [0.33333, 0.33333],
  F2: [0.37208, 0.37529], F11: [0.38052, 0.37713], 'LED-B3': [0.3756, 0.3723],
}

describe('tables', () => {
  it('illuminants have their published white points and unit luminance', () => {
    for (const [id, white] of Object.entries(WHITES)) {
      expect(distance(chromaticity(illuminant(id)), white), id).toBeLessThan(3e-4)
      expect(integrate(illuminant(id), observer.y), id).toBeCloseTo(1, 12)
    }
    expect(() => illuminant('S0')).toThrow(/Unknown/)
  })

  it('daylight() and planck() reproduce the tabulated illuminants', () => {
    // Nominal temperatures are older than today's c2: D65 is 6504 K. CIE illuminant A is Planck with c2 = 1.435e7 at 2848 K.
    for (const [id, nominal] of [['D50', 5000], ['D55', 5500], ['D65', 6500]] as const) {
      expect(largestRatio(daylight((nominal * 1.4388) / 1.438), illuminant(id)), id).toBeLessThan(1e-3)
    }
    expect(largestRatio(planck((2848 * 1.4387769) / 1.435), illuminant('A'))).toBeLessThan(2e-5)
    expect(balanceIlluminant(5500)).toEqual(daylight(5500))
    expect(balanceIlluminant(3200)).toEqual(planck(3200))
  })

  it('the balance white moves from the blackbody to the daylight locus without a step', () => {
    expect(balanceIlluminant(3500)).toEqual(planck(3500))
    expect(balanceIlluminant(4500)).toEqual(daylight(4500))
    const whites = Array.from({ length: 141 }, (_, i) => chromaticity(balanceIlluminant(3300 + 10 * i)))
    // Second differences of xy per 10 K: a step or a kink would show here. The two loci are 0.007 apart.
    for (let i = 1; i < whites.length - 1; i++) {
      const bend = [0, 1].map(k => whites[i + 1][k] - 2 * whites[i][k] + whites[i - 1][k])
      expect(Math.hypot(bend[0], bend[1]), `${3300 + 10 * i} K`).toBeLessThan(1e-5)
    }
    expect(Math.min(...balanceIlluminant(3500), ...balanceIlluminant(4000))).toBeGreaterThan(0)
  })

  it('integrate is the trapezoid rule over 380..730 nm', () => {
    expect(integrate(GRID.map(() => 2), GRID.map(() => 3))).toBeCloseTo(6 * 350, 9)
    expect(integrate(GRID)).toBeCloseTo((730 ** 2 - 380 ** 2) / 2, 6)
  })

  it('daylight carries about 1.2e4 photons per µm² and lux·second', () => {
    // By hand: 1 lux of D55 is 4.3 mW/m² between 380 and 730 nm, one photon of 560 nm has 3.55e-19 J: 1.2e16 per m² and second.
    const L = illuminant('D55')
    const watts = integrate(L) / 683
    const photons = integrate(L.map((v, i) => photonsPerNm(v, GRID[i])))
    expect(watts).toBeCloseTo(4.31e-3, 4)
    expect(photons / (watts / 3.55e-19 / 1e12)).toBeCloseTo(1, 1)
    expect(photons).toBeGreaterThan(1.15e4)
    expect(photons).toBeLessThan(1.3e4)
  })

  it('densitometer weights are normalised', () => {
    for (const kind of ['status-M', 'status-A', 'visual'] as const) for (const w of densitometer(kind)) expect(integrate(w)).toBeCloseTo(1, 12)
  })
})

describe('library', () => {
  it('light sources have unit luminance, filters are transmittances', () => {
    expect(listLightSources().length).toBeGreaterThan(8)
    expect(listFilters().length).toBeGreaterThan(10)
    for (const { id, name } of listLightSources()) {
      expect(name).toBeTruthy()
      expect(integrate(lightSource(id), observer.y), id).toBeCloseTo(1, 12)
      expect(Math.min(...lightSource(id)), id).toBeGreaterThanOrEqual(0)
    }
    for (const { id } of listFilters()) {
      expect(Math.min(...filter(id)), id).toBeGreaterThanOrEqual(0)
      expect(Math.max(...filter(id)), id).toBeLessThanOrEqual(1)
    }
    expect(() => filter('nothing')).toThrow(/Unknown filter/)
    expect(() => lightSource('nothing')).toThrow(/Unknown light source/)
  })

  it('offers only filters that go on a lens and pass visible light', () => {
    const ids = listFilters().map(f => f.id)
    expect(ids.filter(id => !id.startsWith('wratten_'))).toEqual([])
    for (const id of ids) expect(Math.max(...filter(id)), id).toBeGreaterThan(0.4)
    expect(ids).not.toContain('wratten_87')
    expect(() => filter('wratten_87')).toThrow(/infrared/)
    // The heat filter is not offered but the enlarger still finds it.
    expect(filter('heat_kg3_2mm')[30]).toBeGreaterThan(0.5)
  })

  it('the deep red Wratten 29 has the colour and transmittance Kodak prints for it', () => {
    // Data book, 22nd ed., p. 32, under illuminant A: x = 0.7116, y = 0.2883, luminous transmittance 11.0 %.
    const light = illuminant('A'), through = light.map((v, i) => v * filter('wratten_29')[i])
    expect(distance(chromaticity(through), [0.7116, 0.2883])).toBeLessThan(2e-3)
    expect(tristimulus(through)[1] / tristimulus(light)[1]).toBeCloseTo(0.11, 2)
  })

  it('tungsten and cool white fluorescent agree with the CIE illuminants', () => {
    expect(distance(chromaticity(lightSource('halogen_2856k')), WHITES.A)).toBeLessThan(3e-4)
    expect(distance(chromaticity(lightSource('fluorescent_cool_white')), WHITES.F2)).toBeLessThan(3e-4)
  })
})

describe('spectrum for a chromaticity', () => {
  it('is positive, has unit luminance and the chromaticity, everywhere inside the locus', () => {
    let count = 0
    for (const kelvin of [1500, 3200, 5500, 12000]) {
      const reference = balanceIlluminant(kelvin)
      const white = chromaticity(reference)
      for (let y = 0.03; y < 0.85; y += 0.04) {
        for (let x = 0.03; x < 0.75; x += 0.04) {
          if (clampToLocus([x, y], white)[0] !== x) continue
          const L = spectrumForXy([x, y], reference)
          count++
          expect(distance(chromaticity(L), [x, y])).toBeLessThan(1e-5)
          expect(tristimulus(L)[1]).toBeCloseTo(1, 9)
          expect(Math.min(...L)).toBeGreaterThanOrEqual(0)
        }
      }
    }
    expect(count).toBeGreaterThan(500)
  })

  it('returns the reference for its own white and nearly a blackbody for warmer light', () => {
    const d55 = balanceIlluminant(5500)
    expect(largestRatio(spectrumForXy(chromaticity(d55), d55), d55)).toBeLessThan(1e-6)
    const tungsten = planck(3200)
    const L = spectrumForXy(chromaticity(tungsten), d55)
    // The daylight reference keeps its narrow absorption dips, but each layer is exposed like by the blackbody within 0.05 stops.
    for (const s of emulsions) expect(Math.abs(Math.log2(integrate(L, s) / integrate(tungsten, s)))).toBeLessThan(0.05)
  })

  it('shows a film measured surfaces nearly as they are', () => {
    const light = balanceIlluminant(5500)
    const layers = ['kodak-portra-400', 'kodak-gold-200', 'kodak-ektar-100', 'fuji-superia-100', 'fuji-velvia-50', 'fuji-provia-100f', 'kodachrome-64'].map(id =>
      [0, 1, 2].map(lane => onGrid(film(id).emulsions.find(e => e.lane === lane)!.sensitivity, -12).map(v => 10 ** v)))
    /** Exposure of the red and the blue record against the green one, in stops, relative to a grey. */
    const seen = (L: Float64Array, [red, green, blue]: Float64Array[]) => {
      const [r, g, b] = [red, green, blue].map(s => Math.log2(integrate(L, s) / integrate(light, s)))
      return [r - g, b - g]
    }
    const surface = (values: number[], step: number) => onGrid(values.map((v, i) => [380 + i * step, v]), 0).map((v, i) => v * light[i])
    const off = (L: Float64Array) => {
      const rebuilt = spectrumForXy(chromaticity(L), light)
      return layers.map(l => { const a = seen(L, l), b = seen(rebuilt, l); return [b[0] - a[0], b[1] - a[1]] })
    }
    const rms = (errors: number[][], k: number) => Math.sqrt(errors.reduce((s, e) => s + e[k] ** 2, 0) / errors.length)
    const patches = checker.patches.slice(0, 18).map(p => ({ name: p.name, errors: off(surface(p.reflectance, 10)) }))
    const faces = skin.samples.flatMap(s => off(surface(s.reflectance, 5)))
    const all = patches.flatMap(p => p.errors)
    // The bell-shaped spectra used at first were off by 0.41 and 0.21 stops. The painted greens of the chart are taken for leaves.
    expect(rms(all, 0)).toBeLessThan(0.22)
    expect(rms(all, 1)).toBeLessThan(0.1)
    expect(rms(faces, 0)).toBeLessThan(0.12)
    expect(rms(faces, 1)).toBeLessThan(0.1)
    // Living leaves are darker in deep red than their colour tells: without that knowledge every film saw 0.2 stops too much red in them.
    const plants = leaves.samples.map(s => off(surface(s.reflectance, 5)))
    expect(rms(plants.flat(), 0)).toBeLessThan(0.09)
    expect(rms(plants.flat(), 1)).toBeLessThan(0.07)
    layers.forEach((_, i) => expect(Math.abs(plants.reduce((s, p) => s + p[i][0], 0) / plants.length)).toBeLessThan(0.07))
  })

  it('pulls impossible chromaticities inside the locus, towards white', () => {
    const white: Xy = [0.3333, 0.3333]
    expect(clampToLocus([0.3, 0.4], white)).toEqual([0.3, 0.4])
    expect(clampToLocus(white, white)).toEqual(white)
    const [x, y] = clampToLocus([0.1, 1.2], white)
    expect(y).toBeLessThan(0.84)
    // Same direction as before.
    expect((x - white[0]) * (1.2 - white[1])).toBeCloseTo((y - white[1]) * (0.1 - white[0]), 12)
    expect(clampToLocus([x, y], white)).toEqual([x, y])
    // Also a ray that runs exactly through a corner of the locus.
    const reference = chromaticity(balanceIlluminant(5500))
    for (const corner of LOCUS) {
      const beyond: Xy = [reference[0] + 1.1 * (corner[0] - reference[0]), reference[1] + 1.1 * (corner[1] - reference[1])]
      expect(distance(clampToLocus(beyond, reference), reference)).toBeLessThan(distance(corner, reference))
    }
  })
})

/** Response of a film whose three lanes are the colour matching functions: the table then holds the XYZ of its spectra. */
const observerLut = (reference: Float64Array) => buildChromaLut([observer.x, observer.y, observer.z, new Float64Array(71)], reference)

/** CIE 1976 (u', v') of a chromaticity. */
const uv = ([x, y]: Xy): [number, number] => [(4 * x) / (-2 * x + 12 * y + 3), (9 * y) / (-2 * x + 12 * y + 3)]

describe('chroma table', () => {
  it('holds the colour of every texel that interpolation inside the locus can reach, also outside of it', () => {
    // The violet and the red end of the locus, where it is too narrow to continue the response.
    const tips = [uv(LOCUS[0]), uv(LOCUS[LOCUS.length - 1])]
    // The ends of the range a film may be balanced for (film/validate.ts) and the two usual balances.
    for (const kelvin of [1500, 3200, 5500, 25000]) {
      const reference = balanceIlluminant(kelvin)
      const white = chromaticity(reference)
      const neutral = tristimulus(reference)
      const { size, uvMax, data } = observerLut(reference)
      const inside = Array.from({ length: size * size }, (_, at) => {
        const xy = uvToXy(((at % size) / (size - 1)) * uvMax, (Math.floor(at / size) / (size - 1)) * uvMax)
        return clampToLocus(xy, white) === xy
      })
      let error = 0, outside = 0
      for (let j = 1; j < size - 2; j++) {
        for (let i = 0; i < size; i++) {
          const at = j * size + i
          // The 4 × 4 texels of a cubic reach two texels from a colour inside.
          const reached = [-2, -1, 0, 1, 2].some(dj => [-2, -1, 0, 1, 2].some(di => i + di >= 0 && i + di < size && inside[at + dj * size + di]))
          const u = (i / (size - 1)) * uvMax, v = (j / (size - 1)) * uvMax
          if (!reached || tips.some(t => Math.hypot(t[0] - u, t[1] - v) < 0.05)) continue
          // Y = 1 and these X and Z are the colour (u, v); outside the locus one of them is what no light can have.
          const want = [(9 * u) / (4 * v), 1, (12 - 3 * u - 20 * v) / (4 * v)]
          for (let c = 0; c < 3; c++) error = Math.max(error, Math.abs(data[at * 4 + c] * neutral[c] - want[c]) / (want[0] + 1))
          expect(data[at * 4 + 3]).toBe(0)
          if (!inside[at]) outside++
        }
      }
      expect(error, `${kelvin} K`).toBeLessThan(2e-4)
      expect(outside).toBeGreaterThan(300)
    }
  })

  it('never looks up a negative response, although the table holds negative values outside the locus', () => {
    const table = buildChromaLut(emulsions, balanceIlluminant(5500))
    expect(Math.min(...table.data)).toBeLessThan(0)
    let least = Infinity
    for (let u = -0.01; u < 0.67; u += 0.0023) for (let v = -0.01; v < 0.67; v += 0.0023) least = Math.min(least, ...lookupChroma(table, u, v))
    expect(least).toBe(0)
  })

  it('is cached per reference: another film only needs the integrals', () => {
    const reference = balanceIlluminant(4300)
    let start = performance.now()
    observerLut(reference)
    const first = performance.now() - start
    start = performance.now()
    const lut = buildChromaLut(emulsions, balanceIlluminant(4300))
    const second = performance.now() - start
    console.log(`chroma table: ${first.toFixed(0)} ms for a new illuminant, ${second.toFixed(1)} ms for the next film`)
    expect(second).toBeLessThan(first / 2)
    expect(lut.data.every(Number.isFinite)).toBe(true)
  })

  it('interpolates sRGB, wide gamut and spectral colours and applies a lens filter', () => {
    const reference = balanceIlluminant(5500)
    const white = chromaticity(reference)
    const yellow = filter('wratten_8')
    const tables = [[buildChromaLut(emulsions, reference), undefined], [buildChromaLut(emulsions, reference, yellow), yellow]] as const
    const triangle = (primaries: Xy[], steps: number): Xy[] => Array.from({ length: steps + 1 }, (_, i) =>
      Array.from({ length: steps + 1 - i }, (_, j) =>
        [0, 1].map(k => primaries[0][k] + (i / steps) * (primaries[1][k] - primaries[0][k]) + (j / steps) * (primaries[2][k] - primaries[0][k])) as Xy)).flat()
    // Just inside the limit that noise is pulled to, all the way around.
    const rim = LOCUS.map(([x, y]) => clampToLocus([white[0] + 1.1 * (x - white[0]), white[1] + 1.1 * (y - white[1])], white, 0.03))
    /** 99th percentile and largest relative error over some colours. */
    const errors = (colours: Xy[]) => {
      const all: number[] = []
      for (const xy of colours) {
        const L = spectrumForXy(xy, reference)
        for (const [table, lens] of tables) {
          const got = lookupChroma(table, ...uv(xy))
          emulsions.forEach((s, lane) => {
            const exact = (lens ? integrate(L, s, lens) : integrate(L, s)) / integrate(reference, s)
            // Below 5 % of the neutral the error counts relative to that: such a layer is more than 4 stops under grey.
            all.push(Math.abs(got[lane] - exact) / Math.max(exact, 0.05))
          })
        }
      }
      all.sort((a, b) => a - b)
      return [all[Math.floor(0.99 * all.length)], all[all.length - 1]]
    }
    const srgb = errors(triangle([[0.64, 0.33], [0.3, 0.6], [0.15, 0.06]], 40))
    const wide = errors(triangle([[0.708, 0.292], [0.17, 0.797], [0.131, 0.046]], 40))
    const spectral = errors(rim)
    console.log(`chroma table: 99th percentile / largest error in %: ${[srgb, wide, spectral].map(e => e.map(v => (100 * v).toFixed(2)).join(' / ')).join(', ')} (sRGB, Rec.2020, locus)`)
    // These sample films have steeper layers than measured ones. Bilinear interpolation of texels held at the locus gave
    // 99th percentiles of 0.5 % inside sRGB, 9 % in Rec.2020 and 34 % next to the locus.
    expect(srgb[0]).toBeLessThan(0.0025)
    expect(srgb[1]).toBeLessThan(0.02)
    expect(wide[0]).toBeLessThan(0.04)
    expect(spectral[0]).toBeLessThan(0.1)
  })
})

describe('extreme illuminants', () => {
  it('still reaches saturated colours from a cold start under a 1000 K reference', () => {
    const reference = balanceIlluminant(1000)
    const white = chromaticity(reference)
    let worst = 0
    for (let j = 1; j < 40; j += 2) {
      for (let i = 1; i < 40; i += 2) {
        const xy = uvToXy((i / 39) * UV_MAX, (j / 39) * UV_MAX)
        worst = Math.max(worst, distance(chromaticity(spectrumForXy(xy, reference)), clampToLocus(xy, white)))
      }
    }
    expect(worst).toBeLessThan(1e-5)
  })
})
