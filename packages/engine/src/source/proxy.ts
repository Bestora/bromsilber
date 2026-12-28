/**
 * The whole negative, small: camera RGB averaged over square blocks of sensor pixels, straight from the raw samples. Clipped
 * samples are restored one by one before they enter the mean, exactly as for the full resolution: an average taken first would
 * let the dark side of a block speak for a small lamp and turn it magenta, and the lamps are what the halation is made of.
 *
 * On a Bayer mosaic the samples of one CFA position sit half a pixel left or right, above or below of the block's centre. Each
 * colour is therefore averaged as if interpolated bilinearly to every pixel of the block: per axis the weights ¼ ¾ 1 … 1 ¾ ¼
 * from one sample before the block to one beyond it. All colours then have the same centre, and no demosaicing is needed.
 */
import type { SourceImage } from '../types/image.ts'
import { negativePixel, sensorRect, type FrameGeometry } from './geometry.ts'
import { CLIP_END, CLIP_START, clippedness, highlightLevel, restoreLevel } from './highlights.ts'
import { lampShare } from './lamps.ts'
import { shadingLines, shadingOf } from './shading.ts'

export interface Proxy {
  /** Upright, camera RGB as SourceTiles delivers it; the fourth channel is only meaningful for finished pictures (lamps.ts). Pixel (i, j) covers the negative from (i·scale, j·scale). */
  data: Float32Array
  width: number
  height: number
  /**
   * Full-resolution pixels per proxy pixel (the `scale` of a Region). Up to scale − 1 pixels at the right and bottom are left
   * out. A frame narrower than that (extreme crops) still gives one row of pixels, averaged over the width there is.
   */
  scale: number
}

/* The sample loops are small functions of their own: V8 optimises them far better than one large loop nest. */

/** Weight of sample i = −1 … side of a block along one axis, see above. */
const weightAt = (i: number, side: number): number => (i < 0 || i >= side ? 0.25 : i === 0 || i === side - 1 ? 0.75 : 1)

/**
 * The blocks of one sensor row of Bayer samples, weighted across: `line` starts one sample before the first block of `side`
 * samples and ends one beyond the last. Writes two sums per block, of the CFA position of the block's first sample and of the
 * one beside it, and marks the blocks that use a sample above its clip threshold (t0, t1).
 */
function sumBayerRow(sums: Float32Array, clipped: Uint8Array, line: Float32Array, side: number, t0: number, t1: number): void {
  for (let bx = 0, i = 1; bx < clipped.length; bx++) {
    // Full weight inside; then a quarter moves from each end of the block to the sample of the same colour beyond the other end.
    let s0 = 0.25 * (line[i + side] - line[i])
    let s1 = 0.25 * (line[i - 1] - line[i + side - 1])
    let above = line[i - 1] > t1 || line[i + side] > t0 ? 1 : 0
    for (const stop = i + side; i < stop; i += 2) {
      const d0 = line[i]
      const d1 = line[i + 1]
      s0 += d0
      s1 += d1
      if (d0 > t0 || d1 > t1) above = 1
    }
    sums[bx * 2] = s0
    sums[bx * 2 + 1] = s1
    clipped[bx] = above
  }
}

/** Adds such a row with its weight down to the four plane sums per block of one row of blocks. */
function addBayerRow(sums: Float32Array, clipped: Uint8Array, row: Float32Array, rowClipped: Uint8Array, weight: number, p0: number, p1: number): void {
  for (let bx = 0; bx < rowClipped.length; bx++) {
    sums[bx * 4 + p0] += weight * row[bx * 2]
    sums[bx * 4 + p1] += weight * row[bx * 2 + 1]
    clipped[bx] |= rowClipped[bx]
  }
}

/** The same for one sensor row of interleaved RGB, whose channels share their centre: plain sums from sample `i` on. */
function addRgbRow(sums: Float32Array, clipped: Uint8Array, samples: SourceImage['data'], i: number, side: number, thresholds: Float64Array): void {
  for (let bx = 0; bx < clipped.length; bx++) {
    for (const stop = i + 3 * side; i < stop; i += 3) {
      for (let k = 0; k < 3; k++) {
        const d = samples[i + k]
        sums[bx * 4 + k] += d
        if (d > thresholds[k]) clipped[bx] = 1
      }
    }
  }
}

/** Index mirrored about the border sample, which keeps the CFA colour (as the demosaicing does). */
const reflect = (i: number, n: number): number => (i < 0 ? -i : i < n ? i : 2 * n - 2 - i)

/**
 * Adds to `raised` what the highlight formula adds to the weighted samples of one block of sideX × sideY, per colour, in levels
 * w = value / neutral.
 */
type Raiser = (x0: number, y0: number, sideX: number, sideY: number, gain: Float64Array, raised: Float64Array) => void

/**
 * A clipped Bayer sample is raised as in pass 0 of stages/demosaic.ts: towards the level of the brightest sample of each colour
 * in its 3×3. A block inside a saturated area needs no search: every sample there ends at the level of the highest plane, which
 * keeps a burnt-out sky (millions of samples) affordable.
 */
function bayerRaiser(source: SourceImage): Raiser {
  const { data, width, height } = source
  const cfa = source.cfa!
  const black = Float64Array.from(source.black)
  const perUnit = Float64Array.from(source.white, (white, k) => 1 / (white - source.black[k]))
  const full = Float64Array.from(source.white, (white, k) => black[k] + CLIP_END * (white - black[k]))
  const neutral = source.color.neutral
  const factor = new Float64Array(4)
  const brightest = new Float64Array(3)
  const value = new Float64Array(3)

  // every sample the block uses, and the 3×3 around each of them
  const saturated = (x0: number, y0: number, sideX: number, sideY: number): boolean => {
    for (let y = Math.max(0, y0 - 2), bottom = Math.min(height, y0 + sideY + 2); y < bottom; y++) {
      const row = (y & 1) << 1
      for (let x = Math.max(0, x0 - 2), right = Math.min(width, x0 + sideX + 2); x < right; x++) {
        if (data[y * width + x] < full[row | (x & 1)]) return false
      }
    }
    return true
  }

  return (x0, y0, sideX, sideY, gain, raised) => {
    // level per sample count above black, for the four planes of this block
    for (let k = 0; k < 4; k++) factor[k] = (gain[k] * perUnit[k]) / neutral[cfa[k]]

    if (saturated(x0, y0, sideX, sideY)) {
      let level = 0
      for (let k = 0; k < 4; k++) level = Math.max(level, gain[k] / neutral[cfa[k]])
      for (let k = 0; k < 4; k++) raised[cfa[k]] += ((sideX * sideY) / 4) * (level - gain[k] / neutral[cfa[k]])
      return
    }

    for (let j = -1; j <= sideY; j++) {
      const y = reflect(y0 + j, height)
      for (let i = -1; i <= sideX; i++) {
        const x = reflect(x0 + i, width)
        const k = ((y & 1) << 1) | (x & 1)
        const own = data[y * width + x] - black[k]
        const a = clippedness(own * perUnit[k])
        if (a === 0) continue
        brightest.fill(-Infinity)
        for (let dy = -1; dy <= 1; dy++) {
          const ny = reflect(y + dy, height)
          for (let dx = -1; dx <= 1; dx++) {
            const nx = reflect(x + dx, width)
            const n = ((ny & 1) << 1) | (nx & 1)
            const c = cfa[n]
            const above = data[ny * width + nx] - black[n]
            const w = above * factor[n]
            if (w > brightest[c]) {
              brightest[c] = w
              value[c] = above * perUnit[n]
            }
          }
        }
        const u0 = 1 - clippedness(value[0])
        const u1 = 1 - clippedness(value[1])
        const u2 = 1 - clippedness(value[2])
        const sum = u0 * brightest[0] + u1 * brightest[1] + u2 * brightest[2]
        const level = highlightLevel(sum, u0 + u1 + u2, Math.max(brightest[0], brightest[1], brightest[2]))
        const w = own * factor[k]
        raised[cfa[k]] += weightAt(i, sideX) * weightAt(j, sideY) * (restoreLevel(w, a, level) - w)
      }
    }
  }
}

/**
 * Adds the light of the lamps in one row of a finished picture (black 0, one white) to the fourth sum of each block. `ceiling` is the
 * brightest value the file holds, in units of white.
 */
function addLampRow(sums: Float32Array, samples: SourceImage['data'], i: number, side: number, white: number, ceiling: number): void {
  const top = white * ceiling
  for (let bx = 0; bx * 4 < sums.length; bx++) {
    for (const stop = i + 3 * side; i < stop; i += 3) {
      const g = samples[i + 1] / top
      // Most pixels are far from white: with less green than this even full red and blue are not enough.
      if (g < 0.3) continue
      const r = samples[i] / top
      const b = samples[i + 2] / top
      sums[bx * 4 + 3] += lampShare(r, g, b) * (r + g + b) * ceiling
    }
  }
}

/** The same for a block of an RGB file, whose pixels carry all three channels. */
function rgbRaiser(source: SourceImage): Raiser {
  const { data, width, black, white } = source
  const neutral = source.color.neutral
  const w = new Float64Array(3)
  const a = new Float64Array(3)
  return (x0, y0, sideX, sideY, gain, raised) => {
    for (let y = y0; y < y0 + sideY; y++) {
      for (let i = 3 * (y * width + x0), stop = i + 3 * sideX; i < stop; i += 3) {
        for (let k = 0; k < 3; k++) {
          const v = (data[i + k] - black[k]) / (white[k] - black[k])
          a[k] = clippedness(v)
          w[k] = (v * gain[k]) / neutral[k]
        }
        if (a[0] + a[1] + a[2] === 0) continue
        const u0 = 1 - a[0]
        const u1 = 1 - a[1]
        const u2 = 1 - a[2]
        const level = highlightLevel(u0 * w[0] + u1 * w[1] + u2 * w[2], u0 + u1 + u2, Math.max(w[0], w[1], w[2]))
        for (let k = 0; k < 3; k++) raised[k] += restoreLevel(w[k], a[k], level) - w[k]
      }
    }
  }
}

export function buildProxy(source: SourceImage, geometry: FrameGeometry, maxSide: number): Proxy {
  const { data: samples, black, white, width: imageWidth, height: imageHeight } = source
  const bayer = source.layout === 'bayer'
  // Bayer blocks have even sides, so that each holds all four CFA positions equally often.
  const step = bayer ? 2 : 1
  const { frameWidth, frameHeight } = geometry
  const scale = step * Math.ceil(Math.max(frameWidth, frameHeight) / maxSide / step)
  const width = Math.max(1, Math.floor(frameWidth / scale))
  const height = Math.max(1, Math.floor(frameHeight / scale))
  const out = new Float32Array(width * height * 4)

  /* The sensor area behind those blocks, and where each of its blocks goes (the orientation permutes them). */
  const covered = (pixels: number, side: number) => Math.min(pixels * scale, step * Math.floor(side / step))
  const area = sensorRect(geometry, { x: 0, y: 0, width: covered(width, frameWidth), height: covered(height, frameHeight) })
  const sideX = Math.min(scale, area.width)
  const sideY = Math.min(scale, area.height)
  const columns = area.width / sideX
  const rows = area.height / sideY
  const target = (bx: number, by: number) => {
    const [i, j] = negativePixel(geometry, area.x + bx * sideX, area.y + by * sideY)
    return (Math.floor(j / scale) * width + Math.floor(i / scale)) * 4
  }
  const first = target(0, 0)
  const stepX = target(1, 0) - first
  const stepY = target(0, 1) - first

  /* A "plane" is a CFA position (Bayer) or a channel (RGB). Its share in the mean of its colour is ½ for the two greens. */
  const planes = bayer ? 4 : 3
  const colour = bayer ? source.cfa! : [0, 1, 2]
  const share = colour.map(c => 1 / colour.filter(d => d === c).length)
  const perPlane = bayer ? (sideX * sideY) / 4 : sideX * sideY
  // contribution of a plane to its colour: gain · (sum · perSum[k] − atBlack[k])
  const perSum = Float64Array.from({ length: planes }, (_, k) => share[k] / ((white[k] - black[k]) * perPlane))
  const atBlack = Float64Array.from({ length: planes }, (_, k) => (share[k] * black[k]) / (white[k] - black[k]))
  const centres = Float64Array.from({ length: columns }, (_, bx) => (area.x + (bx + 0.5) * sideX) / imageWidth)
  const shading = source.gainMaps?.length ? shadingLines(shadingOf(source), centres) : undefined
  const gain = new Float64Array(4).fill(1)

  const thresholds = Float64Array.from(black, (b, k) => (source.highlightsRestored ? Infinity : b + CLIP_START * (white[k] - b)))
  const raise = bayer ? bayerRaiser(source) : rgbRaiser(source)
  const raised = new Float64Array(3)
  // samples of each colour in a block
  const perColour = [0, 1, 2].map(c => perPlane * colour.filter(d => d === c).length)
  const neutral = source.color.neutral

  const value = new Float64Array(3)

  /* Sample sums of one row of blocks, to the picture. */
  const finish = (by: number, sums: Float32Array, clipped: Uint8Array) => {
    const top = area.y + by * sideY
    shading?.line((top + 0.5 * sideY) / imageHeight)
    for (let bx = 0; bx < columns; bx++) {
      shading?.at(bx, gain)
      value[0] = value[1] = value[2] = 0
      for (let k = 0; k < planes; k++) value[colour[k]] += gain[k] * (sums[bx * 4 + k] * perSum[k] - atBlack[k])
      if (clipped[bx]) {
        raised.fill(0)
        raise(area.x + bx * sideX, top, sideX, sideY, gain, raised)
        for (let c = 0; c < 3; c++) value[c] += (raised[c] * neutral[c]) / perColour[c]
      }
      const o = first + bx * stepX + by * stepY
      out[o] = Math.max(0, value[0])
      out[o + 1] = Math.max(0, value[1])
      out[o + 2] = Math.max(0, value[2])
      out[o + 3] = source.finished ? sums[bx * 4 + 3] / perPlane : 1
    }
    sums.fill(0)
    clipped.fill(0)
  }
  // Two rows of blocks are open at a time on a Bayer sensor, where neighbours share the sensor rows at their border.
  const open = [0, 1].map(() => ({ sums: new Float32Array(columns * 4), clipped: new Uint8Array(columns) }))

  if (bayer) {
    // one sensor row of the area with one sample on either side, and its sums per block
    const line = new Float32Array(area.width + 2)
    const row = new Float32Array(columns * 2)
    const rowClipped = new Uint8Array(columns)
    for (let j = -1; j <= area.height; j++) {
      const y = reflect(area.y + j, imageHeight)
      const start = y * imageWidth
      line.set(samples.subarray(start + area.x, start + area.x + area.width), 1)
      line[0] = samples[start + reflect(area.x - 1, imageWidth)]
      line[area.width + 1] = samples[start + reflect(area.x + area.width, imageWidth)]
      const p0 = ((y & 1) << 1) | (area.x & 1)
      sumBayerRow(row, rowClipped, line, sideX, thresholds[p0], thresholds[p0 ^ 1])

      const by = Math.floor(j / sideY)
      const inside = j - by * sideY
      const add = (to: number, weight: number) => {
        if (to >= 0 && to < rows) addBayerRow(open[to & 1].sums, open[to & 1].clipped, row, rowClipped, weight, p0, p0 ^ 1)
      }
      add(by, weightAt(inside, sideY))
      // the first and last sensor row of a row of blocks also reach a quarter into the neighbouring one
      if (inside === sideY - 1) add(by + 1, weightAt(-1, sideY))
      if (inside === 0 && by > 0) {
        add(by - 1, weightAt(sideY, sideY))
        finish(by - 1, open[(by - 1) & 1].sums, open[(by - 1) & 1].clipped)
      }
    }
  } else {
    const { sums, clipped } = open[0]
    for (let by = 0; by < rows; by++) {
      const top = area.y + by * sideY
      for (let y = top; y < top + sideY; y++) {
        addRgbRow(sums, clipped, samples, 3 * (y * imageWidth + area.x), sideX, thresholds)
        if (source.finished) addLampRow(sums, samples, 3 * (y * imageWidth + area.x), sideX, white[0], source.headroom ?? 1)
      }
      finish(by, sums, clipped)
    }
  }
  return { data: out, width, height, scale }
}
