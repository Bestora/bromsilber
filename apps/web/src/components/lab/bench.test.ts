import { describe, expect, it } from 'vitest'
import { validateFilm } from '@bromsilber/engine/film/validate'
import type { FilmStock } from '@bromsilber/engine/types/film'
import de from '../../locales/de/lab.json' with { type: 'json' }
import en from '../../locales/en/lab.json' with { type: 'json' }
import { asSaved, benchCopy, clone, withAntihalation } from './film.ts'
import { issueText } from './issues.ts'
import { MOVES } from './moves.ts'
import { TEMPLATE_IDS, TEMPLATES } from './templates.ts'

const template = () => TEMPLATES['colour-negative']()

describe('what goes on the bench', () => {
  it('gives every film started from a template its own id, so saving cannot overwrite an earlier one', () => {
    const first = benchCopy(template(), { own: false })
    const second = benchCopy(template(), { own: false })
    expect(first.id).not.toBe(template().id)
    expect(second.id).not.toBe(first.id)
  })

  it('keeps the id of an own film, so saving replaces it', () => {
    const own = clone({ ...template(), id: 'my-film' })
    expect(benchCopy(own, { own: true })).toEqual(own)
  })

  it('marks a variant of another film: new name, no maker, no claim to be measured', () => {
    const original: FilmStock = { ...template(), maker: 'Kodak', provenance: { origin: 'fitted', datasheets: ['e4050'], fitError: 0.02 } }
    const variant = benchCopy(original, { own: false, named: 'Portra, my version' })
    expect(variant.name).toBe('Portra, my version')
    expect(variant.maker).toBeUndefined()
    expect(variant.provenance?.origin).toBe('derived')
    expect(variant.provenance?.datasheets).toBeUndefined()
    expect(original.maker).toBe('Kodak')
  })

  it('never saves a film as fitted to a datasheet', () => {
    const saved = asSaved({ ...template(), provenance: { origin: 'fitted', datasheets: ['x'], fitError: 0.1, author: 'me' } })
    expect(saved.provenance).toEqual({ origin: 'derived', author: 'me' })
    expect(asSaved(template()).provenance?.origin).toBe('designed')
  })
})

describe('the big move against halos', () => {
  const halo = MOVES.find(m => m.id === 'halo')!
  it('only says remjet where there is remjet', () => {
    const film = template()
    expect(halo.label(withAntihalation(film, 'remjet'))).toBe('halo.remove')
    expect(halo.label(withAntihalation(film, 'undercoat'))).toBe('halo.strip')
    expect(halo.label(withAntihalation(film, 'dyed-base'))).toBe('halo.strip')
    expect(halo.label(withAntihalation(film, 'none'))).toBe('halo.add')
  })
})

describe('tapping one big move again and again', () => {
  it('never ends in a film that cannot exist', () => {
    for (const id of TEMPLATE_IDS) {
      for (const move of MOVES) {
        let film = TEMPLATES[id]()
        for (let n = 1; n <= 8 && move.possible(film); n++) {
          film = move.apply(film)
          expect(validateFilm(film).filter(i => i.severity === 'error'), `${id}: ${move.id} x${n}`).toEqual([])
        }
      }
    }
  })
})

/** Films broken in every way the lab's controls, or a file from somebody else, can break them. */
function broken(): FilmStock[] {
  const make = (change: (film: FilmStock) => void, from: 'colour-negative' | 'bw' = 'colour-negative') => {
    const film = clone(TEMPLATES[from]())
    change(film)
    return film
  }
  const crystal = (film: FilmStock) => film.emulsions[0].crystals[0]
  return [
    make(f => (crystal(f).sizeSpread = 0.7)),
    make(f => Object.assign(crystal(f), { habit: 'cubic', aspectRatio: 3 })),
    make(f => (crystal(f).quantumEfficiency = 0.6)),
    make(f => Object.assign(crystal(f), { habit: 'cubic', aspectRatio: 1, diameterUm: 5 })),
    make(f => (crystal(f).coveragePerUm2 = 50)),
    make(f => (crystal(f).coveragePerUm2 *= 6)),
    make(f => (f.emulsions[0].image.density = [[400, 0.4], [700, 0.5]])),
    make(f => (f.emulsions[0].image.cloudUm = 2), 'bw'),
    make(f => (f.process.fog = [0.3, 0.3, 0.3, 0.3])),
    make(f => (f.iso = 25600)),
    make(f => (f.iso = 1)),
    make(f => f.emulsions[0].crystals.forEach(c => (c.densityPerCrystal = 0.001))),
    make(f => (f.emulsions[0].sensitivity = [[200, 0], [300, 0]])),
    make(f => (f.emulsions[0].sensitivity = [[300, 2], [420, -1], [730, -3]])),
    make(f => (f.emulsions[0].image.type = 'silver')),
    make(f => (f.emulsions[0].image.type = 'dye'), 'bw'),
    make(f => (f.emulsions[0].lane = 1), 'bw'),
    make(f => (f.emulsions[0].image.couplerRatio = 8)),
    make(f => (f.emulsions[0].image.couplerRatio = 2), 'bw'),
    make(f => (f.process.inductionMinutes = 3.2)),
  ]
}

describe('validation messages in the user\'s language', () => {
  const lookup = (messages: object) => (key: string, named: Record<string, unknown> = {}) => {
    const text = key.split('.').slice(1).reduce((node: any, part) => node?.[part], messages) as string | undefined
    expect(text, key).toBeTypeOf('string')
    return text!.replace(/\{(\w+)\}/g, (_, name) => {
      expect(named[name], `${key} {${name}}`).toBeDefined()
      return String(named[name])
    })
  }

  it.each([['en', en], ['de', de]])('%s has a sentence for every finding the lab can provoke', (_, messages) => {
    const found = broken().flatMap(film => validateFilm(film).map(issue => ({ issue, film })))
    expect(found.length).toBeGreaterThan(18)
    for (const { issue, film } of found) {
      // Known at all: asked with a `t` that answers with the key, something else than the engine's sentence comes back.
      expect(issueText(issue, film, key => key), issue.message).toMatch(/^lab\.issue\./)
      // And the sentence of this language gets all its numbers.
      expect(issueText(issue, film, lookup(messages))).not.toMatch(/\{|NaN|Infinity/)
    }
  })

  it('knows a finding by its place, not by the wording of the engine', () => {
    const film = broken()[0]!
    const [issue] = validateFilm(film)
    expect(issueText({ ...issue!, message: 'Said in other words.' }, film, key => key)).toBe('lab.issue.spread')
  })

  it('leaves a sentence it does not know as it is', () => {
    expect(issueText({ severity: 'error', path: 'iso', message: 'Something new.' }, template(), key => key)).toBe('Something new.')
  })
})
