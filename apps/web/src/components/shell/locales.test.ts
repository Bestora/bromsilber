import { describe, expect, it } from 'vitest'
import de from '../../locales/de/shell.json' with { type: 'json' }
import en from '../../locales/en/shell.json' with { type: 'json' }
import { keyCommand } from '../viewer/keys.ts'
import { STATIONS } from './route.ts'
import { SHORTCUT_GROUPS } from './shortcuts.ts'
import { adviceFor } from './webgpu.ts'

const paths = (value: unknown, prefix = ''): string[] =>
  typeof value === 'string' ? [prefix] : Object.entries(value as object).flatMap(([key, inner]) => paths(inner, prefix ? `${prefix}.${key}` : key))

const userAgents = [
  'iPhone', 'Instagram', 'Windows Firefox/141.0', 'Macintosh Firefox/141.0', 'Linux Firefox/141.0', 'Android Chrome/130',
  'Linux Chrome/130', 'Windows Chrome/130', 'Macintosh Safari/605', 'Something else',
]

describe('words of the shell', () => {
  it('has the same entries in both languages', () => {
    expect(paths(de).sort()).toEqual(paths(en).sort())
  })
  it('names every station, shortcut and piece of advice', () => {
    for (const words of [en, de]) {
      const known = paths(words)
      for (const station of STATIONS) expect(known).toEqual(expect.arrayContaining([`station.${station}`, `stationHint.${station}`]))
      for (const group of SHORTCUT_GROUPS) {
        expect(known).toContain(`shortcuts.group.${group.id}`)
        for (const row of group.rows) expect(known).toContain(`shortcuts.${row.id}`)
      }
      for (const userAgent of userAgents) expect(known).toContain(`gpu.advice.${adviceFor({ userAgent, secureContext: true })}`)
      expect(known).toContain(`gpu.advice.${adviceFor({ userAgent: '', secureContext: false })}`)
    }
  })
})

describe('the list of picture keys', () => {
  it('promises only keys the picture really takes', () => {
    const rows = SHORTCUT_GROUPS.find(group => group.id === 'picture')!.rows
    for (const [key] of rows.flatMap(row => row.keys)) expect(keyCommand({ key: key! }, false), key).toBeDefined()
  })
})
