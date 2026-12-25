import { describe, expect, it } from 'vitest'
import { HANDLED_TYPES, kindOf, SHARE_ACCEPT } from './formats.ts'

describe('kindOf', () => {
  it.each([
    ['IMG_0001.CR3', '', 'raw'],
    ['PXL.dng', 'application/octet-stream', 'raw'],
    ['shared', 'image/x-adobe-dng', 'raw'],
    ['scan.TIF', '', 'image'],
    ['photo', 'image/jpeg', 'image'],
    ['my stock.film.json', '', 'film'],
    ['download', 'application/json', 'film'],
    ['logo.svg', 'image/svg+xml', 'unsupported'],
    ['notes.pdf', 'application/pdf', 'unsupported'],
    ['noending', '', 'unsupported'],
  ])('%s (%s) is %s', (name, type, kind) => expect(kindOf({ name, type })).toBe(kind))
})

it('registers every ending of the list the system gets, and offers them to the share sheet', () => {
  const endings = Object.values(HANDLED_TYPES).flat()
  expect(endings).toEqual(['.dng', '.cr2', '.cr3', '.nef', '.arw', '.raf', '.orf', '.rw2', '.film.json'])
  for (const ending of endings) expect(SHARE_ACCEPT).toContain(ending)
})
