import { sampleNegative } from '@bromsilber/engine/testing/sample-films'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { filmShapeProblem, uniqueId, withSafePackaging } from './filmFile.ts'
import { libraryReady, useLibrary } from './library.ts'
import { provideServices } from './services.ts'
import { memoryStorage, type AppStorage } from './storage.ts'

let storage: AppStorage
beforeEach(() => {
  storage = memoryStorage()
  provideServices({ storage })
  setActivePinia(createPinia())
})

const fileOf = (content: unknown, name = 'mine.film.json') => new File([typeof content === 'string' ? content : JSON.stringify(content)], name)

describe('film files', () => {
  it('names the first thing that is missing', () => {
    expect(filmShapeProblem(sampleNegative)).toBeUndefined()
    expect(filmShapeProblem({ ...sampleNegative, iso: -1 })).toBe('iso')
    expect(filmShapeProblem({ ...sampleNegative, emulsions: [{ ...sampleNegative.emulsions[0], crystals: [] }] })).toBe('emulsions[0].crystals')
    expect(filmShapeProblem([])).toBe('file')
    // Not required, but the shelf searches these: if there, they are text.
    expect(filmShapeProblem({ ...sampleNegative, description: ['a'] })).toBe('description')
    expect(filmShapeProblem({ ...sampleNegative, maker: 5 })).toBe('maker')
    expect(filmShapeProblem({ ...sampleNegative, description: '' })).toBeUndefined()
  })

  it('lets only colours into the box', () => {
    const stock = { ...sampleNegative, packaging: { colors: ['#f00', 'url(https://x)', 'rgb(1 2 3)', 'red;}' ] } }
    expect(withSafePackaging(stock).packaging!.colors).toEqual(['#f00', 'rgb(1 2 3)'])
  })

  it('keeps the size of a film, if there is such a size', () => {
    const of = (format: string) => withSafePackaging({ ...sampleNegative, packaging: { colors: [], format: format as never } }).packaging!.format
    expect(['6x6', 'super-8', 'toString', 'huge'].map(of)).toEqual(['6x6', 'super-8', undefined, undefined])
  })

  it('makes ids that are free', () => {
    expect(uniqueId('Mein Film Ü!', () => false)).toBe('mein-film-u')
    expect(uniqueId('a', id => id === 'a' || id === 'a-2')).toBe('a-3')
  })
})

describe('library', () => {
  it('saves own films, replaces them by id and never a built-in one', async () => {
    const library = useLibrary()
    const first = await library.saveFilm({ ...sampleNegative, id: 'my-film', name: 'Mine' })
    expect(first).toBe('my-film')
    expect(await library.saveFilm({ ...sampleNegative, id: 'my-film', name: 'Mine, faster', iso: 800 })).toBe('my-film')
    expect(library.film('my-film')?.iso).toBe(800)
    const builtIn = library.films.find(f => !library.isOwn(f.id))!
    const copied = await library.saveFilm({ ...builtIn, name: 'My version' })
    expect(copied).toBe(`${builtIn.id}-2`)
    expect(library.film(builtIn.id)?.name).toBe(builtIn.name)
    expect((await storage.all('films'))).toHaveLength(2)
  })

  it('finds own films again after a reload and deletes them with their star', async () => {
    const library = useLibrary()
    const id = await library.saveFilm({ ...sampleNegative, id: 'kept' })
    library.toggleFavourite(id)
    setActivePinia(createPinia())
    await libraryReady()
    const again = useLibrary()
    expect(again.isOwn(id)).toBe(true)
    again.toggleFavourite(id)
    await again.deleteFilm(id)
    expect(again.film(id)).toBeUndefined()
    expect(await storage.all('films')).toEqual([])
  })

  it('imports without overwriting and explains what is wrong', async () => {
    const library = useLibrary()
    const builtIn = library.films[0]
    const id = await library.importFilm(fileOf(builtIn))
    expect(id).toBe(`${builtIn.id}-2`)
    await expect(library.importFilm(fileOf('not json'))).rejects.toThrow(/not a film file/)
    await expect(library.importFilm(fileOf({ ...sampleNegative, process: undefined }))).rejects.toThrow(/entry “process” is missing or wrong/)
    const exported = JSON.parse(await library.exportFilm(id).text())
    expect(exported.id).toBe(id)
  })

  it('reports films that cannot exist', () => {
    const library = useLibrary()
    const impossible = structuredClone(sampleNegative)
    impossible.emulsions[0].crystals[0].quantumEfficiency = 3
    expect(library.validate(impossible).some(issue => issue.severity === 'error')).toBe(true)
    expect(library.validate({} as never)[0].severity).toBe('error')
  })
})

describe('two tabs', () => {
  it('do not overwrite each other’s film of the same name', async () => {
    const first = useLibrary()
    await libraryReady()
    setActivePinia(createPinia())
    const second = useLibrary()
    await libraryReady()
    const a = await first.saveFilm({ ...sampleNegative, id: 'my-film', name: 'One' })
    const b = await second.saveFilm({ ...sampleNegative, id: 'my-film', name: 'Two' })
    const c = await second.importFilm(fileOf({ ...sampleNegative, id: 'my-film', name: 'Three' }))
    expect(new Set([a, b, c]).size).toBe(3)
    expect(await storage.all('films')).toHaveLength(3)
  })
})
