import { describe, expect, it } from 'vitest'
import { sampleBlackAndWhite, sampleNegative } from '@bromsilber/engine/testing/sample-films'
import { coveringDiameter, crystalsPerUm2, dyeName, formatCount, imageSwatch, sensitivitySwatch, isSilver, layerKey, medianDiameter, toggleLane, type Lanes } from './crystals.ts'

describe('crystals in view', () => {
  it('counts the coverage of the chosen layers', () => {
    const all = crystalsPerUm2(sampleNegative)
    const red = crystalsPerUm2(sampleNegative, [true, false, false, false])
    expect(red).toBeCloseTo(all / 3)
  })

  it('finds the median of a mixture of sizes', () => {
    const film = structuredClone(sampleBlackAndWhite)
    film.emulsions[0].crystals = [{ ...film.emulsions[0].crystals[0], diameterUm: 0.8, sizeSpread: 0.3, coveragePerUm2: 2 }]
    expect(medianDiameter(film)).toBeCloseTo(0.8, 4)
    film.emulsions[0].crystals.push({ ...film.emulsions[0].crystals[0], diameterUm: 0.2, coveragePerUm2: 2 })
    // Two equally frequent sizes with the same spread: the median lies at their geometric mean.
    expect(medianDiameter(film)).toBeCloseTo(0.4, 3)
    expect(medianDiameter(film, [false, true, true, true])).toBeUndefined()
  })

  it('never switches off the last layer', () => {
    const only: Lanes = [true, false, false, false]
    expect(toggleLane(only, 0, [0, 1, 2])).toBe(only)
    expect(toggleLane(only, 1, [0, 1, 2])).toEqual([true, true, false, false])
  })

  it('writes large numbers in words', () => {
    expect(formatCount(1234, 'en')).toBe('1,230')
    expect(formatCount(7, 'en')).toBe('7')
    expect(formatCount(2_400_000, 'en')).toBe('2.4 million')
    expect(formatCount(2_400_000, 'de')).toBe('2,4 Millionen')
  })

  it('knows the colours and names of the layers', () => {
    const [yellow] = sampleNegative.emulsions
    const [r, g, b] = imageSwatch(yellow.image.density).match(/\d+/g)!.map(Number)
    expect(Math.min(r, g)).toBeGreaterThan(b + 40)
    expect(layerKey({ ...yellow, label: 'Blue-sensitive' })).toBe('blue')
    expect(layerKey({ ...yellow, label: 'My layer' })).toBeUndefined()
    expect(isSilver(sampleBlackAndWhite)).toBe(true)
    expect(isSilver(sampleNegative)).toBe(false)
  })

  it('shows each layer the colour it sees and names the dye it forms', () => {
    const rgb = (css: string) => css.match(/\d+/g)!.map(Number)
    const [blue, green, red] = sampleNegative.emulsions.map(e => rgb(sensitivitySwatch(e.sensitivity)))
    expect(blue[2]).toBe(255)
    expect(blue[0]).toBeLessThan(140)
    expect(green[1]).toBe(255)
    expect(green[2]).toBeLessThan(180)
    expect(red[0]).toBe(255)
    expect(red[1]).toBeLessThan(100)
    expect(sampleNegative.emulsions.map(e => dyeName(e.image.density))).toEqual(['yellow', 'magenta', 'cyan'])
    // A black image substance has no dye name.
    expect(dyeName([[380, 1], [730, 1]])).toBeUndefined()
  })
})

describe('the grain the eye sees', () => {
  it('is larger than the median by count, which many small crystals decide', () => {
    const film = structuredClone(sampleBlackAndWhite)
    const one = { ...film.emulsions[0].crystals[0], sizeSpread: 0.001 }
    // Ten small ones cover 10 × 0.2² = 0.4, one large one covers 1.
    film.emulsions[0].crystals = [{ ...one, diameterUm: 0.2, coveragePerUm2: 10 }, { ...one, diameterUm: 1, coveragePerUm2: 1 }]
    film.emulsions.length = 1
    expect(medianDiameter(film)).toBeCloseTo(0.2, 2)
    expect(coveringDiameter(film)).toBeCloseTo(1, 2)
  })

  it('weights a single population by area as a log-normal does', () => {
    const film = structuredClone(sampleBlackAndWhite)
    film.emulsions = [{ ...film.emulsions[0], crystals: [{ ...film.emulsions[0].crystals[0], diameterUm: 0.5, sizeSpread: 0.4 }] }]
    expect(coveringDiameter(film)).toBeCloseTo(0.5 * Math.exp(2 * 0.4 ** 2), 4)
  })
})
