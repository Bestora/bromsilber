/**
 * Clipped highlights. A sensor channel that is full says only "at least this much"; taken at face value a white lamp turns magenta,
 * because green fills up first. We work on levels w = value / neutral, in which the scene white has equal channels:
 *
 *     level = (Σ (1 − a_c)·w_c + ε·max_c w_c) / (Σ (1 − a_c) + ε),       w' = w + a · max(0, level − w)
 *
 * a is how clipped a channel is (0..1). A clipped channel is raised towards the level of the channels that are still measured, so
 * white lights stay neutral; it is never lowered, so coloured lights keep their colour. When every channel is clipped the level
 * becomes the largest w and the result is exactly neutral, at least as bright as anything that was measured. ε makes the transition
 * between the two cases continuous.
 *
 * On a Bayer mosaic it runs on each clipped sample, with the brightest sample of each colour in the 3×3 around it
 * (stages/demosaic.ts, proxy.ts), on RGB files on each pixel (tiles.ts, proxy.ts).
 */
import type { Vec3 } from '../types/common.ts'

/** Values are normalised to the white level (before lens shading gains). Sensors saturate slightly unevenly below 1. */
export const CLIP_START = 0.96
export const CLIP_END = 0.995
export const EPSILON = 0.02

/** How clipped a sample is, 0..1: smoothstep between CLIP_START and CLIP_END. */
export function clippedness(value: number): number {
  const t = Math.min(1, Math.max(0, (value - CLIP_START) / (CLIP_END - CLIP_START)))
  return t * t * (3 - 2 * t)
}

/**
 * The level the measured channels point to.
 * @param sum Σ (1 − a)·w over the three colours
 * @param weight Σ (1 − a) over the three colours
 * @param peak largest w of all channels
 */
export const highlightLevel = (sum: number, weight: number, peak: number): number => (sum + EPSILON * peak) / (weight + EPSILON)

export const restoreLevel = (w: number, a: number, level: number): number => w + a * Math.max(0, level - w)

/**
 * One RGB pixel.
 * @param rgb camera RGB, black/white normalised, lens shading applied
 * @param clip how clipped each channel is (0..1)
 * @param neutral camera RGB of the scene white
 */
export function restoreHighlights(rgb: ArrayLike<number>, clip: ArrayLike<number>, neutral: ArrayLike<number>): Vec3 {
  const w0 = rgb[0] / neutral[0]
  const w1 = rgb[1] / neutral[1]
  const w2 = rgb[2] / neutral[2]
  const u0 = 1 - clip[0]
  const u1 = 1 - clip[1]
  const u2 = 1 - clip[2]
  const level = highlightLevel(u0 * w0 + u1 * w1 + u2 * w2, u0 + u1 + u2, Math.max(w0, w1, w2))
  return [restoreLevel(w0, clip[0], level) * neutral[0], restoreLevel(w1, clip[1], level) * neutral[1], restoreLevel(w2, clip[2], level) * neutral[2]]
}

export const HIGHLIGHT_WGSL = /* wgsl */ `
fn clippedness(v: f32) -> f32 { return smoothstep(${CLIP_START}, ${CLIP_END}, v); }
fn highlight_level(sum: f32, weight: f32, peak: f32) -> f32 { return (sum + ${EPSILON} * peak) / (weight + ${EPSILON}); }
`
