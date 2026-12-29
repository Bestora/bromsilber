/**
 * Switching between scan, darkroom print and looking at the film. The store starts a new mode from its defaults, so what was
 * set before is remembered here per photo and handed back: trying the darkroom must not throw the scan settings away.
 */
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { PaperStock } from '@bromsilber/engine/types/paper'
import type { Recipe } from '@bromsilber/engine/types/recipe'
import { papersFor, type OutputMode } from '../../stores/recipe.ts'

type Output = Recipe['output']

/** The papers that can print this negative, the usual ones for it first. */
export function negativePapers(film: FilmStock, papers: PaperStock[]): PaperStock[] {
  const cine = film.process.id.startsWith('ECN')
  // Motion picture negative is made for print film, stills negative for paper: what belongs to the film stands first.
  const rank = (p: PaperStock) => Number((p.kind === 'print-film') !== cine)
  // `papersFor` already leaves out the positive-working papers, which print slides.
  return papersFor(film, papers).sort((a, b) => rank(a) - rank(b))
}

export const isSlide = (film: FilmStock): boolean => film.kind.endsWith('reversal')

/** A slide is a positive already: there is nothing to print. A negative can be printed once there is a paper for it. */
export function modesFor(film: FilmStock, papers: PaperStock[]): OutputMode[] {
  if (isSlide(film)) return film.process.id === 'instant' ? ['direct', 'scan'] : ['scan', 'direct']
  return negativePapers(film, papers).length ? ['scan', 'print', 'direct'] : ['scan', 'direct']
}

export function createModeMemory() {
  const byPhoto = new Map<string, Partial<Record<OutputMode, Output>>>()
  return {
    /** The patch that switches `output` to `mode`. */
    switchTo(photoId: string, output: Output, mode: OutputMode, film: FilmStock, papers: PaperStock[]): Output {
      const memory = byPhoto.get(photoId) ?? {}
      byPhoto.set(photoId, memory)
      memory[output.mode] = JSON.parse(JSON.stringify(output)) as Output
      const known = memory[mode]
      // A paper remembered from another film may not print this one.
      if (known && (known.mode !== 'print' || negativePapers(film, papers).some(p => p.id === known.paperId))) return known
      // Only the mode: the store fills in the defaults for this film.
      return { mode } as Output
    },
  }
}

/** For this visit and every photo: it outlives the panel, which is gone as soon as another station is open. */
export const modeMemory = createModeMemory()
