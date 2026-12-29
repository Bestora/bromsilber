/**
 * The page's side of the engine: typed calls into the worker, latest-wins for pictures on screen, a cache for test pictures, and
 * a new worker when the graphics processor is lost. `engine` is what views use; stores also use the extras of `AppEngine`.
 */
import type { FilmCurves, FilmSetup, RenderStats } from '@bromsilber/engine/contracts'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { EngineClient } from '../contracts.ts'
import { builtInPapers, setupFor } from '../stores/data.ts'
import { copy, defaultRecipe, mergeRecipe, seedFrom } from '../stores/recipe.ts'
import { abortError, EngineError, isAbort } from './errors.ts'
import { createFakeEngine } from './fake.ts'
import { latestWins } from './latest.ts'
import { connect, type Caller, type Port } from './rpc.ts'
import type { AppEngine, DisplaySettings } from './types.ts'

export interface WorkerLike extends Port {
  terminate(): void
  onerror: ((event: unknown) => void) | null
}

type Picture = { bitmap: ImageBitmap; stats: RenderStats }
type PreviewRequest = Parameters<EngineClient['preview']>[0]
type SampleRequest = { film: FilmStock; options: Parameters<EngineClient['sample']>[1] }

/** Restarts within this window before giving up. */
const RESTART_WINDOW_MS = 60_000
const RESTART_LIMIT = 3
/** Test pictures that are kept: tiles by the dozen, or some of the large ones that are compared to find a film. */
const SAMPLE_CACHE = 80
const SAMPLE_CACHE_PIXELS = 12e6

/** How many of the oldest pictures have to go for the others to stay within bounds. The newest always stays. */
export function surplus(pictures: readonly { width: number; height: number }[], most = SAMPLE_CACHE, area = SAMPLE_CACHE_PIXELS): number {
  let pixels = pictures.reduce((sum, p) => sum + p.width * p.height, 0)
  let old = 0
  while (old < pictures.length - 1 && (pictures.length - old > most || pixels > area)) {
    pixels -= pictures[old]!.width * pictures[old]!.height
    old++
  }
  return old
}

/** How long test pictures wait for the first picture of a photo to be asked for, once it is loaded. */
export const FIRST_PICTURE_MS = 4000

function listeners<T>() {
  const all = new Set<(value: T) => void>()
  return {
    add: (listener: (value: T) => void) => (all.add(listener), () => void all.delete(listener)),
    emit: (value: T) => all.forEach(listener => listener(value)),
  }
}

export function createEngine(spawn: () => WorkerLike, copyBitmap: (bitmap: ImageBitmap) => Promise<ImageBitmap> = bitmap => createImageBitmap(bitmap)): AppEngine {
  const rendered = listeners<{ stats: RenderStats; draft: boolean }>()
  const busy = listeners<boolean>()
  const problems = listeners<string | undefined>()
  const restored = listeners<void>()

  let worker: WorkerLike | undefined
  let caller: Caller | undefined
  let ready: Promise<{ adapter: string }> | undefined
  /** The worker answered once, so a later crash is worth a restart. */
  let alive = false
  let restarts: number[] = []
  let dead: EngineError | undefined

  /* What the worker has to be told again after a restart. */
  let photo: { id: string; file: Blob } | undefined
  /** The load sent to a new worker after a restart. */
  let reloading: ReturnType<EngineClient['load']> | undefined
  let setup: FilmSetup | undefined
  let display: DisplaySettings = { colorSpace: 'srgb', dragMaxSide: 960 }
  let dragging = false

  function start(): Caller {
    worker = spawn()
    const current = connect(worker, (name, data) => {
      if (name === 'lost') restart(String(data))
    })
    const started = worker
    worker.onerror = event => {
      const detail = (event as { message?: string } | undefined)?.message ?? 'the engine stopped'
      if (alive) return restart(detail)
      // It never came up, e.g. its code could not be fetched: the next call tries a new one instead of waiting for ever.
      started.terminate()
      caller = worker = ready = undefined
      current.fail(new EngineError('unknown', detail))
    }
    caller = current
    return current
  }

  const rpc = (): Caller => {
    if (dead) throw dead
    return caller ?? start()
  }

  function restart(detail: string): void {
    console.warn('engine worker restarts:', detail)
    const now = Date.now()
    restarts = [...restarts.filter(at => now - at < RESTART_WINDOW_MS), now]
    worker?.terminate()
    const old = caller
    caller = undefined
    worker = undefined
    ready = undefined
    alive = false
    if (restarts.length > RESTART_LIMIT) {
      dead = new EngineError('lostForGood')
      old?.fail(dead)
      problems.emit(dead.message)
      return
    }
    // Replay first, then fail the open calls: a retried preview then arrives after the photo is back.
    start()
    // The film goes first: how the photo is metered depends on it.
    const configured = setup && call('configure', [setup])
    reloading = photo && call('load', [photo.id, photo.file, nameOf(photo.file)])
    const replay = [configured, reloading]
    old?.fail(new EngineError('lost'))
    void Promise.all(replay).then(() => restored.emit(), report)
  }

  const call = async <T>(method: string, args: unknown[] = [], options: Parameters<Caller['call']>[2] = {}): Promise<T> => {
    const result = await rpc().call<T>(method, args, options)
    alive = true
    return result
  }

  const report = (error: unknown) => {
    if (error instanceof EngineError && error.code !== 'noPhoto' && error.code !== 'lost') problems.emit(error.message)
    else if (!(error instanceof EngineError)) console.warn(error)
  }

  const nameOf = (file: Blob): string => (file as File).name ?? ''

  const hasCode = (error: unknown, code: EngineError['code']) => error instanceof EngineError && error.code === code

  /** Ask once more when the graphics processor was restarted in the middle of it. */
  const retried = <T>(ask: () => Promise<T>): Promise<T> => ask().catch(error => (hasCode(error, 'lost') ? ask() : Promise.reject(error)))

  /** Pictures for the screen: nothing instead of an error when there is no photo yet. */
  const picture = (method: string, args: unknown[]): Promise<Picture | undefined> =>
    retried(() => call<Picture>(method, args)).catch(error => {
      if (hasCode(error, 'noPhoto')) return undefined
      report(error)
      throw error
    })

  function scaled(options: PreviewRequest): PreviewRequest & { colorSpace: 'srgb' | 'display-p3' } {
    let { maxWidth, maxHeight } = options
    const limit = dragging ? display.dragMaxSide : 0
    const k = limit ? Math.min(1, limit / Math.max(maxWidth, maxHeight)) : 1
    maxWidth = Math.max(1, Math.round(maxWidth * k))
    maxHeight = Math.max(1, Math.round(maxHeight * k))
    const rect = options.rect && { ...options.rect }
    return { ...options, rect, maxWidth, maxHeight, colorSpace: display.colorSpace }
  }

  const preview = latestWins(async (options: PreviewRequest) => {
    const draft = dragging
    const result = await picture('preview', [scaled(options)])
    if (result) {
      problems.emit(undefined)
      rendered.emit({ stats: result.stats, draft })
    }
    return result
  }, value => busy.emit(value))

  const microscope = latestWins((view: Parameters<EngineClient['microscope']>[0]) => picture('microscope', [{ ...view, lanes: [...view.lanes] }]))

  /* ---- the picture on screen goes first ---- */

  let onScreen = 0
  let waiting: (() => void)[] = []

  /** Counts a render of the open photo, so that test pictures wait for it. */
  function urgent<A extends unknown[], T>(render: (...args: A) => Promise<T>): (...args: A) => Promise<T> {
    return (...args) => {
      onScreen++
      // The picture that was waited for is on its way and counts for itself.
      shown?.()
      return render(...args).finally(done)
    }
  }

  function done(): void {
    if (--onScreen > 0) return
    const go = waiting
    waiting = []
    for (const resume of go) resume()
  }

  /** Set while a photo is loaded or being loaded whose picture has not been asked for. */
  let owed: (() => void) | undefined
  /** Set from the moment that load is finished: from then on a request for a picture is one of this photo. */
  let shown: (() => void) | undefined

  /**
   * The viewer asks for the picture of a new photo only when it has laid itself out, which takes a frame; test pictures that
   * start before that can keep a slow graphics processor, and with it the next frame, busy until the last of them is done.
   */
  function holdSamples(): { loaded(): void; failed(): void } {
    owed?.()
    onScreen++
    let timer: ReturnType<typeof setTimeout> | undefined
    const release = () => {
      if (owed !== release) return
      owed = shown = undefined
      clearTimeout(timer)
      done()
    }
    owed = release
    return {
      loaded() {
        if (owed !== release) return
        shown = release
        timer = setTimeout(release, FIRST_PICTURE_MS)
      },
      failed: release,
    }
  }

  let line: Promise<unknown> = Promise.resolve()

  /** One test picture at a time, and none starts while the open photo is being rendered: they share one graphics processor. */
  function polite<T>(job: () => Promise<T>): Promise<T> {
    const turn = line.then(async () => {
      while (onScreen > 0) await new Promise<void>(resume => waiting.push(resume))
      return job()
    })
    line = turn.catch(() => {})
    return turn
  }

  /* ---- test pictures: cached by everything that changes them ---- */
  const samples = new Map<string, ImageBitmap>()

  function sampleSetup({ film, options }: SampleRequest): FilmSetup {
    const stock = copy(film)
    const context = { film: () => stock, papers: builtInPapers }
    const base = defaultRecipe(stock, { seed: seedFrom(stock.id), papers: builtInPapers })
    return setupFor(stock, options.recipe ? mergeRecipe(base, copy(options.recipe), context) : base)
  }

  /** Test pictures on their way, so that two callers asking for the same one share the work. */
  const coming = new Map<string, Promise<ImageBitmap | undefined>>()

  /** Every distinct request is rendered: a list of print variants of one film must not replace itself. */
  async function renderSample(film: FilmStock, options: SampleRequest['options']): Promise<ImageBitmap | undefined> {
    const { scene, width, height } = options
    const wanted = sampleSetup({ film, options })
    const colorSpace = display.colorSpace
    const key = JSON.stringify([scene, scene === 'current' ? photo?.id : '', width, height, colorSpace, wanted])
    let bitmap = samples.get(key)
    if (!bitmap) {
      let made = coming.get(key)
      if (!made) {
        made = polite(() => retried(() => call<ImageBitmap>('sample', [wanted, { scene, width, height, colorSpace }])))
          .then(
            picture => (keepSample(key, picture), picture),
            error => {
              if (hasCode(error, 'noPhoto')) return undefined
              throw error
            },
          )
          .finally(() => coming.delete(key))
        coming.set(key, made)
      }
      bitmap = await made
    }
    // The caller owns what it gets and may close or transfer it.
    return bitmap && copyBitmap(bitmap)
  }

  function keepSample(key: string, bitmap: ImageBitmap): void {
    samples.set(key, bitmap)
    for (const [old, image] of [...samples].slice(0, surplus([...samples.values()]))) {
      image.close()
      samples.delete(old)
    }
  }

  return {
    get ready() {
      return (ready ??= call<{ adapter: string }>('hello'))
    },

    async load(photoId, file) {
      photo = { id: photoId, file }
      const held = holdSamples()
      try {
        const result = await call<Awaited<ReturnType<EngineClient['load']>>>('load', [photoId, file, nameOf(file)], { name: nameOf(file) })
        held.loaded()
        return result
      } catch (error) {
        // The processor was lost in the middle of it: the new worker is already loading this photo.
        if (error instanceof EngineError && error.code === 'lost' && photo?.id === photoId && reloading) return reloading.finally(held.loaded)
        held.failed()
        throw error
      }
    },

    unload() {
      photo = undefined
      owed?.()
      // No worker yet: nothing to forget, and no reason to start one.
      if (caller) void call('unload').catch(report)
    },

    configure(next) {
      // A plain copy: Vue's proxies cannot be posted, and the caller may go on changing its objects.
      setup = copy(next)
      void call('configure', [setup]).catch(report)
    },

    unconfigure() {
      setup = undefined
      if (caller) void call('configure', [undefined]).catch(report)
    },

    preview: urgent(preview),
    microscope: urgent(microscope),

    original: (maxWidth, maxHeight) => call('original', [maxWidth, maxHeight, display.colorSpace]),

    sample: renderSample,

    curves: film => call<FilmCurves>('curves', [film ? sampleSetup({ film, options: { scene: 'chart', width: 1, height: 1 } }) : undefined]),

    histogram: () => call('histogram'),

    develop: (options, onProgress, signal) => call<Blob>('develop', [copy(options)], { signal, onProgress }),

    developForPrint: (maxSide, onProgress, signal) => call('developForPrint', [maxSide], { signal, onProgress }),

    // A restart of the graphics processor says nothing about the file.
    inspect: (file, fileName) => retried(() => call('inspect', [file, fileName], { name: fileName })),

    thumbnail: maxSide =>
      call<Blob>('thumbnail', [maxSide]).catch(error => {
        if (hasCode(error, 'noPhoto') || hasCode(error, 'lost')) return undefined
        throw error
      }),

    renderThumbnail: job => call<Blob>('renderThumbnail', [{ ...job, setup: copy(job.setup) }], { name: nameOf(job.file) }),

    idle: () => !caller?.pending(),

    async developPhoto(job, onProgress, signal) {
      for (let attempt = 0; ; attempt++) {
        try {
          return await call('developPhoto', [{ ...job, setup: copy(job.setup), options: copy(job.options) }], { signal, onProgress, name: nameOf(job.file) })
        } catch (error) {
          if (signal.aborted || isAbort(error)) throw abortError()
          if (error instanceof EngineError && error.code === 'lost' && attempt === 0) continue
          throw error
        }
      }
    },

    setDisplay(next) {
      display = { ...next }
    },
    setDragging(value) {
      dragging = value
    },

    onRendered: rendered.add,
    onBusy: busy.add,
    onError: problems.add,
    onRestored: restored.add,
  }
}

/** `?fake` in the address runs the interface without the film simulation, for building and testing it. */
const fake = typeof location !== 'undefined' && new URLSearchParams(location.search).has('fake')

export const engine: AppEngine = fake
  ? createFakeEngine()
  : createEngine(() => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike)
