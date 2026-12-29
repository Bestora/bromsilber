import { describe, expect, it } from 'vitest'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { PaperStock } from '@bromsilber/engine/types/paper'
import type { Recipe } from '@bromsilber/engine/types/recipe'
import { createModeMemory, modesFor, negativePapers } from './modes.ts'

const film = (kind: string) => ({ kind, process: { id: 'C-41' } }) as FilmStock
const paper = { id: 'ra4', kind: 'color-paper', emulsions: [] } as unknown as PaperStock
const scan: Recipe['output'] = { mode: 'scan', scannerId: 'drum', inversion: 'basic', brightness: 0.5, contrast: 1, balance: [0, 0, 0], black: 0, white: 1 }

describe('output modes', () => {
  it('offers no darkroom for slides or without paper', () => {
    expect(modesFor(film('color-reversal'), [paper])).toEqual(['scan', 'direct'])
    expect(modesFor({ ...film('color-reversal'), process: { id: 'instant' } } as FilmStock, [paper])).toEqual(['direct', 'scan'])
    expect(modesFor(film('color-negative'), [paper])).toEqual(['scan', 'print', 'direct'])
    expect(modesFor(film('bw-negative'), [paper])).toEqual(['scan', 'direct'])
  })
  it('lists what belongs to the film first and leaves out positive papers', () => {
    const rising = { emulsions: [{ curve: [[0, 0], [1, 2]] }] }
    const still = { ...rising, id: 'paper', kind: 'color-paper' } as unknown as PaperStock
    const cine = { ...rising, id: 'cine', kind: 'print-film' } as unknown as PaperStock
    const positive = { id: 'chrome', kind: 'color-paper', emulsions: [{ curve: [[0, 2], [1, 0]] }] } as unknown as PaperStock
    const ids = (process: string) => negativePapers({ kind: 'color-negative', process: { id: process } } as FilmStock, [cine, positive, still]).map(p => p.id)
    expect(ids('C-41')).toEqual(['paper', 'cine'])
    expect(ids('ECN-2')).toEqual(['cine', 'paper'])
  })
  it('gives back what was set before', () => {
    const memory = createModeMemory()
    const negative = film('color-negative')
    expect(memory.switchTo('a', scan, 'print', negative, [paper])).toEqual({ mode: 'print' })
    const print: Recipe['output'] = { mode: 'print', paperId: 'ra4', exposure: 0.5, filters: [0, 0, 10] }
    expect(memory.switchTo('a', print, 'scan', negative, [paper])).toEqual(scan)
    expect(memory.switchTo('a', scan, 'print', negative, [paper])).toEqual(print)
    // Another photo has its own memory.
    expect(memory.switchTo('b', scan, 'print', negative, [paper])).toEqual({ mode: 'print' })
    // A paper that no longer fits is not brought back.
    expect(memory.switchTo('a', scan, 'print', film('bw-negative'), [paper])).toEqual({ mode: 'print' })
  })
})
