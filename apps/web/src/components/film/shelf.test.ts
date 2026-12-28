import { describe, expect, it } from 'vitest'
import { compileFilm } from '@bromsilber/engine/film/compile'
import { crystalsPerFrame } from '@bromsilber/engine/film/curves'
import { SAMPLE_FILMS, sampleBlackAndWhite, sampleNegative, sampleReversal, sampleTungstenNoRemjet } from '@bromsilber/engine/testing/sample-films'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { bigCount, fitLevel, layerColour, relativeSensitivity, replacementFor, variationOf } from './facts.ts'
import { arrange, emptyFilter, firstBoxes, matches, move, speedRange, tryOns } from './shelf.ts'
import { builtInFilms } from '../../stores/data.ts'
import { CLASSICS, crystalsOnFrame, familyOf, grainGain, grainLimits, grainOf, kindOf, SHELVES, shelfOf, traitsOf } from './traits.ts'

const never = () => false
const film = (patch: Partial<FilmStock>): FilmStock => ({ ...sampleNegative, ...patch })

describe('search', () => {
  it('ignores hyphens, spaces and accents', () => {
    const trix = film({ name: 'Kodak Tri-X 400', maker: 'Kodak' })
    expect(matches(trix, 'trix')).toBe(true)
    expect(matches(trix, 'kodak  400')).toBe(true)
    expect(matches(trix, 'portra')).toBe(false)
    expect(matches(trix, '')).toBe(true)
  })
})

describe('shelves', () => {
  it('sorts by kind, cinema process, invention and ownership', () => {
    expect(shelfOf(sampleNegative, false)).toBe('negative')
    expect(shelfOf(sampleReversal, false)).toBe('slide')
    expect(shelfOf(sampleBlackAndWhite, false)).toBe('bw')
    expect(shelfOf(film({ process: { ...sampleNegative.process, id: 'ECN-2' } }), false)).toBe('cinema')
    expect(shelfOf(film({ provenance: { origin: 'designed' } }), false)).toBe('special')
    expect(shelfOf(film({ provenance: { origin: 'derived' }, maker: 'CineStill' }), false)).toBe('negative')
    expect(shelfOf(film({ process: { ...sampleNegative.process, id: 'instant' } }), false)).toBe('instant')
    expect(shelfOf(sampleNegative, true)).toBe('own')
  })

  it('calls an instant print instant film, not a slide', () => {
    const instant = { process: { ...sampleNegative.process, id: 'instant' } }
    expect(kindOf({ ...sampleReversal, ...instant })).toBe('instant')
    expect(kindOf({ ...sampleBlackAndWhite, ...instant })).toBe(sampleBlackAndWhite.kind)
    expect(kindOf(sampleReversal)).toBe('color-reversal')
  })

  it('shows the classics first, in their order, and each film once', () => {
    const ids = new Set(builtInFilms.map(f => f.id))
    expect(CLASSICS.filter(id => !ids.has(id))).toEqual([])
    const shelf = arrange(builtInFilms, emptyFilter(), never, [])
    expect(shelf[0]).toMatchObject({ id: 'classic' })
    expect(shelf[0]!.films.map(f => f.id)).toEqual(CLASSICS)
    expect(shelf.flatMap(g => g.films)).toHaveLength(builtInFilms.length)
    // Only films that existed: nothing of ours stands among them.
    for (const f of shelf[0]!.films) expect(familyOf(f, false), f.id).not.toBe('special')
    expect(SHELVES.indexOf('special')).toBeGreaterThan(SHELVES.indexOf('instant'))
  })

  it('leaves out empty shelves and applies speed, favourites and character', () => {
    const all = arrange(SAMPLE_FILMS, emptyFilter(), never, [])
    expect(all.map(g => g.id)).toEqual(['negative', 'slide', 'bw'])
    const fast = arrange(SAMPLE_FILMS, { ...emptyFilter(), speed: 'fast' }, never, [])
    expect(fast.flatMap(g => g.films.map(f => f.id))).toEqual(['sample-tungsten'])
    const tungsten = arrange(SAMPLE_FILMS, { ...emptyFilter(), traits: ['tungsten', 'glow'] }, never, [])
    expect(tungsten.flatMap(g => g.films)).toEqual([sampleTungstenNoRemjet])
    expect(arrange(SAMPLE_FILMS, { ...emptyFilter(), favouritesOnly: true }, never, [])).toEqual([])
  })

  it('knows its speed ranges', () => {
    expect([50, 100, 125, 400, 500].map(speedRange)).toEqual(['slow', 'slow', 'medium', 'medium', 'fast'])
  })
})

describe('drawing in steps', () => {
  it('takes boxes from the top shelf down and keeps the order', () => {
    const all = arrange(SAMPLE_FILMS, emptyFilter(), never, [])
    const total = all.reduce((n, g) => n + g.films.length, 0)
    const ids = (groups: typeof all) => groups.flatMap(g => g.films.map(f => f.id))
    expect(ids(firstBoxes(all, 2))).toEqual(ids(all).slice(0, 2))
    expect(ids(firstBoxes(all, total + 5))).toEqual(ids(all))
    expect(firstBoxes(all, 0)).toEqual([])
    expect(firstBoxes(all, 1).map(g => g.id)).toEqual([all[0]!.id])
  })
})

describe('films to try', () => {
  const films = Array.from({ length: 12 }, (_, i) => film({ id: `n${i}`, name: `N ${i}`, iso: 100 * 2 ** (i % 5) }))
    .concat(sampleReversal, sampleBlackAndWhite)

  it('never repeats and never offers the loaded one', () => {
    const picked = tryOns(films, 'n2', ['n5', 'n2'], ['n5', 'n7'], never)
    expect(picked).toHaveLength(6)
    expect(new Set(picked.map(f => f.id)).size).toBe(6)
    expect(picked.map(f => f.id)).not.toContain('n2')
    expect(picked[0]!.id).toBe('n5')
  })

  it('includes films of other kinds', () => {
    const ids = tryOns(films, 'n2', [], [], never).map(f => f.id)
    expect(ids).toContain('sample-reversal')
    expect(ids).toContain('sample-bw')
  })

  it('works with a tiny library', () => {
    expect(tryOns([sampleNegative], 'sample-negative', [], [], never)).toEqual([])
  })
})

describe('moving on the shelf', () => {
  // Two shelves of 5 and 2 boxes, 3 per row: rows are 0 1 2 / 3 4 / 5 6.
  const go = (key: string, from: number, ctrl = false) => move(key, from, [5, 2], 3, ctrl)
  it('walks left and right across shelves', () => {
    expect(go('ArrowRight', 4)).toBe(5)
    expect(go('ArrowLeft', 0)).toBe(0)
  })
  it('keeps the column going up and down', () => {
    expect(go('ArrowDown', 1)).toBe(4)
    expect(go('ArrowDown', 2)).toBe(4)
    expect(go('ArrowDown', 3)).toBe(5)
    expect(go('ArrowUp', 6)).toBe(4)
    expect(go('ArrowUp', 1)).toBe(1)
  })
  it('jumps to row, shelf and library ends', () => {
    expect(go('Home', 4)).toBe(3)
    expect(go('End', 0)).toBe(2)
    expect(go('End', 0, true)).toBe(6)
    expect(go('PageDown', 1)).toBe(5)
    expect(go('PageUp', 6)).toBe(5)
  })
})

describe('film traits', () => {
  it('splits the library into fine, average and coarse grain by its own numbers', () => {
    expect(grainLimits([12, 2, 4, 6, 8, 10, 14])).toEqual({ fine: 6, coarse: 12 })
    const words = builtInFilms.map(f => traitsOf(f).filter(t => t === 'fine' || t === 'coarse'))
    for (const trait of ['fine', 'coarse'] as const) {
      const share = words.filter(w => w.includes(trait)).length / builtInFilms.length
      expect(share).toBeGreaterThan(0.15)
      expect(share).toBeLessThan(0.45)
    }
    // Never both.
    expect(words.filter(w => w.length > 1)).toEqual([])
  }, 30_000)
  it('counts the crystals on a frame as the engine does', () => {
    const film = builtInFilms[0]!
    for (const format of ['35mm', '6x7'] as const) {
      expect(crystalsOnFrame(film, format)).toBeCloseTo(crystalsPerFrame(compileFilm(film, { development: { pushStops: 0, celsiusOffset: 0, agitation: 'normal' }, shutterS: 0 }), format), -3)
    }
  })
  it('estimates coarser grain for the bigger silver crystals', () => {
    expect(grainOf(sampleBlackAndWhite)).toBeGreaterThan(grainOf(sampleNegative))
    expect(grainOf(sampleNegative)).toBeGreaterThan(2)
    expect(grainOf(sampleNegative)).toBeLessThan(30)
  })
  it('marks tungsten film without remjet as glowing', () => {
    expect(traitsOf(sampleTungstenNoRemjet)).toEqual(expect.arrayContaining(['tungsten', 'glow']))
  })
  it('counts crystals by area and says how much finer large film is', () => {
    expect(crystalsOnFrame(sampleNegative, '6x6') / crystalsOnFrame(sampleNegative, '35mm')).toBeCloseTo((56 * 56) / (36 * 24), 8)
    expect(grainGain('35mm')).toBe(1)
    expect(grainGain('4x5')).toBeGreaterThan(3.5)
  })
})

describe('data sheet', () => {
  it('turns the fit error into words', () => {
    expect([0.01, 0.05, 0.1, 0.4].map(fitLevel)).toEqual(['veryClose', 'close', 'rough', 'loose'])
  })
  it('replaces a deleted film with the usual one, never with itself', () => {
    const films = ['a', 'b', 'kodak-portra-400', 'mine'].map(id => film({ id }))
    expect(replacementFor('mine', films, 'b')).toBe('b')
    expect(replacementFor('mine', films, 'mine')).toBe('kodak-portra-400')
    expect(replacementFor('mine', films.slice(0, 2), 'gone')).toBe('a')
    expect(replacementFor('mine', [film({ id: 'mine' })], 'mine')).toBeUndefined()
  })
  it('copies a film without sharing its parts', () => {
    const copy = variationOf(sampleNegative, 'Mine')
    copy.emulsions[0]!.thicknessUm = 99
    expect(sampleNegative.emulsions[0]!.thicknessUm).toBe(5)
    expect(copy.id).not.toBe(sampleNegative.id)
    expect(copy.provenance?.origin).toBe('derived')
    expect(variationOf({ ...sampleNegative, maker: 'Kodak' }, 'Mine').maker).toBeUndefined()
  })
})

describe('layers', () => {
  it('names a layer by the light it sees', () => {
    expect(sampleNegative.emulsions.map(e => layerColour(e.sensitivity, sampleNegative.kind))).toEqual(['blue', 'green', 'red'])
    expect(layerColour(sampleBlackAndWhite.emulsions[0]!.sensitivity, 'bw-negative')).toBe('pan')
  })
  it('puts the sensitivity peak at zero', () => {
    expect(relativeSensitivity([[400, 1], [500, 2], [700, -9]])).toEqual([[400, -1], [500, 0], [700, -4]])
  })
  it('says billions or millions', () => {
    expect(bigCount(2.34e9)).toMatchObject({ unit: 'billion', digits: 1 })
    expect(bigCount(6e7)).toMatchObject({ unit: 'million', value: 60, digits: 0 })
  })
})
