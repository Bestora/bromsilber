/**
 * The light table on its own, with the real stores, the stand-in engine and a memory instead of the browser's storage.
 * `?n=24` pictures (0 = first start), `&view=prints`, `&lang=de`, `&state=errors|queue|done`.
 */
import { createPinia } from 'pinia'
import { createApp, h } from 'vue'
import UiToast from '../src/components/ui/UiToast.vue'
import { i18n, setLanguage } from '../src/i18n.ts'
import '../src/styles/index.css'
import type { Language } from '../src/i18n.ts'

const query = new URLSearchParams(location.search)
// The stand-in engine is chosen when the client module is first read. `?real` uses the film simulation.
if (!query.has('fake') && !query.has('real')) {
  query.set('fake', '')
  history.replaceState(null, '', `?${query}`)
}
const { memoryStorage } = await import('../src/stores/storage.ts')
const { provideServices } = await import('../src/stores/services.ts')
provideServices({ storage: memoryStorage() })

const { paintScene } = await import('../src/engine/fake.ts')
const { useRoll } = await import('../src/stores/roll.ts')
const { useTable } = await import('../src/components/roll/table.ts')
const { default: RollView } = await import('../src/views/RollView.vue')

// The shared dev server does not notice locale files that appeared after it started.
const { default: en } = await import('../src/locales/en/roll.json')
const { default: de } = await import('../src/locales/de/roll.json')
i18n.global.mergeLocaleMessage('en', { roll: en })
i18n.global.mergeLocaleMessage('de', { roll: de })

const lang = (query.get('lang') ?? 'en') as Language
setLanguage(lang)

const pinia = createPinia()
const app = createApp({
  render: () =>
    h('div', { style: 'height: 100dvh; display: flex; flex-direction: column' }, [h('main', { style: 'flex: 1; min-height: 0' }, [h(RollView)]), h(UiToast)]),
})
app.use(pinia).use(i18n).mount('#app')

const SCENES = ['landscape', 'portrait', 'night', 'chart'] as const

async function picture(index: number): Promise<File> {
  const upright = index % 7 === 1 || index % 11 === 4
  const scene = SCENES[index % SCENES.length]
  const painted = paintScene(scene, 600, 400)
  const canvas = document.createElement('canvas')
  canvas.width = upright ? 400 : 600
  canvas.height = upright ? 600 : 400
  const c = canvas.getContext('2d')!
  const shift = (index * 37) % 120
  if (upright) c.drawImage(painted, 120 + shift, 0, 267, 400, 0, 0, 400, 600)
  else c.drawImage(painted, shift / 2, shift / 3, 600 - shift, 400 - shift / 1.5, 0, 0, 600, 400)
  const blob = await new Promise<Blob>(resolve => canvas.toBlob(b => resolve(b!), 'image/jpeg', 0.85))
  const name = index % 3 === 0 ? `IMG_${String(4200 + index).padStart(4, '0')}.CR3` : `PXL_20261220_1${String(10000 + index * 7).slice(1)}.dng`
  return new File([blob], name)
}

const count = Number(query.get('n') ?? 26)
const roll = useRoll(pinia)
const table = useTable(pinia)
if (query.get('view') === 'prints') table.mode = 'prints'
else table.mode = 'strips'

if (count) {
  // Painting hundreds of pictures takes long; above 40 the same few return under new names.
  const painted = await Promise.all(Array.from({ length: Math.min(count, 40) }, (_, i) => picture(i)))
  const files = Array.from({ length: count }, (_, i) => (i < painted.length ? painted[i] : new File([painted[i % 40]], `IMG_${5000 + i}.CR3`)))
  const ids = await roll.add(files)
  while (roll.photos.some(p => p.status === 'decoding')) await new Promise(r => setTimeout(r, 50))
  // A second film further down the roll, so that the strips change their edge print.
  for (const [i, id] of ids.entries()) {
    const photo = roll.photos.find(p => p.id === id)!
    if (i >= 14 && i < 22) photo.recipe = { ...photo.recipe, filmId: 'ilford-hp5-plus' }
    if (i < 9) photo.developed = true
  }
  if (query.get('state') === 'errors') {
    const broken = roll.photos[3]
    broken.status = 'error'
    broken.error = `${broken.fileName} is damaged and cannot be read. Copy it from the camera again.`
    roll.photos[7].status = 'decoding'
    roll.photos[7].progress = 0.4
  }
}
document.body.dataset.ready = 'yes'
Object.assign(window, { roll, table })
