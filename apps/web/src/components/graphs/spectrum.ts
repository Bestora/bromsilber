/** Spectra: the colour of a wavelength, and the two ways of editing a curve. No DOM. */
import { clamp, extent } from './scale.ts'
import { valueAt } from './paths.ts'
import type { XyPoints } from './types.ts'

export const NM_MIN = 380
export const NM_MAX = 730

/** `log`: log10 sensitivity (only the shape matters), `density`: spectral density. */
export type SpectrumUnit = 'log' | 'density'

/* ------------------------------------------------------------------ the visible spectrum */

/** CIE 1931 colour matching functions, multi-lobe fit of Wyman, Sloan and Shirley (2013). */
function observer(nm: number): [number, number, number] {
  const g = (mu: number, a: number, b: number) => Math.exp(-0.5 * ((nm - mu) / (nm < mu ? a : b)) ** 2)
  return [
    1.056 * g(599.8, 37.9, 31) + 0.362 * g(442, 16, 26.7) - 0.065 * g(501.1, 20.4, 26.2),
    0.821 * g(568.8, 46.9, 40.5) + 0.286 * g(530.9, 16.3, 31.1),
    1.217 * g(437, 11.8, 36) + 0.681 * g(459, 26, 13.8),
  ]
}

/** How a monochromatic light looks on a screen: hue from the observer, brightness compressed so that the ends stay visible. */
export function wavelengthRgb(nm: number): [number, number, number] {
  // The fit is inaccurate where the eye sees almost nothing (720 nm would turn olive): hold the hue there.
  const [X, Y, Z] = observer(clamp(nm, 410, 670))
  // Pure wavelengths lie outside sRGB; cutting off the negative channel keeps the hue clean.
  const rgb = [
    3.2406 * X - 1.5372 * Y - 0.4986 * Z,
    -0.9689 * X + 1.8758 * Y + 0.0415 * Z,
    0.0557 * X - 0.204 * Y + 1.057 * Z,
  ].map(v => Math.max(0, v))
  const peak = Math.max(...rgb) || 1
  const fade = nm < 420 ? 0.3 + 0.7 * clamp((nm - 380) / 40, 0, 1) : nm > 660 ? 0.3 + 0.7 * clamp((730 - nm) / 70, 0, 1) : 1
  return rgb.map(v => Math.round(255 * (v / peak) ** (1 / 2.2) * fade)) as [number, number, number]
}

/* ------------------------------------------------------------------ shape */

export interface CurveShape {
  /** Wavelength of the maximum. */
  peakNm: number
  peak: number
  /** Where the curve falls to half of the maximum on either side; the end of the data if it never does. */
  halfLeftNm: number
  halfRightNm: number
}

/** Half the maximum: 0.301 below the peak of a log curve, half the value of a density curve. */
const halfOf = (peak: number, unit: SpectrumUnit): number => (unit === 'log' ? peak - Math.log10(2) : peak / 2)

export function shapeOf(points: XyPoints, unit: SpectrumUnit): CurveShape {
  if (!points.length) return { peakNm: 555, peak: 0, halfLeftNm: 555, halfRightNm: 555 }
  let at = 0
  for (let i = 1; i < points.length; i++) if (points[i][1] > points[at][1]) at = i
  const [peakNm, peak] = points[at]
  const half = halfOf(peak, unit)
  const walk = (step: 1 | -1): number => {
    for (let i = at; i + step >= 0 && i + step < points.length; i += step) {
      const [x0, y0] = points[i], [x1, y1] = points[i + step]
      if (y1 <= half) return x0 + ((x1 - x0) * (y0 - half)) / (y0 - y1 || 1)
    }
    return points[step === 1 ? points.length - 1 : 0][0]
  }
  // Data below 380 nm (measured silver films) is outside the graph and outside what we describe.
  return { peakNm, peak, halfLeftNm: Math.max(NM_MIN, walk(-1)), halfRightNm: Math.min(NM_MAX, walk(1)) }
}

export interface ShapeChange {
  /** Move along the wavelength axis, nm. */
  shiftNm?: number
  /** Stretch around the peak; 1 = unchanged. */
  widthScale?: number
  /** New value of the maximum. */
  peak?: number
}

const r4 = (v: number): number => Math.round(v * 10000) / 10000

/**
 * Move, widen or raise a curve without replacing its form: a measured curve keeps its bumps. Resampled every 5 nm,
 * only where the curve has data. A log curve is raised by an offset, a density curve by a factor.
 */
export function transformCurve(points: XyPoints, change: ShapeChange, unit: SpectrumUnit): XyPoints {
  if (points.length < 2) return points.map(p => [p[0], p[1]])
  const { peakNm, peak } = shapeOf(points, unit)
  const shift = change.shiftNm ?? 0
  const width = clamp(change.widthScale ?? 1, 0.2, 5)
  const target = change.peak ?? peak
  const raise = (v: number) => (unit === 'log' ? v + (target - peak) : v * (peak > 0 ? target / peak : 0))
  const forward = (nm: number) => peakNm + (nm - peakNm) * width + shift
  const from = Math.max(NM_MIN, forward(points[0][0]))
  const to = Math.min(NM_MAX, forward(points[points.length - 1][0]))
  if (!(to > from)) return points.map(p => [p[0], p[1]])
  const xs = [from]
  for (let nm = Math.floor(from / 5) * 5 + 5; nm < to - 0.01; nm += 5) xs.push(nm)
  xs.push(to)
  return xs.map(nm => [Math.round(nm * 100) / 100, r4(raise(valueAt(points, peakNm + (nm - shift - peakNm) / width)))])
}

/* ------------------------------------------------------------------ points */

/** Wavelengths of the drag handles: evenly spaced, at least `minPx` apart, inside the data. */
export function handleWavelengths(points: XyPoints, widthPx: number, minPx = 24): number[] {
  if (points.length < 2) return points.map(p => p[0])
  const [from, to] = [points[0][0], points[points.length - 1][0]]
  const pxPerNm = widthPx / (NM_MAX - NM_MIN)
  // Few points are the curve's own control points: show exactly those if they have room.
  if (points.length <= 16 && points.every((p, i) => !i || (p[0] - points[i - 1][0]) * pxPerNm >= minPx * 0.75)) return points.map(p => p[0])
  const step = Math.max(10, Math.ceil(minPx / pxPerNm / 5) * 5)
  const out: number[] = []
  for (let nm = Math.ceil(from / step) * step; nm <= to + 0.01; nm += step) out.push(nm)
  return out.length ? out : [from, to]
}

/**
 * Drag the curve at `nm` to `value`: points within `reach` nm follow with a raised-cosine weight, so the curve stays
 * smooth and keeps its detail elsewhere. A point is added at `nm` if there is none.
 */
export function brushCurve(points: XyPoints, nm: number, value: number, reach: number, limits: [number, number]): XyPoints {
  const delta = clamp(value, limits[0], limits[1]) - valueAt(points, nm)
  const withPoint: XyPoints = points.some(p => Math.abs(p[0] - nm) < 0.5)
    ? points.map(p => [p[0], p[1]])
    : [...points.map((p): [number, number] => [p[0], p[1]]), [nm, valueAt(points, nm)] as [number, number]].sort((a, b) => a[0] - b[0])
  return withPoint.map(([x, y]) => {
    const d = Math.abs(x - nm)
    if (d >= reach) return [x, y]
    const weight = 0.5 * (1 + Math.cos((Math.PI * d) / reach))
    return [x, r4(clamp(y + delta * weight, limits[0], limits[1]))]
  })
}

/** Value axis. Log sensitivity shows three decades under the highest curve, densities start at zero. */
export function spectrumDomain(curves: XyPoints[], unit: SpectrumUnit): [number, number] {
  const [, top] = extent(curves.flatMap(c => c.map(p => p[1])))
  if (unit === 'log') {
    const high = Math.ceil((top + 0.05) * 2) / 2
    return [high - 3.5, high]
  }
  return [0, Math.max(1, Math.ceil(top * 1.08 * 2) / 2)]
}
