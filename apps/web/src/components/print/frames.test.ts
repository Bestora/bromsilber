import { afterEach, describe, expect, it, vi } from 'vitest'
import { writePng } from '@bromsilber/engine/export/png'
import type { OutputImage } from '@bromsilber/engine/types/image'
import type { Photo } from '../../contracts.ts'
import type { DevelopJob } from '../../engine/types.ts'
import { builtInFilms, builtInPapers } from '../../stores/data.ts'
import { defaultRecipe } from '../../stores/recipe.ts'
import { frameDeveloper, type FrameRoll } from './frames.ts'
import { defaultSetup, mediumOf } from './options.ts'
import { prepare } from './output.ts'
import type { PrintSource } from './source.ts'

const film = builtInFilms[0]!
const photo = (id: string, frame: number): Photo => ({
  id, frame, fileName: `IMG_${frame}.CR3`, addedAt: 0, developed: false, status: 'new',
  recipe: defaultRecipe(film, { seed: frame, papers: builtInPapers }),
})

/** A roll of two frames and an engine that answers with a 16 bit PNG, as the real one does. */
function setUp(metered = false) {
  const photos = [photo('a', 1), photo('b', 2)]
  const jobs: DevelopJob[] = []
  const engine = {
    async developPhoto(job: DevelopJob, onProgress: (share: number) => void) {
      jobs.push(job)
      onProgress(0.5)
      const data = Uint16Array.from({ length: 6 * 4 * 3 }, (_, i) => 1000 + i)
      const blob = await writePng({ width: 6, height: 4, channels: 3, data })
      return { blob, thumbnail: blob, width: 6, height: 4, suggestedEv: 0, exif: {} }
    },
  }
  const roll: FrameRoll = {
    photo: (id) => photos.find((p) => p.id === id),
    original: async (id) => (id === 'gone' ? undefined : new Blob([id])),
    metered: () => metered,
    film: (id) => (id === film.id ? film : undefined),
  }
  return { photos, jobs, roll, develop: frameDeveloper(engine, roll) }
}

const never = new AbortController().signal

describe('developing frames of the roll', () => {
  it('asks for 16 bit Display P3 at the printed size and reads the numbers back', async () => {
    const { jobs, develop } = setUp()
    const shares: number[] = []
    const [a, b] = await develop(['a', 'b'], 425, (share) => shares.push(share), never)
    expect(jobs.map((j) => j.options)).toEqual(Array(2).fill({ format: 'png', bits: 16, colorSpace: 'display-p3', maxSide: 425 }))
    expect(a).toMatchObject({ width: 6, height: 4, channels: 3, colorSpace: 'display-p3' })
    expect(a!.data).toBeInstanceOf(Uint16Array)
    expect([a!.data[0], b!.data[71]]).toEqual([1000, 1071])
    expect(shares).toEqual([0, 0.25, 0.5, 0.75, 1])
    // Nobody has exposed these frames yet: the meter decides, as when a photo is opened.
    expect(jobs.every((j) => j.meter)).toBe(true)
  })

  it('leaves an exposure that was set alone', async () => {
    const { jobs, develop } = setUp(true)
    await develop(['a'], 425, () => {}, never)
    expect(jobs[0]!.meter).toBe(false)
  })

  it('develops a frame again only when it would look different', async () => {
    const { photos, jobs, develop } = setUp()
    await develop(['a'], 425, () => {}, never)
    await develop(['a'], 425, () => {}, never)
    expect(jobs).toHaveLength(1)
    photos[0]!.recipe.exposure.ev = 1
    await develop(['a'], 425, () => {}, never)
    expect(jobs).toHaveLength(2)
  })

  it('names the frame that could not be developed', async () => {
    const { photos, develop } = setUp()
    photos.push(photo('gone', 3))
    await expect(develop(['a', 'gone'], 425, () => {}, never)).rejects.toThrow(/^IMG_3\.CR3: .*no longer on this device/)
  })
})

describe('a sheet of the roll', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('is laid out again with the shape and the pixels of the developed frames', async () => {
    // The small pictures on the roll are 4:3, as a camera's preview may be; the developed frames are 3:2.
    vi.stubGlobal('createImageBitmap', async () => ({ width: 8, height: 6, close() {} }))
    vi.stubGlobal('OffscreenCanvas', class {
      getContext = () => ({ drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(8 * 6 * 4) }) })
    })
    const asked: [string[], number][] = []
    const developed: OutputImage = { width: 300, height: 200, channels: 3, data: new Uint16Array(300 * 200 * 3), colorSpace: 'display-p3' }
    const source = {
      frames: { value: [1, 2].map((n) => ({ id: `p${n}`, frame: n, thumbnailUrl: `data:,${n}`, developed: false })) },
      filmName: { value: 'Portra 400' },
      format: { value: '35mm' },
      developFrames: async (ids: string[], maxSide: number) => {
        asked.push([ids, maxSide])
        return ids.map(() => developed)
      },
    } as unknown as PrintSource
    const setup = { ...defaultSetup(), layout: 'contact' as const }
    const { layouts, pictures } = await prepare(source, setup, mediumOf(setup), [0], () => {}, never)

    expect(asked[0]![0]).toEqual(['p1', 'p2'])
    // A 36 mm frame on a 300 dpi postcard: a few hundred pixels, not the full negative.
    expect(asked[0]![1]).toBeGreaterThan(150)
    expect(asked[0]![1]).toBeLessThan(500)
    expect(pictures).toEqual([developed, developed])
    for (const element of layouts[0]!.elements) {
      if (element.type !== 'picture') continue
      const { width, height } = element.full
      expect(Math.max(width, height) / Math.min(width, height)).toBeCloseTo(1.5, 2)
    }
  })
})
