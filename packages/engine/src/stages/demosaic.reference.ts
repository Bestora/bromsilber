/**
 * Double-precision reference of stages/demosaic.ts, pass by pass.
 *
 * The interpolation follows the gradient-based, threshold-free method of Pekkucuksen & Altunbasak (ICIP 2010), in white-balanced
 * space so that greys have no colour differences, and on the square root of the levels (see ROOT_OFFSET):
 *   1. at every pixel, estimate the colour difference G − C horizontally and vertically (Hamilton–Adams, gradient corrected),
 *   2. measure how fast these differences change along their direction,
 *   3. at red and blue pixels, blend the differences seen to the north, south, west and east, weighted by 1 / (activity)²,
 *   4. fetch blue at red pixels (and red at blue) from the differences on the surrounding diagonals,
 *   5. at green pixels, take red and blue from the four neighbours.
 * Every value interpolated in 3 to 5 is limited to the range of the samples it stands between, see OVERSHOOT.
 */
import { clippedness, highlightLevel, restoreLevel } from '../source/highlights.ts'
import { gainAt } from '../source/shading.ts'
import { OVERSHOOT, ROOT_OFFSET, type ShadedBayerTile } from './demosaic.ts'

/** Index mirrored about the border pixel (… 2 1 | 0 1 2 …), which keeps the CFA colour. */
function reflect(i: number, n: number): number {
  if (n < 2) return 0
  const period = 2 * (n - 1)
  const m = ((i % period) + period) % period
  return m < n ? m : period - m
}

/** Returns camera RGBA (alpha 1), row by row. */
export function demosaicReference(tile: ShadedBayerTile): Float64Array {
  const { samples, width, height, cfa, black, white, neutral, shading, highlightsRestored } = tile
  const n = width * height
  const position = (x: number, y: number) => (y & 1) * 2 + (x & 1)
  const colour = (x: number, y: number) => cfa[position(x, y)]
  const read = (plane: ArrayLike<number>) => (x: number, y: number) => plane[reflect(y, height) * width + reflect(x, width)]
  const each = (f: (x: number, y: number, i: number) => void) => {
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) f(x, y, y * width + x)
  }

  /* Pass 0: white-balanced mosaic. */
  const level = new Float64Array(n)
  const clip = new Float64Array(n)
  each((x, y, i) => {
    const k = position(x, y)
    const value = (samples[i] - black[k]) / (white[k] - black[k])
    let gain = 1
    if (shading) {
      const { map, x: left, y: top, imageWidth, imageHeight } = shading
      const sx = left + x
      const sy = top + y
      gain = gainAt(map, (sx + 0.5) / imageWidth, (sy + 0.5) / imageHeight, position(sx, sy))
    }
    level[i] = (value * gain) / neutral[cfa[k]]
    clip[i] = highlightsRestored ? 0 : clippedness(value)
  })
  const levelAt = read(level)
  const clipAt = read(clip)
  const mosaic = new Float64Array(n)
  each((x, y, i) => {
    if (clip[i] === 0) { mosaic[i] = level[i]; return }
    // The pixel formula on the brightest sample of each colour around: a mean would let the dim side of an edge speak for a lamp.
    const brightest = [-Infinity, -Infinity, -Infinity]
    const measured = [0, 0, 0]
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const c = colour(x + dx + 2, y + dy + 2)
        const w = levelAt(x + dx, y + dy)
        if (w > brightest[c]) {
          brightest[c] = w
          measured[c] = 1 - clipAt(x + dx, y + dy)
        }
      }
    }
    const sum = measured[0] * brightest[0] + measured[1] * brightest[1] + measured[2] * brightest[2]
    mosaic[i] = restoreLevel(level[i], clip[i], highlightLevel(sum, measured[0] + measured[1] + measured[2], Math.max(...brightest)))
  })
  for (let i = 0; i < n; i++) mosaic[i] = Math.sqrt(Math.max(0, mosaic[i] + ROOT_OFFSET))
  const m = read(mosaic)

  /* Pass 1: colour differences G − C along rows (h) and columns (v). */
  const dh = new Float64Array(n)
  const dv = new Float64Array(n)
  each((x, y, i) => {
    const sign = colour(x, y) === 1 ? -1 : 1
    const h = 0.5 * (m(x - 1, y) + m(x + 1, y)) + 0.25 * (2 * m(x, y) - m(x - 2, y) - m(x + 2, y))
    const v = 0.5 * (m(x, y - 1) + m(x, y + 1)) + 0.25 * (2 * m(x, y) - m(x, y - 2) - m(x, y + 2))
    dh[i] = sign * (h - m(x, y))
    dv[i] = sign * (v - m(x, y))
  })
  const dhAt = read(dh)
  const dvAt = read(dv)

  /* Pass 2: how much the differences change. */
  const gh = new Float64Array(n)
  const gv = new Float64Array(n)
  each((x, y, i) => {
    gh[i] = Math.abs(dhAt(x - 1, y) - dhAt(x + 1, y))
    gv[i] = Math.abs(dvAt(x, y - 1) - dvAt(x, y + 1))
  })
  const ghAt = read(gh)
  const gvAt = read(gv)

  /* The limit of OVERSHOOT on an interpolated value of colour c. */
  const limited = (v: number, x: number, y: number, c: number) => {
    let low = m(x, y)
    let high = low
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (colour(x + dx + 2, y + dy + 2) !== c) continue
        const s = m(x + dx, y + dy)
        low = Math.min(low, s)
        high = Math.max(high, s)
      }
    }
    const slack = OVERSHOOT * (high - low)
    return Math.min(high + slack, Math.max(low - slack, v))
  }

  /* Pass 3: green. Windows of 5 × 5 reaching north, south, west and east. */
  const green = new Float64Array(n)
  each((x, y, i) => {
    if (colour(x, y) === 1) { green[i] = mosaic[i]; return }
    const activity = [0, 0, 0, 0]
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        if (Math.abs(dx) <= 2) {
          const g = gvAt(x + dx, y + dy)
          if (dy <= 0) activity[0] += g
          if (dy >= 0) activity[1] += g
        }
        if (Math.abs(dy) <= 2) {
          const g = ghAt(x + dx, y + dy)
          if (dx <= 0) activity[2] += g
          if (dx >= 0) activity[3] += g
        }
      }
    }
    const difference = [0, 0, 0, 0]
    for (let k = 0; k <= 4; k++) {
      difference[0] += dvAt(x, y - k) / 5
      difference[1] += dvAt(x, y + k) / 5
      difference[2] += dhAt(x - k, y) / 5
      difference[3] += dhAt(x + k, y) / 5
    }
    let sum = 0
    let total = 0
    for (let d = 0; d < 4; d++) {
      const w = 1 / (activity[d] * activity[d] + 1e-9)
      sum += w * difference[d]
      total += w
    }
    green[i] = limited(mosaic[i] + sum / total, x, y, 1)
  })
  const g = read(green)

  /* Pass 4: at red and blue pixels, G − (the other of the two). */
  const other = new Float64Array(n)
  each((x, y, i) => {
    if (colour(x, y) === 1) return
    const d = (dx: number, dy: number) => g(x + dx, y + dy) - m(x + dx, y + dy)
    let near = 0
    let far = 0
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        near += d(sx, sy)
        far += d(3 * sx, sy) + d(sx, 3 * sy)
      }
    }
    other[i] = (10 * near - far) / 32
  })
  const o = read(other)

  /* Pass 5: full colour. */
  const out = new Float64Array(n * 4)
  each((x, y, i) => {
    const rgb = [0, green[i], 0]
    const own = colour(x, y)
    if (own !== 1) {
      rgb[own] = mosaic[i]
      rgb[2 - own] = green[i] - other[i]
    } else {
      for (const c of [0, 2]) {
        let difference = 0
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          difference += colour(x + dx + 2, y + dy + 2) === c ? g(x + dx, y + dy) - m(x + dx, y + dy) : o(x + dx, y + dy)
        }
        rgb[c] = green[i] - difference / 4
      }
    }
    for (const c of [0, 2]) if (c !== own) rgb[c] = limited(rgb[c], x, y, c)
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.max(0, Math.max(0, rgb[c]) ** 2 - ROOT_OFFSET) * neutral[c]
    out[i * 4 + 3] = 1
  })
  return out
}
