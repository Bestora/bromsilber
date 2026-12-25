import type { Vec4 } from '../types/common.ts'
import { gaussianWeights } from './blur.ts'

/** CPU reference of BlurStage in double precision. Fields are width·height·4, row by row. */

const mirror = (i: number, n: number) => {
  const m = ((i % (2 * n)) + 2 * n) % (2 * n)
  return Math.min(m, 2 * n - 1 - m)
}

export function blurReference(data: ArrayLike<number>, width: number, height: number, sigma: Vec4): Float64Array {
  const weights = sigma.map(gaussianWeights)
  const along = (src: ArrayLike<number>, dx: number, dy: number) => {
    const out = new Float64Array(width * height * 4)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        for (let lane = 0; lane < 4; lane++) {
          const w = weights[lane]
          let sum = 0
          for (let k = 1 - w.length; k < w.length; k++) sum += w[Math.abs(k)] * src[(mirror(y + k * dy, height) * width + mirror(x + k * dx, width)) * 4 + lane]
          out[(y * width + x) * 4 + lane] = sum
        }
      }
    }
    return out
  }
  return along(along(data, 1, 0), 0, 1)
}

export function blurDoubleReference(data: ArrayLike<number>, width: number, height: number, core: Vec4, wide: Vec4, wideWeight: Vec4): Float64Array {
  const a = blurReference(data, width, height, core)
  const b = blurReference(data, width, height, wide)
  return a.map((v, i) => (1 - wideWeight[i % 4]) * v + wideWeight[i % 4] * b[i])
}
