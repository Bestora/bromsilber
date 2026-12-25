/** Everything the enlarge stage needs for one film, paper and set of darkroom decisions, as plain arrays. */
import type { CompiledFilm, CompiledPrint as PrintContract, NeutralScale } from '../contracts.ts'
import { lerpPoints } from '../math/interp.ts'
import { sampleForGpu, weightsForGpu } from '../spectral/grid.ts'
import type { Vec3, Vec4 } from '../types/common.ts'
import type { PaperStock } from '../types/paper.ts'
import type { LocalExposure, PrintSettings } from '../types/recipe.ts'
import { balancePrint } from './balance.ts'
import { colourHead, enlargerLamp, MAX_CC } from './light.ts'
import { exposureFor, paperModel, type PaperModel } from './model.ts'

/** Entries of the curve table, linear in log10 exposure. */
export const CURVE_STEPS = 1024
/** Net density that counts as the first visible tone, for the pre-flash. */
const FIRST_TONE = 0.04

export interface CompiledPrint extends PrintContract {
  film: CompiledFilm
  paper: PaperStock
  local: LocalExposure[]
  /** What is dialled in the head (cyan, magenta, yellow in CC) and log10 of the print time, after the user's changes. */
  filters: Vec3
  logTime: number
  /** +1 for negative paper; −1 for reversal paper, where less exposure makes the print darker. */
  darkening: 1 | -1
  /**
   * On GPU_GRID, 36 × 4 floats each. `expose` [i·4 + emulsion]: exposure = Σ expose·T_negative (lamp, filters, sensitivity
   * and time). `dyes` [i·4 + emulsion]: spectral density per amount. `view` [i·4 + 0..2]: XYZ = Σ view·(10^−D + flare).
   */
  expose: Float32Array
  dyes: Float32Array
  view: Float32Array
  /** Base density of the paper on GPU_GRID. */
  dmin: Float32Array
  flare: number
  /** Amounts over log10 exposure, [n·4 + emulsion], from `curveFrom` in steps of `curveStep`. */
  curves: Float32Array
  curveFrom: number
  curveStep: number
  /** Exposure the pre-flash adds to each emulsion. */
  flash: Vec4
}

/** Interleave up to three arrays of 36 samples into [i·4 + k]. */
function interleave(columns: ArrayLike<number>[]): Float32Array {
  const out = new Float32Array(36 * 4)
  columns.forEach((column, k) => { for (let i = 0; i < 36; i++) out[i * 4 + k] = column[i] })
  return out
}

function preflash(model: PaperModel, share: number): Vec4 {
  const flash: Vec4 = [0, 0, 0, 0]
  if (share <= 0) return flash
  model.paper.emulsions.forEach((e, i) => {
    const unexposed = e.curve[0][1]
    // The emulsions of multigrade paper add up to one image, so each contributes its share of the first tone.
    const tone = (model.negativeWorking ? FIRST_TONE : -FIRST_TONE) / (model.multigrade ? 3 : 1)
    flash[i] = share * 10 ** (exposureFor(model, i, unexposed + tone) ?? e.curve[0][0])
  })
  return flash
}

export function compilePrint(film: CompiledFilm, neutral: NeutralScale, paper: PaperStock, settings: PrintSettings): CompiledPrint {
  const model = paperModel(paper)
  const flash = preflash(model, settings.preflash ?? 0)
  const balance = balancePrint(film, neutral, model, { grade: settings.grade, flash })
  const darkening = model.negativeWorking ? 1 : -1
  const filters = balance.filters.map((cc, i) => Math.min(MAX_CC, Math.max(0, cc + settings.filters[i]))) as Vec3
  const logTime = balance.logTime + darkening * settings.exposure * Math.log10(2)
  const light = colourHead(filters).map((t, i) => t * enlargerLamp[i])
  const time = 10 ** logTime

  const from = Math.min(...paper.emulsions.map(e => e.curve[0][0]))
  const to = Math.max(...paper.emulsions.map(e => e.curve[e.curve.length - 1][0]))
  const step = (to - from) / (CURVE_STEPS - 1)
  const curves = new Float32Array(CURVE_STEPS * 4)
  paper.emulsions.forEach((e, k) => { for (let n = 0; n < CURVE_STEPS; n++) curves[n * 4 + k] = lerpPoints(e.curve, from + n * step) })

  return {
    kind: 'print',
    film,
    paper,
    local: settings.local ?? [],
    filters,
    logTime,
    darkening,
    expose: interleave(model.sensitivity.map(s => weightsForGpu(s.map((v, i) => v * light[i] * time)))),
    dyes: interleave(model.dyes.map(sampleForGpu)),
    view: interleave(model.view.map(weightsForGpu)),
    dmin: sampleForGpu(model.dmin),
    flare: paper.flare,
    curves,
    curveFrom: from,
    curveStep: step,
    flash,
  }
}
