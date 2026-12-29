/** The open photo on other films, exactly as it will be when one of them is loaded: for tiles, for the contact sheet and for finding a film. */
import { computed } from 'vue'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { FORMAT_MM, mainFormat, type Recipe } from '@bromsilber/engine/types/recipe'
import type { DeepPartial } from '../../contracts.ts'
import { useDarkroom } from '../../stores/darkroom.ts'
import { useLibrary } from '../../stores/library.ts'
import { mergeRecipe } from '../../stores/recipe.ts'
import { useRoll } from '../../stores/roll.ts'
import { aspectOf } from '../roll/layout.ts'

export function usePhotoOnFilm() {
  const darkroom = useDarkroom()
  const library = useLibrary()
  const roll = useRoll()

  /** Without a photo a test picture stands in for it. */
  const scene = computed(() => (roll.current ? 'current' : 'portrait'))
  /** The photo is in the engine; before that there is nothing to develop. */
  const ready = computed(() => !roll.current || !['new', 'decoding', 'error'].includes(roll.current.status))

  /** Width over height of the picture on the loaded film. */
  const aspect = computed(() => {
    const photo = roll.current
    if (!photo || !darkroom.recipe) return 3 / 2
    return Math.min(2, Math.max(0.5, aspectOf({ width: photo.width, height: photo.height, developed: true, recipe: darkroom.recipe })))
  })

  /** What the settings of the photo become on this film. A square film would show another part of it: it keeps the frame of the others. */
  function recipeOn(film: FilmStock): DeepPartial<Recipe> {
    const recipe = darkroom.recipe
    if (!recipe) return {}
    const onFilm = mergeRecipe(recipe, { filmId: film.id }, { film: library.film, papers: library.papers })
    const [long, short] = FORMAT_MM[mainFormat(film)]
    return long / short < 1.2 ? { ...onFilm, frame: recipe.frame } : onFilm
  }

  /** Changes when the pictures on all films have to be made again. */
  const key = computed(() => JSON.stringify([ready.value, roll.currentId, darkroom.recipe]))

  /** Pixels for a picture whose longer side has this many. */
  const sized = (long: number): { width: number; height: number } => ({
    width: Math.round(aspect.value >= 1 ? long : long * aspect.value),
    height: Math.round(aspect.value >= 1 ? long / aspect.value : long),
  })

  return { scene, ready, aspect, recipeOn, key, sized }
}
