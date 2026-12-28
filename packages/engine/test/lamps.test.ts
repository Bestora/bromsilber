import { describe, expect, it } from 'vitest'
import { sourceColorFromSpace } from '../src/color/camera.ts'
import { hash, unit } from '../src/math/rng.ts'
import { createPlan, exposeParams } from '../src/render/plan.ts'
import { createSession } from '../src/render/session.ts'
import { frameGeometry } from '../src/source/geometry.ts'
import { lampShare, suggestLamps } from '../src/source/lamps.ts'
import { buildProxy } from '../src/source/proxy.ts'
import { SourceTiles } from '../src/source/tiles.ts'
import { testGpu } from '../src/testing/index.ts'
import type { Vec3 } from '../src/types/common.ts'
import type { SourceImage } from '../src/types/image.ts'
import { setup, stock } from './session.helpers.ts'

/** A picture as a JPEG gives it: 16 bit linear sRGB, nothing above white. */
function picture(width: number, height: number, look: (x: number, y: number) => Vec3, extra: Partial<SourceImage> = {}): SourceImage {
  const data = new Uint16Array(width * height * 3)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) look(x, y).forEach((v, c) => (data[3 * (y * width + x) + c] = Math.round(65535 * Math.min(1, v))))
  return { width, height, layout: 'rgb', data, black: [0, 0, 0, 0], white: [65535, 65535, 65535, 65535], color: sourceColorFromSpace('srgb'), midGrey: 0.18, finished: true, orientation: 1, exif: {}, ...extra }
}
const GREY: Vec3 = [0.02, 0.02, 0.02]
const night = (x: number, y: number): Vec3 => (Math.hypot(x - 96, y - 64) < 3 ? [1, 0.97, 0.9] : GREY)

describe('light sources in finished pictures', () => {
  it('are what is white, not what is light', () => {
    expect(lampShare(1, 1, 1)).toBe(1)
    // a lit window and a floodlit brick wall as a phone shows them
    const factor = (rgb: Vec3, stops = 6) => 1 + lampShare(...rgb) * (2 ** stops - 1)
    expect(factor([1, 0.95, 0.63])).toBeGreaterThan(12)
    expect(factor([0.8, 0.4, 0.12])).toBe(1)
    // a white shirt, a light sky
    expect(factor([0.75, 0.75, 0.75])).toBeLessThan(1.3)
    expect(factor([0.55, 0.65, 0.8])).toBeLessThan(1.05)
  })

  it('are looked for in dark pictures with small lights only, and never in camera files', () => {
    expect(suggestLamps(picture(192, 128, night))).toBe(6)
    expect(suggestLamps(picture(192, 128, (x, y) => (Math.hypot(x - 96, y - 64) < 3 ? [1, 1, 1] : [0.18, 0.18, 0.18])))).toBe(0)
    // snow at dusk: dark trees, but a third of the picture is white
    expect(suggestLamps(picture(192, 128, (_, y) => (y > 85 ? [0.95, 0.95, 1] : GREY)))).toBe(0)
    const dusk = suggestLamps(picture(192, 128, (x, y) => (night(x, y) === GREY ? [0.06, 0.06, 0.07] : [1, 1, 1])))!
    expect(dusk).toBeGreaterThan(1)
    expect(dusk).toBeLessThan(5)
    expect(suggestLamps(picture(192, 128, night, { finished: undefined }))).toBeUndefined()
  })

  it('weigh the same in the small copy of the picture as at full size', async () => {
    const gpu = await testGpu()
    const source = picture(48, 36, (x, y) => [0, 1, 2].map(c => 0.45 + 0.75 * unit(hash(x, y, c, 5))) as Vec3)
    const geometry = frameGeometry(source, { format: '35mm' })
    const encoder = gpu.encoder()
    const field = new SourceTiles(gpu, source, geometry).encode(encoder, { x: 0, y: 0, width: 48, height: 36 })
    gpu.submit(encoder)
    const full = await gpu.read(field)
    const small = buildProxy(source, geometry, 12)
    expect(small.scale).toBe(4)
    let lamps = 0
    for (let j = 0; j < small.height; j++) for (let i = 0; i < small.width; i++) {
      let sum = 0
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) sum += full[4 * ((4 * j + y) * 48 + 4 * i + x) + 3]
      expect(small.data[4 * (j * small.width + i) + 3]).toBeCloseTo(sum / 16, 3)
      lamps = Math.max(lamps, sum / 16)
    }
    expect(lamps).toBeGreaterThan(0.2)
  })

  it('keep what a gain map holds and add only what lies above it', async () => {
    // A lamp at the ceiling of a file with 3 stops of its own, a wall the map has raised to twice white.
    const look = (x: number, y: number): Vec3 => (Math.hypot(x - 48, y - 36) < 4 ? [1, 1, 1] : x < 2 ? [0.25, 0.25, 0.25] : [GREY[0] / 8, GREY[1] / 8, GREY[2] / 8])
    const source = picture(96, 72, look, { white: [8192, 8192, 8192, 8192], headroom: 8, highlightsRestored: true })
    const suggested = suggestLamps(source)!
    expect(suggested).toBe(6)
    // By day the estimate is the file's own 3 stops, and nothing is added to them.
    expect(suggestLamps(picture(48, 36, () => [0.1, 0.1, 0.1], { white: [8192, 8192, 8192, 8192], headroom: 8 }))).toBe(3)
    const plan = createPlan(setup({}, stock), 0)
    expect(exposeParams(plan, source, suggested).lamps).toBe(2 ** 3 - 1)
    expect(exposeParams(plan, source, 3).lamps).toBe(0)

    const gpu = await testGpu()
    const geometry = frameGeometry(source, { format: '35mm' })
    const encoder = gpu.encoder()
    const field = new SourceTiles(gpu, source, geometry).encode(encoder, { x: 0, y: 0, width: 96, height: 72 })
    gpu.submit(encoder)
    const full = await gpu.read(field)
    const small = buildProxy(source, geometry, 96)
    for (const data of [full, small.data]) {
      const at = (x: number, y: number) => Array.from(data.subarray(4 * (y * 96 + x), 4 * (y * 96 + x) + 4))
      // The lamp is 8 times white and all light source; times 2³ that makes it 6 stops above white, as from a plain JPEG.
      const lamp = at(48, 36)
      expect(lamp[0]).toBeCloseTo(8, 2)
      expect(lamp[3]).toBeCloseTo(24, 1)
      // Twice white, but far below the ceiling: the map has measured it.
      expect(at(1, 5)[0]).toBeCloseTo(2, 2)
      expect(at(1, 5)[3]).toBeCloseTo(0, 6)
    }
  })

  it('make halation, which the same picture taken at face value does not', async () => {
    const film = { ...stock, halation: { layer: 'none' as const, transmittance: 1, gain: [0.3, 0.03, 0, 0] as [number, number, number, number] } }
    const session = createSession(await testGpu())
    /** Red light a few pixels beside the lamp, relative to the dark surroundings. */
    const beside = async (source: SourceImage, lamps?: number) => {
      const loaded = await session.load(source)
      session.configure(setup({ exposure: { ev: 0, white: 'corrected', ...(lamps === undefined ? {} : { lamps }) } }, film))
      const { image } = await session.preview({ maxWidth: 192, maxHeight: 128 })
      const red = (x: number, y: number) => image.data[(y * image.width + x) * image.channels]!
      let near = 0, far = 0
      for (let a = 0; a < 24; a++) { near += red(Math.round(96 + 7 * Math.cos(a)), Math.round(64 + 7 * Math.sin(a))); far += red(20 + a, 20) }
      return { glow: near / 24 - far / 24, loaded }
    }
    const estimated = await beside(picture(192, 128, night))
    const none = await beside(picture(192, 128, night), 0)
    const asFile = await beside(picture(192, 128, night, { finished: undefined }), 6)
    expect(estimated.loaded).toMatchObject({ suggestedEv: 0, suggestedLamps: 6 })
    expect(estimated.glow).toBeGreaterThan(none.glow + 20)
    // A camera file has measured its lights: the setting does nothing there.
    expect(asFile.loaded.suggestedLamps).toBeUndefined()
    expect(Math.abs(asFile.glow - none.glow)).toBeLessThan(6)
  })
})
