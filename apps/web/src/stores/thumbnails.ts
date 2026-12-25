/**
 * Thumbnails that no longer show their recipe (pasted onto many frames, or a frame left before its picture was done) are rendered
 * again in the background. Rendering one means decoding the file, which keeps the engine busy for seconds: so only one at a time,
 * only while the person is not doing anything, and not at all while developments run or are paused.
 */
import { onScopeDispose, watch, type Ref } from 'vue'
import type { ViewName } from '../contracts.ts'
import { setupFor } from './data.ts'
import { useLibrary } from './library.ts'
import { politeQueue } from './politeQueue.ts'
import { copy } from './recipe.ts'
import { useRoll } from './roll.ts'
import { recipeKey, useRollFiles } from './rollFiles.ts'
import { services } from './services.ts'

export const THUMBNAIL_SIDE = 480
/** How long nobody must have touched anything. In the darkroom the next drag should not have to wait for a file being read. */
export const QUIET_MS = { roll: 1500, darkroom: 6000, lab: 6000 } as const
const BREATH_MS = 1000
const INPUT_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'touchmove'] as const

export function useThumbnailRefresh(view: Ref<ViewName>): void {
  const roll = useRoll()
  const library = useLibrary()
  const files = useRollFiles()
  const engine = services.engine

  let touched = Date.now()
  const input = () => (touched = Date.now())
  const failed = new Set<string>()
  const attempt = (id: string, recipe: number) => `${id} ${recipe}`

  function next(): string | undefined {
    if (globalThis.document?.visibilityState === 'hidden' || roll.queuePaused) return undefined
    if (roll.photos.some(p => p.status === 'decoding' || p.status === 'queued' || p.status === 'developing')) return undefined
    return roll.photos.find(photo => {
      // The darkroom looks after the picture it shows.
      if (photo.status !== 'ready' || !photo.developed || (view.value === 'darkroom' && photo.id === roll.currentId)) return false
      const key = recipeKey(photo.recipe)
      return files.extras.get(photo.id)?.shows !== key && !failed.has(attempt(photo.id, key)) && library.film(photo.recipe.filmId) !== undefined
    })?.id
  }

  const queue = politeQueue({
    next,
    ready: () => Date.now() - touched >= QUIET_MS[view.value] && engine.idle(),
    breathMs: BREATH_MS,
    async run(id) {
      const photo = roll.photos.find(p => p.id === id)
      if (!photo) return
      const recipe = copy(photo.recipe)
      try {
        const file = await files.original(id)
        const film = library.film(recipe.filmId)
        if (!file || !film) throw new Error('nothing to render from')
        const picture = await engine.renderThumbnail({ file: new File([file], photo.fileName), setup: copy(setupFor(film, recipe)), maxSide: THUMBNAIL_SIDE })
        if (roll.photos.some(p => p.id === id)) await files.setThumbnail(photo, picture, recipe)
      } catch (error) {
        failed.add(attempt(id, recipeKey(recipe)))
        throw error
      }
    },
  })

  watch(() => [view.value, roll.queuePaused, roll.currentId, ...roll.photos.flatMap(p => [p.recipe, p.status, p.developed])], () => queue.poke())

  for (const event of INPUT_EVENTS) globalThis.addEventListener?.(event, input, { capture: true, passive: true })
  const wake = () => queue.poke()
  globalThis.document?.addEventListener('visibilitychange', wake)
  onScopeDispose(() => {
    queue.stop()
    for (const event of INPUT_EVENTS) globalThis.removeEventListener?.(event, input, { capture: true })
    globalThis.document?.removeEventListener('visibilitychange', wake)
  })
}
