import { createApp } from 'vue'
import '../src/styles/index.css'
import { i18n, setLanguage } from '../src/i18n.ts'
import Kit from './kit-demo.vue'

const query = new URLSearchParams(location.search)
const language = query.get('lang')
if (language === 'de' || language === 'en') setLanguage(language)
if (query.get('theme')) document.documentElement.dataset.theme = query.get('theme')!

createApp(Kit).use(i18n).mount('#app')
