/** The tones of the scene as a hill on the exposure axis of the film curve. No DOM. */
import type { XyPoints } from '../../graphs/types.ts'

/** Stops around mid grey that the hill covers, in thirds of a stop. The camera's white is at about +2.5. */
export const TONE_RANGE = { from: -9, to: 3, bins: 36 }
/** log10 of light per stop. */
const LOG2 = Math.log10(2)

const linear = (v: number) => (v <= 10 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)

/** Histogram of an sRGB encoded RGBA picture in stops relative to mid grey (18 %), as shares of all pixels. */
export function sceneTones(rgba: ArrayLike<number>): number[] {
  const bins = new Array<number>(TONE_RANGE.bins).fill(0)
  const perStop = TONE_RANGE.bins / (TONE_RANGE.to - TONE_RANGE.from)
  const pixels = Math.floor(rgba.length / 4)
  for (let i = 0; i < pixels * 4; i += 4) {
    const y = 0.2126 * linear(rgba[i]) + 0.7152 * linear(rgba[i + 1]) + 0.0722 * linear(rgba[i + 2])
    const stops = y > 0 ? Math.log2(y / 0.18) : TONE_RANGE.from
    bins[Math.min(bins.length - 1, Math.max(0, Math.floor((stops - TONE_RANGE.from) * perStop)))] += 1 / pixels
  }
  return bins
}

/**
 * Outline of the hill in graph units, standing on density 0.
 * `midLogH`: the film's mid grey, `shift`: stops of light the film gets on top of the camera's reading, `height`: density of the peak.
 */
export function toneHill(tones: number[], midLogH: number, shift: number, height: number): XyPoints {
  const width = (TONE_RANGE.to - TONE_RANGE.from) / tones.length
  // Neighbours are averaged, otherwise the comb of an 8-bit picture shows in the shadows.
  const smooth = tones.map((v, i) => ((tones[i - 1] ?? v) + 2 * v + (tones[i + 1] ?? v)) / 4)
  // One spike (a white sky, a black border) must not flatten everything else.
  const sorted = [...smooth].sort((a, b) => b - a)
  const ceiling = Math.min(sorted[0], sorted[2] * 1.6) || sorted[0] || 1
  const at = (stops: number) => midLogH + (stops + shift) * LOG2
  return [
    [at(TONE_RANGE.from), 0],
    ...smooth.map((v, i): [number, number] => [at(TONE_RANGE.from + (i + 0.5) * width), height * Math.min(1, v / ceiling)]),
    [at(TONE_RANGE.to), 0],
  ]
}

/** Stops from mid grey between which the middle 90 % of the scene's pixels lie. */
export function toneSpan(tones: number[]): [number, number] {
  const width = (TONE_RANGE.to - TONE_RANGE.from) / tones.length
  const total = tones.reduce((sum, v) => sum + v, 0)
  const reached = (share: number) => {
    let sum = 0
    const bin = tones.findIndex(v => (sum += v) >= total * share)
    return TONE_RANGE.from + (Math.max(0, bin) + 0.5) * width
  }
  return [reached(0.05), reached(0.95)]
}

/** A hill cut to the window and closed down to the ground, so that the cut side is not filled on a slant. */
export function clipHill(points: XyPoints, from: number, to: number): XyPoints {
  const out = clipLine(points, from, to)
  if (out.length && out[0][1] > 0) out.unshift([out[0][0], 0])
  if (out.length && out[out.length - 1][1] > 0) out.push([out[out.length - 1][0], 0])
  return out
}

/** The part of a line inside a window of the exposure axis, with the ends cut exactly at its edges. */
export function clipLine(points: XyPoints, from: number, to: number): XyPoints {
  const out: XyPoints = []
  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i]
    const before = points[i - 1]
    if (before) {
      for (const edge of [from, to]) {
        if ((before[0] - edge) * (x - edge) < 0) out.push([edge, before[1] + ((y - before[1]) * (edge - before[0])) / (x - before[0])])
      }
    }
    if (x >= from && x <= to) out.push([x, y])
  }
  return out
}
