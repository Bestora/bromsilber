// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { afterAll, describe, expect, it } from 'vitest'
import { defineComponent, h } from 'vue'
import filters from '../../../data/spectra/filters.json' with { type: 'json' }
import { profileId, useDataText } from './data-text.ts'
import { i18n, setLanguage } from './i18n.ts'

type Tree = { [key: string]: string | Tree }
interface Item { schema: string; id: string; name: string; description?: string; colour?: { iccProfiles: { name: string }[] } }

const { en, de } = i18n.global.messages.value as unknown as Record<'en' | 'de', Tree>

/** "a.b.c" for every text in the tree. */
const keys = (tree: Tree, prefix = ''): string[] =>
  Object.entries(tree).flatMap(([key, value]) => (typeof value === 'string' ? [prefix + key] : keys(value, `${prefix}${key}.`)))
const branch = (tree: Tree, ...path: string[]) => path.reduce((at, key) => at[key] as Tree, tree)
const without = (all: string[], others: string[]) => all.filter(key => !others.includes(key))

const items = (files: Record<string, unknown>, schema: string) => Object.values(files).flat().filter(item => (item as Item).schema === schema) as Item[]
const data = {
  films: items(import.meta.glob('../../../data/films/**/*.json', { eager: true, import: 'default' }), 'film/1'),
  papers: items(import.meta.glob('../../../data/papers/**/*.json', { eager: true, import: 'default' }), 'paper/1'),
  scanners: items(import.meta.glob('../../../data/scanners/*.json', { eager: true, import: 'default' }), 'scanner/1'),
  developers: items(import.meta.glob('../../../data/developers/**/*.json', { eager: true, import: 'default' }), 'developer/1'),
}
const profiles = items(import.meta.glob('../../../data/printers/*.json', { eager: true, import: 'default' }), 'printer/1').flatMap(printer => printer.colour!.iccProfiles)
const KINDS = ['films', 'papers', 'scanners', 'developers'] as const

describe('both languages', () => {
  // data.json is different: its English texts live in the data files.
  const words = (tree: Tree) => keys(tree).filter(key => !key.startsWith('data.'))

  it('has every German text', () => expect(without(words(en), words(de))).toEqual([]))
  it('has every English text', () => expect(without(words(de), words(en))).toEqual([]))
  it('has German for every short English line about the data', () => expect(without(keys(branch(en, 'data')), keys(branch(de, 'data')))).toEqual([]))
})

describe('English texts of the data', () => {
  // The data files are the English text: a film without one shows nothing in English, but a line in German.
  it('describes all films', () => expect(data.films.filter(film => !film.description).map(film => film.id)).toEqual([]))
})

describe('German texts of the data', () => {
  it.each(KINDS)('describes all %s', kind => {
    const texts = branch(de, 'data', 'about', kind)
    const missing = data[kind].filter(item => !texts[item.id]).map(item => `${item.id} (${item.name})`)
    expect(data[kind].length).toBeGreaterThan(0)
    expect(missing, `no German text in locales/de/data.json under about.${kind}`).toEqual([])
  })

  it('names all filters', () => {
    const names = branch(de, 'data', 'names', 'filters')
    expect(without(filters.map(filter => filter.id), Object.keys(names))).toEqual([])
  })

  it('translates the note of every printer profile', () => {
    const names = branch(de, 'data', 'names', 'profiles')
    const noted = profiles.filter(profile => profile.name.includes('('))
    expect(noted.filter(profile => !names[profileId(profile.name)]).map(profile => profile.name)).toEqual([])
  })

  // "@", "|" and braces mean something to vue-i18n: a text with one of them would not come out as written.
  it('come out as they are written', () => {
    setLanguage('de')
    const raw = (key: string) => branch(de, ...key.split('.')) as unknown as string
    for (const key of keys(branch(de, 'data'), 'data.')) expect(i18n.global.t(key)).toBe(raw(key))
    setLanguage('en')
  })

  it('speaks only of things that exist', () => {
    const ids = (list: { id: string }[]) => list.map(item => item.id)
    for (const kind of KINDS) expect(without(Object.keys(branch(de, 'data', 'about', kind)), ids(data[kind])), kind).toEqual([])
    const named = { scanners: ids(data.scanners), developers: ids(data.developers), filters: ids(filters), profiles: profiles.map(p => profileId(p.name)) }
    for (const [kind, known] of Object.entries(named)) expect(without(Object.keys(branch(de, 'data', 'names', kind)), known), kind).toEqual([])
  })
})

describe('useDataText', () => {
  afterAll(() => setLanguage('en'))

  let text!: ReturnType<typeof useDataText>
  mount(defineComponent({ setup: () => ((text = useDataText()), () => h('div')) }), { global: { plugins: [i18n] } })

  const builtIn = { id: 'kodak-portra-400', description: 'From the data file.' }
  const own = { id: 'kodak-portra-400-variation', description: 'My own words.' }
  const scanner = { id: 'drum', name: 'Drum scanner' }

  it('speaks German by id', () => {
    setLanguage('de')
    expect(text.describe('films', builtIn)).toContain('Natürliche Haut')
    expect(text.name('scanners', scanner)).toBe('Trommelscanner')
  })
  it('leaves own films their words', () => {
    setLanguage('de')
    expect(text.describe('films', own)).toBe('My own words.')
    expect(text.describe('films', { id: 'mine' })).toBe('')
  })
  it('takes English from the data', () => {
    setLanguage('en')
    expect(text.describe('films', builtIn)).toBe('From the data file.')
    expect(text.name('scanners', scanner)).toBe('Drum scanner')
  })
  it('keeps the short English line for papers', () => {
    setLanguage('en')
    expect(text.describe('papers', { id: 'kodak-2302', description: '' })).toBe('Black-and-white print film for projection.')
  })
})
