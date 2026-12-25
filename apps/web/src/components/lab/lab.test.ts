import { describe, expect, it } from 'vitest'
import { compileFilm } from '@bromsilber/engine/film/compile'
import { filmCurves } from '@bromsilber/engine/film/curves'
import { validateFilm } from '@bromsilber/engine/film/validate'
import { defaultHalation } from '@bromsilber/engine/optics/halation'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { addLayer, keepHalation, MAX_LAYERS, moveLayer, removeLayer, setThickness, starveCoupler, withAntihalation, withProcess } from './film.ts'
import { createHistory } from './history.ts'
import { groupIssues, layerOf, WHOLE_FILM } from './issues.ts'
import { isSlow, isStarved, MOVES, scaleCrystals, seesInfrared } from './moves.ts'
import { pushReach } from './push.ts'
import { boxSpeed, haloRadiusUm } from './numbers.ts'
import { fileName } from './share.ts'
import { matchDye, DYES, SENSITISATIONS, sensitivityWord } from './spectra.ts'
import { TEMPLATE_IDS, TEMPLATES } from './templates.ts'

const move = (id: string) => MOVES.find(m => m.id === id)!

describe('templates', () => {
  it.each(TEMPLATE_IDS)('%s is a possible film', id => {
    expect(validateFilm(TEMPLATES[id]())).toEqual([])
  })

  it('stay possible after any single big move', () => {
    for (const id of TEMPLATE_IDS) {
      for (const m of MOVES) {
        const film = TEMPLATES[id]()
        if (m.possible(film)) expect(validateFilm(m.apply(film)).filter(i => i.severity === 'error'), `${id} ${m.id}`).toEqual([])
      }
    }
  })
})

describe('layers', () => {
  const film = TEMPLATES['colour-negative']()

  it('adds up to four layers with their own lane and removes down to one', () => {
    let next = addLayer(film, 3, 'New layer')
    expect(next.emulsions).toHaveLength(MAX_LAYERS)
    expect(new Set(next.emulsions.map(e => e.lane)).size).toBe(MAX_LAYERS)
    expect(addLayer(next, 0, 'New layer')).toBe(next)
    for (let i = 0; i < 6; i++) next = removeLayer(next, 0)
    expect(next.emulsions).toHaveLength(1)
  })

  it('keeps the halation with the depth of a layer when it moves', () => {
    const moved = moveLayer(film, 0, 2)
    expect(moved.emulsions.map(e => e.id)).toEqual(['green', 'red', 'blue'])
    // The layer next to the base catches the most returned light.
    expect(moved.halation.gain[2]).toBeGreaterThan(moved.halation.gain[0])
  })

  it('holds more crystals when it is thicker, unless told to spread them', () => {
    const packed = setThickness(film, 0, film.emulsions[0].thicknessUm * 2)
    expect(packed.emulsions[0].crystals[0].coveragePerUm2).toBeCloseTo(film.emulsions[0].crystals[0].coveragePerUm2 * 2, 3)
    const spread = setThickness(film, 0, 8, false)
    expect(spread.emulsions[0].crystals).toEqual(film.emulsions[0].crystals)
    expect(setThickness(film, 0, 999).emulsions[0].thicknessUm).toBe(16)
    expect(film.emulsions[0].thicknessUm).toBe(4)
  })

  it('returns no light through remjet and much without protection', () => {
    expect(withAntihalation(film, 'remjet').halation.gain[0]).toBeLessThan(0.001)
    expect(withAntihalation(film, 'none').halation.gain[0]).toBeGreaterThan(0.3)
    // 127 µm acetate: the ring of reflected light lies about a quarter millimetre out.
    expect(haloRadiusUm(film)).toBeCloseTo(233, 0)
  })

  it('computes halos the way the film library does', () => {
    for (const id of TEMPLATE_IDS) {
      const made = TEMPLATES[id]()
      expect(made.halation).toEqual(defaultHalation(made, made.halation.layer))
    }
  })

  it('lets the halo follow the colours a layer sees, unless the gains were set by hand', () => {
    const bare = withAntihalation(film, 'none')
    const blueRed: FilmStock = { ...bare, emulsions: bare.emulsions.map((e, i) => (i === 2 ? { ...e, sensitivity: bare.emulsions[0].sensitivity } : e)) }
    expect(keepHalation(bare, blueRed).halation.gain[0]).toBeLessThan(bare.halation.gain[0] * 0.7)
    const hand = { ...bare, halation: { ...bare.halation, gain: [0.5, 0, 0, 0] as FilmStock['halation']['gain'] } }
    expect(keepHalation(hand, { ...hand, emulsions: blueRed.emulsions }).halation.gain).toEqual([0.5, 0, 0, 0])
  })

  it('turns dye film into silver film and back', () => {
    const silver = withProcess(film, 'BW')
    expect(silver.kind).toBe('bw-negative')
    expect(silver.emulsions.every(e => e.image.type === 'silver')).toBe(true)
    expect(withProcess(silver, 'E-6').emulsions.every(e => e.image.type === 'dye')).toBe(true)
  })
})

describe('big moves', () => {
  it('make the film faster with bigger crystals and keep its densest black', () => {
    const film = TEMPLATES.bw()
    const big = scaleCrystals(film, Math.SQRT2)
    expect(big.iso).toBe(400)
    expect(big.name).toBe('Silver 400')
    const dmax = (f: typeof film) => f.emulsions[0].crystals.reduce((d, c) => d + c.coveragePerUm2 * c.densityPerCrystal, 0)
    expect(dmax(big)).toBeCloseTo(dmax(film), 2)
  })

  it('swap the dyes of red and blue and swap them back', () => {
    const film = TEMPLATES['colour-negative']()
    const swapped = move('swap').apply(film)
    expect(swapped.emulsions[0].image.name).toBe(film.emulsions[2].image.name)
    expect(move('swap').apply(swapped)).toEqual(film)
    expect(move('swap').possible(TEMPLATES.bw())).toBe(false)
  })

  it('switch infrared on and off', () => {
    const film = TEMPLATES['colour-negative']()
    const infrared = move('infrared').apply(film)
    expect(seesInfrared(infrared)).toBe(true)
    expect(move('infrared').label(infrared)).toBe('infrared.off')
    expect(seesInfrared(move('infrared').apply(infrared))).toBe(false)
  })
})

const measure = (film: FilmStock) =>
  filmCurves(compileFilm(film, { development: { pushStops: 0, celsiusOffset: 0, agitation: 'normal' }, shutterS: 1 / 125 }), '35mm')

describe('the new chemistry', () => {
  const film = TEMPLATES['colour-negative']()
  const before = measure(film)

  it('starving the coupler gives much finer grain at about the same speed, contrast and densest black', () => {
    const starved = move('starve').apply(film)
    expect(isStarved(starved)).toBe(true)
    expect(validateFilm(starved)).toEqual([])
    const after = measure(starved)
    expect(after.rmsGranularity).toBeLessThan(before.rmsGranularity / 2)
    expect(Math.abs(Math.log2(after.speedIso / before.speedIso))).toBeLessThan(1 / 3)
    after.gamma.forEach((g, i) => expect(g).toBeCloseTo(before.gamma[i], 1))
    after.density.forEach((channel, i) => expect(Math.max(...channel)).toBeCloseTo(Math.max(...before.density[i]), 0))
    const fed = move('starve').apply(starved)
    fed.emulsions.forEach((e, i) => {
      expect(e.image.couplerRatio).toBeUndefined()
      expect(e.crystals[0].coveragePerUm2).toBeCloseTo(film.emulsions[i].crystals[0].coveragePerUm2, 2)
      expect(e.crystals[0].quantumEfficiency).toBeCloseTo(film.emulsions[i].crystals[0].quantumEfficiency, 3)
    })
  })

  it('is offered for colour negatives only', () => {
    expect(move('starve').possible(TEMPLATES.bw())).toBe(false)
    expect(move('starve').possible(TEMPLATES.swapped())).toBe(false)
  })

  it('gives the silver halide back when a starved film becomes a slide or silver film', () => {
    const starved = starveCoupler(film, 3)
    for (const id of ['E-6', 'BW']) {
      const other = withProcess(starved, id)
      expect(other.emulsions.every(e => e.image.couplerRatio === undefined), id).toBe(true)
      expect(other.emulsions[0].crystals[0].coveragePerUm2).toBeCloseTo(film.emulsions[0].crystals[0].coveragePerUm2, 2)
    }
  })

  it('slow development is softer, and the same tap takes it back', () => {
    const slow = move('slow').apply(film)
    expect(isSlow(slow)).toBe(true)
    expect(validateFilm(slow)).toEqual([])
    expect(measure(slow).gamma[1]).toBeLessThan(before.gamma[1] - 0.05)
    const back = move('slow').apply(slow)
    expect(isSlow(back)).toBe(false)
    expect(back.process.exposureGain).toBeUndefined()
    expect(back.process.minutes).toBeCloseTo(film.process.minutes, 3)
    expect(back.process.completion[0]).toBeCloseTo(film.process.completion[0], 3)
    expect(back.interimage.diffusionUm).toBeCloseTo(film.interimage.diffusionUm, 3)
  })

  it('lets a push count for more after a wait', () => {
    const usual = pushReach(film)
    expect(usual).toBeGreaterThan(1.1)
    expect(pushReach(move('slow').apply(film))).toBeGreaterThan(usual + 0.03)
  })

  it('keeps the wait in proportion when the process changes', () => {
    const slow = move('slow').apply(TEMPLATES.bw())
    const colour = withProcess(slow, 'C-41')
    expect(validateFilm(colour).filter(i => i.severity === 'error')).toEqual([])
  })

  it('leaves the coupler with its crystals when the dyes are swapped', () => {
    const uneven = { ...film, emulsions: film.emulsions.map((e, i) => (i === 0 ? { ...e, image: { ...e.image, couplerRatio: 2 } } : e)) }
    const swapped = move('swap').apply(uneven)
    expect(swapped.emulsions.map(e => e.image.couplerRatio)).toEqual([2, undefined, undefined])
  })
})

describe('words for spectra', () => {
  it('names every sensitisation as a photographer would', () => {
    const words = Object.fromEntries(SENSITISATIONS.map(s => [s.id, sensitivityWord(s.log)]))
    expect(words).toEqual({
      blue: 'blue', green: 'green', red: 'red', panchromatic: 'panchromatic', orthochromatic: 'orthochromatic',
      'deep-red': 'deepRed', ultraviolet: 'ultraviolet', cyan: 'cyan',
    })
  })

  it('recognises a dye it knows and not one that was drawn', () => {
    for (const dye of DYES) expect(matchDye(dye.density), dye.id).toBeDefined()
    expect(matchDye([[380, 0], [500, 1], [501, 0], [730, 1]])).toBeUndefined()
  })
})

describe('history', () => {
  it('makes one step of a whole gesture', () => {
    const history = createHistory(1)
    history.set(2, false)
    history.set(3, false)
    history.set(4)
    history.undo()
    expect(history.present.value).toBe(1)
    history.redo()
    expect(history.present.value).toBe(4)
    expect(history.canRedo.value).toBe(false)
  })

  it('forgets the redo branch after a new change and ignores changes that change nothing', () => {
    const history = createHistory(1)
    history.set(1)
    expect(history.canUndo.value).toBe(false)
    history.set(2)
    history.undo()
    history.set(5)
    expect(history.canRedo.value).toBe(false)
  })
})

describe('odds and ends', () => {
  const film = TEMPLATES['colour-negative']()

  it('puts a finding next to its layer', () => {
    expect(layerOf('emulsions[1].crystals[0].threshold', film)).toBe(1)
    expect(layerOf('emulsions.red.image', film)).toBe(2)
    expect(layerOf('halation.gain[0]', film)).toBe(WHOLE_FILM)
    expect(layerOf('emulsions', film)).toBe(WHOLE_FILM)
    expect(groupIssues([{ severity: 'warning', path: 'iso', message: 'x' }], film).get(WHOLE_FILM)).toHaveLength(1)
  })

  it('rounds to the speeds printed on boxes and makes safe file names', () => {
    expect([407, 757, 1206, 0].map(boxSpeed)).toEqual([400, 800, 1250, 6])
    expect(fileName({ ...film, name: 'Nächte / 800 T!' })).toBe('nachte-800-t.film.json')
    expect(fileName({ ...film, name: '∞' })).toBe('film.film.json')
  })
})
