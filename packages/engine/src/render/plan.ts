/** Everything that follows from a film setup before any pixel is touched: the compiled film and what turns its negative into a picture. */
import { exposeMatrix } from '../color/camera.ts'
import { heldStops } from '../source/lamps.ts'
import type { CompiledFilm, ExposeParams, FilmSetup } from '../contracts.ts'
import { compileFilm } from '../film/compile.ts'
import { developer } from '../film/developers.ts'
import { neutralScale } from '../film/neutral.ts'
import { paper } from '../print/papers.ts'
import { compilePrint, type CompiledPrint } from '../print/compile.ts'
import { compileScan, type ScanProgram } from '../scan/compile.ts'
import { scanner } from '../scan/scanners.ts'
import { filter } from '../spectral/library.ts'
import type { SourceImage } from '../types/image.ts'
import type { DirectSettings } from '../types/recipe.ts'

/** How the negative (or slide) becomes a picture. */
export type Output = { mode: 'scan'; program: ScanProgram } | { mode: 'print'; program: CompiledPrint } | ({ mode: 'direct' } & Pick<DirectSettings, 'view' | 'brightness'>)

export interface Plan {
  setup: FilmSetup
  /** Exposure time on the film the film was compiled for, seconds; 0 if unknown. */
  shutterS: number
  film: CompiledFilm
  /** Identifies everything that changes the compiled film: stock, development, exposure time, lens filter. */
  filmKey: string
  output: Output
  outputKey: string
}

/** Exposure time of a picture: the recipe's, else the camera's. */
export const shutterOf = (setup: FilmSetup, source: SourceImage | undefined): number => setup.recipe.exposure.shutterS ?? source?.exif.shutterS ?? 0

/** Compile a setup. Parts that did not change are taken over from `previous`, so that a moved slider costs next to nothing. */
export function createPlan(setup: FilmSetup, shutterS: number, previous?: Plan): Plan {
  const { film: stock, recipe } = setup
  const { development, exposure } = recipe
  const chosen = setup.developer ?? (development.developerId ? developer(development.developerId) : undefined)
  const filmKey = JSON.stringify([stock, development, chosen, shutterS, exposure.filterId])
  const film = previous?.filmKey === filmKey
    ? previous.film
    : compileFilm(stock, { development, developer: chosen, shutterS, filter: exposure.filterId ? filter(exposure.filterId) : undefined })

  const settings = recipe.output
  const paperStock = settings.mode === 'print' ? (setup.paper ?? paper(settings.paperId)) : undefined
  const scannerDef = settings.mode === 'scan' ? (setup.scanner ?? scanner(settings.scannerId)) : undefined
  const outputKey = JSON.stringify([settings, paperStock, scannerDef])
  let output = previous?.film === film && previous.outputKey === outputKey ? previous.output : undefined
  if (!output) {
    if (settings.mode === 'direct') output = { mode: 'direct', view: settings.view, brightness: settings.brightness }
    else if (settings.mode === 'scan') output = { mode: 'scan', program: compileScan(film, neutralScale(film), settings, scannerDef!) }
    else output = { mode: 'print', program: compilePrint(film, neutralScale(film), paperStock!, settings) }
  }
  return { setup, shutterS, film, filmKey, output, outputKey }
}

/** Camera RGB → light on the film for this picture. */
export function exposeParams({ film, setup }: Plan, source: Pick<SourceImage, 'color' | 'midGrey' | 'headroom'>, suggestedLamps?: number): ExposeParams {
  const { exposure } = setup.recipe
  return {
    toXyz: exposeMatrix(source, exposure, film.stock.balanceKelvin),
    gain: (film.midExposure * 2 ** exposure.ev) / 0.18,
    chroma: film.chroma,
    vignetteStops: exposure.vignetteStops ?? 0,
    // Without an estimate it is a camera file, which has measured its lights. Stops that a gain map holds are in the data already.
    lamps: suggestedLamps === undefined ? 0 : 2 ** Math.max(0, (exposure.lamps ?? suggestedLamps) - heldStops(source)) - 1,
  }
}

/** Luminance of camera RGB pixels as the scene had it, mid grey = 0.18: what the light meter reads. */
export function luminanceOf(rgba: Float32Array, source: Pick<SourceImage, 'color' | 'midGrey'>): Float32Array {
  const m = exposeMatrix(source, { ev: 0, white: 'film' }, 5500)
  const out = new Float32Array(rgba.length / 4)
  for (let i = 0; i < out.length; i++) out[i] = m[3] * rgba[4 * i] + m[4] * rgba[4 * i + 1] + m[5] * rgba[4 * i + 2]
  return out
}
