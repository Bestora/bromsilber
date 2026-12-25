/** Characteristic curves: from the engine's numbers to lines, and the rules for dragging control points. No DOM. */
import type { FilmCurves } from '@bromsilber/engine/contracts'
import { clamp, extent, LOG2, niceDomain, stopsFrom, ticks, logFromStops } from './scale.ts'
import { valueAt } from './paths.ts'
import type { CurveSeries, XyPoints } from './types.ts'

const CHANNELS = ['red', 'green', 'blue'] as const

/**
 * One line per densitometer channel, or a single line for black and white.
 * `name` turns the channel into the label in the reader's language.
 */
export function seriesFromCurves(curves: FilmCurves, name: (channel: 'red' | 'green' | 'blue' | 'visual') => string): CurveSeries[] {
  return curves.density.map((density, i) => {
    const channel = curves.density.length === 1 ? 'visual' : CHANNELS[i]
    return {
      id: channel,
      label: name(channel),
      color: channel === 'visual' ? 'ink' : channel,
      points: density.map((d, k): [number, number] => [curves.logH[k], d]),
    }
  })
}

/** Densities closer than this to the end of a curve count as flat: base plus fog, or the maximum. */
const FLAT = 0.03

/**
 * Where the curves do something, in log exposure. The engine measures over nine log units (30 stops); drawn whole, the
 * part a photographer reads would be squeezed into the middle. Keeps two stops of the flat ends and always mid grey.
 */
export function activeRange(all: XyPoints[], midLogH?: number): [number, number] {
  const full = extent(all.flatMap(p => (p.length ? [p[0][0], p[p.length - 1][0]] : [])))
  let low = Infinity, high = -Infinity
  for (const line of all) {
    if (!line.length) continue
    const first = line[0][1], last = line[line.length - 1][1]
    const rises = line.find(p => Math.abs(p[1] - first) > FLAT)
    const settles = line.findLast(p => Math.abs(p[1] - last) > FLAT)
    if (rises) low = Math.min(low, rises[0])
    if (settles) high = Math.max(high, settles[0])
  }
  if (!(high > low)) return full
  if (midLogH !== undefined) [low, high] = [Math.min(low, midLogH), Math.max(high, midLogH)]
  // Round to halves so that the axis does not creep while a film is being tuned.
  return [Math.max(full[0], Math.floor((low - 2 * LOG2) * 2) / 2), Math.min(full[1], Math.ceil((high + 2 * LOG2) * 2) / 2)]
}

/**
 * Exposure axis: where the curves do something. Density axis: from 0 to the next half.
 * With `room` (editing) both axes get space around the points and end on round values, so an end point can be dragged
 * outwards and the plot does not rescale after every gesture.
 */
export function curveDomains(all: XyPoints[], room = false, midLogH?: number): { x: [number, number]; y: [number, number] } {
  // While editing, every control point must stay reachable: nothing is cut.
  let x = room ? extent(all.flatMap(p => (p.length ? [p[0][0], p[p.length - 1][0]] : []))) : activeRange(all, midLogH)
  if (room) x = [Math.floor((x[0] - 0.2) * 2) / 2, Math.ceil((x[1] + 0.2) * 2) / 2]
  const [, top] = extent(all.flatMap(p => p.map(q => q[1])))
  return { x, y: [0, niceDomain(0, Math.max(1, top * (room ? 1.2 : 1.04)), 8)[1]] }
}

/** Ticks of the second axis: whole stops from mid grey, placed in log exposure. */
export function stopTicks(domain: [number, number], midLogH: number, maxCount: number): { stops: number; logH: number }[] {
  const from = stopsFrom(domain[0], midLogH)
  const to = stopsFrom(domain[1], midLogH)
  // Photographers count whole stops: 1, 2, 3, 4 … never 2.5.
  const step = [1, 2, 3, 4, 5, 6, 8, 10].find(s => (to - from) / s <= maxCount) ?? 20
  return ticks(from / step, to / step, Math.ceil((to - from) / step))
    .filter(t => Number.isInteger(t))
    .map(t => ({ stops: t * step, logH: logFromStops(t * step, midLogH) }))
}

/**
 * Where a dragged control point may go: between its neighbours in exposure (with a small gap, the points must stay
 * strictly increasing) and inside the density axis. With `lockX` it only moves up and down.
 */
export function movePoint(
  points: XyPoints, index: number, x: number, y: number,
  bounds: { x: [number, number]; y: [number, number] }, lockX = false, gap = 0.05,
): XyPoints {
  const low = index > 0 ? points[index - 1][0] + gap : bounds.x[0]
  const high = index < points.length - 1 ? points[index + 1][0] - gap : bounds.x[1]
  const nx = lockX || low > high ? points[index][0] : clamp(x, low, high)
  const ny = clamp(y, bounds.y[0], bounds.y[1])
  return points.map((p, i): [number, number] => (i === index ? [Math.round(nx * 1000) / 1000, Math.round(ny * 1000) / 1000] : [p[0], p[1]]))
}

/** Numbers for the text description of one line. */
export function summarize(points: XyPoints, midLogH: number | undefined): { min: number; max: number; mid: number | undefined; rises: boolean } {
  const [min, max] = extent(points.map(p => p[1]))
  return {
    min, max,
    mid: midLogH === undefined ? undefined : valueAt(points, midLogH),
    rises: points.length > 1 && points[points.length - 1][1] >= points[0][1],
  }
}

/** Put line labels at the end where the lines are further apart. */
export function labelSide(lines: XyPoints[]): 'start' | 'end' {
  if (lines.length < 2) return lines[0] && lines[0].length && lines[0][0][1] > lines[0][lines[0].length - 1][1] ? 'start' : 'end'
  const spreadAt = (pick: (p: XyPoints) => number) => {
    const [min, max] = extent(lines.filter(l => l.length).map(pick))
    return max - min
  }
  return spreadAt(p => p[0][1]) > spreadAt(p => p[p.length - 1][1]) * 1.5 ? 'start' : 'end'
}
