/** SVG path strings and label placement. No DOM. */
import type { XyPoints } from './types.ts'

const r = (v: number): number => Math.round(v * 100) / 100

export function linePath(points: XyPoints, x: (v: number) => number, y: (v: number) => number): string {
  return points.map(([px, py], i) => `${i ? 'L' : 'M'}${r(x(px))} ${r(y(py))}`).join('')
}

export function areaPath(points: XyPoints, x: (v: number) => number, y: (v: number) => number, baseline: number): string {
  if (!points.length) return ''
  return `${linePath(points, x, y)}L${r(x(points[points.length - 1][0]))} ${r(baseline)}L${r(x(points[0][0]))} ${r(baseline)}Z`
}

/** Linear interpolation; holds the end values outside. */
export function valueAt(points: XyPoints, x: number): number {
  const n = points.length
  if (!n) return NaN
  if (x <= points[0][0]) return points[0][1]
  if (x >= points[n - 1][0]) return points[n - 1][1]
  let low = 0, high = n - 1
  while (high - low > 1) {
    const mid = (low + high) >> 1
    if (points[mid][0] <= x) low = mid
    else high = mid
  }
  const [x0, y0] = points[low]
  const [x1, y1] = points[high]
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0 || 1)
}

/**
 * Monotone cubic interpolation (Fritsch–Carlson) as a Bézier path: smooth through control points and never overshoots,
 * so a dragged point cannot make a characteristic curve wiggle where the points do not.
 */
export function smoothPath(points: XyPoints, x: (v: number) => number, y: (v: number) => number): string {
  const p = points.map(([a, b]) => [x(a), y(b)])
  const n = p.length
  if (n < 3) return linePath(points, x, y)
  const h = Array.from({ length: n - 1 }, (_, i) => p[i + 1][0] - p[i][0] || 1e-6)
  const s = h.map((d, i) => (p[i + 1][1] - p[i][1]) / d)
  const m = p.map((_, i) => {
    if (i === 0) return s[0]
    if (i === n - 1) return s[n - 2]
    if (s[i - 1] * s[i] <= 0) return 0
    const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]
    return (w1 + w2) / (w1 / s[i - 1] + w2 / s[i])
  })
  let d = `M${r(p[0][0])} ${r(p[0][1])}`
  for (let i = 0; i < n - 1; i++) {
    const t = h[i] / 3
    d += `C${r(p[i][0] + t)} ${r(p[i][1] + m[i] * t)} ${r(p[i + 1][0] - t)} ${r(p[i + 1][1] - m[i + 1] * t)} ${r(p[i + 1][0])} ${r(p[i + 1][1])}`
  }
  return d
}

/**
 * Move labels apart on one axis: each wants its own position, neighbours keep at least `gap`, all stay inside [min, max].
 * Returns the new positions in the order of the input.
 */
export function spread(wanted: number[], gap: number, min: number, max: number): number[] {
  const order = wanted.map((_, i) => i).sort((a, b) => wanted[a] - wanted[b])
  // Clusters of touching labels sit centred on the mean of what their members want.
  const clusters: { start: number; size: number; sum: number }[] = []
  const place = (c: { start: number; size: number; sum: number }) =>
    Math.min(max - (c.size - 1) * gap, Math.max(min, c.sum / c.size - ((c.size - 1) * gap) / 2))
  order.forEach((i, rank) => {
    let cluster = { start: rank, size: 1, sum: wanted[i] }
    while (clusters.length) {
      const prev = clusters[clusters.length - 1]
      if (place(prev) + prev.size * gap <= place(cluster)) break
      clusters.pop()
      cluster = { start: prev.start, size: prev.size + cluster.size, sum: prev.sum + cluster.sum }
    }
    clusters.push(cluster)
  })
  const out = new Array<number>(wanted.length)
  for (const c of clusters) for (let k = 0; k < c.size; k++) out[order[c.start + k]] = place(c) + k * gap
  return out
}
