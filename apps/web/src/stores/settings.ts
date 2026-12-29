import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import type { SettingsStore } from '../contracts.ts'
import { local, parse, services } from './services.ts'
import { setLanguage, type Language } from './text.ts'

/** The theme has a key of its own, so that the page can set it before anything else is loaded. */
const THEME_KEY = 'theme'
const KEY = 'bromsilber.settings'
const DRAG_MAX_SIDE = 960

type Theme = SettingsStore['theme']['value']
interface Saved {
  language?: Language
  dragQuality?: 'fast' | 'full'
  displayP3?: boolean
  defaultFilmId?: string
  shelfView?: 'boxes' | 'photo'
}

const matches = (query: string): boolean => globalThis.matchMedia?.(query).matches ?? false

export const useSettings = defineStore('settings', () => {
  const saved = parse<Saved>(local.get(KEY), {})
  const savedTheme = local.get(THEME_KEY) as Theme | undefined

  const language = ref<Language>(saved.language ?? (globalThis.navigator?.language.startsWith('de') ? 'de' : 'en'))
  const theme = ref<Theme>(savedTheme && ['dark', 'grey-card', 'safelight', 'auto'].includes(savedTheme) ? savedTheme : 'dark')
  let before: Theme = theme.value === 'safelight' ? 'dark' : theme.value
  const dragQuality = ref<'fast' | 'full'>(saved.dragQuality ?? 'fast')
  // Where the screen shows more than sRGB, film colours should too.
  const displayP3 = ref(saved.displayP3 ?? matches('(color-gamut: p3)'))
  const defaultFilmId = ref(saved.defaultFilmId ?? 'kodak-portra-400')
  const shelfView = ref<'boxes' | 'photo'>(saved.shelfView === 'photo' ? 'photo' : 'boxes')

  const dark = globalThis.matchMedia?.('(prefers-color-scheme: dark)')
  const applyTheme = () => {
    if (typeof document === 'undefined') return
    document.documentElement.dataset.theme = theme.value === 'auto' ? (dark?.matches ? 'dark' : 'grey-card') : theme.value
  }
  dark?.addEventListener('change', applyTheme)

  watch(theme, value => {
    if (value !== 'safelight') before = value
    local.set(THEME_KEY, value)
    applyTheme()
  }, { immediate: true, flush: 'sync' })

  watch(language, value => {
    setLanguage(value)
    if (typeof document !== 'undefined') document.documentElement.lang = value
  }, { immediate: true, flush: 'sync' })

  watch([displayP3, dragQuality], () => {
    services.engine.setDisplay({ colorSpace: displayP3.value ? 'display-p3' : 'srgb', dragMaxSide: dragQuality.value === 'fast' ? DRAG_MAX_SIDE : 0 })
  }, { immediate: true, flush: 'sync' })

  watch([language, dragQuality, displayP3, defaultFilmId, shelfView], () => {
    local.set(KEY, JSON.stringify({
      language: language.value, dragQuality: dragQuality.value, displayP3: displayP3.value, defaultFilmId: defaultFilmId.value, shelfView: shelfView.value,
    } satisfies Saved))
  }, { flush: 'sync' })

  const toggleSafelight = () => void (theme.value = theme.value === 'safelight' ? before : 'safelight')

  return { language, theme, toggleSafelight, dragQuality, displayP3, defaultFilmId, shelfView }
})
