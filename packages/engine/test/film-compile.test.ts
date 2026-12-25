import { describe, expect, it, vi } from 'vitest'
import { compileFilm, energySensitivity, photonFlux } from '../src/film/compile.ts'
import { readDensity, spectralDensity } from '../src/film/density.ts'
import { developer, developers } from '../src/film/developers.ts'
import { atExposure, developEven } from '../src/film/neutral.ts'
import { logHAt, populationLimit } from '../src/film/latent.ts'
import { LOG_H, POPULATION_STRIDE, type CompiledFilm, type CompileOptions } from '../src/contracts.ts'
import { GRID, integrate } from '../src/spectral/grid.ts'
import { balanceIlluminant, observer } from '../src/spectral/tables.ts'
import { sampleBlackAndWhite, sampleNegative, sampleReversal } from '../src/testing/sample-films.ts'

// The colour table belongs to the spectral module and is timed there.
vi.mock('../src/spectral/chroma-lut.ts', () => ({ buildChromaLut: () => ({ size: 1, uvMax: 1, data: new Float32Array(4) }) }))

const normal: CompileOptions = { development: { pushStops: 0, celsiusOffset: 0, agitation: 'normal' }, shutterS: 1 / 125 }
const film = { ...sampleBlackAndWhite, id: 'ilford-hp5-plus' }
const withDeveloper = (id: string) => compileFilm(film, { ...normal, developer: developer(id) })

/** log10 H at which lane 0 reaches a share of its maximum developable density. */
function logHForShare(f: CompiledFilm, share: number): number {
  let i = 0
  while (f.latent[i * 4] < share * f.latentMax[0]) i++
  const a = f.latent[(i - 1) * 4], b = f.latent[i * 4]
  return logHAt(i - 1) + ((share * f.latentMax[0] - a) / (b - a)) * (logHAt(i) - logHAt(i - 1))
}
const stops = (logH: number) => logH / Math.log10(2)

describe('compileFilm', () => {
  it('counts photons as by hand', () => {
    // A layer that sees only 555 nm, in light that is only 555 nm: ∫ L·ȳ = 1 means L = 1/(ȳ(555)·5 nm).
    const at = GRID.indexOf(555)
    const line = Float64Array.from(GRID, (_, i) => (i === at ? 1 : 0))
    const reference = line.map(v => v / integrate(line, observer.y))
    expect(photonFlux(line, reference)).toBeCloseTo(4090.4 / observer.y[at], 0)
    // Daylight over the whole visible range with every photon counted: about 12 000 per µm² and lux second.
    const everything = Float64Array.from(GRID)
    expect(photonFlux(everything, balanceIlluminant(5500)) / 12140).toBeCloseTo(1, 2)
  })

  it('writes µ = H·s·δ² and increasing curves up to the limits', () => {
    const f = compileFilm(sampleNegative, normal)
    const fast = sampleNegative.emulsions[2].crystals[0] // red-sensitive, lane 0
    const [coverage, lnMedian, spread, scale, threshold, ratio, density] = f.populations.subarray(0, POPULATION_STRIDE)
    expect(Math.exp(lnMedian)).toBeCloseTo(fast.diameterUm, 6)
    expect(threshold).toBe(fast.threshold)
    expect(ratio).toBeCloseTo(1 / 125 / fast.stateLifetimeS, 10)
    expect(coverage * density * Math.exp(2 * spread ** 2)).toBeCloseTo(populationLimit({ coverage: fast.coveragePerUm2, spread: fast.sizeSpread, density: fast.densityPerCrystal }).mean, 5)
    // µ = H · Φ · η · a with a = π δ²/4.
    const red = sampleNegative.emulsions[2]
    expect(scale / (photonFlux(energySensitivity(red.sensitivity), balanceIlluminant(5500)) * fast.quantumEfficiency * (Math.PI / 4))).toBeCloseTo(1, 6)
    for (let lane = 0; lane < 3; lane++) {
      for (let i = 1; i < LOG_H.count; i++) expect(f.latent[i * 4 + lane]).toBeGreaterThanOrEqual(f.latent[(i - 1) * 4 + lane] - 1e-6)
      expect(f.latent[lane]).toBe(0)
      expect(f.latent[(LOG_H.count - 1) * 4 + lane]).toBeCloseTo(f.latentMax[lane], 4)
      expect(f.variance[(LOG_H.count - 1) * 4 + lane]).toBeCloseTo(f.varianceMax[lane], 5)
    }
  })

  it('uses only the shape of the sensitivity curve, and nothing outside it', () => {
    const changed = (sensitivity: (x: number, y: number) => [number, number]) => {
      const f = structuredClone(sampleBlackAndWhite)
      f.emulsions[0].sensitivity = f.emulsions[0].sensitivity.map(([x, y]) => sensitivity(x, y))
      return compileFilm(f, normal)
    }
    const scale = compileFilm(sampleBlackAndWhite, normal).populations[3]
    // Datasheets give log sensitivity in all sorts of units.
    for (const offset of [-12, 400]) expect(changed((x, y) => [x, y + offset]).populations[3] / scale).toBeCloseTo(1, 6)
    // An infrared layer records nothing of the visible light the simulator has; it used to act like a panchromatic one.
    const infrared = changed((x, y) => [x + 500, y])
    expect(infrared.populations[3]).toBe(0)
    expect(Math.max(...infrared.latent)).toBe(0)
  })

  it('treats an unknown exposure time as a short one', () => {
    const unknown = compileFilm(sampleNegative, { ...normal, shutterS: NaN })
    expect(unknown.latent).toEqual(compileFilm(sampleNegative, { ...normal, shutterS: 0 }).latent)
    expect(unknown.latent[(LOG_H.count - 1) * 4]).toBeGreaterThan(0.5)
  })

  it('takes well under 60 ms without the colour table', () => {
    // Every population with its own lifetime and fractional threshold: the worst case for the tables.
    const hard = structuredClone(sampleNegative)
    let k = 0
    for (const e of hard.emulsions) for (const c of e.crystals) { c.stateLifetimeS = 10 + 7 * k; c.threshold = 3.5 + 0.13 * k++ }
    compileFilm(hard, normal)
    const times = (f: typeof hard) => Array.from({ length: 5 }, (_, i) => {
      const start = performance.now()
      compileFilm(f, { ...normal, shutterS: 1 / (60 + 37 * i) }) // a new exposure time: no cached tables
      return performance.now() - start
    })
    const typical = Math.min(...times(sampleNegative)), worst = Math.min(...times(hard))
    console.log(`compileFilm without chroma: ${typical.toFixed(0)} ms, worst case ${worst.toFixed(0)} ms`)
    expect(typical).toBeLessThan(60)
    expect(worst).toBeLessThan(120)
  })

  it('loses speed in long exposures, the sooner the shorter the atom lives', () => {
    const film = (stateLifetimeS: number) => {
      const f = structuredClone(sampleNegative)
      for (const e of f.emulsions) for (const c of e.crystals) c.stateLifetimeS = stateLifetimeS
      return f
    }
    const lost = (stateLifetimeS: number, shutterS: number) =>
      stops(logHForShare(compileFilm(film(stateLifetimeS), { ...normal, shutterS }), 0.2) - logHForShare(compileFilm(film(stateLifetimeS), normal), 0.2))
    expect(lost(0.2, 1)).toBeGreaterThan(0.05)
    expect(lost(0.2, 100)).toBeGreaterThan(1.5)
    expect(lost(0.2, 100)).toBeLessThan(3.5)
    expect(lost(20, 100)).toBeGreaterThan(0.02)
    expect(lost(20, 100)).toBeLessThan(lost(2, 100))
  })

  it('push develops longer and lowers the threshold', () => {
    const f = compileFilm(film, normal)
    const pushed = compileFilm(film, { ...normal, development: { ...normal.development, pushStops: 2 } })
    // Nothing develops in the first 0.75 of the 7 minutes, so the longer time counts for more.
    const induction = 0.75 / 7
    expect(pushed.development.time).toBeCloseTo((1.4 ** 2 - induction) / (1 - induction), 6)
    expect(pushed.development.minutes).toBeCloseTo(7 * 1.4 ** 2, 6)
    expect(pushed.populations[4]).toBeLessThan(f.populations[4])
    expect(pushed.development.fog[0]).toBeGreaterThan(f.development.fog[0])
    expect(logHForShare(pushed, 0.1)).toBeLessThan(logHForShare(f, 0.1))
  })
})

describe('developers', () => {
  it('lists unique developers with plausible numbers', () => {
    expect(developers.length).toBe(10)
    expect(new Set(developers.map(d => d.id)).size).toBe(developers.length)
    for (const d of developers) {
      expect(d.schema).toBe('developer/1')
      expect(d.activity).toBeGreaterThan(0.3)
      expect(d.activity).toBeLessThan(2)
      expect(d.solvent).toBeGreaterThanOrEqual(0)
      expect(d.solvent).toBeLessThanOrEqual(1)
      for (const minutes of Object.values(d.times ?? {})) expect(minutes).toBeGreaterThan(2)
    }
    expect(developer('d-76')?.times?.['ilford-hp5-plus']).toBe(7.5)
    expect(developer('nothing')).toBeUndefined()
  })

  it('leaves the film alone with its reference developer', () => {
    const none = compileFilm(film, normal)
    const reference = withDeveloper('d-76')
    expect(reference.development).toEqual(none.development)
    expect(reference.populations).toEqual(none.populations)
  })

  it('gives normal contrast at its own time, which follows the published one', () => {
    const base = compileFilm(film, normal).development
    for (const d of developers) {
      const dev = withDeveloper(d.id).development
      expect(dev.rate[0] * dev.time).toBeCloseTo(base.rate[0] * base.time, 8)
      const published = d.times?.[film.id]
      if (published && d.id !== 'd-76') expect(dev.time * film.process.minutes).toBeCloseTo(published, 6)
    }
  })

  it('changes speed like the published exposure indices', () => {
    const speed = (id: string) => -stops(logHForShare(withDeveloper(id), 0.08) - logHForShare(withDeveloper('d-76'), 0.08))
    // Ilford: HP5 Plus at EI 250 in Perceptol (−0.7 stops) and EI 500 in Microphen (+0.3).
    expect(speed('perceptol')).toBeGreaterThan(-0.9)
    expect(speed('perceptol')).toBeLessThan(-0.5)
    expect(speed('microphen')).toBeGreaterThan(0.2)
    expect(speed('microphen')).toBeLessThan(0.5)
    expect(speed('two-bath')).toBeGreaterThan(0.45)
    expect(speed('rodinal-1-25')).toBeLessThan(-0.15)
    expect(speed('xtol')).toBeGreaterThan(0.1)
  })

  it('solvent developers give finer grain at the same density', () => {
    const noise = (id: string) => {
      const f = withDeveloper(id)
      let i = 0
      while (f.latent[i * 4] < 1) i++
      return Math.sqrt(f.variance[i * 4])
    }
    expect(noise('perceptol')).toBeLessThan(noise('d-76'))
    expect(noise('d-76')).toBeLessThan(noise('rodinal-1-25'))
    expect(noise('perceptol') / noise('rodinal-1-25')).toBeLessThan(0.85)
    expect(withDeveloper('perceptol').latentMax[0]).toBeCloseTo(withDeveloper('rodinal-1-25').latentMax[0], 6)
  })

  it('stains the silver image with pyro', () => {
    const plain = compileFilm(film, normal).dyesGrid[0]
    const stained = withDeveloper('pyrocat-hd').dyesGrid[0]
    const blue = GRID.indexOf(420), red = GRID.indexOf(650)
    expect(stained[blue] - plain[blue]).toBeCloseTo(0.45, 6)
    expect(stained[red] - plain[red]).toBeLessThan(0.05)
  })

  it('gives colour film no choice of developer', () => {
    const rodinal = compileFilm(sampleNegative, { ...normal, developer: developer('rodinal-1-50') })
    const plain = compileFilm(sampleNegative, normal)
    expect(rodinal.development).toEqual(plain.development)
    expect(rodinal.populations).toEqual(plain.populations)
  })

  it('uses the published D-76 time for a film whose own developer is not on the shelf', () => {
    const cine = { ...film, id: 'kodak-5222', process: { ...film.process, developer: 'd-96', minutes: 6.5 } }
    const minutes = (id?: string) => compileFilm(cine, { ...normal, developer: id ? developer(id) : undefined }).development.time * 6.5
    expect(minutes()).toBeCloseTo(6.5, 6)
    expect(minutes('d-76')).toBeCloseTo(developer('d-76')!.times!['kodak-5222'], 6)
  })

  it('clears the film instead of cutting off the toe when there is less fog than usual', () => {
    const standard = compileFilm(film, normal)
    const pulled = compileFilm(film, { ...normal, development: { ...normal.development, pushStops: -2 } })
    const visual = (f: CompiledFilm, H: number) => readDensity(spectralDensity(f, developEven(f, [H, H, H, H]).amount), 'visual')[0]
    // Unexposed film: the fog that did not form is missing from D-min.
    expect(visual(pulled, 0)).toBeLessThan(visual(standard, 0) - 0.01)
    // A faint exposure that develops less than the missing fog must still show; it used to be cut off.
    const missing = (standard.development.fog[0] - pulled.development.fog[0]) * pulled.latentMax[0]
    let H = 1e-6
    while (developEven(pulled, [H, H, H, H]).developed[0] * atExposure(pulled.latent, H, 0) < 0.2 * missing) H *= 1.2
    expect(developEven(pulled, [H, H, H, H]).amount[0]).toBeGreaterThan(0.1 * missing)
    expect(standard.dminGrid).toEqual(compileFilm(film, { ...normal, developer: developer('d-76') }).dminGrid)
  })

  it('keeps reversal film without a fog offset', () => {
    expect(compileFilm(sampleReversal, normal).development.fogOffset).toEqual([0, 0, 0, 0])
  })
})
