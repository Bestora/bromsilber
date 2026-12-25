import type { Mat3, Vec3 } from '../types/common.ts'

export const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]

export function mul3(a: Mat3, b: Mat3): Mat3 {
  const o = new Array(9) as unknown as Mat3
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]
  return o
}

export function apply3(m: Mat3, v: ArrayLike<number>): Vec3 {
  return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]]
}

export function inv3(m: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m
  const A = e * i - f * h
  const B = f * g - d * i
  const C = d * h - e * g
  const det = a * A + b * B + c * C
  if (!Number.isFinite(1 / det)) throw new Error('inv3: matrix is singular')
  return [A / det, (c * h - b * i) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, (c * d - a * f) / det, C / det, (b * g - a * h) / det, (a * e - b * d) / det]
}

export const diag3 = (v: ArrayLike<number>): Mat3 => [v[0], 0, 0, 0, v[1], 0, 0, 0, v[2]]

/** Solve A·x = b by Gaussian elimination with partial pivoting. A is given as rows. */
export function solve(A: number[][], b: number[]): number[] {
  const n = b.length
  const M = A.map((r, i) => [...r, b[i]])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-300) throw new Error('solve: matrix is singular')
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c]
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  const x = new Array<number>(n).fill(0)
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n]
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]
    x[r] = s / M[r][r]
  }
  return x
}

/** Non-negative least squares (Lawson–Hanson): minimise |A·x − b| with x ≥ 0. A has rows = observations. */
export function nnls(A: number[][], b: number[], iterations = 300): number[] {
  const m = A.length
  const n = A[0].length
  const x = new Array<number>(n).fill(0)
  const passive = new Array<boolean>(n).fill(false)
  const residual = () => b.map((v, i) => v - A[i].reduce((s, a, j) => s + a * x[j], 0))
  for (let it = 0; it < iterations; it++) {
    const r = residual()
    let best = -1
    let max = 1e-10
    for (let j = 0; j < n; j++) {
      if (passive[j]) continue
      let g = 0
      for (let i = 0; i < m; i++) g += A[i][j] * r[i]
      if (g > max) { max = g; best = j }
    }
    if (best < 0) break
    passive[best] = true
    for (let inner = 0; inner < n + 5; inner++) {
      const idx = passive.flatMap((p, j) => (p ? [j] : []))
      const N = idx.map(j => idx.map(k => A.reduce((s, row) => s + row[j] * row[k], 0) + (j === k ? 1e-12 : 0)))
      const y = solve(N, idx.map(j => A.reduce((s, row, i) => s + row[j] * b[i], 0)))
      if (y.every(v => v > 0)) { idx.forEach((j, i) => (x[j] = y[i])); break }
      let alpha = 1
      idx.forEach((j, i) => { if (y[i] <= 0) alpha = Math.min(alpha, x[j] / (x[j] - y[i])) })
      idx.forEach((j, i) => { x[j] += alpha * (y[i] - x[j]); if (x[j] <= 1e-12) { x[j] = 0; passive[j] = false } })
    }
  }
  return x
}
