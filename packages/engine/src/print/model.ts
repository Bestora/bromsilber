/** A paper or print film as numbers on GRID: what it sees, what it makes of it and how it looks. CPU, double precision. */
import { adaptationMatrix, xyzToXy } from '../color/cat.ts'
import { D50_XY, D50_XYZ } from '../color/spaces.ts'
import { lerpPoints } from '../math/interp.ts'
import { GRID, integrate, onGrid } from '../spectral/grid.ts'
import { lightSource } from '../spectral/library.ts'
import { illuminant, observer } from '../spectral/tables.ts'
import type { Vec3 } from '../types/common.ts'
import type { PaperStock } from '../types/paper.ts'

export interface PaperModel {
  paper: PaperStock
  /** Variable-contrast paper: three silver emulsions that the colour head's grade settings separate. */
  multigrade: boolean
  /** One silver image whatever the number of emulsions: filters cannot change its colour. */
  monochrome: boolean
  /** Whether more exposure gives more density (false for reversal paper). */
  negativeWorking: boolean
  /** Linear energy sensitivity of each emulsion. */
  sensitivity: Float64Array[]
  dyes: Float64Array[]
  dmin: Float64Array
  /**
   * Weights for X, Y, Z: XYZ = ∫ weight·(10^−D + flare), relative to the media white: paper seen under D50, print film
   * projected with xenon light. The eye adapts to the white it sees (the paper's base, the clear film on the screen), so
   * that white is adapted to the D50 white (CAT16).
   */
  view: [Float64Array, Float64Array, Float64Array]
  /** Visual density of the unexposed, processed material. */
  baseDensity: number
}

export function paperModel(paper: PaperStock): PaperModel {
  const film = paper.kind === 'print-film'
  const light = film ? lightSource('xenon') : illuminant('D50')
  const dmin = onGrid(paper.dmin)
  const seen = dmin.map(d => 10 ** -d + paper.flare)
  const cmf = [observer.x, observer.y, observer.z]
  const raw = cmf.map(c => light.map((v, i) => v * c[i]))
  const white = raw.map(w => integrate(w, seen))
  const relative = raw.map(w => w.map(v => v / white[1]))
  const M = adaptationMatrix(xyzToXy(white as Vec3), D50_XY)
  const adapted = [0, 1, 2].map(k => GRID.map((_, i) => M[k * 3] * relative[0][i] + M[k * 3 + 1] * relative[1][i] + M[k * 3 + 2] * relative[2][i]))
  // Scaled so that the unexposed material is exactly the D50 white on this grid.
  const view = adapted.map((w, k) => Float64Array.from(w, v => (v * D50_XYZ[k]) / integrate(w, seen))) as PaperModel['view']
  const { emulsions } = paper
  return {
    paper,
    multigrade: paper.kind === 'bw-paper' && emulsions.length === 3,
    monochrome: paper.kind === 'bw-paper' || emulsions.length === 1,
    negativeWorking: emulsions[0].curve[emulsions[0].curve.length - 1][1] > emulsions[0].curve[0][1],
    sensitivity: emulsions.map(e => onGrid(e.sensitivity, -12).map(v => 10 ** v)),
    dyes: emulsions.map(e => onGrid(e.density)),
    dmin,
    view,
    baseDensity: -Math.log10(integrate(light, observer.y, dmin.map(d => 10 ** -d)) / integrate(light, observer.y)),
  }
}

/** Amount of each emulsion's dye or silver for its log10 exposure. */
export const develop = (model: PaperModel, logE: ArrayLike<number>): number[] => model.paper.emulsions.map((e, i) => lerpPoints(e.curve, logE[i]))

/** XYZ of the processed paper with these amounts, relative to the media white. */
export function viewPaper({ paper, dmin, dyes, view }: PaperModel, amounts: ArrayLike<number>): Vec3 {
  const R = dmin.map((d, i) => 10 ** -dyes.reduce((s, dye, k) => s + amounts[k] * dye[i], d) + paper.flare)
  return view.map(w => integrate(w, R)) as Vec3
}

/** Energy each emulsion receives from light (lamp and filters on GRID) through a negative of transmittance T, per unit time. */
export const exposeThrough = (model: PaperModel, light: ArrayLike<number>, T: ArrayLike<number>): number[] =>
  model.sensitivity.map(s => integrate(light, T, s))

/** log10 exposure at which a curve reaches an amount (the curve may rise or fall); undefined if it never does. */
export function exposureFor(model: PaperModel, emulsion: number, amount: number): number | undefined {
  const { curve } = model.paper.emulsions[emulsion]
  const first = curve[0][1], last = curve[curve.length - 1][1]
  if (amount < Math.min(first, last) || amount > Math.max(first, last)) return undefined
  let lo = curve[0][0], hi = curve[curve.length - 1][0]
  for (let i = 0; i < 60; i++) {
    const m = (lo + hi) / 2
    if (lerpPoints(curve, m) < amount === model.negativeWorking) lo = m
    else hi = m
  }
  return (lo + hi) / 2
}
