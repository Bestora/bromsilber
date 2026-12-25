import { describe, expect, it } from 'vitest'
import { formatHash, historyMode, parseHash } from './route.ts'

describe('hash route', () => {
  it('reads views and stations', () => {
    expect(parseHash('#/roll')).toEqual({ view: 'roll', station: 'film' })
    expect(parseHash('#/darkroom/print')).toEqual({ view: 'darkroom', station: 'print' })
    expect(parseHash('#/lab', 'develop')).toEqual({ view: 'lab', station: 'develop' })
  })
  it('falls back to the known station and ignores foreign hashes', () => {
    expect(parseHash('#/darkroom/nonsense', 'expose')).toEqual({ view: 'darkroom', station: 'expose' })
    expect(parseHash('')).toBeUndefined()
    expect(parseHash('#main')).toBeUndefined()
  })
  it('round-trips', () => {
    for (const hash of ['#/roll', '#/darkroom/paper', '#/lab']) expect(formatHash(parseHash(hash)!)).toBe(hash)
  })
  it('adds history only when the view changes', () => {
    const roll = { view: 'roll', station: 'film' } as const
    const film = { view: 'darkroom', station: 'film' } as const
    const paper = { view: 'darkroom', station: 'paper' } as const
    expect(historyMode(undefined, roll)).toBe('replace')
    expect(historyMode(roll, film)).toBe('push')
    expect(historyMode(film, paper)).toBe('replace')
    expect(historyMode(paper, paper)).toBe('none')
    expect(historyMode(paper, roll, 'roll')).toBe('back')
    expect(historyMode(paper, { view: 'lab', station: 'paper' }, 'roll')).toBe('push')
  })
})
