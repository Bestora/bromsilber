/** Small test pictures of several films, rendered one after the other so that the photo on screen keeps priority. */
import { onScopeDispose, shallowReactive, watch } from 'vue'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { DeepPartial } from '../../contracts.ts'
import type { Recipe } from '@bromsilber/engine/types/recipe'
import { engine } from '../../engine/client.ts'

export interface SampleJob {
  films: FilmStock[]
  scene: 'current' | 'portrait' | 'landscape'
  width: number
  height: number
  /** Settings of the photo, or what they become on each film. */
  recipe?: DeepPartial<Recipe> | ((film: FilmStock) => DeepPartial<Recipe>)
  /** Changes when the pictures have to be made again. */
  key: string
}

export type Sample = ImageBitmap | 'failed'

/** Wait until the person stops changing things before spending the graphics processor on test pictures. */
const SETTLE_MS = 250

/** Test pictures by film id. The bitmaps belong to this list: it closes them when they are replaced or no longer wanted. */
export function useSamples(job: () => SampleJob) {
  const samples = shallowReactive(new Map<string, Sample>())
  let run = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  /** Key of the pictures that are all there. */
  let made: string | undefined

  const close = (sample: Sample | undefined) => {
    if (sample && sample !== 'failed') sample.close()
  }
  function put(id: string, picture: Sample): void {
    const old = samples.get(id)
    samples.set(id, picture)
    if (old !== picture) close(old)
  }

  async function render(ticket: number, { films, scene, width, height, recipe, key }: SampleJob) {
    let complete = true
    for (const film of films) {
      if (ticket !== run) return
      let picture: Sample | undefined
      try {
        picture = await engine.sample(film, { scene, width, height, recipe: typeof recipe === 'function' ? recipe(film) : recipe })
      } catch {
        picture = 'failed'
      }
      if (ticket !== run) return close(picture)
      // Undefined: the engine has no photo yet or a newer request is on its way. Not done, so ask again next time.
      if (!picture || picture === 'failed') complete = false
      if (picture) put(film.id, picture)
    }
    if (complete) made = key
  }

  watch(
    () => job().key,
    () => {
      clearTimeout(timer)
      const ticket = ++run
      const wanted = job()
      if (wanted.key === made) return
      for (const [id, sample] of samples) {
        if (wanted.films.some(f => f.id === id)) continue
        close(sample)
        samples.delete(id)
      }
      timer = setTimeout(() => void render(ticket, wanted), samples.size ? SETTLE_MS : 0)
    },
    { immediate: true },
  )
  onScopeDispose(() => {
    run++
    clearTimeout(timer)
    for (const sample of samples.values()) close(sample)
    samples.clear()
  })

  return samples
}
