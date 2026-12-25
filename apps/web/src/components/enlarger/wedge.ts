/**
 * The grey wedge on a paper card, computed from the paper's own curves, dyes and base: how white its white is, how black its
 * black, how hard it steps in between, and what tint it has. Viewed in D50 light.
 */
import { decodeTransfer, encodeTransfer, SPACES } from '@bromsilber/engine/color/spaces'
import { lerpPoints } from '@bromsilber/engine/math/interp'
import { enlargerLamp } from '@bromsilber/engine/print/light'
import { integrate, onGrid } from '@bromsilber/engine/spectral/grid'
import { illuminant, observer } from '@bromsilber/engine/spectral/tables'
import type { PaperStock } from '@bromsilber/engine/types/paper'

export interface Wedge {
  /** CSS colours from paper white to the deepest black. */
  steps: string[]
  /** Visual density of the black patch, surface reflection included. */
  blackDensity: number
}

/** Density the middle patch aims for. */
const MID_DENSITY = 0.75
/** The wedge spans this much log exposure around the middle: four stops, about what a paper can show. */
const SPAN = 1.2

/**
 * Where each emulsion sits on the shared exposure axis. Colour paper is filtered in the darkroom until all three meet in the
 * middle; variable-contrast paper gets the unfiltered lamp, so its emulsions keep the offsets of their sensitivities.
 */
function offsets(paper: PaperStock): number[] {
  const curves = paper.emulsions.map(e => e.curve)
  if (paper.kind === 'bw-paper') {
    const speed = paper.emulsions.map(e => {
      const s = onGrid(e.sensitivity, -12)
      return Math.log10(integrate(enlargerLamp, s.map(v => 10 ** v)))
    })
    const total = (t: number) => curves.reduce((sum, c, i) => sum + lerpPoints(c, speed[i] + t), 0)
    const t = solve(total, MID_DENSITY, curves[0][0][0] - speed[0] - 3, curves[0][curves[0].length - 1][0] - speed[0] + 3)
    return speed.map(s => s + t)
  }
  return curves.map(c => solve(x => lerpPoints(c, x), MID_DENSITY, c[0][0], c[c.length - 1][0]))
}

/** x with f(x) = target for a rising f, by bisection. */
function solve(f: (x: number) => number, target: number, lo: number, hi: number): number {
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    if (f(mid) < target) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

export function paperWedge(paper: PaperStock, count = 11): Wedge {
  const light = illuminant('D50')
  const base = onGrid(paper.dmin)
  const dyes = paper.emulsions.map(e => onGrid(e.density))
  const middle = offsets(paper)
  const srgb = SPACES.srgb
  const white = integrate(light, observer.y)
  let blackDensity = 0

  const patch = (amounts: number[]) => {
    const reflected = base.map((d, i) => {
      const density = amounts.reduce((sum, q, k) => sum + q * dyes[k][i], d)
      return (10 ** -density + paper.flare) / (1 + paper.flare)
    })
    const xyz = [observer.x, observer.y, observer.z].map(cmf => integrate(light, reflected, cmf) / white)
    const m = srgb.fromXyzD50
    const rgb = [0, 3, 6].map(row => m[row] * xyz[0] + m[row + 1] * xyz[1] + m[row + 2] * xyz[2])
    return { y: xyz[1], css: `rgb(${rgb.map(v => Math.round(255 * Math.min(1, encodeTransfer(srgb.trc, v)))).join(' ')})` }
  }

  const steps = Array.from({ length: count }, (_, step) => {
    const amounts = paper.emulsions.map((e, k) => {
      if (step === 0) return 0
      if (step === count - 1) return e.curve[e.curve.length - 1][1]
      return lerpPoints(e.curve, middle[k] + SPAN * ((step - 1) / (count - 3) - 0.5))
    })
    const result = patch(amounts)
    if (step === count - 1) blackDensity = -Math.log10(Math.max(result.y, 1e-6))
    return result.css
  })
  return { steps, blackDensity }
}

/** For tests: relative luminance of one of the wedge's CSS colours. */
export function luminance(css: string): number {
  const [r, g, b] = css.match(/\d+/g)!.map(v => decodeTransfer(SPACES.srgb.trc, Number(v) / 255))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
