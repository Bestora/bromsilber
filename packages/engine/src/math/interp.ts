import type { Points } from '../types/common.ts'

/** Linear interpolation in a table of [x, y]. Outside: `edge` clamps to the end value, a number is returned as is. */
export function lerpPoints(p: Points, x: number, outside: 'edge' | number = 'edge'): number {
  const n = p.length
  if (n === 0) return typeof outside === 'number' ? outside : 0
  if (x < p[0][0]) return outside === 'edge' ? p[0][1] : outside
  if (x > p[n - 1][0]) return outside === 'edge' ? p[n - 1][1] : outside
  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p[m][0] <= x) lo = m; else hi = m }
  const [x0, y0] = p[lo]
  const [x1, y1] = p[hi]
  return x1 === x0 ? y0 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
}

/** Monotone cubic interpolation (Fritsch–Carlson). Never overshoots, constant outside. */
export function monotoneCubic(p: Points): (x: number) => number {
  const n = p.length
  if (n < 2) return () => p[0]?.[1] ?? 0
  const h: number[] = []
  const s: number[] = []
  for (let i = 0; i < n - 1; i++) { h[i] = p[i + 1][0] - p[i][0]; s[i] = (p[i + 1][1] - p[i][1]) / h[i] }
  const m: number[] = [s[0]]
  for (let i = 1; i < n - 1; i++) {
    if (s[i - 1] * s[i] <= 0) m[i] = 0
    else { const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m[i] = (w1 + w2) / (w1 / s[i - 1] + w2 / s[i]) }
  }
  m[n - 1] = s[n - 2]
  return x => {
    if (x <= p[0][0]) return p[0][1]
    if (x >= p[n - 1][0]) return p[n - 1][1]
    let lo = 0, hi = n - 1
    while (hi - lo > 1) { const k = (lo + hi) >> 1; if (p[k][0] <= x) lo = k; else hi = k }
    const t = (x - p[lo][0]) / h[lo], t2 = t * t, t3 = t2 * t
    return (2 * t3 - 3 * t2 + 1) * p[lo][1] + (t3 - 2 * t2 + t) * h[lo] * m[lo] + (-2 * t3 + 3 * t2) * p[hi][1] + (t3 - t2) * h[lo] * m[hi]
  }
}

/** Inverse of a strictly monotone table: returns points sorted by the old y. */
export function invertPoints(p: Points): Points {
  const q = p.map(([x, y]) => [y, x] as [number, number]).sort((a, b) => a[0] - b[0])
  return q.filter((v, i) => i === 0 || v[0] > q[i - 1][0] + 1e-12)
}
