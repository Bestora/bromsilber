import { afterAll, describe, expect, it } from 'vitest'
import { detectLanguage, formatFixed, formatShutter, formatStops, formatUm, i18n, mergeMessages, setLanguage } from './i18n.ts'

afterAll(() => setLanguage('en'))

describe('mergeMessages', () => {
  it('nests every file under its part, with or without the outer key', () => {
    const merged = mergeMessages({
      './locales/en/film.json': { film: { title: 'Film' }, 'film.shelf.empty': 'No films' },
      './locales/en/roll.json': { title: 'Roll', frame: { one: 'Frame' } },
      './locales/de/roll.json': { title: 'Film' },
    })
    expect(merged.en).toEqual({ film: { title: 'Film', shelf: { empty: 'No films' } }, roll: { title: 'Roll', frame: { one: 'Frame' } } })
    expect(merged.de).toEqual({ roll: { title: 'Film' } })
  })
  it('keeps a text that is called like its part', () => {
    const share = { title: 'Picture', share: 'Share', save: 'Save' }
    expect(mergeMessages({ './locales/en/share.json': share }).en).toEqual({ share })
  })
  it('loses no text of any file', () => {
    const texts = (value: unknown): string[] => (typeof value === 'object' ? Object.values(value ?? {}).flatMap(texts) : [String(value)])
    const files = import.meta.glob('./locales/*/*.json', { eager: true, import: 'default' })
    const merged = mergeMessages(files)
    for (const [path, content] of Object.entries(files)) {
      const [language, part] = path.replace('.json', '').split('/').slice(-2) as [string, string]
      expect(texts(merged[language]![part]).sort(), path).toEqual(texts(content).sort())
    }
  })
  it('loads the files of the app', () => {
    setLanguage('en')
    expect(i18n.global.t('kit.close')).toBe('Close')
    setLanguage('de')
    expect(i18n.global.t('kit.close')).toBe('Schließen')
  })
  it('has every text of the kit in both languages', () => {
    const { en, de } = i18n.global.messages.value as unknown as Record<string, { kit: Record<string, string> }>
    expect(Object.keys(de.kit).sort()).toEqual(Object.keys(en.kit).sort())
  })
})

describe('detectLanguage', () => {
  it('takes the first language we speak', () => {
    expect(detectLanguage(['fr-FR', 'de-AT', 'en'])).toBe('de')
    expect(detectLanguage(['ja'])).toBe('en')
    expect(detectLanguage([])).toBe('en')
  })
})

describe('numbers', () => {
  it('writes stops as fractions', () => {
    setLanguage('en')
    expect([0.667, 2 / 3, -4 / 3, 0, 2, 0.5, 0.1, -0.0001].map(formatStops)).toEqual(['+⅔', '+⅔', '−1⅓', '0', '+2', '+½', '+0.1', '0'])
  })
  it('never writes a signed zero', () => expect([0.008, -0.008].map(formatStops)).toEqual(['0', '0']))
  it('writes shutter times as engraved on the dial', () => {
    setLanguage('en')
    expect([1 / 249.9, 1 / 8000, 1 / 60, 0.5, 2.5, 30, 90, 120, 0].map(formatShutter)).toEqual(['1/250 s', '1/8000 s', '1/60 s', '0.5 s', '2.5 s', '30 s', '1 min 30 s', '2 min', '–'])
  })
  it('keeps the decimals of a slider step', () => {
    setLanguage('en')
    expect([formatFixed(1, 2), formatFixed(0.5, 1, true), formatFixed(-2, 1, true), formatFixed(-0.001, 1, true)]).toEqual(['1.00', '+0.5', '−2.0', '0.0'])
  })
  it('writes lengths on film', () => {
    setLanguage('en')
    expect([0.62, 6.5, 127, 1500].map(formatUm)).toEqual(['0.62 µm', '6.5 µm', '127 µm', '1.5 mm'])
    setLanguage('de')
    expect(formatUm(0.62)).toBe('0,62 µm')
    expect(formatStops(0.1)).toBe('+0,1')
  })
})
