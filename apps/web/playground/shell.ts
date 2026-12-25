/**
 * The whole app frame with a roll in memory: `/playground/shell.html?fake` (the stand-in engine, no WebGPU needed).
 * Query: `lang=de|en`, `frames=0..36`, `station=film|expose|develop|print|paper`, `view=roll|lab`, `open=<frame>`,
 * `state=nogpu` for the screen without WebGPU, `advice=ios|…` to choose its text; `state=broken` for the error boundary.
 */
import { createPinia } from 'pinia'
import { createApp, h } from 'vue'
import App from '../src/App.vue'
import ErrorBoundary from '../src/components/shell/ErrorBoundary.vue'
import NoWebgpu from '../src/components/shell/NoWebgpu.vue'
import { isStation } from '../src/components/shell/route.ts'
import type { Advice } from '../src/components/shell/webgpu.ts'
import { paintScene } from '../src/engine/fake.ts'
import { i18n, setLanguage } from '../src/i18n.ts'
import { useDarkroom } from '../src/stores/darkroom.ts'
import { useRoll } from '../src/stores/roll.ts'
import { provideServices } from '../src/stores/services.ts'
import { memoryStorage } from '../src/stores/storage.ts'
import { useSettings } from '../src/stores/settings.ts'
import '../src/styles/index.css'

const query = new URLSearchParams(location.search)
const language = query.get('lang') === 'de' ? 'de' : 'en'

async function scenePhoto(index: number): Promise<File> {
  const scenes = ['landscape', 'portrait', 'night', 'chart'] as const
  const scene = scenes[index % scenes.length]!
  let canvas = paintScene(scene, 600, 400)
  // Every second portrait is taken with the camera upright.
  if (scene === 'portrait' && index % 8 === 1) {
    const upright = document.createElement('canvas')
    upright.width = 400
    upright.height = 600
    upright.getContext('2d')!.drawImage(canvas, 100, 0, 400, 400, 0, 0, 400, 600)
    canvas = upright
  }
  const blob = await new Promise<Blob>(done => canvas.toBlob(b => done(b!), 'image/jpeg', 0.85))
  return new File([blob], `IMG_${4180 + index}.jpg`, { type: 'image/jpeg' })
}

if (query.get('state') === 'nogpu') {
  setLanguage(language)
  createApp({ render: () => h('div', { style: 'height:100dvh' }, [h(NoWebgpu, { advice: (query.get('advice') as Advice) ?? undefined, detail: 'No WebGPU adapter: navigator.gpu.requestAdapter() returned null.' })]) })
    .use(i18n)
    .mount('#app')
} else if (query.get('state') === 'broken') {
  setLanguage(language)
  const Broken = { render: (): never => { throw new Error('Cannot read properties of undefined (reading ‘thumbnailUrl’)') } }
  createApp({ render: () => h('div', { style: 'height:100dvh' }, [h(ErrorBoundary, null, { default: () => h(Broken) })]) })
    .use(i18n)
    .mount('#app')
} else {
  provideServices({ storage: memoryStorage() })
  const pinia = createPinia()
  const app = createApp(App).use(pinia).use(i18n)
  const settings = useSettings(pinia)
  settings.language = language
  const roll = useRoll(pinia)
  const darkroom = useDarkroom(pinia)

  const count = Number(query.get('frames') ?? 14)
  const ids = count ? await roll.add(await Promise.all(Array.from({ length: count }, (_, i) => scenePhoto(i)))) : []
  const station = query.get('station')
  const view = query.get('view')
  const id = ids[Math.min(ids.length - 1, Number(query.get('open') ?? 12) - 1)]
  if (id) await roll.open(id)
  if (isStation(station)) darkroom.station = station
  darkroom.view = view === 'roll' || view === 'lab' ? view : 'darkroom'
  // The address was written by an earlier visit; the query decides here.
  history.replaceState(null, '', location.pathname + location.search)
  app.mount('#app')
  Object.assign(window, { playground: { roll, darkroom, settings } })
}
