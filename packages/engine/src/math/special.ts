/** ln Γ(x) for x > 0 (Lanczos). */
export function lnGamma(x: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5]
  let y = x
  const t = x + 5.5 - (x + 0.5) * Math.log(x + 5.5)
  let s = 1.000000000190015
  for (const k of c) s += k / ++y
  return -t + Math.log((2.5066282746310005 * s) / x)
}

/**
 * Regularised lower incomplete gamma function P(n, µ).
 * For whole n this is the probability that a Poisson variable with mean µ is at least n.
 */
export function gammaP(n: number, mu: number): number {
  if (!(mu > 0)) return 0
  if (n <= 0) return 1
  if (mu < n + 1) {
    let term = 1 / n
    let sum = term
    for (let k = 1; k < 500; k++) {
      term *= mu / (n + k)
      sum += term
      if (term < sum * 1e-14) break
    }
    return Math.min(1, sum * Math.exp(-mu + n * Math.log(mu) - lnGamma(n)))
  }
  let b = mu + 1 - n
  let c = 1e300
  let d = 1 / b
  let h = d
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - n)
    b += 2
    d = an * d + b
    if (Math.abs(d) < 1e-300) d = 1e-300
    c = b + an / c
    if (Math.abs(c) < 1e-300) c = 1e-300
    d = 1 / d
    const del = d * c
    h *= del
    if (Math.abs(del - 1) < 1e-14) break
  }
  return Math.max(0, 1 - Math.exp(-mu + n * Math.log(mu) - lnGamma(n)) * h)
}

/** Nodes z_i and weights w_i (sum 1) for the mean of f(z) over a standard normal distribution. */
export function normalNodes(count = 33, span = 4): { z: Float64Array; w: Float64Array } {
  const z = new Float64Array(count)
  const w = new Float64Array(count)
  let total = 0
  for (let i = 0; i < count; i++) {
    z[i] = -span + (2 * span * i) / (count - 1)
    w[i] = Math.exp(-0.5 * z[i] * z[i])
    total += w[i]
  }
  for (let i = 0; i < count; i++) w[i] /= total
  return { z, w }
}

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
