import { createPinia, disposePinia, setActivePinia, type Pinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import type { AppEngine } from '../engine/types.ts'
import { SETTLE_MS, useDarkroom } from './darkroom.ts'
import { developedFile, useRollFiles } from './rollFiles.ts'
import { EngineError } from '../engine/errors.ts'
import { useLibrary } from './library.ts'
import { useRoll } from './roll.ts'
import { provideServices } from './services.ts'
import { useSettings } from './settings.ts'
import { usePhotoOnFilm } from '../components/film/photoOnFilm.ts'
import { useToasts } from '../components/ui/useToasts.ts'
import { memoryStorage, type AppStorage } from './storage.ts'

function stubEngine() {
  const listeners = { rendered: [] as ((r: any) => void)[] }
  return {
    listeners,
    ready: Promise.resolve({ adapter: 'stub' }),
    load: vi.fn(async () => ({ width: 6000, height: 4000, suggestedEv: 1.02, exif: { shutterS: 0.5 } })),
    unload: vi.fn(),
    unconfigure: vi.fn(),
    configure: vi.fn(),
    curves: vi.fn(async () => ({ logH: [] })),
    histogram: vi.fn(async () => ({ bins: [], clippedLow: 0, clippedHigh: 0 })),
    thumbnail: vi.fn(async () => new Blob(['developed'])),
    inspect: vi.fn(async () => ({ width: 6000, height: 4000, exif: { iso: 100 }, preview: new Blob(['camera']) })),
    developPhoto: vi.fn(async (_job: any, onProgress: (p: number) => void) => {
      onProgress(0.5)
      return { blob: new Blob(['result']), thumbnail: new Blob(['small']), width: 10, height: 10, suggestedEv: -0.5, exif: {} }
    }),
    renderThumbnail: vi.fn(async () => new Blob(['again'])),
    idle: vi.fn(() => true),
    setDisplay: vi.fn(),
    setDragging: vi.fn(),
    onRendered: (l: (r: any) => void) => (listeners.rendered.push(l), () => {}),
    onBusy: () => () => {},
    onError: () => () => {},
    onRestored: () => () => {},
  }
}

let storage: AppStorage
let engine: ReturnType<typeof stubEngine>
const saveFile = vi.fn()

let pinia: Pinia | undefined

/** A new visit of the page: new stores over the same storage. */
function reload() {
  if (pinia) disposePinia(pinia)
  engine = stubEngine()
  provideServices({ storage, engine: engine as unknown as AppEngine, saveFile })
  pinia = createPinia()
  setActivePinia(pinia)
  return { roll: useRoll(), darkroom: useDarkroom() }
}

beforeEach(() => {
  storage = memoryStorage()
  saveFile.mockClear()
})

const later = (ms = 10) => new Promise(resolve => setTimeout(resolve, ms))
const raw = (name: string) => new File(['raw data'], name)
const jpeg = { format: 'jpeg' as const, bits: 8 as const, colorSpace: 'srgb' as const }

async function opened() {
  const stores = reload()
  const [id] = await stores.roll.add([raw('IMG_1.CR3')])
  await stores.roll.open(id)
  await later()
  return { ...stores, id }
}

describe('roll', () => {
  it('adds photos with frame numbers, the camera preview and a default recipe', async () => {
    const { roll } = reload()
    const [a, b] = await roll.add([raw('a.cr3'), raw('b.dng')])
    await later()
    expect(roll.photos.map(p => [p.id, p.frame, p.status])).toEqual([[a, 1, 'new'], [b, 2, 'new']])
    expect(roll.photos[0]).toMatchObject({ width: 6000, developed: false, exif: { iso: 100 } })
    expect(roll.photos[0].thumbnailUrl).toMatch(/^blob:/)
    expect(roll.photos[0].recipe.filmId).toBe('kodak-portra-400')
    expect(roll.photos[0].recipe.seed).not.toBe(roll.photos[1].recipe.seed)
  })

  it('uses the chosen film for new photos', async () => {
    const { roll } = reload()
    useSettings().defaultFilmId = 'ilford-hp5-plus'
    await roll.add([raw('a.cr3')])
    expect(roll.photos[0].recipe.filmId).toBe('ilford-hp5-plus')
    useSettings().defaultFilmId = 'kodak-portra-400'
  })

  it('keeps the roll over a reload', async () => {
    const first = await opened()
    first.darkroom.change({ development: { pushStops: 1 } })
    Object.assign(first.roll.current!, { title: 'Hamburg bei Nacht', shift: -0.4 })
    await later(400)
    const { roll } = reload()
    await later(20)
    expect(roll.photos).toHaveLength(1)
    expect(roll.photos[0].recipe.development.pushStops).toBe(1)
    expect(roll.photos[0].status).toBe('new')
    expect(roll.photos[0]).toMatchObject({ title: 'Hamburg bei Nacht', shift: -0.4 })
    expect(await useRollFiles().original(first.id)).toBeDefined()
  })

  it('duplicates a frame with its own recipe and shares the file until both are gone', async () => {
    const { roll, id } = await opened()
    const other = await roll.duplicate(id)
    expect(roll.photos.map(p => p.frame)).toEqual([1, 1])
    await roll.remove([id])
    expect(await useRollFiles().original(other)).toBeDefined()
    expect(roll.currentId).toBe(other)
    await roll.remove([other])
    expect(await storage.getBlob(`file:${id}`)).toBeUndefined()
    expect(await storage.all('photos')).toEqual([])
    expect(useDarkroom().view).toBe('roll')
  })

  it('develops the queue, meters new photos and hands the files over', async () => {
    const { roll } = reload()
    const ids = await roll.add([raw('a.cr3'), raw('b.cr3')])
    roll.queue(ids, jpeg)
    await later(30)
    expect(roll.photos.map(p => [p.status, p.developed])).toEqual([['ready', true], ['ready', true]])
    expect(engine.developPhoto.mock.calls[0][0]).toMatchObject({ meter: true, options: jpeg })
    expect(roll.photos[0].recipe.exposure.ev).toBe(-0.5)
    expect(saveFile).toHaveBeenCalledWith(expect.any(Blob), 'a Kodak Portra 400.jpg', ids[0])
    expect((await developedFile(ids[1]))?.fileName).toBe('b Kodak Portra 400.jpg')
    expect(await storage.get('meta', 'queue')).toMatchObject({ jobs: [] })
  })

  it('finishes a saved queue after a reload, unless it was paused', async () => {
    const { roll } = reload()
    const [id] = await roll.add([raw('a.cr3')])
    roll.pauseQueue()
    roll.queue([id], jpeg)
    await later(400)
    expect(roll.photos[0].status).toBe('queued')
    const next = reload()
    await later(20)
    expect(next.roll.queuePaused).toBe(true)
    expect(next.roll.photos[0].status).toBe('queued')
    expect(engine.developPhoto).not.toHaveBeenCalled()
    next.roll.resumeQueue()
    await later(30)
    expect(next.roll.photos[0].status).toBe('ready')
  })

  it('keeps a failed development on the photo with its reason', async () => {
    const { roll } = reload()
    const [id] = await roll.add([raw('a.cr3')])
    engine.developPhoto.mockRejectedValueOnce(new Error('out of film'))
    roll.queue([id], jpeg)
    await later(30)
    expect(roll.photos[0]).toMatchObject({ status: 'error', error: 'out of film' })
  })

  it('says so when the device is full, keeps the photo for this visit and does not write it down', async () => {
    const { roll } = reload()
    storage.putBlob = async () => Promise.reject(new DOMException('full', 'QuotaExceededError'))
    const [id] = await roll.add([raw('a.cr3')])
    await later()
    expect(roll.saveProblem).toBe('full')
    expect(roll.photos[0].status).toBe('new')
    expect(await useRollFiles().original(id)).toBeDefined()
    expect(await storage.all('photos')).toEqual([])
    // It can still be developed and handed over.
    roll.queue([id], jpeg)
    await later(30)
    expect(saveFile).toHaveBeenCalledWith(expect.any(Blob), 'a Kodak Portra 400.jpg', id)
  })

  it('says so when a change cannot be written, and takes it back once writing works again', async () => {
    const { roll, darkroom } = await opened()
    const put = storage.put
    storage.put = async () => Promise.reject(new Error('the database is gone'))
    darkroom.change({ development: { pushStops: 1 } })
    await later(400)
    expect(roll.saveProblem).toBe('failed')
    storage.put = put
    darkroom.change({ development: { pushStops: 2 } })
    await later(400)
    expect(roll.saveProblem).toBeUndefined()
  })

  it('takes pictures from outside like the light table: the RAW of a pair, no HEIC it cannot read', async () => {
    const { roll } = reload()
    await roll.add([raw('DSC_2.JPG'), raw('IMG_3.heic'), raw('DSC_2.NEF')])
    expect(roll.photos.map(p => p.fileName)).toEqual(['DSC_2.NEF'])
    const [toast, other] = [...useToasts().toasts.value].reverse()
    expect(other.text).toMatch(/IMG_3\.heic/)
    expect(toast.text).toMatch(/DSC_2\.JPG was left out/)
    toast.action!.run()
    await later()
    expect(roll.photos.map(p => p.fileName)).toEqual(['DSC_2.NEF', 'DSC_2.JPG'])
  })

  it('cancels a running and a waiting development', async () => {
    const { roll } = reload()
    const [a, b] = await roll.add([raw('a.cr3'), raw('b.cr3')])
    await later()
    engine.developPhoto.mockImplementation(
      (_job: any, _progress: any, signal?: AbortSignal) => new Promise((_resolve, reject) => signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))),
    )
    roll.queue([a, b], jpeg)
    await later()
    expect(roll.photos.map(p => p.status)).toEqual(['developing', 'queued'])
    roll.unqueue([b])
    roll.unqueue([a])
    await later()
    expect(roll.photos.map(p => [p.status, p.progress])).toEqual([['new', undefined], ['new', undefined]])
    expect(await storage.get('meta', 'queue')).toMatchObject({ jobs: [], paused: false })
    expect(saveFile).not.toHaveBeenCalled()
  })

  it('keeps warnings on the photo and says problems again in the other language', async () => {
    const { roll } = reload()
    engine.inspect.mockResolvedValueOnce({ warnings: ['noProfile'] } as never)
    const [a] = await roll.add([raw('a.cr3')])
    await later()
    expect(roll.photos[0].warnings).toEqual(['noProfile'])
    engine.developPhoto.mockRejectedValueOnce(new EngineError('damaged', '', 'a.cr3'))
    roll.queue([a], jpeg)
    await later(30)
    expect(roll.photos[0]).toMatchObject({ status: 'error', problem: 'file' })
    expect(roll.photos[0].error).toMatch(/is damaged/)
    const settings = useSettings()
    settings.language = 'de'
    await nextTick()
    expect(roll.photos[0].error).toMatch(/ist beschädigt/)
    settings.language = 'en'
  })

  it('makes a test picture with the settings the photo will have once the film is loaded', async () => {
    const { darkroom } = await opened()
    darkroom.change({ exposure: { ev: 1.5 }, development: { pushStops: 1 } })
    const { recipeOn, key, ready, scene } = usePhotoOnFilm()
    expect([ready.value, scene.value]).toEqual([true, 'current'])
    for (const id of ['fuji-velvia-50', 'ilford-hp5-plus', 'kodak-vision3-500t-5219', 'kodak-ektapan', 'fuji-fp-100c']) {
      const before = key.value
      const shown = recipeOn(useLibrary().film(id)!)
      darkroom.change({ filmId: id })
      expect(shown, id).toEqual(darkroom.recipe)
      expect(key.value).not.toBe(before)
      darkroom.undo()
      expect(key.value).toBe(before)
    }
    // A square film would show another part of the photo: next to the others it keeps their frame.
    const square = recipeOn(useLibrary().film('kodak-verichrome-pan')!)
    expect(square.frame).toEqual(darkroom.recipe!.frame)
    expect(square.output).toMatchObject({ mode: 'print' })
  })

  it('remembers what stands on the shelf', () => {
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value), removeItem: (key: string) => kept.delete(key) })
    try {
      reload()
      expect(useSettings().shelfView).toBe('boxes')
      useSettings().shelfView = 'photo'
      reload()
      expect(useSettings().shelfView).toBe('photo')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('starts in the dark, and goes back to the light there was when the safelight is switched off', () => {
    const settings = useSettings()
    expect(settings.theme).toBe('dark')
    settings.toggleSafelight()
    expect(settings.theme).toBe('safelight')
    settings.toggleSafelight()
    expect(settings.theme).toBe('dark')
    settings.theme = 'grey-card'
    settings.toggleSafelight()
    settings.toggleSafelight()
    expect(settings.theme).toBe('grey-card')
    settings.theme = 'dark'
  })

  it('takes a new file for a frame whose original is gone, for its duplicates too', async () => {
    const { roll, darkroom, id } = await opened()
    const other = await roll.duplicate(id)
    await storage.deleteBlob(`file:${id}`)
    roll.queue([other], jpeg)
    await later(30)
    expect(roll.photos[1]).toMatchObject({ status: 'error', problem: 'missing' })
    engine.load.mockClear()
    await roll.replaceOriginal(other, raw('again.cr3'))
    await later()
    expect(roll.photos.map(p => [p.fileName, p.status, p.problem])).toEqual([['again.cr3', 'ready', undefined], ['again.cr3', 'new', undefined]])
    // The open photo is the first of the two: it is read again.
    expect(engine.load).toHaveBeenCalledWith(id, expect.any(File))
    expect(darkroom.engineError).toBeUndefined()
  })
})

describe('darkroom', () => {
  it('loads the open photo, meters it once and configures the engine', async () => {
    const { roll, darkroom, id } = await opened()
    expect(engine.load).toHaveBeenCalledWith(id, expect.any(File))
    expect(darkroom.view).toBe('darkroom')
    expect(darkroom.suggestedEv).toBe(1.02)
    expect(darkroom.recipe?.exposure).toMatchObject({ ev: 1, shutterS: 0.5 })
    expect(darkroom.film?.id).toBe('kodak-portra-400')
    expect(darkroom.scanner?.id).toBe('minilab')
    expect(engine.configure.mock.lastCall![0].recipe.exposure.ev).toBe(1)
    expect(roll.current?.status).toBe('ready')
    // Loading is not something to undo.
    expect(darkroom.canUndo).toBe(false)
  })

  it('makes one undo step per drag, renders small meanwhile and in full when the hand rests', async () => {
    const { darkroom } = await opened()
    const before = darkroom.recipe
    darkroom.change({ exposure: { ev: 1.5 } }, { commit: false })
    darkroom.change({ exposure: { ev: 2 } }, { commit: false })
    expect(engine.setDragging).toHaveBeenLastCalledWith(true)
    const dragged = darkroom.recipe
    expect(dragged).not.toBe(before)
    await later(SETTLE_MS + 30)
    expect(engine.setDragging).toHaveBeenLastCalledWith(false)
    // A new object: whoever draws the picture draws it again, now in full.
    expect(darkroom.recipe).not.toBe(dragged)
    darkroom.change({ exposure: { ev: 2 } })
    darkroom.undo()
    expect(darkroom.recipe?.exposure.ev).toBe(1)
    expect(darkroom.canUndo).toBe(false)
    darkroom.redo()
    expect(darkroom.recipe?.exposure.ev).toBe(2)
  })

  it('resets to metering and pastes a recipe onto other frames', async () => {
    const { roll, darkroom, id } = await opened()
    const [other] = await roll.add([raw('b.cr3')])
    darkroom.change({ filmId: 'ilford-hp5-plus' })
    darkroom.change({ exposure: { ev: -1 } })
    darkroom.copyRecipe()
    darkroom.pasteRecipe([other])
    expect(roll.photos[1].recipe).toMatchObject({ filmId: 'ilford-hp5-plus', exposure: { ev: -1 } })
    expect(roll.photos[1].recipe.seed).not.toBe(roll.photos[0].recipe.seed)
    darkroom.reset('exposure')
    expect(darkroom.recipe?.exposure.ev).toBe(1)
    darkroom.undo()
    expect(darkroom.recipe?.exposure.ev).toBe(-1)
    expect(roll.currentId).toBe(id)
  })

  it('fills histogram and stats from what was rendered and marks the photo developed', async () => {
    const { roll, darkroom } = await opened()
    engine.listeners.rendered.forEach(l => l({ stats: { crystals: 5 }, draft: false }))
    await later(900)
    await nextTick()
    expect(darkroom.stats).toEqual({ crystals: 5 })
    expect(darkroom.histogram).toBeDefined()
    expect(darkroom.curves).toBeDefined()
    expect(roll.current?.developed).toBe(true)
  })

  it('says what is wrong when the original is gone', async () => {
    const { roll, darkroom } = reload()
    const [id] = await roll.add([raw('a.cr3')])
    await storage.deleteBlob(`file:${id}`)
    await roll.open(id)
    await later()
    expect(darkroom.engineError).toMatch(/no longer on this device/)
    expect(roll.current).toMatchObject({ status: 'error', problem: 'missing' })
    expect(useToasts().toasts.value.at(-1)?.action?.label).toBe('Choose the file again')
  })
})

describe('thumbnails', () => {
  it('renders one that no longer shows its recipe, once nobody is doing anything', async () => {
    vi.useFakeTimers()
    try {
      const { roll, darkroom } = reload()
      const [a, b] = await roll.add([raw('a.cr3'), raw('b.cr3')])
      roll.queue([a, b], jpeg)
      await vi.advanceTimersByTimeAsync(500)
      // Both show what they were developed with.
      expect(engine.renderThumbnail).not.toHaveBeenCalled()
      await roll.open(a)
      darkroom.copyRecipe()
      darkroom.view = 'roll'
      darkroom.pasteRecipe([b])
      darkroom.change({ development: { pushStops: 1 } })
      darkroom.pasteRecipe([b])
      darkroom.copyRecipe()
      darkroom.pasteRecipe([b])
      engine.idle.mockReturnValue(false)
      await vi.advanceTimersByTimeAsync(10_000)
      expect(engine.renderThumbnail).not.toHaveBeenCalled()
      engine.idle.mockReturnValue(true)
      await vi.advanceTimersByTimeAsync(10_000)
      // a was changed on the light table, b was pasted onto: one each, one after the other.
      expect(engine.renderThumbnail).toHaveBeenCalledTimes(2)
      expect(engine.renderThumbnail.mock.calls.map((c: any) => c[0].setup.recipe.development.pushStops)).toEqual([1, 1])
      await vi.advanceTimersByTimeAsync(10_000)
      expect(engine.renderThumbnail).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('a frame left before its thumbnail', () => {
  it('counts as developed, but not before the viewer has shown it for the first time', async () => {
    const { roll } = await opened()
    const [other] = await roll.add([raw('b.cr3')])
    engine.listeners.rendered.forEach(l => l({ stats: {}, draft: false }))
    // The viewer lets the first picture come up in the tray: at this moment it is not developed yet.
    expect(roll.photos[0].developed).toBe(false)
    await roll.open(other)
    await later()
    expect(roll.photos[0].developed).toBe(true)
  })
})

describe('darkroom, when things do not go to plan', () => {
  const size = { width: 6000, height: 4000, suggestedEv: 1.02, exif: {} }

  it('does not leave a frame that was passed by on "decoding"', async () => {
    const { roll } = reload()
    const [a, b] = await roll.add([raw('a.cr3'), raw('b.cr3')])
    await later()
    let arrive = () => {}
    engine.load.mockImplementationOnce(() => new Promise(resolve => (arrive = () => resolve(size as never))))
    await roll.open(a)
    await later()
    expect(roll.photos[0].status).toBe('decoding')
    await roll.open(b)
    arrive()
    await later()
    expect(roll.photos.map(p => p.status)).toEqual(['new', 'ready'])
  })

  it('does not blame the file when the graphics processor fails', async () => {
    const { roll, darkroom } = reload()
    const [id] = await roll.add([raw('a.cr3')])
    await later()
    engine.load.mockRejectedValueOnce(new EngineError('noAdapter'))
    await roll.open(id)
    await later()
    expect(darkroom.engineError).toMatch(/graphics processor/)
    expect(roll.current?.status).toBe('new')
    expect(roll.current?.error).toBeUndefined()
  })

  it('marks a file that cannot be decoded', async () => {
    const { roll } = reload()
    const [id] = await roll.add([raw('a.cr3')])
    engine.load.mockRejectedValueOnce(new EngineError('damaged', '', 'a.cr3'))
    await roll.open(id)
    await later()
    expect(roll.current?.status).toBe('error')
  })

  it('passes on what the queue changes in the open photo', async () => {
    const { roll, id } = await opened()
    useRollFiles().extras.get(id)!.metered = false
    engine.configure.mockClear()
    roll.queue([id], jpeg)
    await later(30)
    expect(engine.configure.mock.lastCall![0].recipe.exposure.ev).toBe(-0.5)
  })

  it('undoes a change made while the file was read without undoing the metering', async () => {
    const { roll, darkroom } = reload()
    const [id] = await roll.add([raw('a.cr3')])
    await later()
    let arrive = () => {}
    engine.load.mockImplementationOnce(() => new Promise(resolve => (arrive = () => resolve(size as never))))
    await roll.open(id)
    await later()
    darkroom.change({ development: { pushStops: 1 } })
    arrive()
    await later()
    darkroom.undo()
    expect(darkroom.recipe).toMatchObject({ development: { pushStops: 0 }, exposure: { ev: 1 } })
  })

  it('stops rendering when the own film of the open photo is deleted, and goes on with another', async () => {
    const { darkroom } = await opened()
    const library = useLibrary()
    const own = await library.saveFilm({ ...library.film('kodak-portra-400')!, id: 'mine', name: 'Mine' })
    darkroom.change({ filmId: own })
    await library.deleteFilm(own)
    await later()
    expect(engine.unconfigure).toHaveBeenCalled()
    expect(darkroom.engineError).toMatch(/no longer on your shelf/)
    engine.configure.mockClear()
    darkroom.change({ filmId: 'ilford-hp5-plus' })
    expect(engine.configure).toHaveBeenCalled()
    expect(darkroom.engineError).toBeUndefined()
  })
})
