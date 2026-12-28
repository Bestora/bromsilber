/** Loading a film and taking one into the lab: the same from the shelf, the data sheet and the panel. */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { useDarkroom } from '../../stores/darkroom.ts'
import { uniqueId } from '../../stores/filmFile.ts'
import { useLibrary } from '../../stores/library.ts'
import { useSettings } from '../../stores/settings.ts'
import { useToasts } from '../ui/useToasts.ts'
import { variationOf } from './facts.ts'
import { remember } from './recent.ts'

/** The message that offers to take the last load back. */
let undoToast: number | undefined

export function useFilmChoice() {
  const darkroom = useDarkroom()
  const library = useLibrary()
  const settings = useSettings()
  const toasts = useToasts()
  const { t } = useI18n()

  /** Film of the open photo; without a photo the one new photos will get. */
  const loadedId = computed(() => darkroom.recipe?.filmId ?? settings.defaultFilmId)

  /** `announce`: say so with a way back, for places where the picture is not in view. */
  function load(id: string, { announce = false } = {}): void {
    const film = library.film(id)
    if (!film || id === loadedId.value) return
    remember(loadedId.value)
    remember(id)
    if (darkroom.recipe) {
      darkroom.change({ filmId: id }, { label: t('film.undo', { name: film.name }) })
      if (announce) undoToast = toasts.show({ text: t('film.toast.loaded', { name: film.name }), action: { label: t('film.toast.undo'), run: () => darkroom.undo() } })
    } else {
      settings.defaultFilmId = id
      if (announce) toasts.show({ text: t('film.toast.nextPhotos', { name: film.name }) })
    }
  }

  async function openInLab(film: FilmStock): Promise<void> {
    // The lab is a big part of its own; it is only fetched when somebody goes there.
    const { useDraft } = await import('../lab/draft.ts')
    const draft = useDraft()
    const left = draft.load(film)
    darkroom.view = 'lab'
    // The same words and the same way back as inside the lab.
    if (left) toasts.show({ text: t('lab.file.left', { name: left.name }), action: { label: t('lab.file.bringBack'), run: () => draft.set(left) } })
  }

  function makeVariation(film: FilmStock): Promise<void> {
    const copy = variationOf(film, t('film.variationName', { name: film.name }))
    // Saving replaces an own film with the same id: a second variation must not take the place of the first.
    copy.id = uniqueId(copy.id, id => library.film(id) !== undefined)
    return openInLab(copy)
  }

  /** Withdraw that offer, for when the film it would go back to no longer exists. */
  function dropUndo(): void {
    if (undoToast !== undefined) toasts.dismiss(undoToast)
    undoToast = undefined
  }

  return { loadedId, load, openInLab, makeVariation, dropUndo }
}
