/**
 * The work at the enlarger before the first good print: find the print time and the filter pack that render a metered grey
 * card neutral and at its normal density, for this negative on this paper.
 */
import type { CompiledFilm, NeutralScale } from '../contracts.ts'
import { D50_XY } from '../color/spaces.ts'
import { spectralDensity } from '../film/density.ts'
import { lerpPoints } from '../math/interp.ts'
import { solve } from '../math/linalg.ts'
import type { Vec3, Vec4 } from '../types/common.ts'
import type { PaperStock } from '../types/paper.ts'
import { colourHead, enlargerLamp, gradeFilters, MAX_CC } from './light.ts'
import { develop, exposeThrough, exposureFor, paperModel, viewPaper, type PaperModel } from './model.ts'

/** Visual density of a mid grey card: about 0.75 on a print, 1.0 on a projection print (the laboratory aim density). */
export const MID_DENSITY = { paper: 0.75, 'print-film': 1.0 }
const DEFAULT_GRADE = 2

export interface Balance {
  /** Cyan, magenta, yellow in the head, CC units. */
  filters: Vec3
  /** log10 of the print time. The unit is arbitrary: the lamp's brightness is not specified. */
  logTime: number
}

/** Lane amounts of the film for a grey card exposed as metered. */
export function midGreyAmounts(film: CompiledFilm, neutral: NeutralScale): Vec4 {
  const mid = Math.log10(film.midExposure)
  return neutral.amount.map(q => lerpPoints(Array.from(neutral.logH, (h, i) => [h, q[i]]), mid)) as Vec4
}

/** Transmittance of the negative on GRID. */
export const negativeTransmittance = (film: CompiledFilm, amounts: ArrayLike<number>): Float64Array => spectralDensity(film, amounts).map(d => 10 ** -d)

/** Amounts of the three dyes that give a neutral grey of the wanted brightness on this paper; undefined if none do. */
function neutralAmounts(model: PaperModel, Y: number): number[] | undefined {
  const miss = (q: number[]) => {
    const [x, y, z] = viewPaper(model, q)
    const sum = x + y + z
    return [Math.log10(y / Y), x / sum - D50_XY[0], y / sum - D50_XY[1]]
  }
  let q = [0.7, 0.7, 0.7]
  for (let it = 0; it < 30; it++) {
    const r = miss(q)
    if (Math.hypot(...r) < 1e-9) return q
    const columns = q.map((_, j) => miss(q.map((v, k) => (k === j ? v + 1e-5 : v))).map((v, i) => (v - r[i]) / 1e-5))
    const step = solve(r.map((_, i) => columns.map(c => c[i])), r)
    q = q.map((v, i) => v - step[i])
  }
  return undefined
}

/** Two of the three filters are dialled, the third stays out: yellow and magenta as usual, cyan only if one of them will not do. */
const PACKS = [[2, 1], [2, 0], [1, 0]]

/** Filter pack and time that give each emulsion its wanted log exposure. */
function filterFor(model: PaperModel, T: Float64Array, wanted: number[]): Balance | undefined {
  const miss = (cc: Vec3, logTime: number) => {
    const light = colourHead(cc).map((t, i) => t * enlargerLamp[i])
    return exposeThrough(model, light, T).map((e, i) => Math.log10(e) + logTime - wanted[i])
  }
  for (const pack of PACKS) {
    const cc: Vec3 = [0, 0, 0]
    for (const f of pack) cc[f] = 60
    let logTime = -miss(cc, 0).reduce((s, v) => s + v, 0) / 3
    for (let it = 0; it < 60; it++) {
      const r = miss(cc, logTime)
      if (Math.max(...r.map(Math.abs)) < 1e-7) return { filters: cc, logTime }
      const slopes = pack.map(f => {
        const nudged: Vec3 = [...cc]
        const h = cc[f] < MAX_CC - 1 ? 0.5 : -0.5
        nudged[f] += h
        return miss(nudged, logTime).map((v, i) => (v - r[i]) / h)
      })
      const step = solve(r.map((_, i) => [slopes[0][i], slopes[1][i], 1]), r)
      pack.forEach((f, k) => (cc[f] = Math.min(MAX_CC, Math.max(0, cc[f] - Math.max(-60, Math.min(60, step[k]))))))
      logTime -= step[2]
    }
  }
  return undefined
}

/**
 * `flash` is the exposure the paper receives besides the picture (pre-flash): the time gets shorter so that mid grey stays
 * where it was.
 */
export function balancePrint(film: CompiledFilm, neutral: NeutralScale, paper: PaperStock | PaperModel, options: { grade?: number; flash?: ArrayLike<number> } = {}): Balance {
  const { grade = DEFAULT_GRADE, flash = [0, 0, 0] } = options
  const model = 'paper' in paper ? paper : paperModel(paper)
  const { name, kind } = model.paper
  const density = MID_DENSITY[kind === 'print-film' ? 'print-film' : 'paper']
  const Y = 10 ** (model.baseDensity - density)
  const T = negativeTransmittance(film, midGreyAmounts(film, neutral))
  const impossible = (why: string) => new Error(`${name} cannot print a mid grey of density ${density} from ${film.stock.name}: ${why}`)

  if (model.monochrome) {
    const filters: Vec3 = model.multigrade ? gradeFilters(grade) : [0, 0, 0]
    const light = colourHead(filters).map((t, i) => t * enlargerLamp[i])
    const energy = exposeThrough(model, light, T)
    const brightness = (logTime: number) => viewPaper(model, develop(model, energy.map((e, i) => Math.log10(e * 10 ** logTime + flash[i]))))[1]
    let lo = -12, hi = 12
    const darkens = model.negativeWorking
    if ((brightness(lo) - Y) * (brightness(hi) - Y) > 0) throw impossible('the paper does not reach that density')
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (brightness(m) > Y === darkens) lo = m; else hi = m }
    return { filters, logTime: (lo + hi) / 2 }
  }

  const amounts = neutralAmounts(model, Y)
  const wanted = amounts?.map((q, i) => exposureFor(model, i, q))
  if (!wanted || wanted.some(e => e === undefined)) throw impossible('the dyes do not reach a neutral of that density')
  // What the picture still has to contribute after the pre-flash.
  const picture = (wanted as number[]).map((e, i) => Math.log10(10 ** e - flash[i]))
  if (picture.some(e => !Number.isFinite(e))) throw impossible('the pre-flash alone is darker than that')
  const balance = filterFor(model, T, picture)
  if (!balance) throw impossible('no filter pack of the colour head compensates the colour of this film')
  return balance
}
