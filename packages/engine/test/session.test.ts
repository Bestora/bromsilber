import { describe, expect, it, vi } from 'vitest'
import { resample } from '../src/render/resample.ts'
import { resampleReference } from '../src/render/resample.reference.ts'
import { layersToXyz } from '../src/render/views.ts'
import { layersToXyzReference } from '../src/render/views.reference.ts'
import { BathStage } from '../src/stages/bath.ts'
import { CrystalStage } from '../src/stages/crystals.ts'
import { DevelopStage } from '../src/stages/develop.ts'
import { HalationStage } from '../src/stages/halation.ts'
import { maxDiff } from '../src/testing/index.ts'
import type { Recipe } from '../src/types/recipe.ts'
import { bayerSource, crop, develop, emptySession, gpu, mean, rgbSource, scan, session, setup } from './session.helpers.ts'

describe('parts', () => {
  it('the diagnostic colours match their reference', async () => {
    const data = Float32Array.from({ length: 12 * 9 * 4 }, (_, i) => 0.8 + 0.4 * Math.abs(Math.sin(i)))
    const src = gpu.upload(data, 12, 9)
    for (const view of [{ kind: 'exposure', scale: 0.3, monochrome: false }, { kind: 'time', monochrome: true }] as const) {
      const enc = gpu.encoder()
      const out = layersToXyz(gpu, enc, src, view)
      gpu.submit(enc)
      expect(maxDiff(await gpu.read(out), layersToXyzReference(data, view))).toBeLessThan(2e-5)
    }
  })

  it('resampling matches its reference', async () => {
    const [w, h] = [23, 17]
    const data = Float32Array.from({ length: w * h * 4 }, (_, i) => Math.sin(i * 12.9898) * 0.5 + 0.5)
    const src = gpu.upload(data, w, h)
    for (const [filter, offset, step] of [['area', [-2.3, 1.1], [2.7, 3.2]], ['linear', [1.5, -0.5], [0.4, 0.4]], ['nearest', [3, 2], [0.25, 0.25]]] as const) {
      const enc = gpu.encoder()
      const out = resample(gpu, enc, src, 9, 7, { offset: [...offset], step: [...step], filter })
      gpu.submit(enc)
      expect(maxDiff(await gpu.read(out), resampleReference(data, w, h, 9, 7, { offset: [...offset], step: [...step], filter }))).toBeLessThan(1e-5)
    }
  })
})

describe('preview', () => {
  it('shows the photo upright at the size asked for, and develops it the same way round', async () => {
    // EXIF 6: the sensor's top left corner (the red patch) is the top right of the picture.
    const s = emptySession()
    const loaded = await s.load(rgbSource(192, 128, 6))
    expect([loaded.width, loaded.height]).toEqual([128, 192])
    expect(Math.abs(loaded.suggestedEv)).toBeLessThan(4)
    s.configure(setup())

    const { image, stats } = await s.preview({ maxWidth: 64, maxHeight: 200 })
    expect([image.width, image.height, image.channels]).toEqual([64, 96, 4])
    expect(stats.crystals).toBeGreaterThan(1e6)
    const full = await develop(s, { bits: 8 })
    expect([full.width, full.height]).toEqual([128, 192])
    const redness = (i: { width: number; channels: number; data: ArrayLike<number> }, x: number, y: number) => {
      const [r, g] = crop(i, Math.round(x * i.width), Math.round(y * (i.width === 64 ? 96 : 192)), 1, 1)
      return r - g
    }
    for (const picture of [image, full]) {
      expect(redness(picture, 0.88, 0.1)).toBeGreaterThan(60)
      expect(redness(picture, 0.12, 0.1)).toBeLessThan(30)
    }
  })

  it('shows at 1:1 exactly what the full development makes, crystal for crystal', async () => {
    const s = await session(bayerSource(), setup(), { tileSize: 80 })
    const full = await develop(s, { bits: 8 })
    const rect = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 }
    const { image, stats } = await s.preview({ rect, maxWidth: 96, maxHeight: 64 })
    expect([image.width, image.height]).toEqual([96, 64])
    expect(stats.mode).toBe('explicit')
    expect(maxDiff(crop(image, 0, 0, 96, 64), crop(full, 48, 32, 96, 64))).toBeLessThanOrEqual(2)

    // Magnified four times, every negative pixel becomes a square of 4 × 4.
    const zoomed = (await s.preview({ rect: { x: 0.25, y: 0.25, width: 0.125, height: 0.125 }, maxWidth: 96, maxHeight: 64 })).image
    expect(maxDiff(crop(zoomed, 40, 20, 1, 1), crop(full, 58, 37, 1, 1))).toBeLessThanOrEqual(2)
  })

  it('looks the same at every scale: smaller previews only average the grain away', async () => {
    const s = await session(bayerSource(), setup())
    const full = await develop(s, { bits: 8 })
    // Scales 1.5 (demosaiced, then averaged) and 4 (from the block average of the frame).
    for (const width of [128, 48]) {
      const { image } = await s.preview({ maxWidth: width, maxHeight: width, grain: 'off' })
      for (const [fx, fy] of [[0.3, 0.5], [0.1, 0.1], [0.45, 0.85]]) {
        const patch = (i: { width: number; height: number; channels: number; data: ArrayLike<number> }) => {
          const [x, y, w, h] = [fx, fy, 0.08, 0.08].map((f, k) => Math.round(f * (k % 2 ? i.height : i.width)))
          const values = crop(i, x, y, w, h)
          return [0, 1, 2].map(c => mean(values.filter((_, k) => k % 3 === c)))
        }
        expect(maxDiff(patch(image as never), patch(full as never))).toBeLessThan(10)
      }
    }
  })

  it('demosaics a large preview band by band without joins', async () => {
    const look = async (tileSize: number) => (await (await session(bayerSource(), setup(), { tileSize })).preview({ maxWidth: 128, maxHeight: 128, grain: 'off' })).image
    // tileSize 40: bands of five rows.
    expect(maxDiff((await look(40)).data, (await look(4096)).data)).toBeLessThanOrEqual(1)
  })

  it('does not draw billions of crystals one by one to show a small photo large', async () => {
    // On 35 mm film a pixel of this photo is half a millimetre wide.
    const s = await session(rgbSource(72, 48), setup({ frame: { format: '35mm' } }))
    const { image, stats } = await s.preview({ maxWidth: 288, maxHeight: 192 })
    expect([image.width, image.height]).toEqual([288, 192])
    expect(stats.crystals).toBeGreaterThan(5e8)
    expect(stats.mode).toBe('statistical')

    // Nor to develop it, although every crystal was asked for: there are more than 100,000 on each pixel.
    const started = performance.now()
    const full = await s.develop({ colorSpace: 'srgb', bits: 8, grain: 'crystals' })
    expect(full.stats.mode).toBe('statistical')
    expect(performance.now() - started).toBeLessThan(20_000)
    expect(mean(crop(full.image, 0, 0, 72, 48))).toBeCloseTo(mean(crop(image, 0, 0, 288, 192)), 0)
  })

  it('averages sensor blocks when zoomed in further than the copy of the frame resolves', async () => {
    // Longer than 4096 pixels: the frame copy averages blocks of three, a preview at scale 2 needs finer ones.
    const source = rgbSource(4200, 24)
    const s = await session(source, setup({ frame: { format: '8x10' } }))
    const rect = { x: 0.5, y: 0, width: 200 / 4200, height: 1 }
    const fine = (await s.preview({ rect, maxWidth: 100, maxHeight: 100, grain: 'off' })).image
    const coarse = (await s.preview({ rect, maxWidth: 50, maxHeight: 100, grain: 'off' })).image
    expect([fine.width, fine.height, coarse.width]).toEqual([100, 12, 50])
    // Both show the stripes of 4 pixels around their mean; the finer one resolves them.
    const row = (i: typeof fine, y: number) => crop(i, 0, y, i.width, 1).filter((_, k) => k % 3 === 0)
    const contrast = (v: number[]) => Math.max(...v) - Math.min(...v)
    expect(contrast(row(fine, 10))).toBeGreaterThan(50)
    expect(Math.abs(mean(row(fine, 10)) - mean(row(coarse, 5)))).toBeLessThan(8)
  })

  it('redoes only what a change touches', async () => {
    const s = await session(rgbSource())
    const spies = {
      spread: vi.spyOn(HalationStage.prototype, 'spread'),
      bath: vi.spyOn(BathStage.prototype, 'encode'),
      develop: vi.spyOn(DevelopStage.prototype, 'encode'),
      crystals: vi.spyOn(CrystalStage.prototype, 'encode'),
    }
    const counts = () => Object.values(spies).map(spy => spy.mock.calls.length)
    const look = async (change: Partial<Recipe>) => {
      s.configure(setup(change))
      for (const spy of Object.values(spies)) spy.mockClear()
      return (await s.preview({ maxWidth: 96, maxHeight: 64 })).image.data
    }
    const first = await look({})
    expect(counts()).toEqual([1, 1, 1, 1])

    const brighter = await look({ output: { ...scan, brightness: 1, balance: [0, 0, 0] } })
    expect(counts()).toEqual([0, 0, 0, 0])
    expect(mean(brighter)).toBeGreaterThan(mean(first) + 15)
    await look({ output: { mode: 'print', paperId: 'fuji-crystal-archive-dpii', exposure: 0, filters: [0, 0, 0] } })
    await look({ output: { mode: 'direct', view: 'lightbox', brightness: 0 } })
    expect(counts()).toEqual([0, 0, 0, 0])

    // Development changes the bath and the negative, not the light.
    await look({ development: { pushStops: 1, celsiusOffset: 0, agitation: 'reduced' } })
    expect(counts()).toEqual([0, 1, 1, 1])
    // Exposure changes everything.
    await look({ exposure: { ev: 1, white: 'film' } })
    expect(counts()).toEqual([1, 1, 1, 1])
  })

  it('takes the exposure time of each photo, also one loaded after the film was chosen', async () => {
    // A quarter of an hour on the film: reciprocity failure loses speed.
    const long = { ...rgbSource(), exif: { shutterS: 1000 } }
    const fresh = await session(long)
    const expected = (await fresh.preview({ maxWidth: 48, maxHeight: 32, grain: 'off' })).image.data
    const reused = await session(rgbSource())
    const short = (await reused.preview({ maxWidth: 48, maxHeight: 32, grain: 'off' })).image.data
    await reused.load(long)
    expect(maxDiff((await reused.preview({ maxWidth: 48, maxHeight: 32, grain: 'off' })).image.data, expected)).toBe(0)
    expect(maxDiff(short, expected)).toBeGreaterThan(3)
  })

  it('abandons a preview that a newer one overtook', async () => {
    const s = await session(rgbSource())
    const old = s.preview({ maxWidth: 96, maxHeight: 64 })
    const recent = s.preview({ maxWidth: 48, maxHeight: 32 })
    await expect(old).rejects.toMatchObject({ name: 'AbortError' })
    expect((await recent).image.width).toBe(48)
  })

  it('shows the diagnostic views', async () => {
    const s = await session(rgbSource())
    const view = async (name: 'exposure' | 'halation' | 'bath' | 'negative') => (await s.preview({ maxWidth: 96, maxHeight: 64, view: name })).image
    const at = (i: { width: number; channels: number; data: ArrayLike<number> }, x: number, y: number) => crop(i, x, y, 1, 1)
    const exposure = await view('exposure')
    // The red patch exposes the red-sensitive layer most.
    expect(at(exposure, 10, 8)[0]).toBeGreaterThan(at(exposure, 10, 8)[1] + 60)
    // Halation: light around the lamp, much less far away from it, and red before all.
    const halation = await view('halation')
    expect(at(halation, 62, 19)[0]).toBeGreaterThan(at(halation, 5, 60)[0] + 20)
    expect(at(halation, 62, 19)[0]).toBeGreaterThan(at(halation, 62, 19)[2])
    // The developer is used up where much develops.
    const bath = await view('bath')
    expect(new Set(crop(bath, 0, 0, 96, 64)).size).toBeGreaterThan(5)
    // The negative on the light table is orange, and dark where the scene was bright.
    const negative = await view('negative')
    const [r, g, b] = at(negative, 45, 50)
    expect(r).toBeGreaterThan(g)
    expect(g).toBeGreaterThan(b)
    expect(mean(at(negative, 67, 19))).toBeLessThan(mean(at(negative, 5, 40)))
  })

  it('looks through the microscope and reports numbers', async () => {
    const s = await session(rgbSource())
    const { image, stats } = await s.microscope({ centerXUm: 1500, centerYUm: 1000, widthUm: 60, outputWidth: 120, outputHeight: 80, seed: 7, show: 'clouds', lanes: [true, true, true, false] })
    expect([image.width, image.height, image.data.length]).toEqual([120, 80, 120 * 80 * 4])
    expect(new Set(image.data).size).toBeGreaterThan(20)
    expect(stats.mode).toBe('explicit')

    const curves = s.curves()
    expect(curves.density).toHaveLength(3)
    expect(curves.speedIso).toBeGreaterThan(50)

    await s.preview({ maxWidth: 96, maxHeight: 64 })
    const { bins, clippedLow, clippedHigh } = await s.histogram()
    expect(bins.reduce((a, b) => a + b, 0)).toBe(96 * 64)
    expect(clippedLow + clippedHigh).toBeLessThan(0.5)
  })

  it('refuses to work without a photo or a film', async () => {
    const s = emptySession()
    await expect(s.preview({ maxWidth: 8, maxHeight: 8 })).rejects.toThrow('configure')
    expect(() => s.curves()).toThrow('configure')
    s.configure(setup())
    await expect(s.preview({ maxWidth: 8, maxHeight: 8 })).rejects.toThrow('load')
  })
})
