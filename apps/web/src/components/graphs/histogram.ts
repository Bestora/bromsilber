/** The histogram of the engine (256 bins of log2 light) as columns in stops. No DOM. */

/** Bins of the engine's meter stage: log2 of linear light from −12 to +4, 0 = paper white. */
export const HISTOGRAM_RANGE: [number, number] = [-12, 4]
/** log2(0.18): mid grey in stops below white. */
export const MID_GREY_STOPS = Math.log2(0.18)

export interface Column {
  /** Edges in stops relative to white. */
  from: number
  to: number
  /** Share of all pixels, 0..1. */
  share: number
}

export function totalOf(bins: ArrayLike<number>): number {
  let sum = 0
  for (let i = 0; i < bins.length; i++) sum += bins[i]
  return sum
}

/**
 * The stops to show: ten below white up to white, wider only if a noticeable number of pixels lies outside.
 */
export function visibleRange(bins: ArrayLike<number>, range = HISTOGRAM_RANGE): [number, number] {
  const total = totalOf(bins)
  const perStop = bins.length / (range[1] - range[0])
  let last = -1
  let above = 0
  for (let i = bins.length - 1; i >= 0; i--) {
    above += bins[i]
    if (above > total * 0.002) { last = i; break }
  }
  const top = last < 0 ? 0 : Math.ceil(range[0] + (last + 1) / perStop)
  return [Math.max(range[0], -10), Math.min(range[1], Math.max(0, top))]
}

/** Sum the bins into `count` equal columns over `shown`. Pixels darker or lighter than that go into the outer columns. */
export function columns(bins: ArrayLike<number>, count: number, shown: [number, number], range = HISTOGRAM_RANGE): Column[] {
  const total = totalOf(bins) || 1
  const step = (shown[1] - shown[0]) / count
  const out: Column[] = Array.from({ length: count }, (_, i) => ({ from: shown[0] + i * step, to: shown[0] + (i + 1) * step, share: 0 }))
  const width = (range[1] - range[0]) / bins.length
  for (let b = 0; b < bins.length; b++) {
    if (!bins[b]) continue
    // A bin that straddles two columns is shared between them, otherwise the columns beat against the bins.
    const lo = range[0] + b * width, hi = lo + width
    const first = Math.floor((lo - shown[0]) / step), last = Math.floor((hi - shown[0]) / step - 1e-9)
    for (let c = first; c <= last; c++) {
      const overlap = Math.min(hi, shown[0] + (c + 1) * step) - Math.max(lo, shown[0] + c * step)
      out[Math.min(count - 1, Math.max(0, c))].share += (bins[b] / total) * (overlap / width)
    }
  }
  return out
}

/** Height of the axis: a single spike (a black border, a white sky) must not flatten everything else. */
export function ceilingOf(cols: Column[]): number {
  const sorted = cols.map(c => c.share).sort((a, b) => b - a)
  const max = sorted[0] ?? 0
  const third = sorted[Math.min(2, sorted.length - 1)] ?? 0
  return Math.min(max, third * 1.8) || max || 1
}

/** Share of pixels darker than mid grey, for the text description. */
export function shareBelow(bins: ArrayLike<number>, stops: number, range = HISTOGRAM_RANGE): number {
  const total = totalOf(bins) || 1
  const end = Math.round(((stops - range[0]) / (range[1] - range[0])) * bins.length)
  let sum = 0
  for (let i = 0; i < Math.min(end, bins.length); i++) sum += bins[i]
  return sum / total
}
