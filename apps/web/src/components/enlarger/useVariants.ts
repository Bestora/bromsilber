/**
 * Test pictures for a list of print settings, rendered one after the other. One at a time on purpose: the engine client
 * drops waiting requests of the same film and size in favour of newer ones.
 */
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import type { PrintSettings, Recipe } from '@bromsilber/engine/types/recipe'
import type { Size } from './areas.ts'
import { useStation } from './useStation.ts'

export function useVariants(request: () => { outputs: PrintSettings[]; size: Size } | undefined) {
  const station = useStation()
  const bitmaps = shallowRef<(ImageBitmap | undefined)[]>([])
  const failure = ref<string>()
  const done = ref(0)
  const total = ref(0)
  let run = 0

  const clear = () => {
    bitmaps.value.forEach(b => b?.close())
    bitmaps.value = []
  }

  async function render() {
    const wanted = request()
    const mine = ++run
    failure.value = undefined
    done.value = 0
    clear()
    const film = station.darkroom.film
    const recipe = station.darkroom.recipe
    if (!wanted || !film || !recipe || !wanted.size.width) return
    total.value = wanted.outputs.length
    bitmaps.value = wanted.outputs.map(() => undefined)
    try {
      for (const [i, output] of wanted.outputs.entries()) {
        // The whole recipe goes along: the engine builds test pictures from the film's defaults otherwise.
        const base = JSON.parse(JSON.stringify(recipe)) as Recipe
        const bitmap = await station.engine.sample(film, { scene: 'current', ...wanted.size, recipe: { ...base, output } })
        if (mine !== run) return bitmap?.close()
        if (!bitmap) throw new Error('')
        const next = [...bitmaps.value]
        next[i] = bitmap
        bitmaps.value = next
        done.value = i + 1
      }
    } catch (error) {
      if (mine === run) failure.value = error instanceof Error ? error.message : String(error)
    }
  }

  watch(() => JSON.stringify(request()), render, { immediate: true })
  onBeforeUnmount(() => {
    run++
    clear()
  })
  return { bitmaps, failure, done, total, retry: render }
}
