/**
 * Variable-contrast paper as three silver emulsions with equal blue sensitivity and different green sensitivity.
 *
 * Blue light exposes all three alike, so their curves add up at the same place: a steep, hard curve. Green light reaches
 * the less sensitised ones later, so they respond one after the other: a long, soft curve. Unknowns are the two green
 * sensitivities (searched) and the three curve shapes (non-negative least squares for given sensitivities), fitted so that
 * the head settings of each grade reproduce the published curve of that grade.
 */
import { nnls } from '../../packages/engine/src/math/linalg.ts'
import { lerpPoints } from '../../packages/engine/src/math/interp.ts'
import { colourHead, enlargerLamp, gradeFilters } from '../../packages/engine/src/print/light.ts'
import { GRID, integrate, onGrid } from '../../packages/engine/src/spectral/grid.ts'
import type { Points } from '../../packages/engine/src/types/common.ts'

/** Wavelength where the blue sensitivity of silver halide ends and the green dye sensitisation begins, nm. */
const BLUE_END = 485
/** Shape of one step of the fitted curves: spacing and width in log10 exposure. */
const STEP = 0.11
const WIDTH = 0.09
/** Weight that keeps neighbouring slope coefficients similar. */
const SMOOTH = 0.02

export interface GradeCurve { grade: number; curve: Points }
export interface MultigradeFit {
  /** Per emulsion: sensitivity [nm, log10 S] and curve [log10 exposure, amount], fastest to green light first. */
  emulsions: { sensitivity: Points; curve: Points }[]
  /** log10 S of the green sensitivity of each emulsion relative to the first. */
  green: number[]
  report: { grade: number; rms: number; rangePublished: number; rangeFitted: number; speedStops: number }[]
  rms: number
}

const normalCdf = (z: number): number => {
  const t = 1 / (1 + 0.2316419 * Math.abs(z))
  const tail = 0.39894228 * Math.exp(-0.5 * z * z) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
  return z > 0 ? 1 - tail : tail
}

/** ISO 6846: log exposure range between net density 0.04 and 90 % of the maximum, times 100. */
function isoRange(curve: (logH: number) => number, max: number): number {
  const at = (d: number) => {
    let lo = -2, hi = 4
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (curve(m) < d) lo = m; else hi = m }
    return lo
  }
  return 100 * (at(0.9 * max) - at(0.04))
}

/** `pan`: unfiltered spectral sensitivity of the paper; `grades`: published density against log10 lux·s of the lamp. */
export function fitMultigrade(pan: Points, grades: GradeCurve[]): MultigradeFit {
  const sensitivity = (green: number): Float64Array => {
    const s = onGrid(pan, -12)
    return Float64Array.from(GRID, (nm, i) => {
      const blue = 1 / (1 + Math.exp((nm - BLUE_END) / 5))
      return s[i] + Math.log10(blue + 10 ** green * (1 - blue))
    })
  }
  const heads = grades.map(g => colourHead(gradeFilters(g.grade)).map((t, i) => t * enlargerLamp[i]))
  const samples = grades.map(g => {
    const [first, last] = [g.curve[0][0], g.curve[g.curve.length - 1][0]]
    return Array.from({ length: 56 }, (_, i) => {
      const x = first - 0.15 + ((last - first) * i) / 55 + (i > 45 ? (i - 45) * 0.02 : 0)
      return [x, lerpPoints(g.curve, x)] as [number, number]
    })
  })

  const solveFor = (green: number[]) => {
    const linear = green.map(d => sensitivity(d).map(v => 10 ** v))
    /** log10 of what emulsion k receives under grade g per lux·s of lamp light. */
    const offset = heads.map(light => linear.map(s => Math.log10(integrate(light, s))))
    const from = Math.min(...offset.flat()) - 0.2
    const to = Math.max(...offset.flatMap((o, g) => o.map(v => v + samples[g][samples[g].length - 1][0]))) - 0.3
    const count = Math.min(30, Math.ceil((to - from) / STEP) + 1)
    const step = (to - from) / (count - 1)
    const centres = Array.from({ length: count }, (_, j) => from + j * step)
    /** Speed of each grade relative to the published one, log10. Zero means an exact speed match. */
    const shift = grades.map(() => 0)
    const terms = (g: number, logH: number) => offset[g].flatMap(o => centres.map(c => (logH + shift[g] + o - c) / WIDTH))
    const smoothness: number[][] = []
    for (let k = 0; k < 3; k++) for (let j = 0; j + 1 < count; j++) {
      const row = new Array<number>(3 * count + 2 * grades.length).fill(0)
      row[k * count + j] = SMOOTH
      row[k * count + j + 1] = -SMOOTH
      smoothness.push(row)
    }
    let coefficients: number[] = new Array(3 * count).fill(0)
    let error = Infinity
    // Gauss–Newton: the curves are linear unknowns, the speed of each grade is linearised around its last value
    // (as two non-negative unknowns, faster and slower).
    for (let pass = 0; pass < 7; pass++) {
      const A = [...smoothness]
      const b = smoothness.map(() => 0)
      samples.forEach((s, g) => s.forEach(([x, d]) => {
        const z = terms(g, x)
        const slope = z.reduce((v, t, i) => v + (coefficients[i] * Math.exp(-0.5 * t * t)) / (WIDTH * Math.sqrt(2 * Math.PI)), 0)
        const speed = new Array<number>(2 * grades.length).fill(0)
        speed[2 * g] = slope
        speed[2 * g + 1] = -slope
        A.push([...z.map(normalCdf), ...speed])
        b.push(d)
      }))
      // A small cost on the speed unknowns keeps the two halves from growing together.
      for (let i = 0; i < 2 * grades.length; i++) { const row = new Array<number>(3 * count + 2 * grades.length).fill(0); row[3 * count + i] = 0.3; A.push(row); b.push(0) }
      const x = nnls(A, b, 400)
      coefficients = x.slice(0, 3 * count)
      grades.forEach((_, g) => (shift[g] += Math.max(-0.12, Math.min(0.12, x[3 * count + 2 * g] - x[3 * count + 2 * g + 1]))))
      error = samples.reduce((e, s, g) => e + s.reduce((v, [h, d]) => v + (terms(g, h).reduce((m, t, i) => m + normalCdf(t) * coefficients[i], 0) - d) ** 2, 0) / s.length, 0)
      // The mean shift of the grades 00 to 3, which Ilford speed matches, is taken into the curves.
      const matched = grades.flatMap((g, i) => (g.grade <= 3 ? [shift[i]] : []))
      const mean = matched.reduce((s, v) => s + v, 0) / matched.length
      shift.forEach((v, i) => (shift[i] = v - mean))
      for (let j = 0; j < count; j++) centres[j] -= mean
    }
    return { green, offset, centres, coefficients, shift, count, rms: Math.sqrt(error / grades.length) }
  }

  let best = solveFor([0.45, -0.25, -1.05])
  for (let h = 0.2; h > 0.04; h /= 2) {
    for (let improved = true; improved;) {
      improved = false
      for (const k of [0, 1, 2]) for (const sign of [-1, 1]) {
        const green = [...best.green]
        green[k] = Math.max(-2.5, Math.min(1.2, green[k] + sign * h))
        if (green[2] > green[1] || green[1] > green[0]) continue
        const candidate = solveFor(green)
        if (candidate.rms < best.rms - 1e-4) { best = candidate; improved = true }
      }
    }
  }

  const { centres, coefficients, count, offset, shift, green } = best
  const curve = (k: number, logE: number) => centres.reduce((v, c, j) => v + coefficients[k * count + j] * normalCdf((logE - c) / WIDTH), 0)
  const report = grades.map((g, i) => {
    const fitted = (logH: number) => [0, 1, 2].reduce((v, k) => v + curve(k, logH + shift[i] + offset[i][k]), 0)
    const max = g.curve[g.curve.length - 1][1]
    const rms = Math.sqrt(samples[i].reduce((e, [x, d]) => e + (fitted(x) - d) ** 2, 0) / samples[i].length)
    return { grade: g.grade, rms, rangePublished: isoRange(x => lerpPoints(g.curve, x), max), rangeFitted: isoRange(fitted, max), speedStops: shift[i] / Math.log10(2) }
  })
  const from = centres[0] - 0.4, to = centres[count - 1] + 0.4
  const emulsions = green.map((d, k) => ({
    sensitivity: Array.from(sensitivity(d), (v, i) => [GRID[i], v] as [number, number]),
    curve: Array.from({ length: 80 }, (_, i) => { const x = from + ((to - from) * i) / 79; return [x, curve(k, x)] as [number, number] }),
  }))
  return { emulsions, green, report, rms: best.rms }
}
