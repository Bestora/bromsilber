/**
 * The viewer's geometry against the engine itself (a real FilmSession on a software GPU): what `load` returns, and where the
 * microscope's µm are measured from.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { frameGeometry } from '@bromsilber/engine/source/geometry'
import { createSession } from '@bromsilber/engine/render/session'
import type { FilmSession } from '@bromsilber/engine/contracts'
import type { Gpu } from '@bromsilber/engine/gpu/gpu'
import { testGpu } from '@bromsilber/engine/testing'
import { sampleNegative } from '@bromsilber/engine/testing/sample-films'
import { sourceColorFromSpace } from '@bromsilber/engine/color/camera'
import type { SourceImage } from '@bromsilber/engine/types/image'
import type { FrameSettings, Recipe } from '@bromsilber/engine/types/recipe'
import { frameOf, microRequest, toImage, type View } from './geometry.ts'

/** Black, with a white patch in the sensor's top left corner. */
function source(width: number, height: number, orientation: number): SourceImage {
  const data = new Float32Array(width * height * 3).fill(0.005)
  for (let y = 0; y < height / 4; y++) for (let x = 0; x < width / 4; x++) data.fill(2, 3 * (y * width + x), 3 * (y * width + x) + 3)
  return {
    width, height, layout: 'rgb', data, black: [0, 0, 0, 0], white: [8, 8, 8, 8], color: sourceColorFromSpace('linear-rec2020'),
    midGrey: 0.18 / 8, orientation, exif: { shutterS: 1 / 125 },
  }
}

/** A hundred times fewer and heavier crystals, so that drawing them one by one stays quick on a software GPU. */
const film = {
  ...sampleNegative,
  emulsions: sampleNegative.emulsions.map(e => ({ ...e, crystals: e.crystals.map(c => ({ ...c, coveragePerUm2: c.coveragePerUm2 / 100, densityPerCrystal: c.densityPerCrystal * 100 })) })),
}

const recipe = (frame: FrameSettings): Recipe => ({
  schema: 'recipe/1', filmId: film.id, frame, seed: 7, exposure: { ev: 0, white: 'film' },
  development: { pushStops: 0, celsiusOffset: 0, agitation: 'reduced' },
  output: { mode: 'scan', scannerId: 'minilab', inversion: 'profiled', brightness: 0, contrast: 1, balance: [0, 0, 0], black: 0, white: 1 },
})

const FRAMES: FrameSettings[] = [
  { format: '35mm' },
  { format: '6x7', turns: 1 },
  { format: '4x5', crop: { x: 0.1, y: 0.25, width: 0.5, height: 0.6 } },
  { format: 'super-8', turns: 3, crop: { x: 0.3, y: 0, width: 0.7, height: 0.5 } },
]

let gpu: Gpu
let session: FilmSession
beforeAll(async () => {
  gpu = await testGpu()
  session = createSession(gpu)
})
afterAll(() => session.dispose())

describe('the size the engine reports', () => {
  it('is upright and uncropped for every camera orientation, and the viewer derives the engine’s own frame from it', async () => {
    for (let orientation = 1; orientation <= 8; orientation++) {
      const picture = source(96, 64, orientation)
      for (const settings of FRAMES) {
        session.configure({ film, recipe: recipe(settings) })
        const { width, height } = await session.load(picture)
        expect([width, height]).toEqual(orientation >= 5 ? [64, 96] : [96, 64])
        const engine = frameGeometry(picture, settings)
        expect(frameOf(width, height, settings)).toEqual({ width: engine.frameWidth, height: engine.frameHeight, umPerPixel: engine.umPerPixel })
      }
    }
  })
})

describe('the microscope', () => {
  it('measures µm from the top left of the cropped, upright frame', async () => {
    // A portrait photo (EXIF 6 puts the sensor's top left corner at the top right), its top cut off.
    const settings: FrameSettings = { format: '35mm', crop: { x: 0, y: 0.125, width: 1, height: 0.875 } }
    session.configure({ film, recipe: recipe(settings) })
    const loaded = await session.load(source(192, 128, 6))
    const frame = frameOf(loaded.width, loaded.height, settings)
    const stage = { width: 64, height: 64, dpr: 1 }

    /** Brightness of the developed film around the image point (x, y) of the frame. */
    async function light(x: number, y: number): Promise<number> {
      const view: View = { zoom: 8, cx: x, cy: y }
      expect(toImage(view, stage, { x: 32, y: 32 })).toEqual({ x, y })
      const { centerXUm, centerYUm, widthUm, outputWidth, outputHeight } = microRequest(view, frame, stage, 0)
      const { image } = await session.microscope({ centerXUm, centerYUm, widthUm, outputWidth, outputHeight, seed: 7, show: 'clouds', lanes: [true, true, true, true] })
      let sum = 0
      for (let i = 0; i < image.data.length; i += 4) sum += image.data[i] + image.data[i + 1] + image.data[i + 2]
      return sum / (outputWidth * outputHeight * 3)
    }

    // The patch is 32 wide and 48 high at the top right of the upright picture; 24 of its rows are cut away.
    const inPatch = await light(frame.width - 12, 12)
    const below = await light(frame.width - 12, 40)
    const leftCorner = await light(12, 12)
    // On a negative, exposed film is dense: little light comes through.
    expect(inPatch).toBeLessThan(below * 0.8)
    expect(inPatch).toBeLessThan(leftCorner * 0.8)
  })
})
