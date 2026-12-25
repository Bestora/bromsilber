import { describe, expect, it } from 'vitest'
import { hash, unit } from '../src/math/rng.ts'
import { frameGeometry, mirrorIndex, negativePixel, sensorPixel, sensorRect, type FrameGeometry, type Rect } from '../src/source/geometry.ts'
import { restoreHighlights } from '../src/source/highlights.ts'
import { buildProxy } from '../src/source/proxy.ts'
import { gainAt, shadingOf } from '../src/source/shading.ts'
import { SourceTiles } from '../src/source/tiles.ts'
import { maxDiff, testGpu } from '../src/testing/index.ts'
import type { Vec3 } from '../src/types/common.ts'
import type { GainMap, SourceImage } from '../src/types/image.ts'
import type { FrameSettings } from '../src/types/recipe.ts'

type Cfa = [number, number, number, number]
const RGGB: Cfa = [0, 1, 1, 2]
const PATTERNS: Cfa[] = [RGGB, [2, 1, 1, 0], [1, 0, 2, 1], [1, 2, 0, 1]]
const NEUTRAL: Vec3 = [0.5, 1, 0.6]
const FRAME: FrameSettings = { format: '35mm' }
const BLACK: [number, number, number, number] = [500, 510, 520, 530]
const WHITE: [number, number, number, number] = [16000, 16000, 15900, 16100]

/** A sensor that sees `scene` (camera RGB per sensor pixel). */
function bayerSource(width: number, height: number, cfa: Cfa, scene: (x: number, y: number) => Vec3, extra: Partial<SourceImage> = {}): SourceImage {
  const data = new Uint16Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const k = (y & 1) * 2 + (x & 1)
      data[y * width + x] = Math.round(BLACK[k] + Math.min(1, scene(x, y)[cfa[k]]) * (WHITE[k] - BLACK[k]))
    }
  }
  return {
    width, height, layout: 'bayer', data, cfa, black: BLACK, white: WHITE, midGrey: 0.128, orientation: 1, exif: {},
    color: { toXyz: [1, 0, 0, 0, 1, 0, 0, 0, 1], whiteXy: [0.3127, 0.329], neutral: NEUTRAL }, ...extra,
  }
}

function rgbSource(width: number, height: number, scene: (x: number, y: number) => Vec3, extra: Partial<SourceImage> = {}): SourceImage {
  const data = new Float32Array(width * height * 3)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(scene(x, y), (y * width + x) * 3)
  return { ...bayerSource(1, 1, RGGB, () => [0, 0, 0]), width, height, layout: 'rgb', data, cfa: undefined, black: [0, 0, 0, 0], white: [1, 1, 1, 1], ...extra }
}

/** Smooth, clearly asymmetric colour ramps with `w`, `h` the size of the sensor. */
const ramps = (w: number, h: number) => (x: number, y: number): Vec3 => {
  const u = x / w
  const v = y / h
  return [0.05 + 0.3 * u + 0.05 * v, 0.1 + 0.5 * v + 0.1 * u, 0.4 - 0.2 * u + 0.1 * v]
}

/* Orientation done independently of geometry.ts, by flipping and transposing an array of sensor indices. */
type Grid = number[][]
const flipH = (g: Grid): Grid => g.map(row => [...row].reverse())
const flipV = (g: Grid): Grid => [...g].reverse()
const transpose = (g: Grid): Grid => g[0].map((_, x) => g.map(row => row[x]))
const rotateCw = (g: Grid): Grid => flipH(transpose(g))
const EXIF: ((g: Grid) => Grid)[] = [g => g, flipH, g => flipH(flipV(g)), flipV, transpose, rotateCw, g => flipV(flipH(transpose(g))), g => flipV(transpose(g))]

function uprightIndices(width: number, height: number, orientation: number, turns: number): Grid {
  let g: Grid = Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => y * width + x))
  g = EXIF[orientation - 1](g)
  for (let t = 0; t < turns; t++) g = rotateCw(g)
  return g
}

const TURNS = [0, 1, 2, 3] as const
const ORIENTATIONS = [1, 2, 3, 4, 5, 6, 7, 8]

async function tile(source: SourceImage, geometry: FrameGeometry, rect: Rect): Promise<Float32Array> {
  const gpu = await testGpu()
  const tiles = new SourceTiles(gpu, source, geometry)
  const e = gpu.encoder()
  const field = tiles.encode(e, rect)
  gpu.submit(e)
  const data = await gpu.read(field)
  gpu.release(field)
  return data
}
const whole = (g: FrameGeometry): Rect => ({ x: 0, y: 0, width: g.frameWidth, height: g.frameHeight })

describe('geometry', () => {
  it('matches flipping and transposing the sensor for all orientations and turns, with and without crop', () => {
    const [w, h] = [12, 8]
    for (const orientation of ORIENTATIONS) {
      for (const turns of TURNS) {
        const upright = uprightIndices(w, h, orientation, turns)
        const [uw, uh] = [upright[0].length, upright.length]
        for (const crop of [undefined, { x: 0.25, y: 0.5, width: 0.5, height: 0.25 }]) {
          const g = frameGeometry({ width: w, height: h, orientation }, { format: '35mm', turns, crop })
          const [cx, cy, cw, ch] = crop ? [crop.x * uw, crop.y * uh, crop.width * uw, crop.height * uh].map(Math.round) : [0, 0, uw, uh]
          expect([g.frameWidth, g.frameHeight]).toEqual([cw, ch])
          for (let j = 0; j < ch; j++) {
            for (let i = 0; i < cw; i++) {
              const [x, y] = sensorPixel(g, i, j)
              expect(y * w + x).toBe(upright[cy + j][cx + i])
              expect(negativePixel(g, x, y)).toEqual([i, j])
            }
          }
          const r = sensorRect(g, whole(g))
          expect(r.width * r.height).toBe(cw * ch)
        }
      }
    }
  })

  it('scales the longer side of the picture to the longer side of the format, or less if the other side would not fit', () => {
    const um = (width: number, height: number, format: FrameSettings['format']) => frameGeometry({ width, height, orientation: 1 }, { format }).umPerPixel
    expect(um(6000, 4000, '35mm')).toBeCloseTo(6, 10)
    expect(um(4000, 6000, '35mm')).toBeCloseTo(6, 10)
    expect(um(4000, 3000, '35mm')).toBeCloseTo(8, 10) // 4:3 is limited by the 24 mm side
    expect(um(6000, 2000, '35mm')).toBeCloseTo(6, 10) // a panorama by the 36 mm side
    expect(um(6000, 4000, '6x6')).toBeCloseTo(56000 / 6000, 10)
  })

  it('mirrors indices beyond the border, repeating the edge pixel', () => {
    expect([-5, -4, -1, 0, 3, 4, 7, 8].map(i => mirrorIndex(i, 4))).toEqual([3, 3, 0, 0, 3, 3, 0, 0])
  })
})

describe('highlights', () => {
  const clip = (v: number[]) => v.map(x => (x >= 1 ? 1 : 0))
  const sensor = (light: Vec3, strength: number) => light.map(c => Math.min(1, c * strength))

  it('keeps a lamp with the colour of the scene white neutral, however bright, instead of turning it magenta', () => {
    for (let strength = 0.5; strength < 5; strength += 0.05) {
      const v = sensor(NEUTRAL, strength)
      const out = restoreHighlights(v, clip(v), NEUTRAL)
      const w = out.map((c, k) => c / NEUTRAL[k])
      expect(Math.max(...w) - Math.min(...w)).toBeLessThan(1e-9)
    }
  })

  it('returns a bright neutral when everything is clipped', () => {
    expect(restoreHighlights([1, 1, 1], [1, 1, 1], NEUTRAL).map((c, k) => c / NEUTRAL[k])).toEqual([2, 2, 2])
  })

  it('never lowers a channel and keeps the colour of coloured lights', () => {
    const orange: Vec3 = [1, 0.8, 0.15]
    const out = restoreHighlights(sensor(orange, 1.6), clip(sensor(orange, 1.6)), NEUTRAL)
    expect(out[0]).toBeGreaterThanOrEqual(1)
    expect(out[1]).toBeGreaterThanOrEqual(1)
    expect(out[2]).toBeCloseTo(0.24, 10)
    const red = restoreHighlights([1, 0.1, 0.05], [1, 0, 0], NEUTRAL)
    expect(red).toEqual([1, 0.1, 0.05].map(v => expect.closeTo(v, 10)))
  })
})

describe('shading', () => {
  const map = (planes: number[], columns: number, rows: number, gain: (u: number, v: number) => number): GainMap => ({
    planes, columns, rows, originX: 0, originY: 0, spacingX: 1 / (columns - 1), spacingY: 1 / (rows - 1),
    gains: Float32Array.from({ length: columns * rows }, (_, n) => gain((n % columns) / (columns - 1), Math.floor(n / columns) / (rows - 1))),
  })

  it('multiplies all maps of a plane, also when their grids differ', () => {
    const maps = [map([0, 1], 5, 3, u => 1 + u), map([1], 9, 9, (_, v) => 1 + v), map([2], 5, 3, u => 2 - u)]
    const s = shadingOf({ gainMaps: maps })
    for (const [u, v] of [[0, 0], [0.3, 0.7], [1, 1], [1.2, -0.1]]) {
      const cu = Math.min(1, u)
      const cv = Math.max(0, v)
      const expected = [1 + cu, (1 + cu) * (1 + cv), 2 - cu, 1]
      expected.forEach((e, plane) => expect(gainAt(s, u, v, plane)).toBeCloseTo(e, 5))
    }
  })
})

/**
 * The same proxy, pixel by pixel through the geometry, without highlight handling and with shading per sample. A Bayer block
 * takes ¼ ¾ 1 … 1 ¾ ¼ per axis from one sample before it to one beyond it, an RGB block its own pixels.
 */
function naiveProxy(source: SourceImage, g: FrameGeometry, scale: number, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height * 4)
  const shading = shadingOf(source)
  const bayer = source.layout === 'bayer'
  const reach = bayer ? 1 : 0
  const weight = (i: number, side: number) => (!bayer ? 1 : i < 0 || i >= side ? 0.25 : i === 0 || i === side - 1 ? 0.75 : 1)
  const reflect = (i: number, n: number) => (i < 0 ? -i : i < n ? i : 2 * n - 2 - i)
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      // a frame narrower than a block ends the block early
      const block = { x: i * scale, y: j * scale, width: Math.min(scale, g.frameWidth), height: Math.min(scale, g.frameHeight) }
      const area = sensorRect(g, block)
      const sum = [0, 0, 0]
      const count = [0, 0, 0]
      for (let dy = -reach; dy < area.height + reach; dy++) {
        for (let dx = -reach; dx < area.width + reach; dx++) {
          const x = reflect(area.x + dx, source.width)
          const y = reflect(area.y + dy, source.height)
          const k = (y & 1) * 2 + (x & 1)
          const w = weight(dx, area.width) * weight(dy, area.height)
          for (const c of bayer ? [source.cfa![k]] : [0, 1, 2]) {
            const plane = bayer ? k : c
            const raw = source.data[bayer ? y * source.width + x : (y * source.width + x) * 3 + c]
            const gain = gainAt(shading, (x + 0.5) / source.width, (y + 0.5) / source.height, plane)
            sum[c] += (w * gain * (raw - source.black[plane])) / (source.white[plane] - source.black[plane])
            count[c] += w
          }
        }
      }
      for (let c = 0; c < 3; c++) out[(j * width + i) * 4 + c] = sum[c] / count[c]
      out[(j * width + i) * 4 + 3] = 1
    }
  }
  return out
}

describe('proxy', () => {
  it('gives every colour the centre of its block, for every CFA pattern', () => {
    const [w, h] = [48, 48]
    for (const cfa of PATTERNS) {
      const source = bayerSource(w, h, cfa, ramps(w, h))
      const p = buildProxy(source, frameGeometry(source, FRAME), 6)
      // inner blocks: at the sensor border the mirrored sample bends the ramp
      for (let j = 1; j < p.height - 1; j++) {
        for (let i = 1; i < p.width - 1; i++) {
          const truth = ramps(w, h)((i + 0.5) * p.scale - 0.5, (j + 0.5) * p.scale - 0.5)
          for (let c = 0; c < 3; c++) expect(p.data[(j * p.width + i) * 4 + c]).toBeCloseTo(truth[c], 4)
        }
      }
    }
  })

  it('tints a block cut by a hard edge at an odd column by half a sample at most', () => {
    // neutral, the edge between columns 12 and 13 cuts the block of columns 8..15
    const source = bayerSource(32, 32, RGGB, x => NEUTRAL.map(n => n * (x < 13 ? 1 : 0.1)) as Vec3)
    const p = buildProxy(source, frameGeometry(source, FRAME), 4)
    const w = [0, 1, 2].map(c => p.data[(p.width + 1) * 4 + c] / NEUTRAL[c])
    // coverage is 5 of 8 columns; red and blue miss it by a quarter of their four samples (plain block sums: by half of one)
    for (const v of w) expect(Math.abs(v - (0.1 + (0.9 * 5) / 8))).toBeLessThan(0.9 / 16 + 1e-4)
  })

  it('never exceeds the longest side asked for, also for extreme crops', () => {
    for (const orientation of [1, 3, 6]) {
      for (const source of [bayerSource(400, 64, RGGB, () => [0.2, 0.3, 0.1], { orientation }), rgbSource(400, 64, () => [0.2, 0.3, 0.1], { orientation })]) {
        const across = orientation === 6
        const crop = across ? { x: 0.5, y: 0, width: 0.04, height: 1 } : { x: 0, y: 0.5, width: 1, height: 0.04 }
        const g = frameGeometry(source, { format: '35mm', crop })
        const p = buildProxy(source, g, 50)
        expect([p.width, p.height]).toEqual(across ? [1, 50] : [50, 1])
        expect(p.scale).toBe(8)
        for (let n = 0; n < p.data.length; n += 4) [0.2, 0.3, 0.1].forEach((v, c) => expect(p.data[n + c]).toBeCloseTo(v, 3))
        expect(maxDiff(p.data, naiveProxy(source, g, p.scale, p.width, p.height))).toBeLessThan(1e-6)
      }
    }
  })

  it('averages whole blocks into the upright frame for every CFA pattern, orientation and crop', () => {
    const [w, h] = [40, 28]
    for (const cfa of PATTERNS) {
      for (const orientation of ORIENTATIONS) {
        for (const crop of [undefined, { x: 0.13, y: 0.22, width: 0.71, height: 0.63 }]) {
          const source = bayerSource(w, h, cfa, ramps(w, h), { orientation })
          const g = frameGeometry(source, { format: '35mm', turns: 1, crop })
          const p = buildProxy(source, g, 10)
          expect(p.scale % 2).toBe(0)
          expect(Math.max(p.width, p.height)).toBeLessThanOrEqual(10)
          expect([p.width, p.height]).toEqual([Math.floor(g.frameWidth / p.scale), Math.floor(g.frameHeight / p.scale)])
          expect(maxDiff(p.data, naiveProxy(source, g, p.scale, p.width, p.height))).toBeLessThan(1e-6)
        }
      }
    }
  })

  it('handles interleaved RGB and gain maps', () => {
    const [w, h] = [96, 64]
    const gains: GainMap = { planes: [0, 2], columns: 2, rows: 2, originX: 0, originY: 0, spacingX: 1, spacingY: 1, gains: new Float32Array([1, 1.3, 1.1, 1.4]) }
    for (const source of [rgbSource(w, h, ramps(w, h), { orientation: 6, gainMaps: [gains] }), bayerSource(w, h, RGGB, ramps(w, h), { orientation: 3, gainMaps: [gains] })]) {
      const g = frameGeometry(source, FRAME)
      const p = buildProxy(source, g, 24)
      // the proxy shades each block once, at its centre; the samples of one CFA position sit half a pixel beside it
      expect(maxDiff(p.data, naiveProxy(source, g, p.scale, p.width, p.height))).toBeLessThan(1e-3)
    }
  })

  it('restores clipped highlights with the same formula', () => {
    const source = bayerSource(32, 32, RGGB, () => [0.75, 1.5, 0.9])
    const p = buildProxy(source, frameGeometry(source, FRAME), 8)
    const expected = restoreHighlights([0.75, 1, 0.9], [0, 1, 0], NEUTRAL)
    expect(expected[1]).toBeCloseTo(1.5, 6)
    for (let c = 0; c < 3; c++) expect(p.data[c]).toBeCloseTo(expected[c], 3)
  })
})

describe('tiles', () => {
  const [w, h] = [64, 48]

  it('give a small lamp the same light and colour as the proxy does, however the blocks cut it', async () => {
    const lamp = (cx: number, cy: number, radius: number) => (x: number, y: number) =>
      NEUTRAL.map(n => n * (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) < radius ? 8 : 0.05)) as Vec3
    for (const [cx, cy, radius] of [[32, 32, 2], [29.3, 34.7, 4], [34.5, 27.2, 9]]) {
      const source = bayerSource(64, 64, PATTERNS[2], lamp(cx, cy, radius))
      const g = frameGeometry(source, FRAME)
      const data = await tile(source, g, whole(g))
      const p = buildProxy(source, g, 8)
      for (let c = 0; c < 3; c++) {
        let full = 0
        let small = 0
        for (let n = c; n < data.length; n += 4) full += data[n]
        for (let n = c; n < p.data.length; n += 4) small += p.data[n] * p.scale ** 2
        // the proxy sums the restored samples, the tiles sum what was interpolated between them
        expect(Math.abs(small / full - 1)).toBeLessThan(0.05)
      }
    }
  })

  it('agree with the proxy on burnt-out areas and at their edges, with shading', async () => {
    // left part far beyond clipping, right part dim; blocks of 8 lie inside, across (at an even column) and outside of it
    const source = bayerSource(64, 64, PATTERNS[1], x => NEUTRAL.map(n => n * (x < 28 ? 8 : 0.1)) as Vec3, {
      gainMaps: [{ planes: [0, 1, 2, 3], columns: 1, rows: 1, originX: 0, originY: 0, spacingX: 0, spacingY: 0, gains: new Float32Array([1.5]) }],
    })
    const g = frameGeometry(source, FRAME)
    const data = await tile(source, g, whole(g))
    const p = buildProxy(source, g, 8)
    for (let c = 0; c < 3; c++) {
      expect(p.data[c] / NEUTRAL[c]).toBeCloseTo(3, 5) // gain 1.5 on the highest level, 1 / 0.5
      expect(data[c]).toBeCloseTo(p.data[c], 5)
      let full = 0
      let small = 0
      for (let n = c; n < data.length; n += 4) full += data[n]
      for (let n = c; n < p.data.length; n += 4) small += p.data[n] * p.scale ** 2
      // at the sensor border a quarter sample is mirrored: one colour weighs the left side more, another the right
      expect(Math.abs(small / full - 1)).toBeLessThan(0.02)
    }
  })

  it('take data flagged as restored as they are instead of restoring its highlights a second time', async () => {
    // a coloured light with green above 1 in camera values, as a shrunk copy of gain mapped or restored data has it
    const values: Vec3 = [0.9, 1.05, 0.8]
    const floats = Float32Array.from({ length: 64 }, (_, n) => values[RGGB[(Math.floor(n / 8) & 1) * 2 + (n & 1)]])
    const bayer: SourceImage = { ...bayerSource(8, 8, RGGB, () => [0, 0, 0]), data: floats, black: [0, 0, 0, 0], white: [1, 1, 1, 1] }
    for (const source of [rgbSource(8, 8, () => values), bayer]) {
      const g = frameGeometry(source, FRAME)
      for (const highlightsRestored of [true, false]) {
        const flagged = { ...source, highlightsRestored }
        for (const out of [await tile(flagged, g, whole(g)), buildProxy(flagged, g, 4).data]) {
          if (highlightsRestored) values.forEach((v, c) => expect(out[c]).toBeCloseTo(v, 4))
          // without the flag green counts as clipped and comes up to the level of the other two
          else expect(out[1]).toBeGreaterThan(1.4)
        }
      }
    }
  })

  it('give the upright picture for every CFA pattern and orientation', async () => {
    let worst = 0
    for (const cfa of PATTERNS) {
      for (const orientation of ORIENTATIONS) {
        const scene = ramps(w, h)
        const source = bayerSource(w, h, cfa, scene, { orientation })
        const g = frameGeometry(source, { format: '35mm', turns: (orientation % 4) as 0 | 1 | 2 | 3 })
        const data = await tile(source, g, whole(g))
        // away from the border, where mirroring bends a ramp
        for (let j = 8; j < g.frameHeight - 8; j++) {
          for (let i = 8; i < g.frameWidth - 8; i++) {
            const truth = scene(...sensorPixel(g, i, j))
            for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(data[(j * g.frameWidth + i) * 4 + c] - truth[c]))
          }
        }
      }
    }
    expect(worst).toBeLessThan(0.002)
  })

  it('are exact parts of the whole picture, with its mirror image around it', async () => {
    const noise = (x: number, y: number): Vec3 => [0.6 * unit(hash(1, x, y)), 0.9 * unit(hash(2, x >> 1, y)), 0.7 * unit(hash(3, x, y >> 1))]
    const gains: GainMap = { planes: [0], columns: 2, rows: 2, originX: 0, originY: 0, spacingX: 1, spacingY: 1, gains: new Float32Array([1, 1.5, 1.2, 1.8]) }
    for (const [orientation, cfa] of [[1, PATTERNS[1]], [6, PATTERNS[2]], [7, PATTERNS[3]]] as [number, Cfa][]) {
      const source = bayerSource(64, 48, cfa, noise, { orientation, gainMaps: [gains] })
      const g = frameGeometry(source, { format: '35mm', crop: { x: 0.05, y: 0.1, width: 0.9, height: 0.85 } })
      const all = await tile(source, g, whole(g))
      for (const rect of [{ x: -5, y: -3, width: 20, height: 17 }, { x: 13, y: 9, width: 11, height: 8 }, { x: g.frameWidth - 9, y: g.frameHeight - 6, width: 16, height: 12 }]) {
        const part = await tile(source, g, rect)
        const expected = new Float32Array(part.length)
        for (let j = 0; j < rect.height; j++) {
          for (let i = 0; i < rect.width; i++) {
            const from = (mirrorIndex(rect.y + j, g.frameHeight) * g.frameWidth + mirrorIndex(rect.x + i, g.frameWidth)) * 4
            expected.set(all.subarray(from, from + 4), (j * rect.width + i) * 4)
          }
        }
        expect(maxDiff(part, expected)).toBeLessThan(1e-6)
      }
    }
  })

  it('agree with the proxy in brightness and colour, including shading and crop', async () => {
    const [w, h] = [128, 96]
    // one map per colour, rising towards one side like a real lens shading map (PATTERNS[3] is G B / R G)
    const shade = (planes: number[], strength: number): GainMap => ({ planes, columns: 2, rows: 2, originX: 0, originY: 0, spacingX: 1, spacingY: 1, gains: new Float32Array([1, 1 + strength, 1 + strength / 2, 1 + strength]) })
    const bayer = bayerSource(w, h, PATTERNS[3], ramps(w, h), { orientation: 8, gainMaps: [shade([0, 3], 0.2), shade([1], 0.3), shade([2], 0.1)] })
    const rgb = rgbSource(w, h, ramps(w, h), { orientation: 5, gainMaps: [shade([1], 0.2), shade([2], 0.3), shade([0], 0.1)] })
    for (const source of [bayer, rgb]) {
      const g = frameGeometry(source, { format: '35mm', crop: { x: 0.1, y: 0.1, width: 0.8, height: 0.75 } })
      const p = buildProxy(source, g, 20)
      const data = await tile(source, g, whole(g))
      let worst = 0
      for (let j = 1; j < p.height - 1; j++) {
        for (let i = 1; i < p.width - 1; i++) {
          for (let c = 0; c < 3; c++) {
            let mean = 0
            for (let dy = 0; dy < p.scale; dy++) for (let dx = 0; dx < p.scale; dx++) mean += data[((j * p.scale + dy) * g.frameWidth + i * p.scale + dx) * 4 + c]
            mean /= p.scale * p.scale
            worst = Math.max(worst, Math.abs(p.data[(j * p.width + i) * 4 + c] / mean - 1))
          }
        }
      }
      // to rounding and block-centre shading
      expect(worst).toBeLessThan(source.layout === 'rgb' ? 0.001 : 0.002)
    }
  })

  it('restore clipped lights like the proxy does', async () => {
    for (const light of [[0.75, 1.5, 0.9], [2, 4, 2.4], [1.3, 0.6, 0.1]] as Vec3[]) {
      const source = bayerSource(32, 32, PATTERNS[1], () => light)
      const g = frameGeometry(source, FRAME)
      const data = await tile(source, g, whole(g))
      const p = buildProxy(source, g, 8)
      for (let n = 0; n < data.length; n += 4) for (let c = 0; c < 3; c++) expect(data[n + c]).toBeCloseTo(p.data[c], 3)
      if (light[1] > 1 && light[2] > 0.5) expect(data[0] / NEUTRAL[0]).toBeCloseTo(data[1] / NEUTRAL[1], 3)
    }
  })

  it('treat RGB files per pixel like the CPU formula', async () => {
    const light = (x: number, y: number): Vec3 => [Math.min(1, (x / 12) * 0.5), Math.min(1, x / 12), Math.min(1, (x / 12) * 0.6 + (y % 2) * 0.01)]
    const source = rgbSource(24, 4, light)
    const g = frameGeometry(source, FRAME)
    const data = await tile(source, g, whole(g))
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 24; x++) {
        const v = light(x, y)
        // the test values stay clear of the soft transition, where clippedness is 0 or 1
        if (v.some(c => c > 0.96 && c < 0.995)) continue
        const expected = restoreHighlights(v, v.map(c => (c >= 0.995 ? 1 : 0)), NEUTRAL)
        for (let c = 0; c < 3; c++) expect(data[(y * 24 + x) * 4 + c]).toBeCloseTo(expected[c], 5)
      }
    }
  })

  it('accept floating point Bayer data', async () => {
    const integers = bayerSource(w, h, RGGB, ramps(w, h))
    const levels = [500, 510, 520, 530]
    const data = Float32Array.from(integers.data, (v, n) => (v - levels[(Math.floor(n / w) & 1) * 2 + (n % w & 1)]) / 16000)
    const white = WHITE.map((v, k) => (v - levels[k]) / 16000) as [number, number, number, number]
    const floats: SourceImage = { ...integers, data, black: [0, 0, 0, 0], white }
    const g = frameGeometry(integers, FRAME)
    expect(maxDiff(await tile(floats, g, whole(g)), await tile(integers, g, whole(g)))).toBeLessThan(2e-4)
  })
})
