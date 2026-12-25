/**
 * Takes the Monte Carlo noise out of the path traced still life: a test picture for a film must not bring grain of its own.
 * An edge-avoiding à-trous wavelet filter (Dammertz et al. 2010) with the variance weights of SVGF (Schied et al. 2017).
 * It works on the light only: colour is divided by the surface colour first and multiplied again afterwards, so freckles and
 * mottle pass through untouched.
 */

/** What the path tracer records per pixel, averaged over the samples of the pixel. */
export interface Render {
  width: number
  height: number
  /** Linear RGB, interleaved. */
  color: Float32Array
  /** Surface colour at the first hit, RGB; 1 where the ray leaves the set. */
  albedo: Float32Array
  /** Surface normal at the first hit, xyz. */
  normal: Float32Array
  /** Distance to the first hit. */
  depth: Float32Array
  /** Variance of the pixel mean of the light (luminance of colour / (albedo + FLOOR)). */
  variance: Float32Array
}

/** Added to the albedo before dividing, so that black glaze, which shines by reflection, is not blown up. */
export const FLOOR = 0.02

export const luminance = (r: number, g: number, b: number): number => 0.2627 * r + 0.678 * g + 0.0593 * b

/** B3 spline, the kernel of the à-trous transform. */
const KERNEL = [1 / 16, 1 / 4, 3 / 8, 1 / 4, 1 / 16]

/** Returns the filtered linear RGB. */
export function denoise({ width, height, color, albedo, normal, depth, variance }: Render, passes = 5, sigma = 4): Float32Array {
  const pixels = width * height
  let light = new Float32Array(color.length)
  for (let i = 0; i < color.length; i++) light[i] = color[i]! / (albedo[i]! + FLOOR)
  // A few hundred samples estimate the variance of a pixel badly: start from the mean over its 3 × 3 neighbours.
  let spread = new Float32Array(pixels)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0, n = 0
      for (let v = Math.max(0, y - 1); v <= Math.min(height - 1, y + 1); v++) {
        for (let u = Math.max(0, x - 1); u <= Math.min(width - 1, x + 1); u++) { sum += variance[v * width + u]!; n++ }
      }
      spread[y * width + x] = sum / n
    }
  }

  let next = new Float32Array(color.length)
  let nextSpread = new Float32Array(pixels)
  for (let pass = 0; pass < passes; pass++) {
    const step = 1 << pass
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = y * width + x
        const at = luminance(light[3 * p]!, light[3 * p + 1]!, light[3 * p + 2]!)
        // A difference of a few standard deviations of the noise is an edge in the light.
        const tolerance = 1 / (sigma * Math.sqrt(spread[p]!) + 1e-4)
        let r = 0, g = 0, b = 0, weights = 0, squared = 0
        for (let dy = -2; dy <= 2; dy++) {
          const v = y + dy * step
          if (v < 0 || v >= height) continue
          for (let dx = -2; dx <= 2; dx++) {
            const u = x + dx * step
            if (u < 0 || u >= width) continue
            const q = v * width + u
            let w = KERNEL[dx + 2]! * KERNEL[dy + 2]!
            if (q !== p) {
              const facing = normal[3 * p]! * normal[3 * q]! + normal[3 * p + 1]! * normal[3 * q + 1]! + normal[3 * p + 2]! * normal[3 * q + 2]!
              let surface = 0
              for (let k = 0; k < 3; k++) surface += Math.abs(albedo[3 * p + k]! - albedo[3 * q + k]!) / (albedo[3 * p + k]! + albedo[3 * q + k]! + FLOOR)
              const away = Math.abs(depth[p]! - depth[q]!) / (0.02 * depth[p]! * step + 1e-4)
              const lit = Math.abs(at - luminance(light[3 * q]!, light[3 * q + 1]!, light[3 * q + 2]!)) * tolerance
              w *= Math.max(0, facing) ** 64 * Math.exp(-(surface * 2 + away + lit))
            }
            r += w * light[3 * q]!
            g += w * light[3 * q + 1]!
            b += w * light[3 * q + 2]!
            weights += w
            squared += w * w * spread[q]!
          }
        }
        next[3 * p] = r / weights
        next[3 * p + 1] = g / weights
        next[3 * p + 2] = b / weights
        nextSpread[p] = squared / (weights * weights)
      }
    }
    ;[light, next] = [next, light]
    ;[spread, nextSpread] = [nextSpread, spread]
  }
  for (let i = 0; i < light.length; i++) light[i]! *= albedo[i]! + FLOOR
  return light
}
