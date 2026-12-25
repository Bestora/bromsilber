import { readFileSync, statSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { exposeMatrix } from '../../packages/engine/src/color/camera.ts'
import { frameGeometry } from '../../packages/engine/src/source/geometry.ts'
import { CLIP_START } from '../../packages/engine/src/source/highlights.ts'
import { buildProxy } from '../../packages/engine/src/source/proxy.ts'
import type { SourceImage } from '../../packages/engine/src/types/image.ts'
import { CHART_KELVIN, grey } from './chart.ts'
import { colorOf, whiteOf } from './colorimetry.ts'
import checker from './data/colorchecker.json' with { type: 'json' }
import skin from './data/skin-reflectance.json' with { type: 'json' }
import { encodeScene, pack } from './encode.ts'
import { STILL_LIFE_KELVIN } from './stillLife.ts'
import { codeToValue, decodeScene, LARGE_SCENES, loadScene, readContainer, SCENE_IDS, sceneUrl, unpack, valueToCode } from './load.ts'

const file = (name: string) => new URL(`../../apps/web/public/scenes/${name}.bin`, import.meta.url)
const read = (name: string) => decodeScene(readFileSync(file(name)))
const pixel = (s: SourceImage, x: number, y: number) => Array.from(s.data.subarray((y * s.width + x) * 3, (y * s.width + x) * 3 + 3))

/** Codes are rounded to multiples of 16 of 2048 per stop: at most 0.27 % off. */
const near = (value: number, expected: number) => expect(Math.abs(value / expected - 1)).toBeLessThan(0.003)

describe('log curve', () => {
  it('puts mid grey in the middle and keeps black', () => {
    expect(valueToCode(0.18)).toBe(32768)
    expect(valueToCode(0.36)).toBe(32768 + 2048)
    expect(codeToValue(0)).toBe(0)
    expect(valueToCode(0)).toBe(0)
  })
})

describe('packing', () => {
  it('is lossless for any codes', () => {
    let seed = 1
    const codes = Uint16Array.from({ length: 17 * 9 * 3 }, () => (seed = (seed * 48271) % 2147483647) & 0xffff)
    expect(unpack(pack(codes, 17, 9), 17, 9)).toEqual(codes)
  })
})

describe('decodeScene', () => {
  const data = Float32Array.from([0.18, 0.18, 0.18, 0, 1.5, 40, 0.001, 0.02, 0.3, 900, 800, 700])
  const bytes = encodeScene({ image: { width: 2, height: 2, data }, whiteKelvin: 3200, focalLengthMm: 40 })

  it('returns the values, the light and a white level above every sample', async () => {
    const source = await decodeScene(bytes)
    expect([source.width, source.height, source.layout, source.orientation]).toEqual([2, 2, 'rgb', 1])
    data.forEach((v, i) => (v ? near(source.data[i]!, v) : expect(source.data[i]).toBe(0)))
    // Nothing may look like a clipped sensor to the engine.
    expect(Math.max(...source.data) / source.white[0]).toBeLessThan(CLIP_START)
    expect(source.midGrey * source.white[0]).toBeCloseTo(0.18, 10)
    // Equal channels are the light of the scene, with luminance 1.
    const m = source.color.toXyz
    const [X, Y, Z] = [0, 3, 6].map(r => m[r]! + m[r + 1]! + m[r + 2]!) as [number, number, number]
    expect(Y).toBeCloseTo(1, 5)
    const [x, y] = whiteOf(3200)
    expect(X / (X + Y + Z)).toBeCloseTo(x, 4)
    expect(Y / (X + Y + Z)).toBeCloseTo(y, 4)
    expect(source.color.whiteXy[0]).toBeCloseTo(x, 4)
    expect(source.exif.focalLengthMm).toBe(40)
  })

  it('reaches the engine as scene light: a grey card exposes at Y = 0.18 and lamps stay unclipped', async () => {
    const source = await decodeScene(bytes)
    const m = exposeMatrix(source, { ev: 0, white: 'film' }, 5500)
    expect((m[3]! + m[4]! + m[5]!) * source.midGrey).toBeCloseTo(0.18, 5)
    // The engine's own reduction of the frame must hand through the samples, only divided by the white level.
    const proxy = buildProxy(source, frameGeometry(source, { format: '35mm' }), 768)
    const night = await read('night')
    const small = buildProxy(night, frameGeometry(night, { format: '35mm' }), 768)
    expect([small.width, small.height, proxy.width]).toEqual([768, 512, 2])
    const brightest = (values: Float32Array) => values.reduce((a, v, i) => (i % 4 === 3 ? a : Math.max(a, v)), 0)
    expect(brightest(small.data) * night.white[0]).toBeCloseTo((night.data as Float32Array).reduce((a, v) => Math.max(a, v), 0), 0)
  })

  it('refuses other files', async () => {
    await expect(decodeScene(new Uint8Array(64))).rejects.toThrow('not a bromsilber scene file')
    await expect(decodeScene(bytes.subarray(0, 20))).rejects.toThrow('not a bromsilber scene file')
    await expect(decodeScene(bytes.subarray(0, bytes.length - 5))).rejects.toThrow('damaged bromsilber scene file')
  })

  it('refuses a header that would ask for the impossible', async () => {
    const withHeader = (json: string) => {
      const head = new TextEncoder().encode(json)
      const file = new Uint8Array(8 + head.length)
      file.set(new TextEncoder().encode('BSCN'))
      new DataView(file.buffer).setUint32(4, head.length, true)
      file.set(head, 8)
      return file
    }
    const good = readContainer(bytes).header
    for (const json of ['{', 'null', JSON.stringify({ ...good, width: 1e6 }), JSON.stringify({ ...good, height: 0 }), JSON.stringify({ ...good, toXyz: [1, 0, 0] })]) {
      await expect(decodeScene(withHeader(json))).rejects.toThrow('not a bromsilber scene file')
    }
  })
})

describe('shipped scenes', () => {
  const names = [...SCENE_IDS, ...LARGE_SCENES.map(id => `${id}-large`)]

  it.each(names)('%s decodes, is small and metered sensibly', async name => {
    const large = name.endsWith('-large')
    const source = await read(name)
    expect([source.width, source.height]).toEqual(large ? [1536, 1024] : [768, 512])
    expect(statSync(file(name)).size).toBeLessThan(large ? 4e6 : 1.5e6)
    let logSum = 0, finite = true
    for (let i = 1; i < source.data.length; i += 3) {
      finite &&= Number.isFinite(source.data[i]!)
      logSum += Math.log2(Math.max(1e-6, source.data[i]!) / 0.18)
    }
    expect(finite).toBe(true)
    // The white level handed to the engine comes from the header's peak: it must be the largest sample there really is.
    near((source.data as Float32Array).reduce((a, v) => Math.max(a, v), 0), readContainer(readFileSync(file(name))).header.peak)
    // Average brightness in stops from mid grey: night scenes are darker, none is off by much.
    const stops = logSum / (source.data.length / 3)
    expect(stops).toBeGreaterThan(-3)
    expect(stops).toBeLessThan(0.7)
  })

  it('has the measured colours in the chart and a wedge around 18 %', async () => {
    const chart = await read('chart')
    // Patch centres: 6 × 4 patches of 96 × 80 with 8 between them.
    checker.patches.forEach((patch, i) => {
      const value = pixel(chart, 124 + (i % 6) * 104, 72 + Math.floor(i / 6) * 88)
      colorOf(patch.reflectance, CHART_KELVIN).rgb.forEach((v, k) => near(value[k]!, v))
    })
    const wedge = await read('wedge')
    for (let i = 0; i < 17; i++) near(pixel(wedge, 10 + i * 44 + 22, 100)[1]!, grey(i - 8))
    near(pixel(wedge, 4, 4)[0]!, 0.18)
    // The chart's wedge: 13 steps from −6 to +6 stops.
    for (let i = 0; i < 13; i++) near(pixel(chart, 72 + i * 48 + 24, 450)[0]!, grey(i - 6))
  })

  it('shows the measured skin colours on the swatches of the still life, without grain of its own', async () => {
    const still = await read('portrait')
    // Lightest first, left to right, lit by the window: brightness falls off along the row, colour must not change.
    skin.samples.forEach((sample, i) => {
      const [r, g, b] = pixel(still, 160 + Math.round(i * 74.7), 405) as [number, number, number]
      const [R, G, B] = colorOf(sample.reflectance, STILL_LIFE_KELVIN).rgb
      expect(Math.abs(r / g / (R / G) - 1)).toBeLessThan(0.04)
      expect(Math.abs(b / g / (B / G) - 1)).toBeLessThan(0.04)
    })
    // Path tracing noise would pass for film grain: neighbouring pixels of the paper backdrop differ by less than 0.5 %.
    let squares = 0
    for (let y = 60; y < 80; y++) {
      for (let x = 300; x < 320; x++) squares += (pixel(still, x, y)[1]! / pixel(still, x + 1, y)[1]! - 1) ** 2
    }
    expect(Math.sqrt(squares / 400)).toBeLessThan(0.005)
  })

  it('keeps the lamps of the night scene far above paper white', async () => {
    const night = await read('night')
    expect((night.data as Float32Array).reduce((m, v) => Math.max(m, v), 0)).toBeGreaterThan(0.18 * 2 ** 10)
  })
})

describe('loadScene', () => {
  afterEach(() => void vi.unstubAllGlobals())

  it('knows where the files are', () => {
    expect(sceneUrl('night')).toBe('/scenes/night.bin')
    expect(sceneUrl('night', { base: '/app', large: true })).toBe('/app/scenes/night-large.bin')
    expect(sceneUrl('chart', { large: true })).toBe('/scenes/chart.bin')
  })

  it('fetches, decodes and reports a missing file', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      url === '/scenes/wedge.bin' ? new Response(new Uint8Array(readFileSync(file('wedge')))) : new Response('', { status: 404 }))
    expect((await loadScene('wedge')).width).toBe(768)
    await expect(loadScene('chart')).rejects.toThrow('/scenes/chart.bin: 404')
  })
})
