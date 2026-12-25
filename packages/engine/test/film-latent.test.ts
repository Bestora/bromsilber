import { describe, expect, it } from 'vitest'
import { developable, developableSlow, developableTable, photonsPerNm, populationLimit, populationResponse, reciprocityStretch, type PopulationNumbers } from '../src/film/latent.ts'
import { gammaP } from '../src/math/special.ts'

/** Small seeded generator (mulberry32), uniform in (0, 1). */
function uniform(seed: number): () => number {
  let s = seed
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)
    return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296
  }
}

/**
 * One crystal, literally: photons arrive as a Poisson process with µ expected in the exposure. A lone silver atom decays after an
 * exponential time (mean: exposure / ratio) and leaves the crystal empty; two atoms are stable. Developable with n atoms.
 */
function exposeCrystal(rnd: () => number, mu: number, n: number, ratio: number): boolean {
  let t = 0, atoms = 0, decay = Infinity
  for (;;) {
    t -= Math.log(rnd()) / mu
    if (t > 1) return false
    if (atoms === 1 && t > decay) atoms = 0
    if (++atoms >= n) return true
    if (atoms === 1) decay = ratio > 0 ? t - Math.log(rnd()) / ratio : Infinity
  }
}

/** Deviation of a measured share from the predicted probability in standard errors. */
const sigmas = (hits: number, samples: number, p: number) => Math.abs(hits / samples - p) / Math.sqrt(Math.max(p * (1 - p), 1 / samples) / samples)

const CASES = [2, 2.5, 4, 6].flatMap(n => [0.5, 3, 10, 40].flatMap(mu => [0, 0.01, 1, 10, 100].map(ratio => ({ n, mu, ratio }))))

describe('photons', () => {
  it('one lux second of 555 nm light is 4090 photons per µm²', () => {
    // 1 lux = 1/683 W/m² at 555 nm; a photon carries h·c/λ = 3.579e-19 J.
    const byHand = 1 / 683 / ((6.62607015e-34 * 299792458) / 555e-9) / 1e12
    expect(byHand).toBeCloseTo(4090.4, 0)
    expect(photonsPerNm(1, 555)).toBeCloseTo(byHand, 2)
  })
})

describe('developable crystals', () => {
  it('agrees with photons arriving one by one, with and without decaying atoms', () => {
    const rnd = uniform(7)
    const samples = 40000
    for (const { n, mu, ratio } of CASES) {
      let hits = 0
      for (let i = 0; i < samples; i++) {
        const need = Math.floor(n) + (rnd() < n % 1 ? 1 : 0)
        if (exposeCrystal(rnd, mu, need, ratio)) hits++
      }
      expect(sigmas(hits, samples, developableSlow(mu, n, ratio)), `n=${n} mu=${mu} ratio=${ratio}`).toBeLessThan(4.5)
    }
  })

  it('agrees with the one-comparison rule of the shaders: u1^s · u2^(1/s) · u3 … un ≥ e^−µ', () => {
    const rnd = uniform(11)
    const samples = 40000
    for (const { n, mu, ratio } of CASES.filter(c => c.n % 1 === 0)) {
      const s = reciprocityStretch(mu, ratio)
      let hits = 0
      for (let i = 0; i < samples; i++) {
        let sum = -s * Math.log(rnd()) - Math.log(rnd()) / s
        for (let k = 2; k < n; k++) sum -= Math.log(rnd())
        if (sum <= mu) hits++
      }
      expect(sigmas(hits, samples, developableSlow(mu, n, ratio)), `n=${n} mu=${mu} ratio=${ratio}`).toBeLessThan(4.5)
    }
  })

  it('has the closed forms it must have', () => {
    for (const mu of [0.01, 0.5, 2, 9, 60]) {
      expect(developable(mu, 4)).toBeCloseTo(gammaP(4, mu), 9)
      expect(developable(mu, 3.25)).toBeCloseTo(0.75 * gammaP(3, mu) + 0.25 * gammaP(4, mu), 9)
      for (const ratio of [1e-4, 0.3, 5, 300]) {
        const s = reciprocityStretch(mu, ratio)
        const [a, b] = [mu / s, mu * s]
        // Two atoms: the sum of two exponential times.
        expect(developableSlow(mu, 2, ratio)).toBeCloseTo(1 - (b * Math.exp(-a) - a * Math.exp(-b)) / (b - a), 8)
      }
    }
  })

  it('stays finite for extreme arguments', () => {
    for (const mu of [0, 1e-300, 1e-60, 1e-12, 1e4, 1e12, 1e300]) {
      for (const ratio of [0, 1e-12, 1e-6, 1, 1e12]) {
        for (const n of [1, 1.5, 4, 12]) {
          const p = developableSlow(mu, n, ratio)
          expect(p >= 0 && p <= 1, `n=${n} mu=${mu} ratio=${ratio}: ${p}`).toBe(true)
        }
      }
    }
  })

  it('rises with light and falls with exposure time, without a ceiling in weak light', () => {
    for (const n of [2, 4, 7]) {
      for (const mu of [0.3, 3, 10, 30]) {
        const byTime = [0, 1e-6, 1e-4, 0.01, 1, 100, 1e4].map(ratio => developableSlow(mu, n, ratio))
        byTime.forEach((p, i) => i > 0 && expect(p).toBeLessThanOrEqual(byTime[i - 1] + 1e-9))
      }
      const byLight = Array.from({ length: 60 }, (_, i) => developableSlow(10 ** (-2 + i / 10), n, 10))
      byLight.forEach((p, i) => i > 0 && expect(p).toBeGreaterThanOrEqual(byLight[i - 1] - 1e-9))
      // 1000 lifetimes long: enough light still develops every crystal, because a lost atom can form again.
      expect(developableSlow(1000, n, 1000)).toBeGreaterThan(0.999)
    }
    // Weak light: two atoms must meet, so the probability goes with intensity² · τ = µ²/ratio.
    expect(developableSlow(1, 2, 1e5) / (1 / 1e5)).toBeCloseTo(1, 3)
    expect(developableSlow(2, 2, 1e5) / developableSlow(1, 2, 1e5)).toBeCloseTo(4, 2)
  })

  it('needs more exposure in long exposures (Schwarzschild exponent between 0.5 and 1)', () => {
    const lifetime = 40, intensityFor = (seconds: number) => {
      let lo = -8, hi = 6
      for (let i = 0; i < 40; i++) {
        const m = (lo + hi) / 2
        if (developableSlow(10 ** m * seconds, 4, seconds / lifetime) > 0.5) hi = m
        else lo = m
      }
      return 10 ** lo
    }
    // Schwarzschild: intensity · t^p is constant.
    const exponent = (t: number) => Math.log10(intensityFor(t) / intensityFor(10 * t))
    expect(exponent(0.001)).toBeGreaterThan(0.99)
    expect(exponent(100)).toBeLessThan(0.9)
    expect(exponent(10000)).toBeGreaterThan(0.45)
  })

  it('reproduces the reciprocity table of a real film with one lifetime', () => {
    // Ilford HP5 Plus technical information: metered seconds → extra exposure in stops.
    const published: [number, number][] = [[1, 0], [2, 0.31], [4, 0.62], [10, 1.03], [30, 1.52], [60, 1.83], [100, 2.06]]
    const lifetime = 0.28
    const exposureFor = (seconds: number) => {
      let lo = -8, hi = 6
      for (let i = 0; i < 40; i++) {
        const m = (lo + hi) / 2
        if (developableSlow(10 ** m, 4, seconds / lifetime) > 0.2) hi = m
        else lo = m
      }
      return 10 ** lo
    }
    const short = exposureFor(0.001)
    for (const [seconds, stops] of published) expect(Math.abs(Math.log2(exposureFor(seconds) / short) - stops), `${seconds} s`).toBeLessThan(0.25)
  })

  it('tabulates to better than 2e-5', () => {
    for (const n of [1, 1.6, 2, 4, 4.3, 12]) {
      for (const ratio of [0, 2e-4, 0.3, 30, 1e5]) {
        const table = developableTable(n, ratio)
        for (let l = -12; l < 9; l += 0.0731) {
          const mu = Math.exp(l)
          expect(Math.abs(table(mu) - developableSlow(mu, n, ratio))).toBeLessThan(2e-5)
        }
      }
    }
  })
})

describe('a population of crystals', () => {
  const p: PopulationNumbers = { coverage: 3, medianUm: 0.8, spread: 0.45, scale: 250, threshold: 4, ratio: 2, density: 0.1 }

  it('reaches its upper limit exactly when every crystal develops', () => {
    for (const spread of [0, 0.2, 0.55]) {
      const limit = populationLimit({ ...p, spread })
      const full = populationResponse({ ...p, spread }, 1e4)
      expect(full.mean / limit.mean).toBeCloseTo(1, 6)
      expect(full.variance / limit.variance).toBeCloseTo(1, 6)
    }
  })

  it('has the mean and variance of simulated crystals on patches of film', () => {
    const rnd = uniform(3)
    const normal = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd())
    const area = 10, patches = 20000, exposure = 0.03
    let sum = 0, squares = 0
    for (let patch = 0; patch < patches; patch++) {
      // Poisson number of crystals on the patch.
      let count = 0
      for (let t = -Math.log(rnd()); t < p.coverage * area; t -= Math.log(rnd())) count++
      let density = 0
      for (let i = 0; i < count; i++) {
        const diameter = p.medianUm * Math.exp(p.spread * normal())
        if (exposeCrystal(rnd, exposure * p.scale * diameter ** 2, p.threshold, p.ratio)) density += (p.density * (diameter / p.medianUm) ** 2) / area
      }
      sum += density
      squares += density * density
    }
    const mean = sum / patches
    const variance = squares / patches - mean * mean
    const expected = populationResponse(p, exposure)
    expect(expected.mean / populationLimit(p).mean).toBeGreaterThan(0.15)
    expect(expected.mean / populationLimit(p).mean).toBeLessThan(0.85)
    expect(mean / expected.mean).toBeCloseTo(1, 2)
    // Wide log-normal with area² weights: heavy tails, so a few percent of sampling noise.
    expect(Math.abs((variance * area) / expected.variance - 1)).toBeLessThan(0.07)
  })
})
