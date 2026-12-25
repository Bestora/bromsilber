import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import en from '../../locales/en/paper-station.json' with { type: 'json' }
import de from '../../locales/de/paper-station.json' with { type: 'json' }
import { warningKey } from './reading.ts'

/** The library writes its warnings in English. Every one of them needs our words, also the ones added later. */
const sentences = ['detect', 'fit'].flatMap((name) => {
  const source = readFileSync(new URL(`../../../../../packages/printing/src/calibration/${name}.ts`, import.meta.url), 'utf8')
  return [...source.matchAll(/warnings\.push\('([^']+)'\)/g)].map((match) => match[1]!)
})

describe('warnings of the chart reader and the fit', () => {
  it('are found in the library', () => {
    expect(sentences.length).toBeGreaterThan(8)
  })

  it.each(sentences)('are translated: %s', (sentence) => {
    const key = warningKey(sentence) as keyof typeof en.wizard.warning
    expect(key, sentence).toBeDefined()
    expect(en.wizard.warning[key]).toBeTruthy()
    expect(de.wizard.warning[key as keyof typeof de.wizard.warning]).toBeTruthy()
  })
})

describe('both languages', () => {
  const keys = (node: object, prefix = ''): string[] =>
    Object.entries(node).flatMap(([key, value]) => (typeof value === 'object' ? keys(value, `${prefix}${key}.`) : [prefix + key]))

  it('say the same things', () => {
    expect(keys(de).sort()).toEqual(keys(en).sort())
  })
})
