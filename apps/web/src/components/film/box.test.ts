import { describe, expect, it } from 'vitest'
import { sampleBlackAndWhite, sampleNegative, sampleReversal } from '@bromsilber/engine/testing/sample-films'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { baseColour, boxColours, boxDesign, colourOfDensity, contrast, densityAtStops, imageColour, luminance, maxDensity, readableInk, WEDGE_STOPS } from './box.ts'
import { boxText, shortName, wrap } from './boxText.ts'

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const flat = (d: number) => new Float64Array(71).fill(d)
const bell = (centre: number, width: number): [number, number][] => Array.from({ length: 36 }, (_, i) => [380 + i * 10, Math.exp(-0.5 * ((380 + i * 10 - centre) / width) ** 2)])

describe('colour of a spectral density in D50 light', () => {
  it('is white without density and neutral grey for a flat density', () => {
    expect(rgb(colourOfDensity(flat(0))).every(v => v >= 254)).toBe(true)
    const grey = rgb(colourOfDensity(flat(1)))
    expect(Math.max(...grey) - Math.min(...grey)).toBeLessThanOrEqual(2)
    // 10 % transmittance is 89 in sRGB.
    expect(grey[0]).toBeGreaterThan(84)
    expect(grey[0]).toBeLessThan(94)
  })

  it('shows yellow, magenta and cyan dyes as such', () => {
    const [yr, yg, yb] = rgb(imageColour(bell(440, 40), 1.5))
    expect(Math.min(yr, yg)).toBeGreaterThan(yb + 45)
    const [mr, mg, mb] = rgb(imageColour(bell(545, 40), 1.5))
    expect(Math.min(mr, mb)).toBeGreaterThan(mg + 60)
    const [cr, cg, cb] = rgb(imageColour(bell(660, 50), 1.5))
    expect(Math.min(cg, cb)).toBeGreaterThan(cr + 60)
  })

  it('gives a masked negative an orange base', () => {
    const [r, g, b] = rgb(baseColour(sampleNegative))
    expect(r).toBeGreaterThan(g)
    expect(g).toBeGreaterThan(b)
    expect(r - b).toBeGreaterThan(60)
  })
})

describe('density of a film', () => {
  it('sums the crystals of a layer, as far as their coupler reaches', () => {
    const layer = sampleNegative.emulsions[0]!
    const potential = layer.crystals.reduce((s, c) => s + c.coveragePerUm2 * c.densityPerCrystal * Math.exp(2 * c.sizeSpread ** 2), 0)
    expect(maxDensity({ ...layer, image: { ...layer.image, couplerRatio: 0 } })).toBeCloseTo(potential, 8)
    // Every population has its own coupler, filled to 1 − e^−r of what it holds.
    const r = layer.image.couplerRatio!
    expect(maxDensity(layer)).toBeCloseTo((potential * (1 - Math.exp(-r))) / r, 8)
  })

  it('rises with exposure on negative film and falls on reversal film', () => {
    const negative = WEDGE_STOPS.map(s => densityAtStops(sampleBlackAndWhite, s))
    expect([...negative].sort((a, b) => a - b)).toEqual(negative)
    const reversal = WEDGE_STOPS.map(s => densityAtStops(sampleReversal, s))
    expect([...reversal].sort((a, b) => b - a)).toEqual(reversal)
  })
})

describe('box design', () => {
  it('stacks one band per layer of a colour film, shares by maximum density', () => {
    const design = boxDesign(sampleNegative)
    expect(design.arrangement).toBe('layers')
    expect(design.bands).toHaveLength(3)
    expect(design.bands.reduce((s, b) => s + b.share, 0)).toBeCloseTo(1, 8)
  })

  it('draws black and white as a step wedge from clear to dense', () => {
    const design = boxDesign(sampleBlackAndWhite)
    expect(design.arrangement).toBe('wedge')
    const reds = design.bands.map(b => rgb(b.color)[0]!)
    expect([...reds].sort((a, b) => b - a)).toEqual(reds)
  })

  it('keeps the bands below the text', () => {
    for (const film of [sampleNegative, sampleBlackAndWhite, sampleReversal]) expect(boxDesign(film).bandHeight).toBeLessThanOrEqual(46)
  })
})

describe('every film that ships', () => {
  const films = Object.values(import.meta.glob<FilmStock>('../../../../../data/films/*.json', { eager: true, import: 'default' }))

  it('has its name above the bands', () => {
    expect(films.length).toBeGreaterThan(40)
    const tooLow = films.filter(film => {
      const text = boxText(film)
      // Baseline of the last line of the name plus its descenders, in box units.
      const bottom = text.isoBaseline + 14 + (text.lines.length - 1) * text.nameSize * 1.08 + text.nameSize * 0.22
      return bottom > 140 - boxDesign(film).bandHeight
    })
    expect(tooLow.map(f => f.id)).toEqual([])
  })

  it('has a readable label in at most two lines', () => {
    const bad = films.filter(film => {
      const { lines, nameSize } = boxText(film)
      // Below 7.5 units a name is unreadable on a 100 px box.
      return lines.length > 2 || nameSize < 7.5 || contrast(boxColours(film).main, boxColours(film).ink) < 4.5
    })
    expect(bad.map(f => f.id)).toEqual([])
  })
})

describe('text on the box', () => {
  it('uses the second packaging colour only when it can be read', () => {
    expect(readableInk('#f5b800', '#1a1a1a')).toBe('#1a1a1a')
    expect(readableInk('#f5b800', '#ffffff')).toBe('#000000')
    expect(readableInk('#1d4f2f')).toBe('#ffffff')
    expect(luminance('tomato')).toBeUndefined()
  })

  it('is readable on every main colour', () => {
    for (let v = 0; v < 256; v += 5) {
      const main = `#${v.toString(16).padStart(2, '0').repeat(3)}`
      expect(contrast(main, readableInk(main))).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('takes the packaging colour, or the colour of the clear film', () => {
    const packaged: FilmStock = { ...sampleNegative, packaging: { colors: ['#f2b705', '#c8102e'] } }
    expect(boxColours(packaged).main).toBe('#f2b705')
    expect(boxColours(sampleNegative).main).toBe(baseColour(sampleNegative))
  })

  it('drops the maker from the name and wraps long names', () => {
    expect(shortName('Kodak Portra 400', 'Kodak')).toBe('Portra 400')
    expect(shortName('Fujifilm Pro 400H', 'Fuji')).toBe('Pro 400H')
    expect(shortName('Cinestill 800T', 'CineStill')).toBe('800T')
    expect(shortName('Velvia 50', undefined)).toBe('Velvia 50')
    expect(shortName('Fujichrome Astia 100F (RAP100F)', 'Fujifilm')).toBe('Fujichrome Astia 100F')
    expect(wrap('Vision3 500T 5219', 12)).toEqual(['Vision3', '500T 5219'])
    expect(wrap('Portra 400', 12)).toEqual(['Portra 400'])
  })

  it('names the size as real boxes do', () => {
    const at = (format?: string) => boxText({ ...sampleNegative, packaging: { colors: [], format: format as never } }).size
    expect([undefined, '6x6', '6x9', '4x5', 'super-35', 'super-8', 'pack-film', 'nonsense'].map(at)).toEqual(['135', '120', '120', '4×5', '35 mm', 'Super 8', '3¼×4¼', '135'])
  })

  it('shrinks the speed as it gets longer', () => {
    const at = (iso: number) => boxText({ ...sampleNegative, iso }).isoSize
    expect(at(50)).toBeGreaterThan(at(400) - 0.001)
    expect(at(400)).toBeGreaterThan(at(3200))
  })
})
