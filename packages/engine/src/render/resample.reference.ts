/** Double-precision reference of resample.ts. */
import { mirrorIndex } from '../source/geometry.ts'
import type { Sampling } from './resample.ts'

export function resampleReference(src: ArrayLike<number>, srcWidth: number, srcHeight: number, width: number, height: number, p: Sampling): Float64Array {
  const out = new Float64Array(width * height * 4)
  const [ox, oy] = p.offset
  const [sx, sy] = p.step
  const clamp = (v: number, n: number) => Math.min(n - 1, Math.max(0, v))
  const read = (x: number, y: number, c: number) => src[4 * (y * srcWidth + x) + c]
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const lo = [ox + i * sx, oy + j * sy]
      for (let c = 0; c < 4; c++) {
        let v = 0
        if (p.filter === 'area') {
          for (let y = Math.floor(lo[1]); y < lo[1] + sy; y++) {
            const h = Math.min(y + 1, lo[1] + sy) - Math.max(y, lo[1])
            for (let x = Math.floor(lo[0]); x < lo[0] + sx; x++) {
              const w = Math.min(x + 1, lo[0] + sx) - Math.max(x, lo[0])
              v += (w * h * read(mirrorIndex(x, srcWidth), mirrorIndex(y, srcHeight), c)) / (sx * sy)
            }
          }
        } else if (p.filter === 'nearest') {
          v = read(clamp(Math.floor(lo[0] + sx / 2), srcWidth), clamp(Math.floor(lo[1] + sy / 2), srcHeight), c)
        } else {
          const at = [clamp(lo[0] + sx / 2 - 0.5, srcWidth), clamp(lo[1] + sy / 2 - 0.5, srcHeight)]
          const [x, y] = [Math.floor(at[0]), Math.floor(at[1])]
          const [fx, fy] = [at[0] - x, at[1] - y]
          const x1 = clamp(x + 1, srcWidth), y1 = clamp(y + 1, srcHeight)
          v = (read(x, y, c) * (1 - fx) + read(x1, y, c) * fx) * (1 - fy) + (read(x, y1, c) * (1 - fx) + read(x1, y1, c) * fx) * fy
        }
        out[4 * (j * width + i) + c] = v
      }
    }
  }
  return out
}
