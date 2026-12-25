/**
 * The Expose and Develop panels with the real stores, the pretend engine and real characteristic curves.
 * ?station=expose|develop &empty=1 &film=<id> &lang=de &shutter=30 &push=1 &filter=wratten_25 &developer=<id> &white=film
 */
import { createPinia } from 'pinia'
import { createApp, defineComponent, h, onMounted, ref, watch } from 'vue'
import '../src/styles/index.css'

const query = new URLSearchParams(location.search)
// The engine client looks at the address when it is first imported.
if (!query.has('fake')) history.replaceState(null, '', `${location.pathname}?${[...query, ['fake', '1']].map(p => p.join('=')).join('&')}`)

const [{ i18n, setLanguage }, { engine }, { useDarkroom }, { useRoll }, { useLibrary }, { compileFilm }, { filmCurves }] = await Promise.all([
  import('../src/i18n.ts'),
  import('../src/engine/client.ts'),
  import('../src/stores/darkroom.ts'),
  import('../src/stores/roll.ts'),
  import('../src/stores/library.ts'),
  import('@bromsilber/engine/film/compile'),
  import('@bromsilber/engine/film/curves'),
])
const [{ default: ExposePanel }, { default: DevelopPanel }] = await Promise.all([
  import('../src/components/panels/ExposePanel.vue'),
  import('../src/components/panels/DevelopPanel.vue'),
])
setLanguage(query.get('lang') === 'de' ? 'de' : 'en')

/** A landscape with a sky, a sunlit field, a dark wood and a grey card: enough tones for the histogram. */
async function scene(): Promise<File> {
  const canvas = Object.assign(document.createElement('canvas'), { width: 900, height: 600 })
  const c = canvas.getContext('2d')!
  const block = (color: string, ...points: number[]) => {
    c.fillStyle = color
    c.beginPath()
    for (let i = 0; i < points.length; i += 2) c[i ? 'lineTo' : 'moveTo'](points[i], points[i + 1])
    c.fill()
  }
  const sky = c.createLinearGradient(0, 0, 0, 340)
  sky.addColorStop(0, '#6f93c4')
  sky.addColorStop(1, '#d9e2ec')
  c.fillStyle = sky
  c.fillRect(0, 0, 900, 600)
  block('#f4f1ea', 520, 120, 600, 80, 700, 100, 760, 140, 560, 150)
  block('#59636d', 0, 340, 180, 230, 330, 320, 520, 250, 900, 350, 900, 420, 0, 420)
  block('#232b1e', 0, 370, 90, 300, 170, 380, 260, 320, 360, 420, 360, 480, 0, 480)
  block('#b39a55', 0, 440, 900, 390, 900, 600, 0, 600)
  block('#7c6a36', 0, 540, 900, 470, 900, 600, 0, 600)
  block('#111111', 610, 470, 700, 470, 700, 560, 610, 560)
  block('#767676', 700, 470, 790, 470, 790, 560, 700, 560)
  for (let i = 0; i < 14000; i++) {
    c.fillStyle = i % 2 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.1)'
    c.fillRect((i * 193.7) % 900, 380 + ((i * 71.3) % 220), 2, 2)
  }
  const blob = await new Promise<Blob>(done => canvas.toBlob(b => done(b!), 'image/jpeg', 0.92))
  return new File([blob], 'landscape.jpg', { type: 'image/jpeg' })
}

const App = defineComponent(() => {
  const darkroom = useDarkroom()
  const roll = useRoll()
  const library = useLibrary()
  const station = ref(query.get('station') === 'develop' ? 'develop' : 'expose')
  const picture = ref<HTMLCanvasElement>()

  // Real curves from the film model instead of the pretend ones.
  engine.curves = async film => {
    const stock = film ?? darkroom.film!
    const recipe = darkroom.recipe!
    const developerId = film ? film.process.developer : recipe.development.developerId
    return filmCurves(
      compileFilm(stock, {
        development: film ? { pushStops: 0, celsiusOffset: 0, agitation: 'normal' } : recipe.development,
        developer: stock.kind.startsWith('bw') ? library.developers.find(d => d.id === developerId) : undefined,
        shutterS: (film ? undefined : recipe.exposure.shutterS) ?? 1 / 125,
      }),
      '35mm',
    )
  }

  async function draw() {
    if (!roll.current || !picture.value) return
    const found = await engine.preview({ maxWidth: 900, maxHeight: 600 })
    if (!found || !picture.value) return
    picture.value.width = found.bitmap.width
    picture.value.height = found.bitmap.height
    picture.value.getContext('2d')!.drawImage(found.bitmap, 0, 0)
  }

  onMounted(async () => {
    if (query.has('empty')) return void (document.body.dataset.ready = 'true')
    const [id] = await roll.add([await scene()])
    await roll.open(id)
    const until = () => new Promise<void>(done => {
      const stop = watch(() => darkroom.suggestedEv && roll.current?.status === 'ready', ready => ready && (queueMicrotask(() => stop()), done()), { immediate: true })
      setTimeout(done, 3000)
    })
    await until()
    const film = library.film(query.get('film') ?? '') ?? library.film('kodak-portra-400') ?? library.films[0]
    darkroom.change({ filmId: film.id })
    const exposure = {
      ...(query.has('shutter') ? { shutterS: Number(query.get('shutter')) } : {}),
      ...(query.has('filter') ? { filterId: query.get('filter')! } : {}),
      ...(query.has('white') ? { white: query.get('white') as 'film' } : {}),
      ...(query.has('ev') ? { ev: Number(query.get('ev')) } : {}),
    }
    const development = {
      ...(query.has('push') ? { pushStops: Number(query.get('push')) } : {}),
      ...(query.has('developer') ? { developerId: query.get('developer')! } : {}),
      ...(query.has('celsius') ? { celsiusOffset: Number(query.get('celsius')) } : {}),
      ...(query.has('agitation') ? { agitation: query.get('agitation') as 'stand' } : {}),
      ...(query.has('bleach') ? { bleachBypass: Number(query.get('bleach')) } : {}),
    }
    darkroom.change({ exposure, development })
    await draw()
    watch(() => darkroom.recipe, () => void draw())
    document.body.dataset.ready = 'true'
  })

  return () =>
    h('div', { class: 'play' }, [
      h('div', { class: 'play-picture' }, [h('canvas', { ref: picture })]),
      h('div', { class: 'play-panel' }, [
        h('nav', { class: 'play-tabs' }, ['expose', 'develop'].map(name =>
          h('button', { 'aria-pressed': station.value === name, onClick: () => (station.value = name) }, name),
        )),
        h(station.value === 'expose' ? ExposePanel : DevelopPanel),
      ]),
    ])
})

const style = document.createElement('style')
style.textContent = `
  .play { display: grid; grid-template-columns: minmax(0, 1fr) var(--panel-width); height: 100dvh; }
  .play-picture { display: grid; place-items: center; padding: var(--s6); min-height: 0; }
  .play-picture canvas { max-width: 100%; max-height: 100%; }
  .play-panel { overflow-y: auto; background: var(--panel); border-left: 1px solid var(--groove); min-height: 0; }
  .play-tabs { display: flex; gap: 2px; padding: var(--s2) var(--s4); border-bottom: 1px solid var(--groove); }
  .play-tabs button { flex: 1; min-height: var(--target); border: 0; border-radius: var(--radius); background: transparent; }
  .play-tabs button[aria-pressed='true'] { background: var(--ink); color: var(--ink-inverse); }
  @media (max-width: 959px) {
    .play { grid-template-columns: minmax(0, 1fr); grid-template-rows: 34dvh minmax(0, 1fr); }
    .play-picture { padding: var(--s2); }
    .play-panel { border-left: 0; }
  }
`
document.head.append(style)
createApp(App).use(createPinia()).use(i18n).mount('#app')
