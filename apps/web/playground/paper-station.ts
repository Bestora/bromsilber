/**
 * The Paper station by itself, with a painted roll instead of the stores.
 * Query: lang=de, theme=safelight, stage=off (panel only), nophoto, undeveloped, and any print setting, e.g. layout=contact&border=film.
 */
import { createPinia } from 'pinia'
import { computed, createApp, h, ref } from 'vue'
import '../src/styles/index.css'
import { i18n, setLanguage } from '../src/i18n.ts'
import PaperPanel from '../src/components/panels/PaperPanel.vue'
import PaperStage from '../src/components/print/PaperStage.vue'
import { PRINT_SOURCE, type PrintSource, type SourceFrame } from '../src/components/print/source.ts'
import { setup } from '../src/components/print/station.ts'
import { UiToast } from '../src/components/ui/index.ts'
import { paintScene } from '../src/engine/fake.ts'
import type { OutputImage } from '@bromsilber/engine/types/image'

const query = new URLSearchParams(location.search)
const language = query.get('lang')
if (language === 'de' || language === 'en') setLanguage(language)
if (query.get('theme')) document.documentElement.dataset.theme = query.get('theme')!
for (const [key, value] of query) {
  const target = setup as unknown as Record<string, unknown>
  if (key in target) target[key] = typeof target[key] === 'number' ? Number(value) : typeof target[key] === 'boolean' ? value === '1' : value
}
if (query.get('medium')) setup.media = { ...setup.media, [setup.printerId]: query.get('medium')! }

type Scene = Parameters<typeof paintScene>[0]
const SCENES: Scene[] = ['landscape', 'portrait', 'night', 'landscape', 'chart', 'landscape', 'portrait']

/** A painted scene with a little grain, so that previews look like photographs and not like flat shapes. */
function scene(kind: Scene, width: number, height: number): HTMLCanvasElement {
  const canvas = paintScene(kind, width, height)
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  const image = context.getImageData(0, 0, canvas.width, canvas.height)
  let seed = 7
  for (let i = 0; i < image.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const noise = (seed / 2 ** 32 - 0.5) * 22
    for (let c = 0; c < 3; c++) image.data[i + c] = image.data[i + c]! + noise
  }
  context.putImageData(image, 0, 0)
  return canvas
}

function pixels(canvas: HTMLCanvasElement): OutputImage {
  const { data, width, height } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
  return { width, height, channels: 4, data, colorSpace: 'srgb' }
}

const frames = ref<SourceFrame[]>([])
const photo = ref(query.has('nophoto') ? undefined : {
  id: 'p12', fileName: 'IMG_4821.CR3', frame: 12, width: 6000, height: 4000,
})

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const source: PrintSource = {
  photo: computed(() => photo.value),
  frames: computed(() => (photo.value ? frames.value : [])),
  filmName: computed(() => 'Portra 400'),
  format: computed(() => '35mm'),
  pushStops: computed(() => 0),
  revision: computed(() => photo.value?.id ?? ''),
  preview: async (maxSide) => pixels(scene('landscape', Math.min(maxSide, 1500), Math.round(Math.min(maxSide, 1500) / 1.5))),
  async full(maxSide, onProgress, signal) {
    for (let i = 1; i <= 4; i++) {
      await wait(60)
      signal.throwIfAborted()
      onProgress(i / 4)
    }
    return pixels(scene('landscape', maxSide, Math.round(maxSide / 1.5)))
  },
  async exportFile(options, onProgress, signal) {
    for (let i = 1; i <= 20; i++) {
      await wait(100)
      signal.throwIfAborted()
      onProgress(i / 20)
    }
    return new Promise((resolve) => scene('landscape', 1500, 1000).toBlob((b) => resolve(b!), `image/${options.format === 'jpeg' ? 'jpeg' : 'png'}`))
  },
}

async function roll() {
  const out: SourceFrame[] = []
  for (let i = 0; i < 17; i++) {
    const canvas = scene(SCENES[i % SCENES.length]!, 480, 320)
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.9))
    out.push({ id: `p${i + 1}`, frame: i + 1, thumbnailUrl: URL.createObjectURL(blob), developed: !query.has('undeveloped') || i < 14 })
  }
  frames.value = out
}
void roll()

const withStage = query.get('stage') !== 'off'

createApp({
  render: () => h('div', { class: ['play', { solo: !withStage }] }, [
    withStage ? h('section', { class: 'picture' }, [h(PaperStage, null, { default: () => h('p', { class: 'viewer' }, 'The photo viewer sits here.') })]) : null,
    h('aside', { class: 'controls' }, [h(PaperPanel)]),
    h(UiToast),
  ]),
}).use(createPinia()).use(i18n).provide(PRINT_SOURCE, source).mount('#app')

const style = document.createElement('style')
style.textContent = `
.play { display: grid; grid-template-columns: minmax(0, 1fr) var(--panel-width); grid-template-rows: minmax(0, 1fr); height: 100dvh; }
.solo { grid-template-columns: var(--panel-width); justify-content: end; }
.picture { min-width: 0; min-height: 0; }
.controls { min-height: 0; overflow-y: auto; background: var(--panel); border-left: 1px solid var(--groove); }
.viewer { display: grid; place-items: center; height: 100%; }
@media (max-width: 959px) {
  .play { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1.1fr) minmax(0, 1fr); }
  .solo { grid-template-rows: minmax(0, 1fr); }
  .controls { border-left: 0; border-top: 1px solid var(--groove); }
}
`
document.head.append(style)
