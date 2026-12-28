import { describe, expect, it, vi } from 'vitest'
import type { ViewName } from '../contracts.ts'
import { routeIncoming, type Destinations } from './route.ts'

function destinations() {
  const said: string[] = []
  return {
    said,
    roll: { add: vi.fn(async (files: File[]) => files.map(f => f.name)), open: vi.fn(async () => {}) },
    library: { importFilm: vi.fn(async () => 'own-film'), film: () => ({ name: 'Fliederwald 400' }) as never },
    darkroom: { view: 'lab' as ViewName },
    say: (key: string, values?: Record<string, string | number>) => void said.push(values ? `${key} ${Object.values(values).join(' ')}` : key),
    report: (text: string) => void said.push(text),
  } satisfies Destinations & { said: string[] }
}
const file = (name: string) => new File(['x'], name)

describe('files from outside', () => {
  it('opens a single photo in the darkroom', async () => {
    const d = destinations()
    await routeIncoming({ source: 'open', files: [file('a.cr3')] }, d)
    expect(d.roll.open).toHaveBeenCalledWith('a.cr3')
    expect(d.darkroom.view).toBe('darkroom')
  })

  it('lays several out on the roll, shelves films and names the rest', async () => {
    const d = destinations()
    await routeIncoming({ source: 'share', files: [file('a.cr3'), file('x.film.json'), file('b.jpg'), file('c.pdf')] }, d)
    expect(d.roll.add.mock.calls[0][0].map(f => f.name)).toEqual(['a.cr3', 'b.jpg'])
    expect(d.roll.open).not.toHaveBeenCalled()
    expect(d.darkroom.view).toBe('roll')
    expect(d.said).toEqual(['platform.incoming.filmAdded Fliederwald 400', 'platform.incoming.unsupported c.pdf'])
  })

  it('passes on why a film was refused and leaves the view alone', async () => {
    const d = destinations()
    d.library.importFilm.mockRejectedValue(new Error('broken.film.json is not a film file.'))
    await routeIncoming({ source: 'drop', files: [file('broken.film.json')] }, d)
    expect(d.said).toEqual(['broken.film.json is not a film file.'])
    expect(d.darkroom.view).toBe('lab')
    expect(d.roll.add).not.toHaveBeenCalled()
  })

  it('lets go of a share only when the roll has the pictures', async () => {
    const d = destinations()
    const kept = vi.fn()
    let store!: () => void
    d.roll.add.mockImplementation(files => new Promise(resolve => (store = () => resolve(files.map(f => f.name)))))
    const routed = routeIncoming({ source: 'share', files: [file('a.dng')], kept }, d)
    await Promise.resolve()
    expect(kept).not.toHaveBeenCalled()
    store()
    await routed
    expect(kept).toHaveBeenCalledOnce()
  })

  it('explains an empty share', async () => {
    const d = destinations()
    await routeIncoming({ source: 'share', files: [], problem: 'empty' }, d)
    expect(d.said).toEqual(['platform.incoming.emptyShare'])
  })
})
