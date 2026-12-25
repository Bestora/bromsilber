/** A photograph taken inside an equirectangular panorama: rectilinear lens, chosen direction and focal length. */
import type { LinearImage } from './radiance.ts'

export interface View {
  /** Degrees to the right of the panorama centre. */
  yaw: number
  /** Degrees above the horizon. */
  pitch: number
  /** Degrees, positive turns the camera clockwise. */
  roll?: number
  /** Focal length on a 36 × 24 mm frame. */
  focalMm: number
  /**
   * Vertical shift of the lens in mm on that frame, positive = picture moves up (as on a tilt-shift lens).
   * Keeps verticals parallel where pitching the camera would make them converge.
   */
  shiftMm?: number
}

/** Bilinear lookup, wrapping around horizontally and clamped at the poles. */
function sample(p: LinearImage, u: number, v: number, out: Float64Array, weight: number): void {
  const x = u * p.width - 0.5, y = Math.min(p.height - 1, Math.max(0, v * p.height - 0.5))
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0
  const xa = ((x0 % p.width) + p.width) % p.width, xb = (xa + 1) % p.width
  const yb = Math.min(p.height - 1, y0 + 1)
  const d = p.data
  for (let c = 0; c < 3; c++) {
    const top = d[(y0 * p.width + xa) * 3 + c]! * (1 - fx) + d[(y0 * p.width + xb) * 3 + c]! * fx
    const bottom = d[(yb * p.width + xa) * 3 + c]! * (1 - fx) + d[(yb * p.width + xb) * 3 + c]! * fx
    out[c]! += (top * (1 - fy) + bottom * fy) * weight
  }
}

/**
 * Renders `view` from the panorama. Averages light over the pixel area (supersampling in linear values), so small lamps keep
 * their full energy instead of flickering in and out.
 */
export function renderView(panorama: LinearImage, view: View, width: number, height: number): LinearImage {
  const rad = Math.PI / 180
  const { yaw, pitch, roll = 0, focalMm, shiftMm = 0 } = view
  const [cy, sy] = [Math.cos(yaw * rad), Math.sin(yaw * rad)]
  const [cp, sp] = [Math.cos(pitch * rad), Math.sin(pitch * rad)]
  const [cr, sr] = [Math.cos(roll * rad), Math.sin(roll * rad)]
  const mmPerPixel = 36 / width
  // Panorama pixels under one output pixel at the centre decide how many samples are needed.
  const footprint = (mmPerPixel / focalMm) * (panorama.width / (2 * Math.PI))
  const n = Math.max(2, Math.ceil(footprint * 1.5))
  const data = new Float32Array(width * height * 3)
  const sum = new Float64Array(3)
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      sum.fill(0)
      for (let b = 0; b < n; b++) {
        for (let a = 0; a < n; a++) {
          const px = (i + (a + 0.5) / n - width / 2) * mmPerPixel
          const py = (height / 2 - j - (b + 0.5) / n) * mmPerPixel
          // Camera coordinates: x right, y up, z forward.
          const x = px * cr + py * sr
          const y = -px * sr + py * cr + shiftMm
          const y1 = y * cp + focalMm * sp
          const z1 = -y * sp + focalMm * cp
          const x2 = x * cy + z1 * sy
          const z2 = -x * sy + z1 * cy
          const lon = Math.atan2(x2, z2)
          const lat = Math.atan2(y1, Math.hypot(x2, z2))
          sample(panorama, 0.5 + lon / (2 * Math.PI), 0.5 - lat / Math.PI, sum, 1 / (n * n))
        }
      }
      data.set(sum, (j * width + i) * 3)
    }
  }
  return { width, height, data }
}
