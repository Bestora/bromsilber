/**
 * Every graph with measured data (data/datasheets) at the width of the control panel.
 * ?lang=de  German · ?w=300  column width · ?only=curve|lab|spectrum|dye|grain|histogram|spark|empty
 */
import { createApp } from 'vue'
import { createI18n } from 'vue-i18n'
import '../src/styles/index.css'
import en from '../src/locales/en/graphs.json'
import de from '../src/locales/de/graphs.json'
import Page from './graphs.vue'

const style = document.createElement('style')
style.textContent = `
  main { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 16px; padding: 16px; }
  section { width: calc(var(--column, 308px) + 32px); max-width: 100%; display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; padding: 16px; background: var(--panel); }
  h3 { font-size: 14px; }
  li { display: flex; gap: 12px; align-items: center; min-height: 44px; }
  @media (max-width: 500px) { main { padding: 0; gap: 8px; } section { width: var(--column, 100%); padding: 16px; } }`
document.head.append(style)

const locale = new URLSearchParams(location.search).get('lang') ?? 'en'
document.documentElement.lang = locale
createApp(Page).use(createI18n({ legacy: false, locale, fallbackLocale: 'en', messages: { en, de } })).mount('#app')
