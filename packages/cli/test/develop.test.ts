/** Whole runs on the software GPU, with tiny pictures. */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { readJpegExif } from '@bromsilber/engine/export/jpeg'
import { decode } from '@bromsilber/raw'
import { coarseFilm, folder, run, writeJson, writePicture } from './helpers.ts'

let directory: string
let photo: string
let stock: string

beforeAll(async () => {
  directory = folder()
  photo = await writePicture(directory, 'ramp.tif')
  stock = writeJson(directory, 'coarse.film.json', coarseFilm('kodak-portra-400'))
})

const small = () => ['--film', stock, '--format', 'super-8']
const pixels = async (path: string) => {
  const image = await decode(readFileSync(path))
  return { width: image.width, height: image.height, data: image.data }
}
/** Mean of the three channels of a column range, linear light. */
const brightness = ({ width, height, data }: Awaited<ReturnType<typeof pixels>>, from: number, to: number) => {
  let sum = 0, n = 0
  for (let y = height >> 1; y < height; y++) for (let x = from; x < to; x++) for (let c = 0; c < 3; c++, n++) sum += data[3 * (y * width + x) + c]
  return sum / n
}

describe('develop', () => {
  it('develops to 16 bit TIFF and repeats itself from the saved recipe', async () => {
    const first = await run('develop', photo, ...small(), '--ev', '+0.5', '--out', join(directory, 'a'), '--save-recipe')
    expect(first.err).toContain('48×32, Kodak Portra 400')
    expect(first.code).toBe(0)
    const [picture, recipe] = first.out.split('\n')
    expect(picture).toBe(join(directory, 'a', 'ramp Kodak Portra 400.tif'))
    expect(recipe).toBe(join(directory, 'a', 'ramp Kodak Portra 400.recipe.json'))

    const developed = await pixels(picture)
    expect([developed.width, developed.height]).toEqual([48, 32])
    expect(brightness(developed, 36, 48)).toBeGreaterThan(2 * brightness(developed, 0, 12))

    const again = await run('develop', photo, '--film', stock, '--recipe', recipe, '--out', join(directory, 'a'))
    expect(again.code).toBe(0)
    // Nothing is overwritten, and the same recipe makes the same file, crystal for crystal.
    expect(again.out).toBe(join(directory, 'a', 'ramp Kodak Portra 400 2.tif'))
    expect(readFileSync(again.out).equals(readFileSync(picture))).toBe(true)
  })

  it('keeps the grain statistical with --fast when the picture is developed at its own size', async () => {
    const result = await run('develop', photo, ...small(), '--fast', '--type', 'png', '--out', join(directory, 'fast'))
    expect(result.code).toBe(0)
    expect(result.err).toContain('48×32 in')
    expect(result.err).toContain('grain statistical')
  })

  it('meters, and counts --ev from there', async () => {
    const out = join(directory, 'ev')
    const ev = async (...more: string[]) => {
      const result = await run('develop', photo, ...small(), '--fast', '--size', '24', '--type', 'png', '--out', out, ...more)
      expect(result.code).toBe(0)
      return Number(/EV (-?[\d.]+)/.exec(result.err)![1])
    }
    expect((await ev('--ev', '-1')) - (await ev('--ev', '1'))).toBeCloseTo(-2, 5)
  })

  it('makes small and JPEG pictures, pushed', async () => {
    const result = await run('develop', photo, ...small(), '--push', '1', '--fast', '--size', '24', '--type', 'jpeg', '--out', join(directory, 'b'))
    expect(result.code).toBe(0)
    expect(result.out).toBe(join(directory, 'b', 'ramp Kodak Portra 400 push1.jpg'))
    const exif = readJpegExif(readFileSync(result.out))
    expect(exif).toMatchObject({ software: 'bromsilber', description: 'Kodak Portra 400, push 1' })
  })

  it('shrinks a full development to --size', async () => {
    const result = await run('develop', photo, ...small(), '--size', '24', '--type', 'png', '--out', join(directory, 'c'), '--quiet')
    expect(result).toMatchObject({ code: 0, err: '' })
    const image = await pixels(result.out)
    expect([image.width, image.height]).toEqual([24, 16])
  })

  it('prints black and white in the darkroom', async () => {
    const bw = writeJson(directory, 'bw.film.json', coarseFilm('kodak-tri-x-400'))
    const result = await run('develop', photo, '--film', bw, '--format', 'super-8', '--developer', 'rodinal-1-50', '--grade', '3', '--bits', '8', '--out', join(directory, 'd'))
    expect(result.err).toContain('grade 3')
    expect(result.code).toBe(0)
  })

  it('goes on after a bad file and says so', async () => {
    const broken = join(directory, 'broken.tif')
    writeFileSync(broken, 'not a picture at all, just text')
    const jpeg = join(directory, 'holiday.jpg')
    writeFileSync(jpeg, new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 2, 0xff, 0xd9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))
    const result = await run('develop', broken, jpeg, join(directory, 'none.CR3'), photo, ...small(), '--fast', '--size', '24', '--out', join(directory, 'e'))
    expect(result.code).toBe(1)
    expect(result.out).toBe(join(directory, 'e', 'ramp Kodak Portra 400.tif'))
    expect(result.err).toContain('JPEG pictures cannot be read on the command line')
    expect(result.err).toContain('Cannot read')
    expect(result.err).toContain('3 of 4 photos failed')
  })
})

it('shows the crystals of a spot', async () => {
  const result = await run('microscope', photo, ...small(), '--at', '0.8,0.5', '--width', '40', '--size', '96', '--show', 'crystals', '--out', join(directory, 'm'))
  expect(result.code).toBe(0)
  expect(result.err).toContain('40 × 26.7 µm')
  const image = await pixels(result.out)
  expect([image.width, image.height]).toEqual([96, 64])
  expect(new Set(image.data).size).toBeGreaterThan(10)
  expect((await run('microscope', photo, ...small(), '--at', '2,0')).code).toBe(2)
})

it('tells what the decoder reads', async () => {
  const result = await run('info', photo)
  expect(result.code).toBe(0)
  expect(result.out).toContain('48×32')
  expect(JSON.parse((await run('info', photo, '--json')).out)).toMatchObject({ type: 'tiff', width: 48, layout: 'rgb' })
})

it('measures its speed', async () => {
  const result = await run('bench', '--film', stock, '--size', '96', '--json')
  expect(result.code).toBe(0)
  expect(JSON.parse(result.out).crystalsPerSecond).toBeGreaterThan(0)
})
