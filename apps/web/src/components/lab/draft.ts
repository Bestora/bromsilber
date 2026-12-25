/** The film on the bench: one per app session, kept across reloads, with its own undo history. */
import { computed, ref, watch } from 'vue'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { benchCopy, clone } from './film.ts'
import { createHistory } from './history.ts'
import { TEMPLATES } from './templates.ts'

const STORAGE = 'bromsilber.lab.draft'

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

function create(initial: FilmStock) {
  const history = createHistory<FilmStock>(initial)
  /** JSON of the film as it was last saved or loaded, to tell whether there are changes to lose. */
  const clean = ref(JSON.stringify(initial))
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(history.present, film => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE, JSON.stringify(film))
      } catch {
        // Full or unavailable storage only costs the reload comfort.
      }
    }, 400)
  })
  return {
    film: history.present,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    dirty: computed(() => JSON.stringify(history.present.value) !== clean.value),
    set: (next: FilmStock, commit = true) => history.set(next, commit),
    commit: () => history.commit(),
    undo: () => history.undo(),
    redo: () => history.redo(),
    /** Put another film on the bench. Undo brings the previous one back. */
    load(film: FilmStock) {
      const next = clone(film)
      history.set(next)
      clean.value = JSON.stringify(next)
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
