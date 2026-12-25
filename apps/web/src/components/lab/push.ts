/** How much a push of one stop does with and without the wait at the start of development. */
import { compileFilm } from '@bromsilber/engine/film/compile'
import type { FilmStock } from '@bromsilber/engine/types/film'

/** Development with one stop of push, as a multiple of standard development. */
export function pushReach(film: FilmStock): number {
  // Only the clock is asked for, so the crystals are left out: compiling them takes a while.
  const reach = (pushStops: number) =>
    compileFilm({ ...film, emulsions: [] }, { development: { pushStops, celsiusOffset: 0, agitation: 'normal' }, shutterS: 0 }).development.time
  return reach(1) / reach(0)
}
