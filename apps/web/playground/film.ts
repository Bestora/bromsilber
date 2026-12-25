/**
 * Playground for the film parts. Run with `?fake` (no film simulation) and `&view=panel | shelf | details | boxes`.
 * `&film=<id>` picks the film, `&empty` starts without a photo, `&own` adds a film of your own, `&lang=de` switches the language.
 */
import { createPinia } from 'pinia'
import { createApp, h } from 'vue'
import { i18n, setLanguage } from '../src/i18n.ts'
import '../src/styles/index.css'
import FilmBox from '../src/components/film/FilmBox.vue'
import FilmDetails from '../src/components/film/FilmDetails.vue'
import FilmShelf from '../src/components/film/FilmShelf.vue'
import { variationOf } from '../src/components/film/facts.ts'
import FilmPanel from '../src/components/panels/FilmPanel.vue'
import UiToast from '../src/components/ui/UiToast.vue'
import { paintScene } from '../src/engine/fake.ts'
import { useDarkroom } from '../src/stores/darkroom.ts'
import { libraryReady, useLibrary } from '../src/stores/library.ts'
import { useRoll } from '../src/stores/roll.ts'
import { provideServices } from '../src/stores/services.ts'
import { useSettings } from '../src/stores/settings.ts'
import { memoryStorage } from '../src/stores/storage.ts'

const query = new URLSearchParams(location.search)
provideServices({ storage: memoryStorage() })

const pinia = createPinia()
const Root = {
  setup() {
    const library = useLibrary()
    const settings = useSettings()
    const view = query.get('view') ?? 'panel'
    const filmId = query.get('film') ?? library.films[0]!.id
    const page = () => {
      if (view === 'boxes')
        return h('div', { style: 'display:grid;gap:24px;padding:16px' }, [
          h('div', { style: 'display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end' }, library.films.map(film => h(FilmBox, { film, width: 112 }))),
          h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end' }, library.films.slice(0, 24).map(film => h(FilmBox, { film, width: 40 }))),
          h('div', { style: 'display:flex;flex-wrap:wrap;gap:16px;align-items:flex-end' }, [filmId, library.films.at(-1)!.id].map(id => h(FilmBox, { film: library.film(id)!, width: 360 }))),
        ])
      if (view === 'shelf') return h(FilmShelf)
      if (view === 'details') return h('div', { style: 'width:min(400px,100%);padding:16px;background:var(--panel)' }, [h(FilmDetails, { filmId })])
      return h('div', { style: 'display:flex;justify-content:flex-end;min-height:100dvh' }, [
        h('div', { style: 'width:min(340px,100%);background:var(--panel);border-left:1px solid var(--groove)' }, [h(FilmPanel)]),
      ])
    }
    void settings
    return () => [page(), h(UiToast)]
  },
}

async function start() {
  const app = createApp(Root).use(pinia).use(i18n)
  const settings = useSettings(pinia)
  const library = useLibrary(pinia)
  await libraryReady()
  if (query.has('own')) await library.saveFilm(variationOf(library.film('kodak-gold-200') ?? library.films[0]!, 'Grandpa’s holiday gold'))
  settings.language = (query.get('lang') as 'en' | 'de' | null) ?? 'en'
  setLanguage(settings.language)
  if (query.get('theme')) settings.theme = query.get('theme') as 'safelight' | 'grey-card'
  settings.defaultFilmId = query.get('film') ?? (library.film('kodak-portra-400') ? 'kodak-portra-400' : library.films[0]!.id)
  if (!query.has('empty')) {
    const roll = useRoll(pinia)
    const blob = await new Promise<Blob>(done => paintScene('landscape').toBlob(b => done(b!), 'image/jpeg', 0.9))
    const [id] = await roll.add([new File([blob], 'hills.jpg', { type: 'image/jpeg' })])
    await roll.open(id!)
    useDarkroom(pinia).view = 'darkroom'
  }
  app.mount('#app')
}
void start()
