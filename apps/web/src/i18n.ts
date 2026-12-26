/**
 * Texts and numbers in the user's language. Every part keeps its own `locales/<lang>/<part>.json`; all are merged here and
 * reached as `t('<part>.something')`. A file may or may not repeat its part name as the outer key.
 */
import { createI18n } from 'vue-i18n'

export type Language = 'en' | 'de'
export const LANGUAGES: Language[] = ['en', 'de']

export interface Messages {
  [key: string]: string | Messages
}

/** `files`: path ("…/locales/de/film.json") → parsed JSON. */
export function mergeMessages(files: Record<string, unknown>): Record<string, Messages> {
  const messages: Record<string, Messages> = {}
  for (const [path, content] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
    const match = /\/([^/]+)\/([^/]+)\.json$/.exec(path)
    if (!match) continue
    const [, language, part] = match
    const root = (messages[language] ??= {})
    for (const [key, value] of Object.entries(content as Messages)) {
      // A text that happens to be called like its part ("share" in share.json) is a text, not the outer key.
      const inside = key === part && typeof value === 'object' ? [part] : key.startsWith(`${part}.`) ? key.split('.') : [part, ...key.split('.')]
      assign(root, inside, value)
    }
  }
  return messages
}

function assign(target: Messages, path: string[], value: string | Messages) {
  const [head, ...rest] = path
  if (rest.length) {
    const child = typeof target[head] === 'object' ? (target[head] as Messages) : (target[head] = {})
    assign(child, rest, value)
  } else if (typeof value === 'object') {
    for (const [key, inner] of Object.entries(value)) assign(target, [head, key], inner)
  } else target[head] = value
}

/** First of the browser's languages that we speak, else English. */
export function detectLanguage(preferred: readonly string[] = globalThis.navigator?.languages ?? []): Language {
  for (const tag of preferred) {
    const language = tag.slice(0, 2).toLowerCase() as Language
    if (LANGUAGES.includes(language)) return language
  }
  return 'en'
}

export const i18n = createI18n({
  legacy: false,
  locale: detectLanguage() as Language,
  fallbackLocale: 'en' as Language,
  messages: mergeMessages(import.meta.glob('./locales/*/*.json', { eager: true, import: 'default' })),
})

export function setLanguage(language: Language) {
  i18n.global.locale.value = language
  if (globalThis.document) document.documentElement.lang = language
}
setLanguage(i18n.global.locale.value as Language)

/* ------------------------------------------------------------------ numbers
 * All of these follow the current language and are reactive when called inside a template or computed. */

const formats = new Map<string, Intl.NumberFormat>()
function intl(options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const locale = i18n.global.locale.value
  const key = locale + JSON.stringify(options)
  let format = formats.get(key)
  if (!format) formats.set(key, (format = new Intl.NumberFormat(locale, { useGrouping: false, ...options })))
  return format
}

/** `digits`: most decimal places shown; trailing zeros are dropped. */
export function formatNumber(value: number, digits = 2): string {
  return intl({ maximumFractionDigits: digits }).format(Math.abs(value) < 0.5 * 10 ** -digits ? 0 : value)
}

/** Always `digits` decimals, with a true minus sign; `signed` also writes the plus: "+0.5", "−2.0", "0.0". */
export function formatFixed(value: number, digits: number, signed = false): string {
  const clean = Math.abs(value) < 0.5 * 10 ** -digits ? 0 : value
  return intl({ minimumFractionDigits: digits, maximumFractionDigits: digits, signDisplay: signed ? 'exceptZero' : 'auto' }).format(clean).replace('-', '−')
}

/** 0..1 → "42 %" (de), "42%" (en). */
export function formatPercent(share: number): string {
  return intl({ style: 'percent', maximumFractionDigits: 0 }).format(share)
}

const GLYPHS: [number, string][] = [[1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾']]

/** Exposure stops as photographers write them: "+⅔", "−1⅓", "0". Other fractions as decimals. */
export function formatStops(stops: number): string {
  const size = Math.abs(stops)
  if (size < 0.011) return '0'
  const sign = stops > 0 ? '+' : '−'
  const whole = Math.floor(size + 0.01)
  const rest = size - whole
  if (rest < 0.011) return sign + whole
  const glyph = GLYPHS.find(([fraction]) => Math.abs(rest - fraction) < 0.011)
  return glyph ? `${sign}${whole || ''}${glyph[1]}` : sign + formatNumber(size, 2)
}

/** The numbers engraved on shutter dials; EXIF times are often a little off them. */
const DIAL = [8000, 6400, 5000, 4000, 3200, 2500, 2000, 1600, 1250, 1000, 800, 640, 500, 400, 320, 250, 200, 160, 125, 100, 80, 60, 50, 40, 30, 25, 20, 15, 13, 10, 8, 6, 5, 4]

/** Exposure time: "1/250 s", "0.5 s", "30 s", "2 min 30 s". */
export function formatShutter(seconds: number): string {
  if (!(seconds > 0)) return '–'
  if (seconds < 0.29) {
    const inverse = 1 / seconds
    const engraved = DIAL.find(n => Math.abs(n / inverse - 1) < 0.045)
    return `1/${engraved ?? Math.round(inverse)} s`
  }
  if (seconds < 60) return `${formatNumber(seconds, seconds < 10 ? 1 : 0)} s`
  const total = Math.round(seconds)
  return total % 60 ? `${Math.floor(total / 60)} min ${total % 60} s` : `${total / 60} min`
}

/** Lengths on the film, given in µm: "0.62 µm", "6.5 µm", "127 µm", "1.5 mm". */
export function formatUm(um: number): string {
  const size = Math.abs(um)
  if (size >= 999.5) return `${formatNumber(um / 1000, 2)} mm`
  return `${formatNumber(um, size < 1 ? 2 : size < 20 ? 1 : 0)} µm`
}
