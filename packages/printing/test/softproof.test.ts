import { existsSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { builtInProfiles, openCms, type Cms, type IccProfile } from '../src/icc.ts'
import { deltaE2000, gamutMask, softProof, toLut3d } from '../src/softproof.ts'

const CMYK = '/usr/share/color/icc/ghostscript/default_cmyk.icc'

let cms: Cms
let srgb: IccProfile
let adobe: IccProfile
beforeAll(async () => {
  cms = await openCms()
  srgb = cms.readProfile(builtInProfiles.srgb)
  adobe = cms.readProfile(builtInProfiles['adobe-rgb'])
})
afterAll(() => cms.dispose())

function noise(length: number, seed = 3): Uint8ClampedArray {
  const data = new Uint8ClampedArray(length)
  for (let i = 0; i < length; i++) data[i] = (seed = (seed * 48271) % 2147483647) % 256
  return data
}

describe('deltaE2000', () => {
  // Pairs from the test data of Sharma, Wu and Dalal (2005).
  it.each([
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[50, 2.5, 0], [61, -5, 29], 22.8977],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ])('%j and %j', (a, b, expected) => {
    expect(deltaE2000(a, b)).toBeCloseTo(expected, 4)
    expect(deltaE2000(b, a)).toBeCloseTo(expected, 4)
  })
})

describe('with a matrix profile as the printer', () => {
  it('marks what lies outside of it', () => {
    // Adobe RGB green is outside sRGB; mid grey and a muted colour are not.
    const pixels = new Uint8ClampedArray([0, 255, 0, 128, 128, 128, 150, 110, 90])
    const gamut = gamutMask(cms, pixels, { image: adobe, printer: srgb })
    expect(gamut.deltaE[0]).toBeGreaterThan(5)
    expect(gamut.deltaE[1]).toBeLessThan(0.2)
    expect(gamut.deltaE[2]).toBeLessThan(0.2)
    expect(gamut.outOfGamut).toBeCloseTo(1 / 3, 6)
  })

  // Little CMS' own proofing lets a matrix "printer" (a lab that asks for sRGB) show colours it cannot print.
  it('clips the soft proof to the printer', () => {
    const proof = softProof(cms, { image: adobe, printer: srgb, display: adobe })
    // Adobe green becomes sRGB green, which Adobe RGB writes as (144, 255, 60).
    const green = [144, 255, 60]
    expect(Array.from(proof.apply(new Uint8ClampedArray([0, 255, 0])))).toEqual(green)
    expect(Array.from(proof.apply(new Uint16Array([0, 65535, 0])), v => Math.round(v / 257))).toEqual(green)
    expect(Array.from(proof.apply(new Uint8ClampedArray([0, 255, 0, 9]), { alpha: true }))).toEqual([...green, 9])
    const { data, size } = toLut3d(proof, { bits: 8, size: 3 })
    expect(Array.from(data.subarray(size * 2 * 4, size * 2 * 4 + 3))).toEqual(green)
    proof.close()
    expect(() => proof.apply(new Uint8ClampedArray(3))).toThrow('closed')
  })

  it('looks large pictures up with little error', () => {
    const sample = noise(5000 * 3)
    const large = new Uint8ClampedArray(49 ** 3 * 3 + sample.length)
    large.set(sample)
    const exact = gamutMask(cms, sample, { image: adobe, printer: srgb }).deltaE
    const looked = gamutMask(cms, large, { image: adobe, printer: srgb }).deltaE
    let sum = 0, max = 0
    for (let i = 0; i < exact.length; i++) {
      const d = Math.abs(exact[i] - looked[i])
      sum += d
      max = Math.max(max, d)
    }
    expect(sum / exact.length).toBeLessThan(0.05)
    expect(max).toBeLessThan(1)
  })

  it('accepts 16 bit, float and RGBA input', () => {
    const options = { image: adobe, printer: srgb }
    const eight = gamutMask(cms, new Uint8ClampedArray([0, 255, 0]), options).deltaE[0]
    expect(gamutMask(cms, new Uint16Array([0, 65535, 0]), options).deltaE[0]).toBeCloseTo(eight, 4)
    expect(gamutMask(cms, new Float32Array([0, 1, 0]), options).deltaE[0]).toBeCloseTo(eight, 4)
    expect(gamutMask(cms, new Uint8ClampedArray([0, 255, 0, 9]), { ...options, alpha: true }).deltaE).toHaveLength(1)
  })
})

describe.skipIf(!existsSync(CMYK))('with a CMYK printer', () => {
  let cmyk: IccProfile
  beforeAll(() => { cmyk = cms.readProfile(readFileSync(CMYK)) })

  it('marks screen colours that ink cannot make', () => {
    const pixels = new Uint8ClampedArray([0, 0, 255, 0, 255, 0, 128, 128, 128, 180, 140, 120, 255, 255, 255])
    const { deltaE } = gamutMask(cms, pixels, { image: srgb, printer: cmyk })
    expect(deltaE[0]).toBeGreaterThan(8)
    expect(deltaE[1]).toBeGreaterThan(8)
    for (const i of [2, 3, 4]) expect(deltaE[i]).toBeLessThan(2)
  })

  it('stays below the threshold for colours the printer made itself', () => {
    let seed = 1
    const ink = new Float32Array(2000 * 4).map(() => (0.7 * (seed = (seed * 48271) % 2147483647)) / 2147483647)
    const screen = cms.transform({ from: cmyk, to: adobe }).apply(ink, { bits: 16 })
    const { outOfGamut } = gamutMask(cms, screen, { image: adobe, printer: cmyk, blackPointCompensation: false })
    expect(outOfGamut).toBeLessThan(0.02)
  })

  it('forgives shadows that black point compensation lifts', () => {
    const black = new Uint8ClampedArray([0, 0, 0])
    expect(gamutMask(cms, black, { image: srgb, printer: cmyk }).deltaE[0]).toBeLessThan(2)
    expect(gamutMask(cms, black, { image: srgb, printer: cmyk, blackPointCompensation: false }).deltaE[0]).toBeGreaterThan(5)
  })

  it('soft proof shows the paper only on request', () => {
    const pixels = new Uint8ClampedArray([255, 255, 255, 0, 0, 0])
    const options = { image: srgb, printer: cmyk, display: srgb }
    const adapted = softProof(cms, options).apply(pixels)
    const paper = softProof(cms, { ...options, simulatePaper: true }).apply(pixels)
    for (let c = 0; c < 3; c++) expect(adapted[c]).toBeGreaterThanOrEqual(254)
    for (let c = 0; c < 3; c++) expect(paper[c]).toBeLessThan(240)
    // Ink black is not screen black.
    expect(adapted[4]).toBeGreaterThan(15)
  })

  it('handles grey pictures and screens', () => {
    const grey = cms.readProfile(readFileSync('/usr/share/color/icc/ghostscript/default_gray.icc'))
    const ramp = new Uint8ClampedArray(3000).map((_, i) => i % 256)
    const { deltaE, outOfGamut } = gamutMask(cms, ramp, { image: grey, printer: cmyk }) // looked up: more pixels than grid points
    expect(deltaE).toHaveLength(3000)
    expect(outOfGamut).toBeLessThan(0.02)
    const { data } = toLut3d(cms.transform({ from: srgb, to: grey }), { size: 3 })
    expect([data[0], data[1], data[2]]).toEqual([data[1], data[2], data[0]])
    expect(data[data.length - 4]).toBeCloseTo(1, 3)
  })

  it('makes a 3D table that agrees with the transform', () => {
    const proof = softProof(cms, { image: srgb, printer: cmyk, display: srgb })
    const { data, size } = toLut3d(proof, { size: 17, bits: 8 })
    expect(data).toHaveLength(17 ** 3 * 4)
    // Entry (r, g, b) = (16, 8, 0): red changes fastest.
    const at = (16 + 8 * size) * 4
    const direct = proof.apply(new Float32Array([1, 0.5, 0]))
    for (let c = 0; c < 3; c++) expect(data[at + c]).toBe(Math.round(Math.min(1, Math.max(0, direct[c])) * 255))
    expect(data[at + 3]).toBe(255)
    proof.close()
  })
})

describe('toLut3d', () => {
  it('samples the identity', () => {
    const { data, size, bits } = toLut3d(cms.transform({ from: srgb, to: srgb }))
    expect([size, bits, data.length]).toEqual([33, 32, 33 ** 3 * 4])
    for (const [r, g, b] of [[0, 0, 0], [32, 0, 0], [3, 17, 29], [32, 32, 32]]) {
      const at = (r + size * (g + size * b)) * 4
      ;[r / 32, g / 32, b / 32, 1].forEach((v, c) => expect(data[at + c]).toBeCloseTo(v, 3))
    }
  })

  it('refuses sizes that make no table', () => {
    const transform = cms.transform({ from: srgb, to: srgb })
    for (const size of [0, 1, 2.5, -3, NaN]) expect(() => toLut3d(transform, { size })).toThrow('at least 2')
  })

  it('needs RGB in', () => {
    expect(() => toLut3d(cms.transform({ from: cms.lab, to: srgb }))).toThrow('RGB input')
  })
})
