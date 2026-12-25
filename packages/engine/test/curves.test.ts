import { describe, expect, it } from 'vitest'
import type { CompiledFilm } from '../src/contracts.ts'
import { compileFilm } from '../src/film/compile.ts'
import { APERTURE_UM, crystalsPerFrame, dyeCurvesOf, filmCurves, isoSpeed, rmsGranularity, spectralSensitivityOf } from '../src/film/curves.ts'
import { readDensity, spectralDensity } from '../src/film/density.ts'
import { developer } from '../src/film/developers.ts'
import { developableTable } from '../src/film/latent.ts'
import { dyeAmount, dyeSlope } from '../src/film/coupler.ts'
import { couplerOf, developEven, neutralScale, potentialMoments } from '../src/film/neutral.ts'
import { hash, unit } from '../src/math/rng.ts'
import { gammaP, normalNodes } from '../src/math/special.ts'
import { sampleBlackAndWhite, sampleNegative, sampleReversal, sampleTungstenNoRemjet, SAMPLE_FILMS } from '../src/testing/sample-films.ts'
import type { FilmStock } from '../src/types/film.ts'
import type { DevelopmentSettings } from '../src/types/recipe.ts'

const development: DevelopmentSettings = { pushStops: 0, celsiusOffset: 0, agitation: 'normal' }
const compile = (stock: FilmStock, pushStops = 0, shutterS = 1 / 125): CompiledFilm =>
  compileFilm(stock, { development: { ...development, pushStops }, shutterS })
const measure = (stock: FilmStock, pushStops = 0, shutterS = 1 / 125) => filmCurves(compile(stock, pushStops, shutterS), '35mm')

/** Change every crystal population of a film. */
const withCrystals = (stock: FilmStock, change: (c: FilmStock['emulsions'][number]['crystals'][number]) => object): FilmStock => ({
  ...stock,
  emulsions: stock.emulsions.map(e => ({ ...e, crystals: e.crystals.map(c => ({ ...c, ...change(c) })) })),
})

const logH = Array.from({ length: 901 }, (_, i) => -5 + i * 0.01)
/** Straight characteristic curve from a toe at `x0`, flat outside [Dmin, Dmax]. */
const straight = (dMin: number, dMax: number, x0: number, gamma: number) => logH.map(x => Math.min(dMax, Math.max(dMin, dMin + gamma * (x - x0))))

describe('isoSpeed on curves with a known answer', () => {
  it('ISO 5800: geometric mean of green and the slowest layer at 0.15 above D-min', () => {
    // Speed points: x0 + 0.15 / 0.6. Green at −2.45, slowest at −2.15, the third is ignored.
    const curves = [straight(0.2, 2, -2.8, 0.6), straight(0.6, 2.4, -2.7, 0.6), straight(0.9, 2.7, -2.4, 0.6)]
    expect(isoSpeed('color-negative', logH, curves)).toBeCloseTo(Math.SQRT2 / 10 ** ((-2.45 - 2.15) / 2), 0)
  })

  it('ISO 6: 0.8 / H at 0.10 above base and fog', () => {
    // Speed point at −3 + 0.1/0.5 = −2.8.
    expect(isoSpeed('bw-negative', logH, [straight(0.3, 2, -3, 0.5)])).toBeCloseTo(0.8 / 10 ** -2.8, 0)
  })

  it('ISO 2240: tangent point capped at 2.0 above D-min', () => {
    // Reversal: density falls from 3.2 to 0.2 with slope 2, reaching D-min at log H = 0.
    const curve = logH.map(x => Math.min(3.2, Math.max(0.2, 0.2 - 2 * x)))
    // T: 0.4 at x = −0.1. The line from T touches along the whole straight part, so S sits at D-min + 2: x = −1.
    expect(isoSpeed('color-reversal', logH, [curve])).toBeCloseTo(10 / 10 ** ((-0.1 - 1) / 2), 0)
    // With a shoulder below D-min + 2 the line from T touches that shoulder: 1.7 at x = −0.75.
    const short = logH.map(x => Math.min(1.7, Math.max(0.2, 0.2 - 2 * x)))
    expect(isoSpeed('color-reversal', logH, [short])).toBeCloseTo(10 / 10 ** ((-0.1 - 0.75) / 2), 0)
  })

  it('ISO 5800: a channel that only sees the other dyes is not a layer', () => {
    // Green layer, and the little its magenta dye absorbs in red and blue.
    const curves = [straight(0.2, 0.32, -2, 0.1), straight(0.6, 2.0, -2.8, 0.6), straight(0.9, 1.12, -2.6, 0.1)]
    expect(isoSpeed('color-negative', logH, curves)).toBeCloseTo(Math.SQRT2 / 10 ** -2.55, 0)
  })

  it('is 0 when the film never gets dense enough', () => {
    const flat = logH.map(() => 0.2)
    expect(isoSpeed('bw-negative', logH, [flat])).toBe(0)
    expect(isoSpeed('color-negative', logH, [flat, flat, flat])).toBe(0)
    expect(isoSpeed('color-reversal', logH, [flat])).toBe(0)
  })
})

describe('filmCurves of the sample films', () => {
  it('gives plausible speed, contrast, grain and crystal numbers', () => {
    const report = SAMPLE_FILMS.map(stock => {
      const c = measure(stock)
      return { id: stock.id, box: stock.iso, iso: Math.round(c.speedIso), gamma: c.gamma.map(g => +g.toFixed(2)), rms: +c.rmsGranularity.toFixed(1), crystals: c.crystalsPerFrame.toExponential(1) }
    })
    console.table(report)
    const [negative, tungsten, bw, reversal] = report
    // The sample films are invented; within two stops of the box is plausible.
    for (const film of [negative, bw, reversal]) expect(Math.abs(Math.log2(film.iso / film.box))).toBeLessThan(2)
    // The tungsten sample has daylight crystals: under its 3200 K light the blue layer is starved and decides the speed.
    expect(tungsten.iso).toBeLessThan(negative.iso)
    expect(tungsten.iso).toBeGreaterThan(50)
    for (const g of [...negative.gamma, ...bw.gamma]) { expect(g).toBeGreaterThan(0.45); expect(g).toBeLessThan(0.95) }
    for (const g of reversal.gamma) { expect(g).toBeGreaterThan(1.1); expect(g).toBeLessThan(2.5) }
    for (const film of report) { expect(film.rms).toBeGreaterThan(2); expect(film.rms).toBeLessThan(30) }
  })

  it('returns curves of the right shape', () => {
    const negative = measure(sampleNegative)
    expect(negative.logH).toHaveLength(256)
    expect(negative.density).toHaveLength(3)
    expect(negative.gamma).toHaveLength(3)
    expect(negative.midLogH).toBeCloseTo(Math.log10(8.125 / 400), 10)
    // The unexposed end is the film's D-min (orange mask): blue denser than green denser than red.
    const [r, g, b] = readDensity(compile(sampleNegative).dminGrid, 'status-M')
    expect(negative.density[0][0]).toBeCloseTo(r, 3)
    expect(negative.density[1][0]).toBeCloseTo(g, 3)
    expect(negative.density[2][0]).toBeCloseTo(b, 3)
    expect(measure(sampleBlackAndWhite).density).toHaveLength(1)
    const slide = measure(sampleReversal).density[1]
    expect(slide[0]).toBeGreaterThan(slide[255] + 2)
  })

  it('counts crystals from coverage and frame size', () => {
    const film = compile(sampleNegative)
    const perUm2 = sampleNegative.emulsions.flatMap(e => e.crystals).reduce((s, c) => s + c.coveragePerUm2, 0)
    expect(crystalsPerFrame(film, '35mm') / (perUm2 * 36000 * 24000)).toBeCloseTo(1, 5)
    expect(crystalsPerFrame(film, '6x6') / crystalsPerFrame(film, '35mm')).toBeCloseTo((56 * 56) / (36 * 24), 5)
    // A solvent developer makes finer silver, it does not coat more crystals.
    const options = { development, shutterS: 1 / 125 }
    const solvent = compileFilm(sampleBlackAndWhite, { ...options, developer: developer('perceptol') })
    expect(crystalsPerFrame(solvent, '35mm')).toBe(crystalsPerFrame(compile(sampleBlackAndWhite), '35mm'))
  })
})

describe('known effects', () => {
  it('twice the quantum efficiency is exactly twice the speed', () => {
    for (const stock of [sampleNegative, sampleBlackAndWhite, sampleReversal]) {
      const fast = withCrystals(stock, c => ({ quantumEfficiency: 2 * c.quantumEfficiency }))
      // Within the error of interpolating the curve.
      expect(measure(fast).speedIso / measure(stock).speedIso).toBeCloseTo(2, 1)
    }
  })

  it('four times as many crystals with a quarter of the dye each halve the grain, same curve', () => {
    const fine = withCrystals(sampleNegative, c => ({ coveragePerUm2: 4 * c.coveragePerUm2, densityPerCrystal: c.densityPerCrystal / 4 }))
    const a = measure(sampleNegative), b = measure(fine)
    expect(b.speedIso / a.speedIso).toBeCloseTo(1, 3)
    expect(b.rmsGranularity / a.rmsGranularity).toBeCloseTo(0.5, 3)
    expect(b.crystalsPerFrame / a.crystalsPerFrame).toBeCloseTo(4, 3)
  })

  it('push raises contrast more than speed, pull lowers it', () => {
    for (const stock of [sampleNegative, sampleBlackAndWhite]) {
      const pull = measure(stock, -1), normal = measure(stock), push = measure(stock, 1)
      expect(push.gamma[0]).toBeGreaterThan(normal.gamma[0])
      expect(pull.gamma[0]).toBeLessThan(normal.gamma[0])
      expect(push.speedIso).toBeGreaterThan(normal.speedIso)
      expect(push.speedIso).toBeLessThan(2 * normal.speedIso)
    }
  })

  it('a long exposure loses speed (reciprocity failure)', () => {
    for (const stock of [sampleNegative, sampleTungstenNoRemjet]) expect(measure(stock, 0, 1000).speedIso).toBeLessThan(0.7 * measure(stock).speedIso)
  })
})

/** Poisson sample (Knuth), split into chunks so that exp(−mean) does not underflow. */
function poisson(mean: number, random: () => number): number {
  let count = 0
  for (let left = mean; left > 0; left -= 30) {
    const limit = Math.exp(-Math.min(30, left))
    for (let p = random(); p > limit; p *= random()) count++
  }
  return count
}

/** Share of a Gaussian cloud centred at distance r from the middle of a disc that falls into the disc, tabulated over r. */
function shareInDisc(radius: number, sigma: number, outer: number): (r: number) => number {
  const { z, w } = normalNodes(201, 5)
  const step = 0.05
  const table = Array.from({ length: Math.ceil(outer / step) + 1 }, (_, i) =>
    z.reduce((sum, zx, k) => {
      const x = i * step + sigma * zx
      // erf(h / (σ√2)) = P(1/2, h² / 2σ²) for the half chord h at this x.
      return Math.abs(x) < radius ? sum + w[k] * gammaP(0.5, (radius * radius - x * x) / (2 * sigma * sigma)) : sum
    }, 0),
  )
  return r => table[Math.round(r / step)]
}

describe('granularity', () => {
  it('large dye clouds spill over the aperture edge as the Bessel functions say', () => {
    const clouds = (cloudUm: number): CompiledFilm => compile({ ...sampleNegative, emulsions: sampleNegative.emulsions.map(e => ({ ...e, image: { ...e.image, cloudUm } })) })
    const variance = (cloudUm: number) => rmsGranularity(clouds(cloudUm), clouds(0).midExposure) ** 2
    // x = R²/2s² = 1: 1 − (I0(1) + I1(1)) / e = 1 − (1.2660658 + 0.5651591) / 2.7182818.
    expect(variance(APERTURE_UM / 2 / Math.SQRT2) / variance(0)).toBeCloseTo(0.32633, 4)
    // Small clouds: 1 − 2s / (√π·R).
    expect(variance(0.5) / variance(0)).toBeCloseTo(1 - 1 / (Math.sqrt(Math.PI) * 24), 4)
  })

  it('matches a microdensitometer that reads randomly drawn crystals', () => {
    // Coarse version of the colour film: few, large dye yields, so that an aperture holds a countable number of crystals.
    // The clouds are wide to make their spill over the aperture edge visible (about 10 % of sigma).
    const stock = withCrystals(sampleNegative, c => ({ coveragePerUm2: c.coveragePerUm2 / 16, densityPerCrystal: c.densityPerCrystal * 16 }))
    stock.emulsions = stock.emulsions.map(e => ({ ...e, image: { ...e.image, cloudUm: 4 } }))
    const film = compile(stock)
    const exposure = film.midExposure
    const { developed } = developEven(film, [exposure, exposure, exposure, exposure])

    let counter = 0
    const random = () => unit(hash(11, counter++))
    const normal = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random())
    const radius = APERTURE_UM / 2, sigma = 4, outer = radius + 3 * sigma
    const inside = shareInDisc(radius, sigma, outer)

    const apertures = 500
    const density: number[] = []
    for (let a = 0; a < apertures; a++) {
      const amount = [0, 0, 0]
      for (const e of stock.emulsions) {
        for (const c of e.crystals) {
          const at = film.populations.findIndex((v, i) => i % 16 === 10 && v === e.lane && film.populations[i - 10] === Math.fround(c.coveragePerUm2)) - 10
          const [scale, threshold, ratio] = film.populations.subarray(at + 3, at + 6)
          // Oxidised developer of this population under the aperture.
          let potential = 0
          const probability = developableTable(threshold, ratio)
          const count = poisson(c.coveragePerUm2 * Math.PI * outer * outer, random)
          for (let i = 0; i < count; i++) {
            const d = c.diameterUm * Math.exp(c.sizeSpread * normal())
            // Partial development: fogged crystals develop completely, exposed ones all to the same fraction.
            const share = random() < film.development.fog[e.lane] ? 1 : random() < probability(exposure * scale * d * d) ? developed[e.lane] : 0
            if (share === 0) continue
            potential += (share * c.densityPerCrystal * (d / c.diameterUm) ** 2 * inside(outer * Math.sqrt(random()))) / (Math.PI * radius * radius)
          }
          // The coupler is shared far beyond the aperture: the dye follows the slope of d(S) at the mean S.
          const population = at / 16
          const expected = potentialMoments(film, population, exposure, developed[e.lane]).mean
          const capacity = couplerOf(film, population)
          amount[e.lane] += dyeAmount(expected, capacity) + dyeSlope(expected, capacity) * (potential - expected)
        }
      }
      const q = amount.map((v, lane) => v - film.development.fogOffset[lane])
      density.push(readDensity(spectralDensity(film, q), 'visual')[0])
    }
    const mean = density.reduce((a, b) => a + b, 0) / apertures
    const measured = 1000 * Math.sqrt(density.reduce((s, d) => s + (d - mean) ** 2, 0) / (apertures - 1))
    const predicted = rmsGranularity(film, exposure)
    console.log(`granularity ×1000: crystals ${measured.toFixed(2)}, formula ${predicted.toFixed(2)}`)
    // 500 apertures know sigma to about 3 %.
    expect(measured / predicted).toBeGreaterThan(0.93)
    expect(measured / predicted).toBeLessThan(1.07)
  })
})

describe('spectral graphs', () => {
  it('sensitivities peak at 0 in the right order and dye curves peak near 1', () => {
    const film = compile(sampleNegative)
    const s = spectralSensitivityOf(film)
    expect(s.lanes.map(l => l.lane)).toEqual([0, 1, 2])
    const peak = (values: number[]) => s.nm[values.indexOf(Math.max(...values))]
    // The sample sensitivities are bells tabulated every 10 nm around 635, 545 and 450 nm.
    s.lanes.forEach((l, i) => expect(Math.abs(peak(l.values) - [635, 545, 450][i])).toBeLessThanOrEqual(5))
    for (const l of s.lanes) expect(Math.max(...l.values)).toBe(0)
    for (const l of s.lanes) expect(Math.min(...l.values)).toBeGreaterThanOrEqual(-4)

    const dyes = dyeCurvesOf(film)
    expect(dyes.lanes.map(l => l.label)).toEqual(['cyan', 'magenta', 'yellow'])
    for (const l of dyes.lanes) expect(Math.max(...l.values)).toBeCloseTo(1, 1)
    // The mid grey negative is the clear film plus some of every dye.
    dyes.midscale.forEach((d, i) => expect(d).toBeGreaterThanOrEqual(dyes.dmin[i]))
    expect(readDensity(Float64Array.from(dyes.midscale), 'status-M')[1]).toBeCloseTo(neutralMidGreen(film), 1)
  })
})

function neutralMidGreen(film: CompiledFilm): number {
  const { logH, amount } = neutralScale(film)
  const i = logH.findIndex(h => h >= Math.log10(film.midExposure))
  return readDensity(spectralDensity(film, amount.map(a => a[i])), 'status-M')[1]
}
