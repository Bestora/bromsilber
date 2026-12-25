/** Time, temperature and developer as a darkroom note would give them. The numbers are the engine's own. No DOM. */
import { compileFilm } from '@bromsilber/engine/film/compile'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { Developer, DevelopmentSettings } from '@bromsilber/engine/types/recipe'

/**
 * Minutes on the clock, as the engine simulates them. `developer` undefined: the film's reference developer.
 * The time does not depend on the emulsions, so they are left out: a whole film takes too long to compile for a list of developers.
 */
export function developmentMinutes(film: FilmStock, development: DevelopmentSettings, developer?: Developer): number {
  return compileFilm({ ...film, emulsions: [] }, { development, developer, shutterS: 0 }).development.minutes
}

/** True if nobody published a time for this film in this developer: the engine works one out from the developer's activity. */
export const isEstimated = (film: FilmStock, developer?: Developer): boolean =>
  !!developer && developer.id !== film.process.developer && !developer.times?.[film.id]

/** Developing warmer or colder for the same time acts like this many stops of push (positive) or pull. */
export function temperatureStops(film: FilmStock, celsiusOffset: number): number {
  const normal: DevelopmentSettings = { pushStops: 0, celsiusOffset: 0, agitation: 'normal' }
  const timePerStop = developmentMinutes(film, { ...normal, pushStops: 1 }) / developmentMinutes(film, normal)
  return Math.log(film.process.q10 ** (celsiusOffset / 10)) / Math.log(timePerStop)
}

/** "3:50": minutes and seconds, as on a darkroom timer. */
export function clock(minutes: number): string {
  const seconds = Math.round(minutes * 60)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** Push and pull steps on the dial: half stops, the way labs offer them. */
export const PUSH_STEPS = [-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5, 3]

/** The dial with the current value in it, even if a pasted recipe brought an odd one. */
export function pushSteps(current: number): number[] {
  return PUSH_STEPS.some(s => Math.abs(s - current) < 1e-6) ? PUSH_STEPS : [...PUSH_STEPS, current].sort((a, b) => a - b)
}
