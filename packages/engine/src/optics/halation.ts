/**
 * Halation: light that crossed the emulsion, was reflected at the back of the base and exposes the emulsion again.
 * Geometry, Fresnel terms and returned exposure: docs/PHYSICS.md section 2 and docs/research/optics-of-film.md sections 3 to 6.
 */
import type { RadialKernel } from '../contracts.ts'
import { GRID, onGrid } from '../spectral/grid.ts'
import { LANES, type Vec4 } from '../types/common.ts'
import type { FilmBase, FilmStock, Halation } from '../types/film.ts'
import { besselI0Scaled, besselJ0 } from './bessel.ts'

/** 1 sigma of the sideways spread the returning light picks up in the emulsion itself (estimated 10 to 20 µm). */
export const EMULSION_SIGMA_UM = 12
/** Share of the returned light that the emulsion underside throws down again for a second bounce (estimated 0.1 to 0.5). */
export const UNDERSIDE_REFLECTANCE = 0.3
/**
 * Share of the light in a layer's own band that comes out below it, after absorption and backscatter (estimate 0.2 to 0.5).
 * Not taken from the stated layer thickness: fitted films thicken layers only to make room for their crystals.
 */
export const EMULSION_TRANSMITTANCE = 0.35
/** Returning light is diffuse and oblique, so a layer absorbs more of it than of the light from the lens (estimate 1 to 2). */
export const RETURN_ABSORPTION = 1.5
/** Optical densities for blue light (estimates): what silver halide adds per layer, and the yellow filter of a colour film. */
const HALIDE_BLUE_DENSITY = 0.3
const FILTER_BLUE_DENSITY = 1
/** One-pass transmittance of the usual antihalation layers: densities 0.7, 0.8 and 0.2. */
export const ANTIHALATION_TRANSMITTANCE: Record<Halation['layer'], number> = { undercoat: 0.2, remjet: 0.15, 'dyed-base': 0.6, none: 1 }
/** The kernel reaches this many times 2·thickness; less than 1 % of the returned light lands further out. */
const SUPPORT = 12
/** Kernel samples per 2·thickness: 4 µm on 35 mm film, a third of the emulsion blur. */
const SAMPLES = 64

/**
 * The kernel is built for at least this thickness (µm) and refractive index. A film may state any positive thickness and
 * any index from 1, but far below real supports the samples no longer resolve the emulsion blur (and building takes
 * forever), and near index 1 the ring lies beyond the kernel, which would then be normalised rounding noise.
 */
const MIN_THICKNESS_UM = 25
const MIN_INDEX = 1.2

/** Unpolarised Fresnel reflectance of the base/air surface for a ray inside the base at angle θ to the normal. */
export function backReflectance(cosTheta: number, n: number): number {
  const sinOut = n * Math.sqrt(Math.max(0, 1 - cosTheta * cosTheta))
  if (sinOut >= 1) return 1
  const cosOut = Math.sqrt(1 - sinOut * sinOut)
  const s = (n * cosTheta - cosOut) / (n * cosTheta + cosOut)
  const p = (cosTheta - n * cosOut) / (cosTheta + n * cosOut)
  return (s * s + p * p) / 2
}

/** Radius of the halation ring, 2·d·tan θc with sin θc = 1/n: where total internal reflection sets in. */
export const ringRadiusUm = (base: FilmBase): number => (2 * base.thicknessUm) / Math.sqrt(base.refractiveIndex ** 2 - 1)

/** T^(2/cos θ): down and up through the antihalation layer. The floor keeps the logarithm finite for an opaque layer. */
const antihalation = (transmittance: number, cosTheta: number) => Math.exp((2 * Math.log(Math.max(transmittance, 1e-4))) / cosTheta)

/**
 * Share of the light entering the base diffusely (Lambertian) that returns to the emulsion:
 * ∫ R(θ)·T^(2/cos θ) d(sin²θ).
 */
export function returnedFraction(base: FilmBase, transmittance: number): number {
  const steps = 4000
  let sum = 0
  for (let i = 0; i < steps; i++) {
    const c = (i + 0.5) / steps
    sum += backReflectance(c, base.refractiveIndex) * antihalation(transmittance, c) * 2 * c
  }
  return sum / steps
}

/** One reflection: irradiance at radius r µm per unit of light entering the base at r = 0, in 1/µm². */
export function singleBounce(base: FilmBase, transmittance: number): (r: number) => number {
  const a = 2 * base.thicknessUm
  return r => {
    const c = a / Math.hypot(r, a)
    return (backReflectance(c, base.refractiveIndex) * antihalation(transmittance, c) * c ** 4) / (Math.PI * a * a)
  }
}

/**
 * Self-convolution of a radial function h in the plane at radius r. By symmetry twice the integral over the half plane
 * closer to the origin than to (r, 0), so that the sharp centre is always sampled finely. `scale`: width of h in µm.
 */
function selfConvolve(h: (r: number) => number, scale: number, r: number): number {
  const radii = 160
  const angles = 48
  let sum = 0
  for (let i = 0; i < radii; i++) {
    const u = ((i + 0.5) / radii) * (Math.PI / 2)
    const s = scale * Math.tan(u)
    const from = Math.acos(Math.min(1, r / (2 * s)))
    const step = (Math.PI - from) / angles
    let ring = 0
    for (let j = 0; j < angles; j++) ring += h(Math.sqrt(Math.max(0, r * r + s * s - 2 * r * s * Math.cos(from + (j + 0.5) * step))))
    sum += h(s) * ring * step * s * (scale / Math.cos(u) ** 2)
  }
  // ×2 for the other half plane, ×2 for the angles from π to 2π.
  return (4 * sum * (Math.PI / 2)) / radii
}

/** Convolution of a radial function with a normalised 2D Gaussian, evaluated at radius r. */
function blurRadial(h: (r: number) => number, sigma: number, step: number, r: number): number {
  const ds = Math.min(step, sigma / 4)
  let sum = 0
  for (let s = Math.max(0, r - 6 * sigma) + ds / 2; s < r + 6 * sigma; s += ds) {
    sum += h(s) * s * Math.exp(-((r - s) ** 2) / (2 * sigma * sigma)) * besselI0Scaled((r * s) / (sigma * sigma))
  }
  return (sum * ds) / (sigma * sigma)
}

/** Trapezoid rule for ∫ value(r)·f(r)·2πr dr over the samples of a kernel. */
function overPlane(kernel: RadialKernel, f: (r: number) => number = () => 1): number {
  const { value, stepUm } = kernel
  // The Euler–Maclaurin term at r = 0, where the integrand value·f·r rises with slope value(0)·f(0).
  let sum = (value[0] * f(0) * stepUm) / 12
  for (let i = 1; i < value.length; i++) {
    const r = i * stepUm
    sum += value[i] * f(r) * r * (i === value.length - 1 ? 0.5 : 1)
  }
  return 2 * Math.PI * stepUm * sum
}

/**
 * Normalised point spread function of halation: the ring of one reflection, a weaker second reflection (self-convolution
 * times the underside reflectance) and the sideways spread in the emulsion.
 *
 * The result is kept per base and antihalation layer (it takes some hundred milliseconds, and the same object lets
 * HalationStage reuse its transfer function): do not change it.
 */
export function halationKernel(base: FilmBase, halation: Halation): RadialKernel {
  const key = `${base.thicknessUm} ${base.refractiveIndex} ${halation.transmittance}`
  let kernel = kernels.get(key)
  if (!kernel) {
    if (kernels.size >= 16) kernels.clear() // a film designer dragging a slider must not fill the memory
    kernels.set(key, (kernel = buildKernel(base, halation)))
  }
  return kernel
}

const kernels = new Map<string, RadialKernel>()

function buildKernel(base: FilmBase, halation: Halation): RadialKernel {
  const support = { ...base, thicknessUm: Math.max(MIN_THICKNESS_UM, base.thicknessUm), refractiveIndex: Math.max(MIN_INDEX, base.refractiveIndex) }
  const a = 2 * support.thicknessUm
  const once = singleBounce(support, halation.transmittance)

  // The second bounce is broad and weak: tabulate it on a coarse grid, equidistant in atan(r/a).
  const last = 64
  const uMax = Math.atan(SUPPORT + 1)
  const table = Array.from({ length: last + 1 }, (_, i) => selfConvolve(once, a, a * Math.tan((uMax * i) / last)))
  const twice = (r: number) => {
    const t = Math.min(last - 1e-9, (Math.atan(r / a) / uMax) * last)
    const i = Math.floor(t)
    return table[i] + (table[i + 1] - table[i]) * (t - i)
  }
  const sharp = (r: number) => once(r) + UNDERSIDE_REFLECTANCE * twice(r)

  const stepUm = a / SAMPLES
  const value = Float64Array.from({ length: SUPPORT * SAMPLES + 1 }, (_, i) => blurRadial(sharp, EMULSION_SIGMA_UM, stepUm, i * stepUm))
  const total = overPlane({ stepUm, value })
  return { stepUm, value: value.map(v => v / total) }
}

/** Transfer function of a radial kernel: value[i] at the spatial frequency i·nuStep in cycles per µm, zero beyond the table. */
export interface TransferTable { nuStep: number; value: Float32Array }

/** Hankel transform H(ν) = ∫ h(r)·J₀(2πνr)·2πr dr. The kernel is real and symmetric, so H is real and H(0) = 1. */
export function transferFunction(kernel: RadialKernel): TransferTable {
  // Spaced 1/(8·reach), fine enough to interpolate, up to ν = 1/(4·step), where the blur in the emulsion has left nothing.
  const count = 2 * kernel.value.length - 1
  const nuStep = 1 / (8 * (kernel.value.length - 1) * kernel.stepUm)
  const value = Float32Array.from({ length: count }, (_, k) => overPlane(kernel, r => besselJ0(2 * Math.PI * k * nuStep * r)))
  return { nuStep, value }
}

/**
 * Cubic (Catmull–Rom) interpolation in a transfer table. H is even in ν. Linear interpolation would
 * move a few per mille of the light far away from its source.
 */
export function transferAt(table: TransferTable, nu: number): number {
  const t = nu / table.nuStep
  const i = Math.floor(t)
  if (i + 2 >= table.value.length) return 0
  // No array destructuring: this is evaluated millions of times to fill the filter of an FFT grid.
  const v = table.value
  const a = v[i === 0 ? 1 : i - 1], b = v[i], c = v[i + 1], d = v[i + 2]
  const f = t - i
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
}

/** 1 for blue light, 0 from green on: silver halide and the yellow filter both stop absorbing around 500 nm. */
const blueness = (nm: number) => 1 / (1 + Math.exp((nm - 500) / 10))

/** Mean of f(λ) over the energy sensitivity of a layer. */
function overBand(sensitivity: ArrayLike<number>, f: (nm: number) => number): number {
  let sum = 0, total = 0
  GRID.forEach((nm, i) => {
    sum += sensitivity[i] * f(nm)
    total += sensitivity[i]
  })
  return total > 0 ? sum / total : 0
}

/**
 * Estimate of `Halation.gain`, the returned exposure of each lane relative to its direct exposure on a large even area.
 * Returning light reaches the lowest layer first: it crosses a layer once on the way down and everything below it twice
 * (down and back), and passes the antihalation layer twice. Blue light is also absorbed by the silver halide on the way, and
 * by the yellow filter that colour films carry under their blue-sensitive top layers.
 */
export function defaultGain(stock: Pick<FilmStock, 'base' | 'emulsions' | 'halation'>): Vec4 {
  const gain: Vec4 = [0, 0, 0, 0]
  if (stock.base.material === 'paper') return gain // opaque: nothing comes back
  const once = returnedFraction(stock.base, stock.halation.transmittance)
  const back = once * (1 + UNDERSIDE_REFLECTANCE * once)
  const layers = stock.emulsions.slice(0, LANES) // listed from the lens side down to the base
  const sensitivities = layers.map(e => onGrid(e.sensitivity, -Infinity).map(logS => 10 ** logS))
  // The filter lies above the first layer that is not blue-sensitive; -1 or 0: there is none.
  const filtered = sensitivities.findIndex(s => overBand(s, blueness) < 0.5)
  layers.forEach(({ lane }, i) => {
    const crossings = 1 + 2 * (layers.length - 1 - i)
    gain[lane] = back * RETURN_ABSORPTION * overBand(sensitivities[i], nm => {
      const density = crossings * HALIDE_BLUE_DENSITY + (i < filtered ? 2 * FILTER_BLUE_DENSITY : 0)
      return EMULSION_TRANSMITTANCE ** crossings * 10 ** (-density * blueness(nm))
    })
  })
  return gain
}

/** The antihalation of a film as it is usually built: what the film fit and the designer put into `FilmStock.halation`. */
export function defaultHalation(stock: Pick<FilmStock, 'base' | 'emulsions'>, layer: Halation['layer']): Halation {
  const halation: Halation = { layer, transmittance: ANTIHALATION_TRANSMITTANCE[layer], gain: [0, 0, 0, 0] }
  return { ...halation, gain: defaultGain({ ...stock, halation }) }
}
