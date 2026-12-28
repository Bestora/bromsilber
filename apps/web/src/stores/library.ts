import type { FilmIssue } from '@bromsilber/engine/contracts'
import { validateFilm } from '@bromsilber/engine/film/validate'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { defineStore, getActivePinia } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { builtInDevelopers, builtInFilms, builtInPapers, builtInScanners } from './data.ts'
import { filmShapeProblem, uniqueId, withSafePackaging } from './filmFile.ts'
import { copy } from './recipe.ts'
import { local, parse, services } from './services.ts'
import { message } from './text.ts'

const FAVOURITES_KEY = 'bromsilber.favourites'
const MAX_FILE_BYTES = 4 * 1024 * 1024

export const useLibrary = defineStore('library', () => {
  const { storage } = services
  const own = shallowRef<FilmStock[]>([])
  const builtIn = new Map(builtInFilms.map(f => [f.id, f]))

  const loaded = storage
    .all<FilmStock>('films')
    .then(stored => void (own.value = byName([...own.value, ...stored.filter(s => !own.value.some(o => o.id === s.id))])))
    .catch(error => console.warn('own films could not be read', error))

  const byName = (films: FilmStock[]) => films.sort((a, b) => a.name.localeCompare(b.name))

  const films = computed(() => [...builtInFilms, ...own.value])
  const byId = computed(() => new Map(films.value.map(f => [f.id, f])))
  const film = (id: string) => byId.value.get(id)
  const isOwn = (id: string) => own.value.some(f => f.id === id)

  const favourites = ref(parse<string[]>(local.get(FAVOURITES_KEY), []))
  function toggleFavourite(id: string): void {
    favourites.value = favourites.value.includes(id) ? favourites.value.filter(f => f !== id) : [...favourites.value, id]
    local.set(FAVOURITES_KEY, JSON.stringify(favourites.value))
  }

  async function keep(stock: FilmStock): Promise<string> {
    await storage.put('films', stock.id, stock)
    own.value = byName([...own.value.filter(f => f.id !== stock.id), stock])
    return stock.id
  }

  /** A free id for a new film. Asks the storage too: another tab may have saved films since this one read them. */
  async function freeId(wanted: string): Promise<string> {
    const stored = new Set((await storage.all<FilmStock>('films')).map(f => f.id))
    return uniqueId(wanted, id => builtIn.has(id) || isOwn(id) || stored.has(id))
  }

  /** Saving an own film again replaces it; anything else gets an id nobody has. */
  async function saveFilm(stock: FilmStock): Promise<string> {
    await loaded
    const next = copy(stock)
    if (!isOwn(next.id)) next.id = await freeId(next.id || next.name)
    return keep(next)
  }

  async function deleteFilm(id: string): Promise<void> {
    await loaded
    if (!isOwn(id)) return
    await storage.delete('films', id)
    own.value = own.value.filter(f => f.id !== id)
    if (favourites.value.includes(id)) toggleFavourite(id)
  }

  function validate(stock: FilmStock): FilmIssue[] {
    try {
      return validateFilm(copy(stock))
    } catch (error) {
      return [{ severity: 'error', path: '', message: error instanceof Error ? error.message : String(error) }]
    }
  }

  /** An imported film never replaces one that is already there. */
  async function importFilm(file: File): Promise<string> {
    await loaded
    const name = file.name
    let content: unknown
    try {
      if (file.size > MAX_FILE_BYTES) throw new Error('too large')
      content = JSON.parse(await file.text())
    } catch {
      throw new Error(message('filmFile', { name }))
    }
    const missing = filmShapeProblem(content)
    if (missing) throw new Error(message('filmShape', { name, detail: missing }))
    const stock = withSafePackaging(content as FilmStock)
    const wrong = validate(stock).find(issue => issue.severity === 'error')
    if (wrong) throw new Error(message('filmInvalid', { name, detail: wrong.message }))
    return keep({ ...stock, id: await freeId(stock.id) })
  }

  function exportFilm(id: string): Blob {
    const stock = film(id)
    if (!stock) throw new Error(message('unknownFilm', { detail: id }))
    return new Blob([JSON.stringify(stock, null, 2) + '\n'], { type: 'application/json' })
  }

  /* Papers, scanners and developers are only built in. */
  const papers = computed(() => builtInPapers)
  const scanners = computed(() => builtInScanners)
  const developers = computed(() => builtInDevelopers)

  loading.set(getActivePinia()!, loaded)

  return { films, papers, scanners, developers, film, isOwn, favourites, toggleFavourite, saveFilm, deleteFilm, importFilm, exportFilm, validate }
})

/* Own films arrive from storage a moment after the store exists. The wait is not a member of the contract. */
const loading = new WeakMap<object, Promise<void>>()
/** Resolves once own films are in the library. */
export function libraryReady(): Promise<void> {
  useLibrary()
  return loading.get(getActivePinia()!) ?? Promise.resolve()
}
