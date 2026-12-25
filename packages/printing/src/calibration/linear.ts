/** Least squares for the fits of this folder. The smoothness penalty of the printer model gives a banded matrix, so the band is used. */

/**
 * Symmetric positive definite band matrix, lower half stored row by row: entry (i, j) with 0 ≤ i − j ≤ band.
 * A full matrix is simply `band = size − 1`.
 */
export class NormalEquations {
  readonly size: number
  readonly band: number
  readonly matrix: Float64Array
  readonly rhs: Float64Array[]

  constructor(size: number, rhsCount: number, band = size - 1) {
    this.size = size
    this.band = Math.min(band, size - 1)
    this.matrix = new Float64Array(size * (this.band + 1))
    this.rhs = Array.from({ length: rhsCount }, () => new Float64Array(size))
  }

  /** Adds the equation Σ values[k]·x[indices[k]] = targets[r] (for every right-hand side r) with a weight. */
  add(indices: ArrayLike<number>, values: ArrayLike<number>, targets: ArrayLike<number>, weight = 1): void {
    for (let a = 0; a < indices.length; a++) {
      const i = indices[a]
      for (let r = 0; r < this.rhs.length; r++) this.rhs[r][i] += weight * values[a] * targets[r]
      for (let b = 0; b < indices.length; b++) {
        const j = indices[b]
        if (j <= i) this.matrix[i * (this.band + 1) + (i - j)] += weight * values[a] * values[b]
      }
    }
  }

  /** Cholesky solution for every right-hand side. Destroys the matrix. */
  solve(): Float64Array[] {
    const { size: n, band, matrix: m } = this
    const w = band + 1
    for (let i = 0; i < n; i++) {
      for (let j = Math.max(0, i - band); j <= i; j++) {
        let sum = m[i * w + (i - j)]
        for (let k = Math.max(0, i - band); k < j; k++) sum -= m[i * w + (i - k)] * m[j * w + (j - k)]
        if (i === j) {
          if (!(sum > 0)) throw new Error('least squares: the system is not solvable (too few or degenerate data)')
          m[i * w] = Math.sqrt(sum)
        } else m[i * w + (i - j)] = sum / m[j * w]
      }
    }
    return this.rhs.map(b => {
      const x = Float64Array.from(b)
      for (let i = 0; i < n; i++) {
        for (let k = Math.max(0, i - band); k < i; k++) x[i] -= m[i * w + (i - k)] * x[k]
        x[i] /= m[i * w]
      }
      for (let i = n - 1; i >= 0; i--) {
        for (let k = i + 1; k <= Math.min(n - 1, i + band); k++) x[i] -= m[k * w + (k - i)] * x[k]
        x[i] /= m[i * w]
      }
      return x
    })
  }
}
