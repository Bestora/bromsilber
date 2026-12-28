/** The film on the bench: one per app session, kept across reloads, with its own undo history. */
import { computed, effectScope, ref, watch } from 'vue'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { benchCopy, clone } from './film.ts'
import { createHistory } from './history.ts'
import { TEMPLATES } from './templates.ts'

const STORAGE = 'bromsilber.lab.draft'
/** Set while the film on the bench has changes that were never saved, so that a reload does not forget it. */
const UNSAVED = 'bromsilber.lab.unsaved'

function restore(): FilmStock {
  try {
    const film = JSON.parse(localStorage.getItem(STORAGE) ?? 'null') as FilmStock | null
    if (film?.schema === 'film/1' && film.emulsions?.length) return film
  } catch {
    // Unreadable or private mode: start fresh.
  }
  return benchCopy(TEMPLATES['colour-negative'](), { own: false })
}

let shared: ReturnType<typeof create> | undefined

function wasUnsaved(): boolean {
  try {
    return localStorage.getItem(UNSAVED) === '1'
  } catch {
    return false
  }
}

function create(initial: FilmStock) {
  const history = createHistory<FilmStock>(initial)
  /** JSON of the film as it was last saved or loaded, to tell whether there are changes to lose. */
  const clean = ref(wasUnsaved() ? '' : JSON.stringify(initial))
  const dirty = computed(() => JSON.stringify(history.present.value) !== clean.value)
  let timer: ReturnType<typeof setTimeout> | undefined
  const write = () => {
    clearTimeout(timer)
    timer = undefined
    try {
      localStorage.setItem(STORAGE, JSON.stringify(history.present.value))
      localStorage.setItem(UNSAVED, dirty.value ? '1' : '')
    } catch {
      // Full or unavailable storage only costs the reload comfort.
    }
  }
  // The first to ask is usually the setup of the lab: the watcher must not stop when that component goes.
  effectScope(true).run(() =>
    watch(history.present, () => {
      clearTimeout(timer)
      timer = setTimeout(write, 400)
    }),
  )
  // Reloaded or closed within that moment: write at once.
  globalThis.addEventListener?.('pagehide', () => timer !== undefined && write())
  return {
    film: history.present,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    dirty,
    set: (next: FilmStock, commit = true) => history.set(next, commit),
    commit: () => history.commit(),
    undo: () => history.undo(),
    redo: () => history.redo(),
    /** Put another film on the bench. Undo brings the previous one back; returns it if it was never saved. */
    load(film: FilmStock): FilmStock | undefined {
      const left = dirty.value ? history.present.value : undefined
      const next = clone(film)
      history.set(next)
      clean.value = JSON.stringify(next)
      return left
    },
    markSaved(id: string) {
      const next = { ...history.present.value, id }
      history.present.value = next
      clean.value = JSON.stringify(next)
    },
  }
}

export type Draft = ReturnType<typeof create>
export const useDraft = (): Draft => (shared ??= create(restore()))
export const createDraft = create
