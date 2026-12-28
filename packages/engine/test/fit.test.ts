import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compileFilm } from '../src/film/compile.ts'
import { filmCurves, isoSpeed } from '../src/film/curves.ts'
import { readDensity, spectralDensity } from '../src/film/density.ts'
import { axisShift, filmClass, fitFilm, measureFit, rmsFromPrintGrainIndex, unmix, type Datasheet } from '../src/film/fit.ts'
import { film, films } from '../src/film/library.ts'
import { developEven, neutralScale } from '../src/film/neutral.ts'
import { describeFilm, validateFilm } from '../src/film/validate.ts'
import { GRID, onGrid } from '../src/spectral/grid.ts'
import { densitometer } from '../src/spectral/tables.ts'
import { sampleBlackAndWhite, sampleNegative } from '../src/testing/sample-films.ts'
import type { Points, Xy } from '../src/types/common.ts'
import type { FilmStock } from '../src/types/film.ts'
import { FORMAT_MM, mainFormat } from '../src/types/recipe.ts'

const sheet = (id: string): Datasheet => JSON.parse(readFileSync(new URL(`../../../data/datasheets/${id}.json`, import.meta.url), 'utf8')) as Datasheet

const compile = (stock: FilmStock, shutterS = 0.01, pushStops = 0) =>
  compileFilm(stock, { development: { pushStops, celsiusOffset: 0, agitation: 'normal' }, shutterS })

/** What a manufacturer would publish about a film: its speed and curves, read off the simulation, and its granularity. */
function publish(sample: FilmStock, from: number, to: number): Datasheet {
  const stock = { ...sample, iso: Math.round(filmCurves(compile(sample), '35mm').speedIso) }
  const colour = stock.kind !== 'bw-negative'
  const compiled = compile(stock)
  const densitometry = colour ? 'status-M' : 'visual'
  const logH = Array.from({ length: 30 }, (_, i) => Math.log10(8.125 / stock.iso) + from + ((to - from) * i) / 29)
  const read = logH.map(x => readDensity(spectralDensity(compiled, developEven(compiled, [10 ** x, 10 ** x, 10 ** x, 10 ** x]).amount), densitometry))
  const curve = (c: number): Points => logH.map((x, i) => [x, read[i][c]])
  const emulsion = (lane: number) => stock.emulsions.find(e => e.lane === lane)!
  return {
    id: `copy-of-${stock.id}`, name: stock.name, kind: stock.kind, process: stock.process.id, iso: stock.iso, balanceKelvin: stock.balanceKelvin, densitometry,
    curves: colour ? { red: curve(0), green: curve(1), blue: curve(2) } : { visual: curve(0) },
    spectralSensitivity: colour ? { red: emulsion(0).sensitivity, green: emulsion(1).sensitivity, blue: emulsion(2).sensitivity } : { pan: emulsion(0).sensitivity },
    dyeDensity: colour ? { cyan: emulsion(0).image.density, magenta: emulsion(1).image.density, yellow: emulsion(2).image.density, dmin: stock.base.dmin } : {},
    granularity: { rms: filmCurves(compiled, '35mm').rmsGranularity },
  }
}

describe('unmixing densities into dye amounts', () => {
  const bell = (centre: number) => Float64Array.from(GRID, nm => Math.exp(-0.5 * ((nm - centre) / 45) ** 2))
  const dmin = Float64Array.from(GRID, () => 0.2)
  const dyes = [bell(655), bell(545), bell(445)]
  const weights = densitometer('status-M')

  it('recovers the amounts that made them', () => {
    for (const q of [[0.1, 0.2, 0.3], [1.8, 1.2, 2.2], [0, 1, 0]]) {
      const density = readDensity(spectralDensity({ dminGrid: dmin, dyesGrid: dyes }, q), 'status-M')
      unmix(dmin, dyes, weights, density).forEach((v, c) => expect(v).toBeCloseTo(q[c], 5))
    }
  })

  it('never asks for a negative amount', () => {
    const q = unmix(dmin, dyes, weights, [0.15, 1.2, 0.2])
    expect(Math.min(...q)).toBe(0)
  })
})

describe('numbers that follow from the datasheet', () => {
  it('translates the print grain index so that faster Portra is grainier', () => {
    const rms = (id: string) => rmsFromPrintGrainIndex(sheet(id).granularity!.printGrainIndex!)!
    expect(rms('kodak-portra-400')).toBeCloseTo(6, 2)
    expect(rms('kodak-portra-160')).toBeLessThan(5)
    expect(rms('kodak-portra-800')).toBeGreaterThan(7.5)
    expect(rms('kodak-ektar-100')).toBeLessThan(rms('kodak-portra-160'))
    // Sheets that give only the value for the small print, in their own words.
    expect(rms('kodak-ultramax-400')).toBeGreaterThan(rms('kodak-portra-400'))
    expect(rmsFromPrintGrainIndex('44 at 4x6 in (4.4X)')).toBeCloseTo(rmsFromPrintGrainIndex('PGI 44')!, 3)
  })

  it('takes the developer that a caption names first', () => {
    expect(film('ilford-delta-3200').process.developer).toBe('dd-x')
    expect(film('ilford-fp4-plus').process.developer).toBe('hc-110-b')
    expect(film('kodak-tri-x-400').process.developer).toBe('d-76')
  })

  it('gives layers enough gelatin for their crystals', () => {
    for (const { id } of films) {
      for (const e of describeFilm(film(id)).emulsions) expect(e.volumeFraction, `${id} ${e.id}`).toBeLessThan(0.31)
    }
  })

  it('moves an exposure axis only if it disagrees with the box speed', () => {
    const good = publish(sampleBlackAndWhite, -2, 2.5)
    expect(Math.abs(axisShift(good))).toBeLessThan(0.11)
    const relative = { ...good, curves: { visual: good.curves.visual!.map(([x, y]) => [x + 1, y] as [number, number]) } }
    expect(axisShift(relative) - axisShift(good)).toBeCloseTo(-1, 1)
  })
})

describe('fitting a film that is known exactly', () => {
  it('finds black and white curves, speed and granularity again', () => {
    const original = publish(sampleBlackAndWhite, -2.2, 2)
    const stock = fitFilm(original)
    expect(measureFit(stock, original).rms).toBeLessThan(0.02)
    const found = filmCurves(compile(stock), '35mm')
    expect(Math.abs(Math.log2(found.speedIso / original.iso))).toBeLessThan(0.15)
    expect(found.rmsGranularity / original.granularity!.rms!).toBeCloseTo(1, 1)
    expect(validateFilm(stock).filter(i => i.severity === 'error')).toEqual([])
  }, 30_000)

  it('finds colour curves again, inhibitor effects included', () => {
    const original = publish(sampleNegative, -2.2, 2.2)
    const stock = fitFilm(original)
    expect(measureFit(stock, original).rms).toBeLessThan(0.02)
    expect(stock.interimage.inhibition[0][1]).toBeGreaterThan(0)
    // The inhibitor strength is chosen so that a single record is steeper than a neutral by the class ratio.
    const compiled = compile(stock)
    const H = [compiled.midExposure * 10 ** -0.5, compiled.midExposure * 10]
    const slope = (mask: number[]) => {
      const [low, high] = H.map(h => developEven(compiled, mask.map(m => m * h) as [number, number, number, number]).amount)
      return high.map((v, c) => v - low[c])
    }
    const together = slope([1, 1, 1, 0])
    const ratio = [0, 1, 2].reduce((s, c) => s + slope([0, 1, 2, 3].map(j => Number(j === c)))[c] / together[c], 0) / 3
    expect(ratio).toBeCloseTo(filmClass(original).interimage, 1)
  }, 60_000)
})

describe('the film library', () => {
  const stocks = films.map(f => film(f.id))

  it('has no film that is physically impossible', () => {
    for (const stock of stocks) expect(validateFilm(stock).filter(i => i.severity === 'error'), stock.id).toEqual([])
    expect(films.filter(f => f.origin === 'designed').length).toBeGreaterThanOrEqual(6)
  })

  it('knows the size every film is mainly sold in', () => {
    const size = (id: string) => mainFormat(stocks.find(s => s.id === id)!)
    expect(['kodak-portra-400', 'kodak-verichrome-pan', 'kodak-ektapan', 'kodak-ektachrome-64t-7280', 'kodak-5222', 'polaroid-600', 'cinestill-800t'].map(size))
      .toEqual(['35mm', '6x6', '4x5', 'super-8', 'super-35', 'polaroid', '35mm'])
    for (const stock of stocks) {
      if (stock.packaging?.format) expect(FORMAT_MM, stock.id).toHaveProperty([stock.packaging.format])
      if (stock.process.id === 'ECN-2') expect(mainFormat(stock), stock.id).toBe('super-35')
    }
  })

  it('reproduces every datasheet: curves, box speed and granularity', () => {
    const fitted = stocks.filter(s => s.provenance?.origin === 'fitted')
    expect(fitted.length).toBeGreaterThan(50)
    for (const stock of fitted) {
      const published = sheet(stock.id)
      const fit = measureFit(stock, published)
      expect(fit.rms, `${stock.id} density`).toBeLessThan(0.045)
      const measured = filmCurves(compile(stock, published.process === 'ECN-2' ? 1 / 50 : 1 / 100), '35mm')
      // The 40 of Aerochrome is an aerial film speed, which Kodak reads at another density than ISO 2240 does.
      // Fast slide films are printed only down to 0.2 of density, short of their clearest point, on which the speed depends. So they are held
      // against the speed of the printed curve, read over the same exposures.
      const slide = stock.kind === 'color-reversal' && stock.process.id !== 'instant'
      if (slide) {
        const [real, ours] = [fit.published, fit.simulated].map(curves => isoSpeed(stock.kind, fit.logH, [curves[1]]))
        expect(Math.abs(Math.log2(ours / real)), `${stock.id} speed of the printed curve`).toBeLessThan(0.4)
      }
      if (!stock.id.includes('aerochrome')) expect(Math.abs(Math.log2(measured.speedIso / stock.iso)), `${stock.id} speed`).toBeLessThan(slide ? 0.75 : 0.45)
      // Loose: colour sheets with curves quote the green record, this is visual density. grain-published.test.ts is strict.
      if (published.granularity?.rms) expect(Math.abs(measured.rmsGranularity / published.granularity.rms - 1), `${stock.id} grain`).toBeLessThan(0.5)
    }
  }, 60_000)

  // The fit sees one development time only. Manufacturers publish others: the kinetics have to predict those.
  it.each([
    ['kodak-tri-x-400', [['D-76 6 min 20 C (135)', 6], ['D-76 10 min 20 C (135)', 10], ['D-76 12 min 20 C (135)', 12]], 0.12],
    ['kodak-t-max-100', [['D-76, small tank, 7.5 min, 20 °C', 7.5], ['D-76, small tank, 10 min, 20 °C', 10]], 0.15],
  ] as [string, [string, number][], number][])('predicts other development times of %s', (id, times, limit) => {
    const published = sheet(id) as Datasheet & { curveFamily: { label: string; curves: { visual: Points } }[] }
    const stock = film(id)
    for (const [label, minutes] of times) {
      // compileFilm counts black-and-white push in stops of 1.4 × the time.
      const compiled = compile(stock, 1 / 100, Math.log(minutes / stock.process.minutes) / Math.log(1.4))
      const points = published.curveFamily.find(f => f.label === label)!.curves.visual!
      const error = points.reduce((sum, [x, d]) => {
        const H = 10 ** (x + axisShift(published))
        return sum + (readDensity(spectralDensity(compiled, developEven(compiled, [H, 0, 0, 0]).amount), 'visual')[0] - d) ** 2
      }, 0)
      expect(Math.sqrt(error / points.length), label).toBeLessThan(limit)
    }
  })

  it('stays finite and monotone however it is exposed and developed', () => {
    const exposures = [0, 1e-30, ...Array.from({ length: 40 }, (_, i) => 10 ** (-6 + i * 0.25)), 1e12]
    for (const id of ['kodak-portra-400', 'fuji-velvia-50', 'kodak-tri-x-400', 'aktenzeichen-3', 'korngewitter-6400', 'zweiklang-100']) {
      const stock = film(id)
      const sign = stock.kind.endsWith('reversal') ? -1 : 1
      for (const [pushStops, celsiusOffset, shutterS] of [[3, 10, 0], [-2, -10, 1000], [0, 0, 1e-6]]) {
        const compiled = compileFilm(stock, { development: { pushStops, celsiusOffset, agitation: 'normal' }, shutterS })
        let previous = -Infinity
        for (const H of exposures) {
          const { amount } = developEven(compiled, [H, H, H, H])
          const density = sign * readDensity(spectralDensity(compiled, amount), 'visual')[0]
          // The latent table is single precision: a clear slide may end up a rounding error below zero.
          expect(Math.min(...amount), id).toBeGreaterThan(-1e-6)
          expect(density, `${id} push ${pushStops} at ${H}`).toBeGreaterThan(previous - 0.01)
          previous = density
        }
      }
    }
  })

  it('loses speed at long exposures about as much as published', () => {
    const stock = film('ilford-hp5-plus')
    const speedPoint = (shutterS: number) => {
      const compiled = compile(stock, shutterS)
      const density = (x: number) => readDensity(spectralDensity(compiled, developEven(compiled, [10 ** x, 0, 0, 0]).amount), 'visual')[0]
      const target = density(-6) + 0.15
      let lo = -5, hi = 2
      for (let i = 0; i < 24; i++) density((lo + hi) / 2) < target ? (lo = (lo + hi) / 2) : (hi = (lo + hi) / 2)
      return lo
    }
    const published = sheet('ilford-hp5-plus').reciprocity!.find(e => e.seconds === 30)!.stops!
    expect((speedPoint(30) - speedPoint(0.01)) / Math.log10(2)).toBeGreaterThan(published - 0.4)
    expect((speedPoint(30) - speedPoint(0.01)) / Math.log10(2)).toBeLessThan(published + 0.4)
  })

  /** How bright each record comes out, in stops from mid grey, when the negative is inverted with its own neutral scale. */
  function records(stock: FilmStock, [x, y]: Xy): number[] {
    const compiled = compile(stock)
    const { size, uvMax, data } = compiled.chroma
    const at = (v: number) => Math.round((v / (-2 * x + 12 * y + 3) / uvMax) * (size - 1))
    const texel = (at(9 * y) * size + at(4 * x)) * 4
    const { amount } = developEven(compiled, [0, 1, 2, 3].map(c => compiled.midExposure * data[texel + c]) as [number, number, number, number])
    const scale = neutralScale(compiled)
    return [0, 1, 2].map(c => {
      const i = scale.amount[c].findIndex(q => (compiled.reversal ? q <= amount[c] : q >= amount[c]))
      return (scale.logH[i] - Math.log10(compiled.midExposure)) / Math.log10(2)
    })
  }

  it('turns foliage purple and leaves red red in Fliederwald', () => {
    const [r, g, b] = records(film('fliederwald-400'), [0.36, 0.5])
    expect(Math.min(r, b)).toBeGreaterThan(g + 1)
    const red = records(film('fliederwald-400'), [0.55, 0.34])
    expect(red[0]).toBeGreaterThan(Math.max(red[1], red[2]) + 1)
  })

  it('swaps red and blue in Wechselbalg', () => {
    const [r, , b] = records(film('wechselbalg-200'), [0.55, 0.34])
    expect(b).toBeGreaterThan(r + 2)
  })

  it('keeps greys neutral with only two dyes', () => {
    const compiled = compile(film('zweiklang-100'))
    const { amount } = neutralScale(compiled)
    for (const i of [80, 128, 160]) {
      const density = readDensity(spectralDensity(compiled, amount.map(a => a[i])), 'status-A')
      expect(Math.max(...density) - Math.min(...density)).toBeLessThan(0.2)
    }
  })

  it('makes the invented films behave as designed', () => {
    const grain = (id: string) => filmCurves(compile(film(id)), '35mm').rmsGranularity
    expect(grain('korngewitter-6400')).toBeGreaterThan(2 * grain('kodak-t-max-p3200'))
    expect(grain('aktenzeichen-3')).toBeLessThan(grain('adox-cms-20-ii'))
    expect(film('nachtschicht-800t').halation.gain[0]).toBeGreaterThan(10 * film('kodak-vision3-500t-5219').halation.gain[0])
    expect(onGrid(film('schwarzhimmel-200').emulsions[0].sensitivity, -12)[(450 - 380) / 5]).toBeLessThan(-2)
  })
})
