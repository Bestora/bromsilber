/**
 * Built-in films, papers, scanners and developers: the JSON files of the repository, bundled. Globbed, so that a new file is
 * picked up without a change here.
 */
import type { FilmSetup, Scanner } from '@bromsilber/engine/contracts'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { PaperStock } from '@bromsilber/engine/types/paper'
import type { Developer, Recipe } from '@bromsilber/engine/types/recipe'

type Modules = Record<string, unknown>

/** Files hold one object or a list of them; everything without the expected schema is left out. */
export function collect<T extends { schema: string; id: string; name: string }>(modules: Modules, schema: string): T[] {
  const byId = new Map<string, T>()
  for (const path of Object.keys(modules).sort()) {
    const content = modules[path]
    for (const item of (Array.isArray(content) ? content : [content]) as T[])
      if (item?.schema === schema && item.id) byId.set(item.id, item)
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export const builtInFilms = collect<FilmStock>(import.meta.glob('../../../../data/films/**/*.json', { eager: true, import: 'default' }), 'film/1')
export const builtInPapers = collect<PaperStock>(import.meta.glob('../../../../data/papers/**/*.json', { eager: true, import: 'default' }), 'paper/1')
export const builtInScanners = collect<Scanner>(import.meta.glob('../../../../data/scanners/*.json', { eager: true, import: 'default' }), 'scanner/1')
export const builtInDevelopers = collect<Developer>(import.meta.glob('../../../../data/developers/**/*.json', { eager: true, import: 'default' }), 'developer/1')

/** A film and recipe together with the paper, scanner and developer the recipe names. */
export function setupFor(film: FilmStock, recipe: Recipe): FilmSetup {
  const { output, development } = recipe
  return {
    film,
    recipe,
    paper: output.mode === 'print' ? builtInPapers.find(p => p.id === output.paperId) : undefined,
    scanner: output.mode === 'scan' ? builtInScanners.find(s => s.id === output.scannerId) : undefined,
    developer: builtInDevelopers.find(d => d.id === development.developerId),
  }
}
