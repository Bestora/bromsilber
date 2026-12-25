import { describe, expect, it } from 'vitest'
import de from '../../locales/de/print-station.json'
import en from '../../locales/en/print-station.json'

type Tree = { [key: string]: string | Tree }
const keys = (tree: Tree, prefix = ''): string[] =>
  Object.entries(tree).flatMap(([key, value]) => (typeof value === 'string' ? [prefix + key] : keys(value, `${prefix}${key}.`)))

describe('texts of the print station', () => {
  it('says everything in both languages', () => {
    expect(keys(de as Tree).sort()).toEqual(keys(en as Tree).sort())
  })
})
