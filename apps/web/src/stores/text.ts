/**
 * The few sentences stores and engine produce themselves (errors, warnings, notices). They are read straight from the locale files,
 * so they work in unit tests and before the interface is mounted. The settings store sets the language.
 */
import de from '../locales/de/state.json' with { type: 'json' }
import en from '../locales/en/state.json' with { type: 'json' }

export type Language = 'en' | 'de'
export type MessageKey = keyof typeof en.state.error
export type WarningKey = keyof typeof en.state.warning
export type NoticeKey = keyof typeof en.state.notice

let language: Language = 'en'
export const setLanguage = (next: Language): void => { language = next }

function read(group: 'error' | 'warning' | 'notice', key: string, values: Record<string, string>): string {
  const table: Record<string, string> = (language === 'de' ? de : en).state[group]
  return (table[key] ?? (en.state[group] as Record<string, string>)[key]).replace(/\{(\w+)\}/g, (all, name: string) => values[name] ?? all)
}

export const message = (key: MessageKey, values: Record<string, string> = {}): string => read('error', key, values)
export const warningText = (key: WarningKey): string => read('warning', key, {})
export const notice = (key: NoticeKey, values: Record<string, string> = {}): string => read('notice', key, values)

/** An error that remembers which sentence it is, so that it can be said again in the other language. */
export class Said extends Error {
  readonly key: MessageKey
  readonly values: Record<string, string>
  constructor(key: MessageKey, values: Record<string, string> = {}) {
    super(message(key, values))
    this.key = key
    this.values = values
  }
}
