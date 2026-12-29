import { describe, expect, it } from 'vitest'
import { film, films } from '@bromsilber/engine/film/library'
import { duration, large, progressLine } from '../src/io.ts'
import { buildRecipe, checkRecipe, seedFrom } from '../src/recipe.ts'
import { folder, run, writeJson } from './helpers.ts'

const portra = film('kodak-portra-400')
const triX = film('kodak-tri-x-400')
const slide = film('fuji-provia-100f')

describe('command line', () => {
  it('helps, and tells wrong usage apart', async () => {
    expect((await run('help')).out).toContain('bromsilber develop')
    expect((await run('develop', '--help')).code).toBe(0)
    expect((await run()).code).toBe(2)
    const unknown = await run('frobnicate')
    expect(unknown).toMatchObject({ code: 2 })
    expect(unknown.err).toContain('Unknown command')
  })

  it.each([
    [['develop'], 'at least one photo'],
    [['develop', 'a.CR3'], 'No film'],
    [['develop', 'a.CR3', '--film', 'portra'], 'Did you mean kodak-portra-160, kodak-portra-400'],
    [['develop', 'a.CR3', '--film', 'kodak-portra-400', '--ev', 'much'], '--ev takes a number'],
    [['develop', 'a.CR3', '--film', 'kodak-portra-400', '--bits', '16', '--type', 'jpeg'], '8 bit only'],
    [['develop', 'a.CR3', '--film', 'kodak-portra-400', '--fast', '--bits', '16'], '--fast'],
    [['develop', 'a.CR3', '--film', 'kodak-portra-400', '--grade', '3'], '--print'],
    [['develop', 'a.CR3', '--film', 'kodak-portra-400', '--developer', 'xtol'], 'black and white'],
    [['develop', 'a.CR3', '--film', 'kodak-portra-400', '--print', 'ilford-multigrade-rc-deluxe'], 'cannot be printed'],
    [['develop', 'a.CR3', '--film', 'kodak-portra-400', '--scan', 'minilab', '--print', 'x'], 'exclude each other'],
    [['develop', 'a.CR3', '--film', 'kodak-portra-400', '--colour', 'x'], "Unknown option '--colour'"],
  ])('refuses %j', async (argv, message) => {
    const result = await run(...argv)
    expect(result.err).toContain(message)
    expect(result.code).toBe(2)
  })

  it('takes negative numbers after an option', async () => {
    // Fails only later, on the file: the options were understood.
    const result = await run('develop', 'missing.CR3', '--film', 'kodak-portra-400', '--ev', '-1', '--push', '-0.5')
    expect(result.err).not.toContain('--ev')
    expect(result.code).not.toBe(2)
  })

  it('lists the library as tables and as JSON', async () => {
    for (const what of ['films', 'papers', 'scanners', 'developers', 'printers']) {
      const listed = await run(what)
      expect(listed.code).toBe(0)
      expect(listed.out.split('\n')[0]).toMatch(/^ID +NAME/)
      expect(JSON.parse((await run(what, '--json')).out).length).toBe(listed.out.split('\n').length - 1)
    }
    expect(JSON.parse((await run('films', '--json')).out)).toHaveLength(films.length)
  })
})

describe('recipe', () => {
  it('treats every kind of film the usual way', () => {
    expect(buildRecipe(portra, {}, {}, 1).output).toMatchObject({ mode: 'scan', scannerId: 'minilab' })
    expect(buildRecipe(triX, {}, {}, 1).output).toMatchObject({ mode: 'print', grade: 2 })
    expect(buildRecipe(triX, {}, {}, 1).development.developerId).toBe(triX.process.developer)
    expect(buildRecipe(slide, {}, {}, 1).output).toMatchObject({ mode: 'scan', scannerId: 'minilab' })
    expect(buildRecipe(film('polaroid-600'), {}, {}, 1).output).toMatchObject({ mode: 'direct', view: 'lightbox' })
    expect(buildRecipe(portra, {}, {}, 1).development).toEqual({ pushStops: 0, celsiusOffset: 0, agitation: 'continuous' })
  })

  it('lets options override the file and keeps the rest of it', () => {
    const file = checkRecipe({ development: { pushStops: 2, celsiusOffset: 1 }, output: { mode: 'scan', contrast: 1.2 }, seed: 5, frame: { format: '6x6' } })
    const recipe = buildRecipe(portra, file, { push: 1 }, 99)
    expect(recipe).toMatchObject({ seed: 5, frame: { format: '6x6' } })
    expect(recipe.development).toMatchObject({ pushStops: 1, celsiusOffset: 1 })
    expect(recipe.output).toMatchObject({ mode: 'scan', contrast: 1.2, scannerId: 'minilab' })
    // Another kind of output starts from its own settings.
    expect(buildRecipe(portra, file, { paper: 'kodak-endura-premier-paper' }, 99).output).not.toHaveProperty('contrast')
    expect(buildRecipe(triX, {}, { grade: -1 }, 1).output).toMatchObject({ grade: -1 })
  })

  it('adapts a recipe that was saved for another film', () => {
    const saved = buildRecipe(triX, {}, {}, 1)
    const recipe = buildRecipe(portra, checkRecipe(JSON.parse(JSON.stringify(saved))), {}, 1)
    expect(recipe.filmId).toBe('kodak-portra-400')
    expect(recipe.development).not.toHaveProperty('developerId')
    expect(recipe.output.mode).toBe('scan')
  })

  it('names the mistake in a recipe file', () => {
    expect(() => checkRecipe({ exposure: { evv: 1 } })).toThrow('unknown entry "exposure.evv"')
    expect(() => checkRecipe({ exposure: { ev: '1' } })).toThrow('exposure.ev must be a number')
    expect(() => checkRecipe({ frame: { crop: { x: 0 } } })).toThrow('frame.crop.y is missing')
    expect(() => checkRecipe([])).toThrow('an object')
  })

  it('gives a photo the same crystals every time', () => {
    expect(seedFrom('IMG_1.CR3')).toBe(seedFrom('IMG_1.CR3'))
    expect(seedFrom('IMG_1.CR3')).not.toBe(seedFrom('IMG_2.CR3'))
  })
})

describe('film check', () => {
  it('quotes the numbers of a good film', async () => {
    const path = writeJson(folder(), 'mine.film.json', portra)
    const result = await run('film', 'check', path, '--json')
    expect(result.code).toBe(0)
    const { numbers, issues } = JSON.parse(result.out)
    expect(issues).toEqual([])
    expect(numbers.speedIso).toBeGreaterThan(200)
    expect(numbers.gamma).toHaveLength(3)
  })

  it('fails an impossible film and a file with holes', async () => {
    const directory = folder()
    const impossible = film('kodak-portra-400')
    impossible.emulsions[0].crystals[0].quantumEfficiency = 1.4
    const result = await run('film', 'check', writeJson(directory, 'a.film.json', impossible))
    expect(result.code).toBe(1)
    expect(result.out).toContain('quantumEfficiency')

    const holes = film('kodak-portra-400') as { process: { fog?: unknown } }
    delete holes.process.fog
    expect((await run('film', 'check', writeJson(directory, 'b.film.json', holes))).err).toContain('process.fog is missing')
  })
})

it('spells numbers and progress', () => {
  expect(large(167_000_000_000)).toBe('167 G')
  expect(large(950)).toBe('950')
  expect(duration(4.21)).toBe('4.2 s')
  expect(duration(200)).toBe('3 min 20 s')
  expect(progressLine(1, 4, 4e9, 10)).toBe('[#####---------------]  25 %  100 M crystals/s  30 s left')
})
