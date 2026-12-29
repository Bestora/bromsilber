/**
 * What the worker does, without the worker: one session for the open photo, one for test pictures, and a fresh one for every full
 * development, so that exporting and the queue never disturb the picture on screen. The GPU, the decoder and the canvas work
 * come from outside, which keeps this testable.
 */
import { sourceColorFromSpace } from '@bromsilber/engine/color/camera'
import type { DevelopOptions, FilmSession, FilmSetup, MicroscopeView, PreviewOptions, RenderStats } from '@bromsilber/engine/contracts'
import type { Gpu } from '@bromsilber/engine/gpu/gpu'
import type { OutputImage, OutputSpace, SourceExif, SourceImage } from '@bromsilber/engine/types/image'
import type { ExportOptions, PhotoWarning } from '../contracts.ts'
import { abortError, EngineError } from './errors.ts'
import { serial } from './latest.ts'
import type { Context, Handlers } from './rpc.ts'
import type { DevelopJob, DevelopResult, Inspection, ThumbnailJob } from './types.ts'

export type SceneName = 'chart' | 'portrait' | 'night' | 'landscape' | 'current'
export interface SampleOptions { scene: SceneName; width: number; height: number; colorSpace: 'srgb' | 'display-p3' }

export type ReadSource = SourceImage & {
  warnings?: PhotoWarning[]
  /** A sample scene: EV 0 is its exposure, the night must stay dark instead of being metered up. */
  fixedExposure?: boolean
}

export interface HostDeps {
  gpu(): Promise<{ gpu: Gpu; adapter: string }>
  createSession(gpu: Gpu): FilmSession
  /** A camera file, ordinary picture or sample scene → linear data. */
  read(file: Blob, name: string): Promise<ReadSource>
  inspect(file: Blob, name: string): Promise<Inspection>
  /** A sample scene; `large` asks for the finer version where there is one. */
  scene(name: Exclude<SceneName, 'current'>, large: boolean): Promise<SourceImage>
  /** The open photo, small, as its own source: the "current" test picture. */
  shrink(source: SourceImage, maxSide: number): SourceImage
  neutral(source: SourceImage, setup: FilmSetup | undefined, ev: number, maxWidth: number, maxHeight: number, space: 'srgb' | 'display-p3'): Promise<ImageBitmap>
  bitmap(image: OutputImage): Promise<ImageBitmap>
  jpeg(image: OutputImage): Promise<Blob>
  /** A small sRGB JPEG of a picture that was rendered for the screen. */
  thumbnail(image: OutputImage, maxSide: number): Promise<Blob>
  encode(image: OutputImage, options: ExportOptions, exif: SourceExif, setup: FilmSetup): Promise<Blob>
}

const THUMBNAIL_SIDE = 480
/**
 * Longest side of the copies of the open photo that test pictures are made from. The work grows with their area, not with that of the picture:
 * up to SMALL_SAMPLE pixels the smaller copy is enough. The colours are half a unit of CIELAB off on average, and it takes a quarter of the time.
 */
const CURRENT_SAMPLE_SIDE = 1024
const SMALL_SAMPLE_SIDE = 512
const SMALL_SAMPLE = 480
/** Width of the sample scene files. */
const SCENE_WIDTH = 768

/** What the file can hold: JPEG is 8 bit, PNG up to 16. */
export const bitsFor = ({ format, bits }: ExportOptions): 8 | 16 | 32 => (format === 'jpeg' ? 8 : format === 'png' ? (bits === 8 ? 8 : 16) : bits)

/** Ahead of a load, where only the metering depends on it: a film that cannot be used is reported when a picture is wanted. */
function configureQuietly(session: FilmSession, setup: FilmSetup): void {
  try {
    session.configure(setup)
  } catch {
    // Reported by the configure that counts.
  }
}

/** A few pixels of 18 % grey under daylight. */
const greyCard = (): SourceImage => ({
  width: 8, height: 8, layout: 'rgb', data: new Float32Array(8 * 8 * 3).fill(0.18),
  black: [0, 0, 0, 0], white: [1, 1, 1, 1], color: sourceColorFromSpace('srgb'), midGrey: 0.18, orientation: 1, exif: {},
})

export function createHost(deps: HostDeps): Handlers {
  const main = serial()
  const test = serial()
  const heavy = serial()
  /** One camera file at a time: decoding a roll of them at once would exhaust memory. */
  const peek = serial()

  let device: Promise<{ gpu: Gpu; adapter: string }> | undefined
  // A failure is not kept: right after a crash the processor may need a moment.
  const gpu = () => (device ??= deps.gpu().catch(error => ((device = undefined), Promise.reject(error))))
  const newSession = async () => deps.createSession((await gpu()).gpu)

  let mainSession: FilmSession | undefined
  let testSession: FilmSession | undefined
  let current: { photoId: string; source: ReadSource; suggestedEv: number } | undefined
  /** Developments asked for and not finished. */
  let developing = 0
  /** One full development at a time. */
  const inTurn = <T>(task: () => Promise<T>, urgent = false): Promise<T> => {
    developing++
    return heavy(task, urgent).finally(() => developing--)
  }
  let setup: FilmSetup | undefined
  /** The main session has not been told the latest setup yet: controls send many, only the last one before a picture counts. */
  let stale = false
  /** The last finished picture of the whole frame with the current setup: the thumbnail needs no rendering of its own. */
  let whole: OutputImage | undefined
  /** Loads asked for so far: only the newest is worth decoding. */
  let loads = 0
  /** What the test session holds, so that the same scene is not uploaded again for every film. */
  let testLoaded: string | undefined
  /** The larger copy of the open photo; the smaller one is made from it, because a camera file has fifty million pixels to go through. */
  let photoCopy: SourceImage | undefined

  const open = () => {
    if (!current || !setup || !mainSession) throw new EngineError('noPhoto')
    if (stale) {
      try {
        mainSession.configure(setup)
      } catch (error) {
        throw new EngineError('film', error instanceof Error ? error.message : String(error))
      }
      stale = false
    }
    return { photo: current, session: mainSession, setup }
  }

  async function preview(context: Context, options: PreviewOptions): Promise<{ bitmap: ImageBitmap; stats: RenderStats }> {
    const { session } = open()
    const asked = setup
    const { image, stats } = await session.preview(options)
    if (!options.rect && (options.view ?? 'final') === 'final' && setup === asked) whole = image
    const bitmap = await deps.bitmap(image)
    context.transfer(bitmap)
    return { bitmap, stats }
  }

  /** Load a test picture into the test session and set it up. Without a scene any picture will do: curves need none. */
  async function prepare(scene: SceneName | undefined, wanted: FilmSetup, large = false): Promise<FilmSession> {
    const session = (testSession ??= await newSession())
    const key = scene === 'current' ? `current ${current?.photoId}${large ? ' large' : ''}` : scene ? `${scene}${large ? ' large' : ''}` : (testLoaded ?? 'grey')
    if (testLoaded !== key) {
      if (scene === 'current' && !current) throw new EngineError('noPhoto')
      testLoaded = undefined
      if (scene === 'current') photoCopy ??= deps.shrink(current!.source, CURRENT_SAMPLE_SIDE)
      await session.load(!scene ? greyCard() : scene !== 'current' ? await deps.scene(scene, large) : large ? photoCopy! : deps.shrink(photoCopy!, SMALL_SAMPLE_SIDE))
      testLoaded = key
    }
    session.configure(wanted)
    return session
  }

  const meteredEv = (source: ReadSource, suggestedEv: number) => (source.fixedExposure ? 0 : suggestedEv)

  /** One full development in its own session. */
  async function full<T>(source: ReadSource, wanted: (suggestedEv: number) => FilmSetup, work: (session: FilmSession, setup: FilmSetup, suggestedEv: number) => Promise<T>): Promise<T> {
    const session = await newSession()
    try {
      configureQuietly(session, wanted(0))
      const suggestedEv = meteredEv(source, (await session.load(source)).suggestedEv)
      const configured = wanted(suggestedEv)
      session.configure(configured)
      return await work(session, configured, suggestedEv)
    } finally {
      session.dispose()
    }
  }

  const develop = (context: Context, session: FilmSession, options: Partial<DevelopOptions> & Pick<DevelopOptions, 'bits' | 'colorSpace'>) =>
    session.develop({ ...options, signal: context.signal, onProgress: (done, total) => context.progress(total ? done / total : 0) })

  /** The photo and settings as they are after everything asked before has happened. */
  const snapshot = () =>
    main(() => {
      if (!current || !setup) throw new EngineError('noPhoto')
      return { source: current.source, setup: structuredClone(setup) }
    })

  /** Develop the open photo as it is now, ahead of the developments that wait in the queue. */
  async function exporting<T>(context: Context, work: (session: FilmSession, source: SourceImage, setup: FilmSetup) => Promise<T>): Promise<T> {
    const { source, setup: wanted } = await snapshot()
    // A development that is running cannot be interrupted: say that this one is on its way.
    if (developing) context.progress(-1)
    return inTurn(async () => {
      // Given up while it waited for its turn.
      context.signal.throwIfAborted()
      return full(source, () => wanted, async session => {
        context.signal.throwIfAborted()
        return work(session, source, wanted)
      })
    }, true)
  }

  return {
    async hello() {
      return { adapter: (await gpu()).adapter }
    },

    inspect: (context, file: Blob, name: string) => peek(() => deps.inspect(file, name)),

    load: (context, photoId: string, file: Blob, name: string) => {
      const ticket = ++loads
      const stillWanted = () => {
        if (ticket !== loads) throw abortError()
      }
      current = whole = photoCopy = undefined
      return main(async () => {
        // Stepping through the roll faster than it decodes: skip the frames that were passed.
        stillWanted()
        current = whole = photoCopy = undefined
        const session = (mainSession ??= await newSession())
        stillWanted()
        const source = await deps.read(file, name)
        stillWanted()
        // The film says how the photo should be metered (slides protect their highlights), so it goes first.
        if (setup) configureQuietly(session, setup)
        const loaded = await session.load(source)
        const { width, height } = loaded
        const suggestedEv = meteredEv(source, loaded.suggestedEv)
        current = { photoId, source, suggestedEv }
        stale = true
        photoCopy = undefined
        if (testLoaded?.startsWith('current ')) testLoaded = undefined
        return { width, height, suggestedEv, suggestedLamps: loaded.suggestedLamps, heldStops: loaded.heldStops, exif: source.exif, warnings: source.warnings }
      })
    },

    unload: () => main(() => void (current = whole = photoCopy = undefined)),

    /** `undefined`: there is no film to render with, e.g. the open photo's own film was deleted. */
    configure: (context, next: FilmSetup | undefined) => {
      setup = next
      whole = undefined
      stale = true
    },

    preview: (context, options: PreviewOptions) => main(() => preview(context, options)),

    thumbnail: (context, maxSide: number) =>
      main(async () => {
        const { session } = open()
        const image = whole ?? (await session.preview({ maxWidth: maxSide, maxHeight: maxSide, colorSpace: 'srgb' })).image
        return deps.thumbnail(image, maxSide)
      }),

    microscope: (context, view: MicroscopeView) =>
      main(async () => {
        const { image, stats } = await open().session.microscope(view)
        const bitmap = await deps.bitmap(image)
        context.transfer(bitmap)
        return { bitmap, stats }
      }),

    original: (context, maxWidth: number, maxHeight: number, space: 'srgb' | 'display-p3') =>
      main(async () => {
        if (!current) throw new EngineError('noPhoto')
        const bitmap = await deps.neutral(current.source, setup, current.suggestedEv, maxWidth, maxHeight, space)
        context.transfer(bitmap)
        return bitmap
      }),

    sample: (context, wanted: FilmSetup, { scene, width, height, colorSpace }: SampleOptions) =>
      test(async () => {
        // The open photo may still be on its way in.
        if (scene === 'current') await main(() => {})
        const session = await prepare(scene, wanted, scene === 'current' ? Math.max(width, height) > SMALL_SAMPLE : width > SCENE_WIDTH)
        const { image } = await session.preview({ maxWidth: width, maxHeight: height, colorSpace })
        const bitmap = await deps.bitmap(image)
        context.transfer(bitmap)
        return bitmap
      }),

    /** Curves of the open film, or of any film without disturbing it. */
    curves: (context, wanted?: FilmSetup) => {
      if (wanted) return test(async () => (await prepare(undefined, wanted)).curves())
      return main(() => open().session.curves())
    },

    histogram: () =>
      main(async () => {
        const { bins, clippedLow, clippedHigh } = await open().session.histogram()
        return { bins: Array.from(bins), clippedLow, clippedHigh }
      }),

    develop: (context, options: ExportOptions) =>
      exporting(context, async (session, source, wanted) => {
        const { image } = await develop(context, session, { bits: bitsFor(options), colorSpace: options.colorSpace, maxSide: options.maxSide, grain: options.grain })
        context.signal.throwIfAborted()
        return deps.encode(image, options, source.exif, wanted)
      }),

    developForPrint: (context, maxSide: number) =>
      exporting(context, async session => {
        const { image } = await develop(context, session, { bits: 16, colorSpace: 'display-p3' satisfies OutputSpace, maxSide })
        const { width, height } = image
        const data = image.data as Uint16Array
        context.transfer(data.buffer as ArrayBuffer)
        return { width, height, data }
      }),

    renderThumbnail: (context, job: ThumbnailJob) =>
      inTurn(async () => {
        const source = await deps.read(job.file, (job.file as File).name ?? '')
        return full(source, () => job.setup, async session => {
          const { image } = await session.preview({ maxWidth: job.maxSide, maxHeight: job.maxSide, colorSpace: 'srgb' })
          return deps.jpeg(image)
        })
      }),

    developPhoto: (context, job: DevelopJob) =>
      inTurn(async (): Promise<DevelopResult> => {
        context.signal.throwIfAborted()
        const source = await deps.read(job.file, (job.file as File).name ?? '')
        const wanted = (suggestedEv: number): FilmSetup => {
          if (!job.meter) return job.setup
          const next = structuredClone(job.setup)
          next.recipe.exposure.ev = Math.round(suggestedEv * 6) / 6
          return next
        }
        return full(source, wanted, async (session, configured, suggestedEv) => {
          context.signal.throwIfAborted()
          const { image } = await develop(context, session, { bits: bitsFor(job.options), colorSpace: job.options.colorSpace, maxSide: job.options.maxSide, grain: job.options.grain })
          context.signal.throwIfAborted()
          const small = await session.preview({ maxWidth: THUMBNAIL_SIDE, maxHeight: THUMBNAIL_SIDE, colorSpace: 'srgb' })
          return {
            blob: await deps.encode(image, job.options, source.exif, configured),
            thumbnail: await deps.jpeg(small.image),
            width: image.width,
            height: image.height,
            suggestedEv,
            exif: source.exif,
            warnings: source.warnings,
          }
        })
      }),
  }
}
