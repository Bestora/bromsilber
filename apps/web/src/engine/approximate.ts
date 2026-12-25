/**
 * The stand-in's idea of a film: a tone curve, a colour cast, a little grain and a glow around lights. Good enough to build and
 * test the interface against; it has nothing to do with the simulation.
 */
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { Recipe } from '@bromsilber/engine/types/recipe'

export interface Look {
  /** Exposure of the displayed picture in stops. */
  brightness: number
  contrast: number
  monochrome: boolean
  /** Factors for red, green and blue. */
  cast: [number, number, number]
  saturation: number
  /** Standard deviation of the grain in 8 bit steps. */
  grain: number
  /** Strength of the halo around lights, 0..1. */
  glow: number
}

export function lookOf(film: FilmStock, recipe: Recipe): Look {
  const { development, exposure, output } = recipe
  const monochrome = film.kind.startsWith('bw')
  const reversal = film.kind.endsWith('reversal')
  const push = development.pushStops
  // Negative film absorbs overexposure in the print; slides show it.
  let brightness = reversal ? exposure.ev : exposure.ev * 0.15
  let contrast = (reversal ? 1.2 : 1) * 1.15 ** push
  let warmth = (exposure.warmth ?? 0) / 100
  let saturation = reversal ? 1.2 : 1
  if (output.mode === 'scan') {
    brightness += output.brightness
    contrast *= output.contrast
    saturation *= output.saturation ?? 1
    warmth += (output.balance[0] - output.balance[2]) / 4
  } else if (output.mode === 'print') {
    brightness -= output.exposure
    contrast *= output.grade === undefined ? 1.05 : 0.7 + output.grade * 0.18
  } else brightness += output.brightness
  if (exposure.white === 'film' && film.balanceKelvin < 4500) warmth -= 0.5
  return {
    brightness,
    contrast,
    monochrome,
    cast: monochrome ? [1, 1, 1] : [1 + 0.12 * warmth, 1, 1 - 0.12 * warmth],
    saturation,
    grain: Math.sqrt(film.iso / 100) * 3 * 1.3 ** push,
    glow: Math.min(1, (film.halation?.gain[0] ?? 0) * 6),
  }
}

/** A repeatable random number in 0..1 for a position. */
export function noise(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Changes RGBA pixels in place. `grainScale` in 0..1: small previews average grain away. */
export function applyLook(pixels: Uint8ClampedArray, width: number, look: Look, seed: number, grainScale = 1): void {
  const gain = 2 ** look.brightness
  const curve = Float64Array.from({ length: 256 }, (_, v) => {
    const x = Math.min(1, (v / 255) * gain ** (1 / 2.2))
    const s = x < 0.5 ? 0.5 * (2 * x) ** (1.1 * look.contrast) : 1 - 0.5 * (2 - 2 * x) ** (1.1 * look.contrast)
    // Film never reaches pure black or pure white on paper.
    return 6 + s * 243
  })
  for (let i = 0; i < pixels.length; i += 4) {
    let r = curve[pixels[i]] * look.cast[0]
    let g = curve[pixels[i + 1]] * look.cast[1]
    let b = curve[pixels[i + 2]] * look.cast[2]
    const y = 0.26 * r + 0.68 * g + 0.06 * b
    const s = look.monochrome ? 0 : look.saturation
    r = y + (r - y) * s
    g = y + (g - y) * s
    b = y + (b - y) * s
    // Grain shows most in the middle tones.
    const n = (noise((i / 4) % width, Math.floor(i / 4 / width), seed) - 0.5) * 3.5 * look.grain * grainScale * (0.4 + (1 - Math.abs(y / 127.5 - 1)))
    pixels[i] = r + n
    pixels[i + 1] = g + n
    pixels[i + 2] = b + n
  }
}

export function histogramOf(pixels: Uint8ClampedArray): { bins: number[]; clippedLow: number; clippedHigh: number } {
  const bins = new Array<number>(256).fill(0)
  let low = 0, high = 0
  const count = pixels.length / 4 || 1
  for (let i = 0; i < pixels.length; i += 4) {
    const y = Math.round(0.26 * pixels[i] + 0.68 * pixels[i + 1] + 0.06 * pixels[i + 2])
    bins[y]++
    if (y <= 7) low++
    if (y >= 248) high++
  }
  return { bins, clippedLow: low / count, clippedHigh: high / count }
}

export function fakeCurves(film: FilmStock, recipe?: Recipe) {
  const reversal = film.kind.endsWith('reversal')
  const midLogH = Math.log10(8.125 / film.iso)
  const push = recipe?.development.pushStops ?? 0
  const logH = Array.from({ length: 121 }, (_, i) => midLogH - 3 + i * 0.05)
  const slope = (reversal ? 1.7 : 0.62) * 1.12 ** push
  const top = reversal ? 3.2 : 2.4
  const curve = (base: number) => logH.map(h => {
    const x = (reversal ? midLogH - h : h - midLogH) * slope + 0.75
    const soft = Math.log1p(Math.exp(x * 5)) / 5
    return base + soft - Math.log1p(Math.exp((soft - top) * 5)) / 5
  })
  const bases = film.kind.startsWith('bw') ? [0.28] : reversal ? [0.14, 0.16, 0.2] : [0.25, 0.6, 0.9]
  return {
    logH,
    density: bases.map(curve),
    midLogH,
    speedIso: film.iso * 1.25 ** push,
    gamma: bases.map(() => slope),
    rmsGranularity: 3 + Math.sqrt(film.iso) / 2,
    crystalsPerFrame: 4e9,
  }
}
