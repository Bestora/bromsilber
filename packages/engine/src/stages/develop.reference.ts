/** Double-precision reference of stages/develop.ts. The diffusion kernel is computed here for the shaders too. */
import type { CompiledFilm, Region } from '../contracts.ts'
import { atExposure, developStep, developStepLengths, DEVELOP_STEPS } from '../film/neutral.ts'
import { LANES } from '../types/common.ts'

/** A field on the CPU, row by row, `channels` values per pixel. */
export interface Plane {
  data: Float32Array | Float64Array
  width: number
  height: number
}

/** Share of a diffusion kernel that may be cut off. */
const TAIL = 1e-4

/**
 * Discrete Gaussian e^(−t)·I_n(t) for n = 0…radius: the exact solution of diffusion on a pixel grid, with variance t in px².
 * Unlike a sampled Gaussian it is right for any t, also far below one pixel, and t simply adds up over successive steps.
 */
export function discreteGaussian(variance: number): Float64Array {
  if (!(variance > TAIL)) return Float64Array.of(1)
  // Miller's backward recurrence I(n−1) = I(n+1) + (2n/t)·I(n) is stable; the sum Σ I(n) = e^t gives the scale.
  const start = Math.ceil(8 * Math.sqrt(variance)) + 8
  const w = new Float64Array(start + 2)
  w[start] = 1
  for (let n = start; n > 0; n--) {
    w[n - 1] = w[n + 1] + ((2 * n) / variance) * w[n]
    if (w[n - 1] > 1e200) for (let k = n - 1; k <= start; k++) w[k] *= 1e-200
  }
  const total = w.reduce((s, v) => s + 2 * v, -w[0])
  let kept = w[0]
  let radius = 0
  while (kept < (1 - TAIL) * total) kept += 2 * w[++radius]
  return w.slice(0, radius + 1).map(v => v / kept)
}

/** Pixel index with mirrored borders (−1 → 0, n → n − 1), for any distance outside. */
export function mirror(i: number, n: number): number {
  const m = ((i % (2 * n)) + 2 * n) % (2 * n)
  return m < n ? m : 2 * n - 1 - m
}

/** Separable convolution of every channel with a symmetric kernel given by its half [0…radius]. Mirrored borders conserve the sum. */
export function diffuse(plane: Plane, channels: number, kernel: Float64Array): Float64Array {
  const { width, height } = plane
  const pass = (src: ArrayLike<number>, dx: number, dy: number) =>
    Float64Array.from({ length: width * height * channels }, (_, i) => {
      const c = i % channels
      const pixel = (i - c) / channels
      const x = pixel % width
      const y = (pixel - x) / width
      let sum = 0
      for (let k = 1; k < kernel.length; k++) {
        const before = src[(mirror(y - k * dy, height) * width + mirror(x - k * dx, width)) * channels + c]
        const after = src[(mirror(y + k * dy, height) * width + mirror(x + k * dx, width)) * channels + c]
        sum += kernel[k] * (before + after - 2 * src[i])
      }
      return src[i] + sum
    })
  return pass(pass(plane.data, 1, 0), 0, 1)
}

/** Bilinear sample at pixel coordinates (0 = centre of the first pixel), clamped to the edge. */
export function sampleBilinear(plane: Plane, channels: number, x: number, y: number, channel: number): number {
  const { data, width, height } = plane
  const cx = Math.min(width - 1, Math.max(0, x))
  const cy = Math.min(height - 1, Math.max(0, y))
  const x0 = Math.floor(cx), y0 = Math.floor(cy)
  const x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1)
  const at = (i: number, j: number) => data[(j * width + i) * channels + channel]
  const mix = (a: number, b: number, f: number) => a + (b - a) * f
  return mix(mix(at(x0, y0), at(x1, y0), cx - x0), mix(at(x0, y1), at(x1, y1), cx - x0), cy - y0)
}

/** Developable density X of every pixel and lane from the film's latent table. */
export function latentDensity(film: CompiledFilm, exposure: Plane): Float64Array {
  return Float64Array.from({ length: exposure.data.length }, (_, i) => atExposure(film.latent, exposure.data[i], i % LANES))
}

/** Variance in px² that something spreading with `sigmaUm` over the standard time gains in one step. */
export const stepVariance = (sigmaUm: number, dt: number, pitchUm: number): number => (sigmaUm * sigmaUm * dt) / (pitchUm * pitchUm)

/**
 * Developed fraction g of every pixel and lane. `tau` is the effective development time from the bath, sampled through `bathRegion`.
 * Each step develops with the inhibitor present and adds what was released (`developStep`), then the inhibitor spreads sideways over
 * the time between the middle of this step and the middle of the next one.
 */
export function developReference(film: CompiledFilm, exposure: Plane, region: Region, tau: Plane, bathRegion: Region, steps = DEVELOP_STEPS): Float64Array {
  const d = film.development
  const { width, height } = exposure
  const inBath = (pixel: number, origin: number, bathOrigin: number) => (origin + (pixel + 0.5) * region.scale - bathOrigin) / bathRegion.scale - 0.5

  const X = latentDensity(film, exposure)
  const k = Float64Array.from(X, (_, i) => {
    const c = i % LANES
    const pixel = (i - c) / LANES
    const x = pixel % width
    const y = (pixel - x) / width
    const strength = sampleBilinear(tau, LANES, inBath(x, region.x, bathRegion.x), inBath(y, region.y, bathRegion.y), c)
    return d.rate[c] * atExposure(d.rateFactor, exposure.data[i], c) * strength
  })
  const g = new Float64Array(X.length)
  let inhibitor: Float64Array = new Float64Array(X.length)
  const lengths = developStepLengths(d.time, steps)
  lengths.forEach((dt, s) => {
    for (let i = 0; i < X.length; i += LANES) {
      const developed = Array.from(g.subarray(i, i + LANES))
      const present = Array.from(inhibitor.subarray(i, i + LANES))
      developStep(d, X.subarray(i, i + LANES), Array.from(k.subarray(i, i + LANES), v => v * dt), dt, developed, present)
      g.set(developed, i)
      inhibitor.set(present, i)
    }
    if (s === lengths.length - 1) return
    const spread = stepVariance(d.inhibitorUm, (dt + lengths[s + 1]) / 2, region.umPerPixel * region.scale)
    inhibitor = diffuse({ data: inhibitor, width, height }, LANES, discreteGaussian(spread))
  })
  return g
}
