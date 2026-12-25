/** Bessel functions for the radially symmetric optics. Both approximations are good to about 1e-7. */

/** J₀(x): rational approximations of Numerical Recipes (bessj0). */
export function besselJ0(x: number): number {
  const ax = Math.abs(x)
  if (ax < 8) {
    const y = x * x
    const top = 57568490574 + y * (-13362590354 + y * (651619640.7 + y * (-11214424.18 + y * (77392.33017 + y * -184.9052456))))
    const bottom = 57568490411 + y * (1029532985 + y * (9494680.718 + y * (59272.64853 + y * (267.8532712 + y))))
    return top / bottom
  }
  const z = 8 / ax
  const y = z * z
  const phase = ax - 0.785398164
  const p = 1 + y * (-0.1098628627e-2 + y * (0.2734510407e-4 + y * (-0.2073370639e-5 + y * 0.2093887211e-6)))
  const q = -0.1562499995e-1 + y * (0.1430488765e-3 + y * (-0.6911147651e-5 + y * (0.7621095161e-6 - y * 0.934935152e-7)))
  return Math.sqrt(0.636619772 / ax) * (p * Math.cos(phase) - z * q * Math.sin(phase))
}

/** e^(−x)·I₀(x) for x ≥ 0 (Abramowitz & Stegun 9.8.1 and 9.8.2). Scaled so that it cannot overflow. */
export function besselI0Scaled(x: number): number {
  if (x <= 3.75) {
    const t = (x / 3.75) ** 2
    const i0 = 1 + t * (3.5156229 + t * (3.0899424 + t * (1.2067492 + t * (0.2659732 + t * (0.0360768 + t * 0.0045813)))))
    return Math.exp(-x) * i0
  }
  const t = 3.75 / x
  const p = 0.39894228 + t * (0.01328592 + t * (0.00225319 + t * (-0.00157565 + t * (0.00916281 + t * (-0.02057706 + t * (0.02635537 + t * (-0.01647633 + t * 0.00392377)))))))
  return p / Math.sqrt(x)
}
