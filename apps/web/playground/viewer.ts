import { createPinia } from 'pinia'
import { createApp } from 'vue'
import '../src/styles/index.css'
import { i18n, setLanguage } from '../src/i18n.ts'
import { provideServices } from '../src/stores/services.ts'
import { memoryStorage } from '../src/stores/storage.ts'
import { sceneEngine, type Behaviour } from './viewer.scene.ts'
import Demo from './viewer-demo.vue'

const query = new URLSearchParams(location.search)
const language = query.get('lang') === 'de' ? 'de' : 'en'
try {
  // The settings store reads the language from here.
  localStorage.setItem('bromsilber.settings', JSON.stringify({ language }))
  localStorage.removeItem('bromsilber.current')
} catch {}
setLanguage(language)

const behaviour: Behaviour = { latencyMs: Number(query.get('latency') ?? 40), state: (query.get('state') as Behaviour['state']) ?? 'ok', log: [] }
Object.assign(window, { behaviour })
provideServices({ engine: sceneEngine(behaviour), storage: memoryStorage(), saveFile: () => {} })

createApp(Demo).use(createPinia()).use(i18n).mount('#app')
