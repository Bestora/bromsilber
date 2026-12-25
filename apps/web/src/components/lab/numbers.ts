/** Numbers the lab shows that follow directly from the film description. */
import type { FilmStock } from '@bromsilber/engine/types/film'

const SPEEDS = [6, 8, 10, 12, 16, 20, 25, 32, 40, 50, 64, 80, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6400, 8000, 10000, 12800, 16000, 20000, 25600]

/** The nearest speed a film box would print (third stops). */
export function boxSpeed(iso: number): number {
  if (!(iso > 0)) return SPEEDS[0]
  return SPEEDS.reduce((best, s) => (Math.abs(Math.log2(s / iso)) < Math.abs(Math.log2(best / iso)) ? s : best))
}

/** Crystals of all layers on one µm² of film. */
export const crystalsPerUm2 = (film: FilmStock): number => film.emulsions.reduce((n, e) => n + e.crystals.reduce((m, c) => m + c.coveragePerUm2, 0), 0)

/** Radius of the halation ring in µm: light that hits the back of the base at the critical angle comes back this far away. */
export function haloRadiusUm(film: FilmStock): number {
  const n = film.base.refractiveIndex
  return 2 * film.base.thicknessUm * Math.tan(Math.asin(1 / n))
}

/**
 * Radial profile of the light coming back from the back of the base (docs/PHYSICS.md section 2), unnormalised:
 * R(θ) · T^(2/cos θ) · cos⁴ θ with tan θ = r / 2d.
 */
export function haloProfile(rUm: number, film: FilmStock): number {
  const n = film.base.refractiveIndex
  const theta = Math.atan(rUm / (2 * film.base.thicknessUm))
  return fresnel(theta, n) * film.halation.transmittance ** (2 / Math.cos(theta)) * Math.cos(theta) ** 4
}

/** Unpolarised reflectance inside the base at the boundary to air; 1 beyond the critical angle. */
export function fresnel(theta: number, n: number): number {
  const sinOut = n * Math.sin(theta)
  if (sinOut >= 1) return 1
  const cosIn = Math.cos(theta)
  const cosOut = Math.sqrt(1 - sinOut * sinOut)
  const rs = (n * cosIn - cosOut) / (n * cosIn + cosOut)
  const rp = (cosIn - n * cosOut) / (cosIn + n * cosOut)
  return (rs * rs + rp * rp) / 2
}
