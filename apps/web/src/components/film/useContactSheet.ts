/**
 * Pictures of one photo on very many films. Two hundred of them would take a phone minutes and most of its memory, so only those that can
 * be seen are developed, one after the other, and those seen longest ago are given back.
 */
import { onScopeDispose, shallowReactive, watch } from 'vue'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { Recipe } from '@bromsilber/engine/types/recipe'
import type { DeepPartial } from '../../contracts.ts'
import { engine } from '../../engine/client.ts'
import type { Sample } from './useSamples.ts'

export interface SheetJob {
  /** Films that can be seen, the most urgent first. */
  films: readonly FilmStock[]
  scene: 'current' | 'portrait' | 'landscape'
  width: number
  height: number
  recipe: (film: FilmStock) => DeepPartial<Recipe>
  /** Changes when every picture has to be made again. Undefined: there is nothing to develop, or nobody is looking. */
  key: string | undefined
}

/** Pictures that stay around, for the way back up. */
export const KEEP = 48

export function useContactSheet(job: () => SheetJob) {
  const samples = shallowReactive(new Map<string, Sample>())
  /** When each picture was last on screen. */
  const seen = new Map<string, number>()
  let clock = 0
  let key: string | undefined
  let working = false

  const close = (sample: Sample | undefined) => {
    if (sample && sample !== 'failed') sample.close()
  }
  function drop(id: string) {
    close(samples.get(id))
    samples.delete(id)
    seen.delete(id)
  }
  const clear = () => [...samples.keys()].forEach(drop)

  function tidy(films: readonly FilmStock[]) {
    const inView = new Set(films.map(film => film.id))
    const old = [...samples.keys()].filter(id => !inView.has(id)).sort((a, b) => (seen.get(a) ?? 0) - (seen.get(b) ?? 0))
    for (const id of old) {
      if (samples.size <= KEEP) return
      drop(id)
    }
  }

  async function work() {
    if (working) return
    working = true
    for (;;) {
      const { films, scene, width, height, recipe } = job()
      const now = key
      const film = now === undefined ? undefined : films.find(f => !samples.has(f.id))
      if (!film) break
      let picture: Sample | undefined
      try {
        picture = await engine.sample(film, { scene, width, height, recipe: recipe(film) })
      } catch {
        picture = 'failed'
      }
      // The photo was changed meanwhile, or the shelf closed: this picture is of no use any more.
      if (key !== now) {
        close(picture)
        continue
      }
      // The engine has no photo yet. Whatever changes that also changes the key.
      if (!picture) break
      samples.set(film.id, picture)
      seen.set(film.id, ++clock)
      tidy(job().films)
    }
    working = false
  }

  watch(() => job().key, next => {
    clear()
    key = next
    void work()
  }, { immediate: true })
  watch(() => job().films, films => {
    clock++
    for (const film of films) if (samples.has(film.id)) seen.set(film.id, clock)
    void work()
  })
  onScopeDispose(() => {
    key = undefined
    clear()
  })

  return samples
}
