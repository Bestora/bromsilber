import type { RadialKernel, Region } from '../contracts.ts'
import { transferAt, transferFunction } from '../optics/halation.ts'
import type { Vec4 } from '../types/common.ts'
import { dftReference } from './fft.reference.ts'
import { planSpread } from './halation.ts'

/** CPU reference of HalationStage in double precision. Fields are width·height·4, row by row. */

/** Cubic B-spline through the coefficients at position (u, v) of a cyclic grid. */
function resample(src: ArrayLike<number>, width: number, height: number, u: number, v: number, lane: number): number {
  const wrap = (i: number, n: number) => ((i % n) + n) % n
  const bspline = (t: number) => [(1 - t) ** 3, 3 * t ** 3 - 6 * t * t + 4, -3 * t ** 3 + 3 * t * t + 3 * t + 1, t ** 3].map(w => w / 6)
  const x = Math.floor(u), y = Math.floor(v)
  const wx = bspline(u - x), wy = bspline(v - y)
  let sum = 0
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) sum += wx[i] * wy[j] * src[(wrap(y + j - 1, height) * width + wrap(x + i - 1, width)) * 4 + lane]
  return sum
}

export function spreadReference(coarse: ArrayLike<number>, width: number, height: number, pitchUm: number, psf: RadialKernel): Float64Array {
  const table = transferFunction(psf)
  const plan = planSpread(width, height, pitchUm, (psf.value.length - 1) * psf.stepUm)
  const [nx, ny] = plan.size
  const f = plan.factor

  const grid = new Float64Array(nx * ny * 4)
  const overlap = (i: number, lo: number) => Math.max(0, Math.min(i + 1, lo + f) - Math.max(i, lo))
  for (let gy = 0; gy < ny; gy++) {
    for (let gx = 0; gx < nx; gx++) {
      for (let y = Math.floor(gy * f); y < Math.min(height, (gy + 1) * f); y++) {
        for (let x = Math.floor(gx * f); x < Math.min(width, (gx + 1) * f); x++) {
          const w = (overlap(x, gx * f) * overlap(y, gy * f)) / (f * f)
          for (let lane = 0; lane < 4; lane++) grid[(gy * nx + gx) * 4 + lane] += w * coarse[(y * width + x) * 4 + lane]
        }
      }
    }
  }

  const spectrum = dftReference(grid, nx, ny)
  const sinc2 = (x: number) => (x === 0 ? 1 : (Math.sin(Math.PI * x) / (Math.PI * x)) ** 2)
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const u = (i > nx / 2 ? i - nx : i) / nx
      const v = (j > ny / 2 ? j - ny : j) / ny
      let h = 0
      for (let k = -1; k <= 1; k++) for (let l = -1; l <= 1; l++) h += transferAt(table, Math.hypot(u + k, v + l) / plan.pitchUm) * sinc2(u + k) * sinc2(v + l)
      h /= ((2 + Math.cos(2 * Math.PI * u)) / 3) * ((2 + Math.cos(2 * Math.PI * v)) / 3) * nx * ny
      for (let lane = 0; lane < 4; lane++) spectrum[(j * nx + i) * 4 + lane] *= h
    }
  }
  const spatial = dftReference(spectrum, nx, ny, true)

  const out = new Float64Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let lane = 0; lane < 4; lane++) out[(y * width + x) * 4 + lane] = Math.max(0, resample(spatial, nx, ny, (x + 0.5) / f - 0.5, (y + 0.5) / f - 0.5, lane))
    }
  }
  return out
}

export function mergeReference(
  exposure: ArrayLike<number>, width: number, height: number, region: Region,
  spread: ArrayLike<number>, spreadWidth: number, spreadHeight: number, spreadRegion: Region, gain: Vec4,
): Float64Array {
  const clamp = (i: number, n: number) => Math.min(n - 1, Math.max(0, i))
  const out = new Float64Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Position of the pixel centre on the negative in full-resolution pixels, then in pixels of the spread field.
      const u = (region.x + (x + 0.5) * region.scale - spreadRegion.x) / spreadRegion.scale - 0.5
      const v = (region.y + (y + 0.5) * region.scale - spreadRegion.y) / spreadRegion.scale - 0.5
      const i0 = Math.floor(u), j0 = Math.floor(v)
      const s = u - i0, t = v - j0
      for (let lane = 0; lane < 4; lane++) {
        const i = (y * width + x) * 4 + lane
        const at = (dx: number, dy: number) => spread[(clamp(j0 + dy, spreadHeight) * spreadWidth + clamp(i0 + dx, spreadWidth)) * 4 + lane]
        const added = (1 - t) * ((1 - s) * at(0, 0) + s * at(1, 0)) + t * ((1 - s) * at(0, 1) + s * at(1, 1))
        out[i] = (exposure[i] + gain[lane] * added) / (1 + gain[lane])
      }
    }
  }
  return out
}
