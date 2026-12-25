/** Plane geometry of a photographed flat page. */
import { NormalEquations } from './linear.ts'

export interface Point {
  x: number
  y: number
}

/** Row-major 3×3 projective transform. */
export type Homography = number[]

export function project(h: Homography, x: number, y: number): Point {
  const w = h[6] * x + h[7] * y + h[8]
  return { x: (h[0] * x + h[1] * y + h[2]) / w, y: (h[3] * x + h[4] * y + h[5]) / w }
}

/** Shift and scale that bring a point set to unit size: without it pixel and millimetre numbers make the fit ill-conditioned. */
function normalisation(points: Point[]): { cx: number; cy: number; s: number } {
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length
  const cy = points.reduce((s, p) => s + p.y, 0) / points.length
  const spread = points.reduce((s, p) => s + Math.hypot(p.x - cx, p.y - cy), 0) / points.length
  return { cx, cy, s: 1 / (spread || 1) }
}

/** Least-squares homography that maps `from` onto `to` (at least four pairs, no three of the four collinear). */
export function homography(from: Point[], to: Point[]): Homography {
  const a = normalisation(from), b = normalisation(to)
  const system = new NormalEquations(8, 1)
  const all = [0, 1, 2, 3, 4, 5, 6, 7]
  for (let i = 0; i < from.length; i++) {
    const x = (from[i].x - a.cx) * a.s, y = (from[i].y - a.cy) * a.s
    const u = (to[i].x - b.cx) * b.s, v = (to[i].y - b.cy) * b.s
    system.add(all, [x, y, 1, 0, 0, 0, -x * u, -y * u], [u])
    system.add(all, [0, 0, 0, x, y, 1, -x * v, -y * v], [v])
  }
  const [h] = system.solve()
  // Undo the normalisations: H = Tb⁻¹ · Hn · Ta.
  const n = [...h, 1]
  const m: number[] = []
  for (let r = 0; r < 3; r++) m.push(n[r * 3] * a.s, n[r * 3 + 1] * a.s, n[r * 3 + 2] - a.s * (n[r * 3] * a.cx + n[r * 3 + 1] * a.cy))
  const out: number[] = []
  for (let c = 0; c < 3; c++) out[c] = m[c] / b.s + b.cx * m[6 + c]
  for (let c = 0; c < 3; c++) out[3 + c] = m[3 + c] / b.s + b.cy * m[6 + c]
  for (let c = 0; c < 3; c++) out[6 + c] = m[6 + c]
  return out
}
