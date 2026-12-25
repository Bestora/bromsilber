import { describe, expect, it } from 'vitest'
import { TEMPLATES } from './templates.ts'
import { exposedShare, hasLatentImage, layout, normalQuantile, sampleGrains, samplePhotons, sensitivityOf, sliceDepthUm } from './section.ts'

describe('cross-section', () => {
  const film = TEMPLATES['colour-negative']()

  it('draws as many crystals as the coverage says, with the described median and spread', () => {
    const grains = sampleGrains(film, 200, 4)
    film.emulsions.forEach((e, layer) => e.crystals.forEach((c, population) => {
      const mine = grains.filter(g => g.layer === layer && g.population === population)
      expect(Math.abs(mine.length - c.coveragePerUm2 * 800)).toBeLessThan(1)
      const logs = mine.map(g => Math.log(g.diameterUm))
      const mean = logs.reduce((a, b) => a + b, 0) / logs.length
      const sd = Math.sqrt(logs.reduce((a, b) => a + (b - mean) ** 2, 0) / logs.length)
      expect(Math.exp(mean)).toBeCloseTo(c.diameterUm, 1)
      expect(sd).toBeCloseTo(c.sizeSpread, 1)
    }))
  })

  it('keeps a crystal where it is when nothing about it changes', () => {
    expect(sampleGrains(film, 30, 1)).toEqual(sampleGrains(film, 30, 1))
  })

  it('makes the slice thinner instead of drawing more crystals than allowed', () => {
    const depth = sliceDepthUm(film, 30, 800)
    expect(sampleGrains(film, 30, depth).length).toBeLessThan(840)
    expect(sliceDepthUm(film, 0.01, 800)).toBe(2)
  })

  it('exposes more crystals with more light, big ones first', () => {
    const grains = sampleGrains(film, 100, 1)
    const s = sensitivityOf(film)
    const share = [-6, -2, 0, 3, 8].map(stops => exposedShare(film, grains, s, stops)[0])
    expect(share[0]).toBeLessThan(0.05)
    expect(share[4]).toBeGreaterThan(0.95)
    expect([...share].sort((a, b) => a - b)).toEqual(share)
    const big = grains.filter(g => g.population === 0 && hasLatentImage(g, s, -2)).length / grains.filter(g => g.population === 0).length
    const small = grains.filter(g => g.population === 2 && hasLatentImage(g, s, -2)).length / grains.filter(g => g.population === 2).length
    expect(big).toBeGreaterThan(small)
  })

  it('stacks the layers without gaps and adds remjet behind the base', () => {
    const { bands } = layout(TEMPLATES['colour-negative'](), 20)
    bands.slice(1).forEach((b, i) => expect(b.y).toBeCloseTo(bands[i].y + bands[i].h, 6))
    expect(bands.map(b => b.kind)).toContain('undercoat')
    const remjet = layout({ ...film, halation: { ...film.halation, layer: 'remjet' } }, 20).bands
    expect(remjet.at(-1)!.kind).toBe('remjet')
    expect(remjet.at(-2)!.kind).toBe('base')
  })

  it('sends light back only when nothing stops it', () => {
    const night = TEMPLATES.night()
    const returned = (T: number) => samplePhotons({ ...night, halation: { ...night.halation, transmittance: T } }, 600, 30).filter(p => p.returned).length
    expect(returned(0.02)).toBe(0)
    expect(returned(1)).toBeGreaterThan(5)
  })

  it('knows the normal distribution', () => {
    expect(normalQuantile(0.5)).toBeCloseTo(0, 6)
    expect(normalQuantile(0.8413447)).toBeCloseTo(1, 4)
    expect(normalQuantile(0.001)).toBeCloseTo(-3.0902, 3)
  })
})
