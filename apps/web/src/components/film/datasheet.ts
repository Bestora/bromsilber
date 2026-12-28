/** What the manufacturer published about a film, and what had to be filled in for the simulation. No Vue, no DOM. */
import type { Datasheet as Measurements } from '@bromsilber/engine/film/fit'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { CurveSeries } from '../graphs/types.ts'

/** A datasheet file as far as this panel reads it; the sources are not the fit's business. */
export type Datasheet = Measurements & { sources?: { title: string; url: string }[] }

const files = import.meta.glob<Datasheet>('../../../../../data/datasheets/*.json', { import: 'default' })

/** The datasheets a film names. Each is fetched when somebody asks for it. */
export async function loadSheets(film: FilmStock | undefined): Promise<Datasheet[]> {
  const wanted = film?.provenance?.datasheets ?? []
  const found = await Promise.all(wanted.map(id => Object.entries(files).find(([path]) => path.endsWith(`/${id}.json`))?.[1]()))
  return found.filter(sheet => sheet !== undefined)
}

/** The sheet the film was fitted to. A film built from another one has no published numbers of its own. */
export const ownSheet = (film: FilmStock, sheets: Datasheet[]): Datasheet | undefined =>
  film.provenance?.origin === 'fitted' ? sheets.find(sheet => sheet.id === film.provenance?.datasheets?.[0]) : undefined

/** How far the measurements behind a film can be trusted, if its file says so. */
export function trustOf(film: FilmStock): 'low' | 'medium' | 'high' | undefined {
  const value = (film.provenance as { confidence?: unknown } | undefined)?.confidence
  return value === 'low' || value === 'medium' || value === 'high' ? value : undefined
}

export type Estimate = 'curves' | 'sensitivity' | 'sensitivityBorrowed' | 'dyes' | 'grainIndex' | 'grain' | 'crystals'

/** What of the simulated film does not come from its datasheet. Follows the rules of the fit (engine/film/fit.ts). */
export function estimatesOf(sheet: Datasheet): Estimate[] {
  const quality: Record<string, string | undefined> = sheet.quality ?? {}
  const colour = !sheet.kind.startsWith('bw')
  const dyes = sheet.dyeDensity
  const list: Estimate[] = []
  if (quality.curves === 'estimated') list.push('curves')
  if (!colour && !sheet.spectralSensitivity?.pan) list.push('sensitivityBorrowed')
  else if (quality.spectralSensitivity === 'estimated') list.push('sensitivity')
  if (colour && (quality.dyeDensity === 'estimated' || !(dyes?.cyan && dyes.magenta && dyes.yellow))) list.push('dyes')
  if (sheet.granularity?.rms == null) list.push(sheet.granularity?.printGrainIndex ? 'grainIndex' : 'grain')
  else if (quality.granularity === 'estimated') list.push('grain')
  // No manufacturer publishes these.
  list.push('crystals')
  return list
}

/** Stops the published exposure axis was moved by so that the curves give the box speed; 0 if it stands as printed. */
export function axisStops(film: FilmStock): number {
  const moved = /Exposure axis moved by (-?\d+(?:\.\d+)?) log H/.exec(film.provenance?.notes ?? '')
  return moved ? Number(moved[1]) / Math.log10(2) : 0
}

const CHANNELS = ['red', 'green', 'blue'] as const

/**
 * The published characteristic curves as graph lines, on the exposure axis the fit compared them on. The fitting code is
 * only fetched here: nothing else in the app needs it.
 */
export async function publishedCurves(film: FilmStock, sheet: Datasheet, name: (channel: 'red' | 'green' | 'blue' | 'visual') => string): Promise<CurveSeries[]> {
  const { measureFit } = await import('@bromsilber/engine/film/fit')
  const fit = measureFit(film, sheet)
  return fit.published.map((density, i) => {
    const channel = fit.published.length === 1 ? 'visual' : CHANNELS[i]!
    return { id: channel, label: name(channel), points: density.map((d, k): [number, number] => [fit.logH[k]!, d]) }
  })
}
