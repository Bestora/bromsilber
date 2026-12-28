/** Nothing may be lost: the roll and the queue when things break off in the middle. */
import { createPinia, disposePinia, setActivePinia, type Pinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EngineError } from '../engine/errors.ts'
import type { AppEngine } from '../engine/types.ts'
import { useRoll } from './roll.ts'
import { provideServices } from './services.ts'
import { memoryStorage, type AppStorage } from './storage.ts'

function stubEngine() {
  return {
    ready: Promise.resolve({ adapter: 'stub' }),
    load: vi.fn(async () => ({ width: 60, height: 40, suggestedEv: 0, exif: {} })),
    unload: vi.fn(),
    unconfigure: vi.fn(),
    configure: vi.fn(),
    curves: vi.fn(async () => ({})),
    histogram: vi.fn(async () => ({ bins: [], clippedLow: 0, clippedHigh: 0 })),
    thumbnail: vi.fn(async () => undefined),
    inspect: vi.fn(async () => ({ width: 60, height: 40, exif: {} })),
    developPhoto: vi.fn(async (..._: unknown[]) => ({ blob: new Blob(['result']), thumbnail: new Blob(['small']), width: 1, height: 1, suggestedEv: 0, exif: {} })),
    renderThumbnail: vi.fn(async () => new Blob(['again'])),
    idle: () => true,
    setDisplay: vi.fn(),
    setDragging: vi.fn(),
    onRendered: () => () => {},
    onBusy: () => () => {},
    onError: () => () => {},
    onRestored: () => () => {},
  }
}

let storage: AppStorage
let engine: ReturnType<typeof stubEngine>
let pinia: Pinia | undefined
const saveFile = vi.fn()

/** A new visit of the page: new stores over the same storage. */
function reload(next = stubEngine()) {
  if (pinia) disposePinia(pinia)
  engine = next
  provideServices({ storage, engine: engine as unknown as AppEngine, saveFile })
  pinia = createPinia()
  setActivePinia(pinia)
  return useRoll()
}

beforeEach(() => {
  storage = memoryStorage()
  saveFile.mockClear()
})
afterEach(() => vi.unstubAllGlobals())

const later = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms))
const raw = (name: string) => new File(['raw data'], name)
const jpeg = { format: 'jpeg' as const, bits: 8 as const, colorSpace: 'srgb' as const }

describe('queue', () => {
  it('keeps the developments and waits when the graphics processor is gone for good', async () => {
    const dead = stubEngine()
    dead.developPhoto = vi.fn(async () => Promise.reject(new EngineError('lostForGood')))
    const roll = reload(dead)
    const ids = await roll.add([raw('a.cr3'), raw('b.cr3'), raw('c.cr3')])
    roll.queue(ids, jpeg)
    await later()
    expect(dead.developPhoto).toHaveBeenCalledOnce()
    expect(roll.photos.map(p => p.status)).toEqual(['queued', 'queued', 'queued'])
    expect(roll.queuePaused).toBe(true)

    // After a reload they are all still waiting.
    const again = reload()
    await later()
    again.resumeQueue()
    await later(60)
    expect(saveFile).toHaveBeenCalledTimes(3)
  })
})

/** Storage whose writes of originals finish only when told to, like a large RAW file on a phone. */
function slowOriginals() {
  const plain = memoryStorage()
  const held: (() => void)[] = []
  storage = {
    ...plain,
    putBlob: async (key, blob) => {
      if (key.startsWith('file:')) await new Promise<void>(release => held.push(release))
      await plain.putBlob(key, blob)
    },
  }
  return { plain, finish: () => held.splice(0).forEach(release => release()) }
}

describe('while an original is still being written', () => {
  it('can open the photo', async () => {
    const { finish } = slowOriginals()
    const roll = reload()
    const added = roll.add([raw('a.cr3')])
    await later()
    await roll.open(roll.photos[0].id)
    await later()
    expect(roll.photos[0].error).toBeUndefined()
    expect(engine.load).toHaveBeenCalledOnce()
    finish()
    await added
  })

  it('leaves no file behind when the photo is removed', async () => {
    const { plain, finish } = slowOriginals()
    const roll = reload()
    const added = roll.add([raw('a.cr3')])
    await later()
    const { id } = roll.photos[0]
    await roll.remove([id])
    finish()
    await added
    expect(await plain.getBlob(`file:${id}`)).toBeUndefined()
    expect(await plain.all('photos')).toEqual([])
  })

  it('saves a duplicate made in the meantime', async () => {
    const { finish } = slowOriginals()
    const roll = reload()
    const added = roll.add([raw('a.cr3')])
    await later()
    await roll.duplicate(roll.photos[0].id)
    finish()
    await added
    await later(400)
    const again = reload()
    await later()
    expect(again.photos).toHaveLength(2)
  })
})

describe('a removal cut short by closing the page', () => {
  it('does not bring the photos back', async () => {
    const plain = memoryStorage()
    let hang = false
    storage = { ...plain, deleteBlob: key => (hang ? new Promise<void>(() => {}) : plain.deleteBlob(key)) }
    const roll = reload()
    const ids = await roll.add([raw('a.cr3'), raw('b.cr3'), raw('c.cr3')])
    hang = true
    void roll.remove(ids)
    await later()
    const again = reload()
    await later()
    expect(again.photos).toHaveLength(0)
  })
})

describe('a second tab', () => {
  it('does not develop what the first one is developing', async () => {
    const taken = new Set<string>()
    vi.stubGlobal('navigator', {
      language: 'en',
      locks: {
        async request(name: string, _options: unknown, held: (lock: object | null) => unknown) {
          if (taken.has(name)) return held(null)
          taken.add(name)
          try {
            return await held({ name })
          } finally {
            taken.delete(name)
          }
        },
      },
    })
    const busy = stubEngine()
    busy.developPhoto = vi.fn(() => new Promise<never>(() => {}))
    const first = reload(busy)
    first.queue(await first.add([raw('a.cr3')]), jpeg)
    await later()
    expect(first.photos[0].status).toBe('developing')

    // The first tab stays open: its pinia is not disposed.
    const keep = pinia
    pinia = undefined
    const second = reload()
    await later()
    expect(second.queuePaused).toBe(true)
    expect(engine.developPhoto).not.toHaveBeenCalled()

    // Both closed, one opened again: the queue goes on as before.
    disposePinia(keep!)
    await later()
    const third = reload()
    await later(60)
    expect(third.queuePaused).toBe(false)
    expect(engine.developPhoto).toHaveBeenCalledOnce()
  })
})

describe('looking at a new file', () => {
  it('does not take a photo out of the queue on the light table', async () => {
    const { finish } = slowOriginals()
    const stub = stubEngine()
    stub.developPhoto = vi.fn(() => new Promise<never>(() => {}))
    const roll = reload(stub)
    const added = roll.add([raw('a.cr3')])
    await later()
    roll.queue([roll.photos[0].id], jpeg)
    await later()
    finish()
    await added
    await later()
    expect(roll.photos[0].status).toBe('developing')
  })

  it('does not call the file broken when the engine is gone', async () => {
    const dead = stubEngine()
    dead.inspect = vi.fn(async () => Promise.reject(new EngineError('lostForGood')))
    const roll = reload(dead)
    await roll.add([raw('a.cr3')])
    await later(400)
    expect(roll.photos[0]).toMatchObject({ status: 'new' })

    const again = reload()
    await later()
    expect(engine.inspect).toHaveBeenCalledOnce()
    expect(again.photos[0].error).toBeUndefined()
  })
})

describe('another tab with an empty queue', () => {
  it('does not wipe the saved queue by removing a photo that is not in it', async () => {
    const busy = stubEngine()
    busy.developPhoto = vi.fn(() => new Promise<never>(() => {}))
    const first = reload(busy)
    const [a, b] = await first.add([raw('a.cr3'), raw('b.cr3')])
    await later(400)
    const keep = pinia!
    pinia = undefined
    const second = reload()
    await later()
    setActivePinia(keep)
    first.queue([a], jpeg)
    await later()
    setActivePinia(pinia!)
    await second.remove([b])
    expect((await storage.get<{ jobs: unknown[] }>('meta', 'queue'))!.jobs).toHaveLength(1)
    disposePinia(keep)
  })
})
