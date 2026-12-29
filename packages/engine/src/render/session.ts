/**
 * One open photo and everything done to it: the screen preview, the microscope and the full development.
 *
 * Work is done one job at a time. A job takes the setup as it is when it starts, so `configure` is safe at any time; a preview that
 * has been overtaken by a newer one is abandoned with an `AbortError`; a full development queues tile by tile, so that previews get
 * in between.
 */
import type {
  DevelopOptions, ExposeParams, FilmCurves, FilmSession, FilmSetup, MicroscopeView, PreviewOptions, Region, RenderStats, LoadedImage,
} from '../contracts.ts'
import { DEVELOP_LIMIT } from '../contracts.ts'
import { encodeTransfer, SPACES } from '../color/spaces.ts'
import { filmCurves } from '../film/curves.ts'
import { suggestEv } from '../film/metering.ts'
import { GpuError, type Field, type Gpu } from '../gpu/gpu.ts'
import { scanners } from '../scan/scanners.ts'
import { frameGeometry, type FrameGeometry, type Rect } from '../source/geometry.ts'
import { heldStops, suggestLamps } from '../source/lamps.ts'
import { buildProxy, type Proxy } from '../source/proxy.ts'
import { SourceTiles } from '../source/tiles.ts'
import { crystalsPerUm2 } from '../stages/crystal-wgsl.ts'
import { resolveMode, type CrystalMode } from '../stages/crystals.ts'
import { microscopeBytes, microscopeLayout } from '../stages/microscope.ts'
import type { OutputImage, OutputSpace, SourceImage } from '../types/image.ts'
import { Pipeline, Slots, type Coarse } from './pipeline.ts'
import { createPlan, exposeParams, luminanceOf, shutterOf, type Plan } from './plan.ts'
import { copyRect, resample } from './resample.ts'
import { apronFor, cut, type Tile } from './tiles.ts'
import { layersToXyz, type LayerView } from './views.ts'

/** Crystals per tile: about 0.05 s on a desktop card, up to a second on a phone. */
const TILE_CRYSTALS = 2 ** 28

export interface SessionOptions {
  /**
   * Longest side of the pieces a full-resolution picture is computed in; other large jobs go in bands of about tileSize² pixels.
   * Smaller needs less memory and more time.
   */
  tileSize?: number
}

/** Longest side of the copy of the frame that metering, halation and the developer bath work on. */
const PROXY_SIDE = 2048
/** The widest scanner optics. Margins are made for it, so that choosing another scanner does not develop the film again. */
const SCANNER_BLUR_UM = Math.max(...scanners.map(s => s.blurUm))
/** Returned light is faint: the halation view shows it three stops brighter than the exposure view. */
const HALATION_BOOST = 8

const superseded = () => new DOMException('A newer preview replaced this one', 'AbortError')

/** A loaded photo with what has been derived from it for one crop. */
interface Picture {
  id: number
  source: SourceImage
  /** Undefined for camera files, see source/lamps.ts. */
  suggestedLamps?: number
  proxy?: { key: string; data: Proxy; field: Field }
  tiles?: { key: string; reader: SourceTiles }
}

/** A plan applied to a picture: the geometry and light of this photo on this film. */
interface Scene {
  plan: Plan
  picture: Picture
  geometry: FrameGeometry
  params: ExposeParams
  /** Identifies the exposure of the frame: picture, crop and everything between camera values and light on the film. */
  key: string
}

const cropKey = ({ plan }: Pick<Scene, 'plan'>): string => JSON.stringify([plan.setup.recipe.frame.crop, plan.setup.recipe.frame.turns ?? 0])

class Session implements FilmSession {
  private gpu: Gpu
  private pipeline: Pipeline
  private tileSize: number
  private tail: Promise<unknown> = Promise.resolve()
  private plan: Plan | undefined
  private picture: Picture | undefined
  private pictures = 0
  /** Coarse products and the negative of the last preview. */
  private slots: Slots
  private latest = 0
  private shown: OutputImage | undefined
  private disposed = false

  constructor(gpu: Gpu, { tileSize = 1024 }: SessionOptions) {
    this.gpu = gpu
    this.pipeline = new Pipeline(gpu)
    this.slots = new Slots(gpu)
    this.tileSize = tileSize
  }

  /** Run after everything asked before has finished. */
  private queue<T>(job: () => T | Promise<T>): Promise<T> {
    const result = this.tail.then(async () => {
      if (this.disposed) throw new Error('The session has been disposed')
      const failures = this.gpu.failures
      const value = await job()
      this.gpu.soundSince(failures)
      return value
    })
    this.tail = result.catch(error => {
      if (error instanceof GpuError) this.discard()
    })
    return result
  }

  load(source: SourceImage): Promise<LoadedImage> {
    this.latest++
    return this.queue(() => {
      const samples = source.width * source.height * (source.layout === 'rgb' ? 3 : 1)
      if (!(samples > 0) || source.data.length !== samples) throw new Error(`${source.width}×${source.height} ${source.layout} picture with ${source.data.length} values`)
      this.forget()
      const suggestedLamps = suggestLamps(source)
      const picture: Picture = { id: ++this.pictures, source, suggestedLamps }
      this.picture = picture
      const turned = source.orientation >= 5
      const crop = this.plan?.setup.recipe.frame
      const geometry = frameGeometry(source, crop ?? { format: '35mm' })
      const { data } = this.proxyOf(picture, geometry, JSON.stringify([crop?.crop, crop?.turns ?? 0]))
      return {
        width: turned ? source.height : source.width,
        height: turned ? source.width : source.height,
        suggestedEv: source.finished ? 0 : suggestEv(luminanceOf(data.data, source), this.plan?.film.reversal),
        suggestedLamps,
        ...(source.headroom ? { heldStops: heldStops(source) } : {}),
      }
    })
  }

  configure(setup: FilmSetup): void {
    // A copy: the caller may go on changing its objects while we render.
    const copy = structuredClone(setup)
    this.plan = createPlan(copy, shutterOf(copy, this.picture?.source), this.plan)
  }

  private configured(): Plan {
    if (!this.plan) throw new Error('No film: call configure first')
    return this.plan
  }

  private forget(): void {
    this.slots.clear()
    // Uploaded in one piece for this photo: not for the pool, whose uploads would only pile up.
    this.picture?.proxy?.field.buffer.destroy()
    this.picture = undefined
    this.shown = undefined
  }

  /** Forget everything computed for the photo: after a failure none of it can be trusted. */
  private discard(): void {
    this.slots.clear()
    this.gpu.release(this.picture?.proxy?.field)
    if (this.picture) this.picture.proxy = this.picture.tiles = undefined
    this.gpu.trim()
  }

  private proxyOf(picture: Picture, geometry: FrameGeometry, key: string): { data: Proxy; field: Field } {
    if (picture.proxy?.key !== key) {
      const data = buildProxy(picture.source, geometry, PROXY_SIDE)
      picture.proxy?.field.buffer.destroy()
      picture.proxy = { key, data, field: this.gpu.upload(data.data, data.width, data.height) }
    }
    return picture.proxy
  }

  private tilesOf(scene: Scene): SourceTiles {
    const { picture, geometry } = scene
    const key = cropKey(scene)
    if (picture.tiles?.key !== key) picture.tiles = { key, reader: new SourceTiles(this.gpu, picture.source, geometry) }
    return picture.tiles.reader
  }

  private scene(plan: Plan): Scene {
    const picture = this.picture
    if (!picture) throw new Error('No photo: call load first')
    // The camera's exposure time is part of the film's behaviour (reciprocity), and it is only known now.
    const shutter = shutterOf(plan.setup, picture.source)
    const fitting = plan.shutterS === shutter ? plan : createPlan(plan.setup, shutter, plan)
    if (plan === this.plan) this.plan = fitting
    const { setup, film } = fitting
    const geometry = frameGeometry(picture.source, setup.recipe.frame)
    const params = exposeParams(fitting, picture.source, picture.suggestedLamps)
    const { frameWidth, frameHeight, umPerPixel, map } = geometry
    const key = JSON.stringify([
      picture.id, frameWidth, frameHeight, umPerPixel, map, params.toXyz, params.gain, params.vignetteStops, params.lamps,
      film.stock.emulsions.map(e => [e.lane, e.sensitivity]), film.stock.balanceKelvin, setup.recipe.exposure.filterId,
    ])
    return { plan: fitting, picture, geometry, params, key }
  }

  private coarse(scene: Scene, slots: Slots): Coarse {
    const { geometry, picture, plan, params, key } = scene
    const { frameWidth, frameHeight, umPerPixel } = geometry
    const { data, field } = this.proxyOf(picture, geometry, cropKey(scene))
    const region = { frameWidth, frameHeight, x: 0, y: 0, scale: data.scale, umPerPixel }
    return this.pipeline.coarse(slots, key, () => field, region, plan, params)
  }

  /* ---------------------------------------------------------------- preview */

  preview(options: PreviewOptions): Promise<{ image: OutputImage; stats: RenderStats }> {
    const plan = this.plan
    const ticket = ++this.latest
    const current = async () => {
      // Let the GPU catch up first: this is where a newer request can get a word in.
      await this.gpu.device.queue.onSubmittedWorkDone()
      if (ticket !== this.latest) throw superseded()
    }
    return this.queue(async () => {
      const start = performance.now()
      if (ticket !== this.latest) throw superseded()
      const scene = this.scene(plan ?? this.configured())
      const window = windowOf(scene.geometry, options)
      const coarse = this.coarse(scene, this.slots)
      await current()

      const view = options.view ?? 'final'
      const margin = window.scale <= 1
        // Only the output stage still looks at neighbours; the tiles bring their own apron.
        ? Math.ceil((4.5 * SCANNER_BLUR_UM) / scene.geometry.umPerPixel) + 1
        : apronFor(scene.plan.film, window.scale * scene.geometry.umPerPixel, SCANNER_BLUR_UM)
      const field = fieldFor(scene.geometry, window, margin)
      // Single crystals where they can be told from their statistics. In a pixel of a small photo, or of a large film, there are too many of
      // them for that, and a view of it would mean billions: the microscope and the finished file still draw every one.
      const mode = options.grain === 'off' ? 'mean' : resolveMode(scene.plan.film, field.region, 'auto')
      const xyz = view === 'bath'
        ? this.bathView(scene, coarse, field)
        : view === 'exposure' || view === 'halation'
          ? await this.lightView(scene, coarse, field, view)
          : await this.finalView(scene, coarse, field, view, mode, current)

      const space: OutputSpace = options.colorSpace ?? 'srgb'
      const data = await this.present(xyz, window, field, space, scene.plan.setup.recipe.seed)
      await current()
      const image: OutputImage = { width: window.width, height: window.height, channels: 4, data, colorSpace: space }
      this.shown = image
      const stats = this.stats(scene, window.rw * window.rh, field.region, mode, start)
      return { image, stats }
    })
  }

  private stats({ plan, geometry }: Scene, pixels: number, region: Region, mode: CrystalMode, start: number): RenderStats {
    return {
      milliseconds: performance.now() - start,
      crystals: crystalsPerUm2(plan.film) * pixels * geometry.umPerPixel ** 2,
      mode: resolveMode(plan.film, region, mode) === 'explicit' ? 'explicit' : 'statistical',
    }
  }

  /** The finished picture or the film itself for the field of a preview. The negative behind them is kept for the next call. */
  private async finalView(scene: Scene, coarse: Coarse, { region, width, height }: PreviewField, view: 'final' | 'negative', mode: CrystalMode, current: () => Promise<void>): Promise<Field> {
    const { plan, key } = scene
    // The scanner's spot is part of it: it averages the grain of a picture made smaller.
    const spotUm = plan.output.mode === 'scan' ? plan.output.program.blurUm : 0
    const negativeKey = JSON.stringify([key, plan.filmKey, plan.setup.recipe.seed, mode, region.x, region.y, region.scale, width, height, spotUm])
    let amount = this.slots.find('negative', negativeKey)
    if (!amount) {
      this.slots.drop('negative')
      const made = region.scale === 1
        ? await this.assemble(scene, coarse, { x: region.x, y: region.y, width, height }, mode, current)
        : this.fromSmall(scene, coarse, region, width, height, mode)
      amount = this.slots.get('negative', negativeKey, () => made)
    }
    return view === 'negative' ? this.pipeline.lightbox(amount, plan) : this.pipeline.output(amount, region, plan)
  }

  /** Below full resolution: the negative from a smaller version of the photo, with the film at the matching pitch. */
  private fromSmall(scene: Scene, coarse: Coarse, region: Region, width: number, height: number, mode: CrystalMode): Field {
    const rgb = this.smallRgb(scene, region, width, height)
    const amount = this.pipeline.negative(rgb, region, scene.plan, scene.params, coarse, mode)
    this.gpu.release(rgb)
    return amount
  }

  /** Camera RGB of a field whose pixels are `region.scale` > 1 negative pixels wide. */
  private smallRgb(scene: Scene, region: Region, width: number, height: number): Field {
    const { picture, geometry } = scene
    const { x, y, scale } = region
    const proxy = this.proxyOf(picture, geometry, cropKey(scene))
    const bayer = picture.source.layout === 'bayer'
    const block = bayer ? 2 * Math.floor(scale / 2) : Math.floor(scale)
    const average = (src: Field, left: number, top: number, size: number) =>
      this.pipeline.submit(enc => resample(this.gpu, enc, src, width, height, { offset: [(x - left) / size, (y - top) / size], step: [scale / size, scale / size], filter: 'area' }))

    if (scale >= proxy.data.scale) return average(proxy.field, 0, 0, proxy.data.scale)

    // Zoomed in further than the copy of the frame resolves: average the sensor samples of this part, …
    if (block >= 1) {
      const area = blockArea(geometry, region, width, height, block)
      const { map } = geometry
      const part = {
        ...geometry, frameWidth: area.width, frameHeight: area.height,
        map: { ...map, x0: map.x0 + map.xx * area.x + map.xy * area.y, y0: map.y0 + map.yx * area.x + map.yy * area.y },
      }
      const data = buildProxy(picture.source, part, Math.ceil(Math.max(area.width, area.height) / block))
      const uploaded = this.gpu.upload(data.data, data.width, data.height)
      const rgb = average(uploaded, area.x, area.y, data.scale)
      uploaded.buffer.destroy()
      return rgb
    }
    // … or, less than two sensor pixels per output pixel on a Bayer sensor, demosaic them first.
    return this.demosaiced(scene, region, width, height)
  }

  /** Area average of the demosaiced sensor data, band by band: up to four sensor pixels stand behind every pixel of the field. */
  private demosaiced(scene: Scene, { x, y, scale }: Region, width: number, height: number): Field {
    const out = this.gpu.field(width, height)
    const rows = Math.max(1, Math.floor(this.tileSize ** 2 / (width * scale * scale)))
    const left = Math.floor(x)
    for (let first = 0; first < height; first += rows) {
      const count = Math.min(rows, height - first)
      const from = y + first * scale
      const top = Math.floor(from)
      const area = { x: left, y: top, width: Math.ceil(x + width * scale) - left, height: Math.ceil(from + count * scale) - top }
      const full = this.pipeline.submit(enc => this.tilesOf(scene).encode(enc, area))
      this.pipeline.submit(enc => {
        const band = resample(this.gpu, enc, full, width, count, { offset: [x - left, from - top], step: [scale, scale], filter: 'area' })
        copyRect(enc, band, 0, 0, out, 0, first, width, count)
        this.gpu.release(band)
      })
      this.gpu.release(full)
    }
    return out
  }

  /**
   * Side of a tile: small enough that one submit simulates at most TILE_CRYSTALS. Windows resets a graphics card that is busy for
   * more than two seconds, and phones freeze.
   */
  private sideFor(scene: Scene, mode: CrystalMode): number {
    if (mode !== 'explicit') return this.tileSize
    const perPixel = crystalsPerUm2(scene.plan.film) * scene.geometry.umPerPixel ** 2
    return Math.min(this.tileSize, Math.max(256, 64 * Math.floor(Math.sqrt(TILE_CRYSTALS / perPixel) / 64)))
  }

  /** Full resolution: the negative of `rect` (negative pixels) put together from tiles of the real sensor data. */
  private async assemble(scene: Scene, coarse: Coarse, rect: Rect, mode: CrystalMode, current: () => Promise<void>): Promise<Field> {
    const out = this.gpu.field(rect.width, rect.height)
    const apron = apronFor(scene.plan.film, scene.geometry.umPerPixel, SCANNER_BLUR_UM)
    try {
      for (const tile of cut(rect, this.sideFor(scene, mode), apron)) {
        const { amount } = this.tileNegative(scene, coarse, tile, mode)
        const { inner, outer } = tile
        this.pipeline.submit(enc => copyRect(enc, amount, inner.x - outer.x, inner.y - outer.y, out, inner.x - rect.x, inner.y - rect.y, inner.width, inner.height))
        this.gpu.release(amount)
        await current()
      }
    } catch (error) {
      this.gpu.release(out)
      throw error
    }
    return out
  }

  private tileNegative(scene: Scene, coarse: Coarse, { outer }: Tile, mode: CrystalMode): { amount: Field; region: Region } {
    const { frameWidth, frameHeight, umPerPixel } = scene.geometry
    const region = { frameWidth, frameHeight, x: outer.x, y: outer.y, scale: 1, umPerPixel }
    const rgb = this.pipeline.submit(enc => this.tilesOf(scene).encode(enc, outer))
    const amount = this.pipeline.negative(rgb, region, scene.plan, scene.params, coarse, mode)
    this.gpu.release(rgb)
    return { amount, region }
  }

  /** The light on the film, or only what halation adds to it. */
  private async lightView(scene: Scene, coarse: Coarse, { region, width, height }: PreviewField, view: 'exposure' | 'halation'): Promise<Field> {
    const { plan, params } = scene
    let light: Field
    if (view === 'halation') light = this.pipeline.halo(width, height, region, plan, coarse)
    else {
      const rgb = region.scale === 1
        ? this.pipeline.submit(enc => this.tilesOf(scene).encode(enc, { x: region.x, y: region.y, width, height }))
        : this.smallRgb(scene, region, width, height)
      light = this.pipeline.light(rgb, region, plan, params, coarse)
      this.gpu.release(rgb)
    }
    const scale = ((view === 'halation' ? HALATION_BOOST : 1) * 0.18) / plan.film.midExposure
    return this.layers(light, { kind: 'exposure', scale, monochrome: plan.film.stock.kind.startsWith('bw') })
  }

  /** Development time per lane over the frame, which the bath computes on the coarse grid. */
  private bathView(scene: Scene, coarse: Coarse, { region, width, height }: PreviewField): Field {
    const size = coarse.region.scale
    const tau = this.pipeline.submit(enc => resample(this.gpu, enc, coarse.bath, width, height, {
      offset: [region.x / size, region.y / size], step: [region.scale / size, region.scale / size], filter: 'linear',
    }))
    return this.layers(tau, { kind: 'time', monochrome: scene.plan.film.stock.kind.startsWith('bw') })
  }

  private layers(value: Field, view: LayerView): Field {
    const xyz = this.pipeline.submit(enc => layersToXyz(this.gpu, enc, value, view))
    this.gpu.release(value)
    return xyz
  }

  /** Cut the window out of the field, magnify it if asked for, and encode it for the screen. Releases `xyz`. */
  private async present(xyz: Field, window: Window, field: PreviewField, space: OutputSpace, seed: number): Promise<Uint8ClampedArray> {
    const { width, height, scale } = window
    const step = scale <= 1 ? scale : 1
    const offset: [number, number] = scale <= 1 ? [window.x - field.region.x, window.y - field.region.y] : [field.margin, field.margin]
    const filter = step === 1 && Number.isInteger(offset[0]) && Number.isInteger(offset[1]) ? 'nearest' : step > 1 / 3 ? 'linear' : 'nearest'
    const origin: [number, number] = [Math.round(window.x / scale), Math.round(window.y / scale)]
    const pixels = this.pipeline.submit(enc => {
      const shown = resample(this.gpu, enc, xyz, width, height, { offset, step: [step, step], filter })
      const encoded = this.pipeline.encode.encode(enc, shown, { space, bits: 8, seed, origin })
      this.gpu.release(shown)
      return encoded
    })
    this.gpu.release(xyz)
    const data = new Uint8ClampedArray(await this.gpu.readBuffer(pixels, width * height * 4))
    pixels.destroy()
    return data
  }

  /* ---------------------------------------------------------------- microscope */

  microscope(view: MicroscopeView): Promise<{ image: OutputImage; stats: RenderStats }> {
    const plan = this.plan
    return this.queue(async () => {
      const start = performance.now()
      const scene = this.scene(plan ?? this.configured())
      const { film } = scene.plan
      const { frameWidth, frameHeight, umPerPixel } = scene.geometry
      const coarse = this.coarse(scene, this.slots)
      // A phone's screen can ask for more than its graphics processor takes in one buffer (128 MiB without asking for more):
      // then the view is computed with fewer pixels and magnified to the size asked for.
      const { maxBufferSize, maxStorageBufferBindingSize } = this.gpu.device.limits
      let shot = view
      while (microscopeBytes(film, shot) > Math.min(maxBufferSize, maxStorageBufferBindingSize)) {
        shot = { ...shot, outputWidth: Math.floor(shot.outputWidth * 0.9), outputHeight: Math.floor(shot.outputHeight * 0.9) }
      }
      const heightUm = (view.widthUm * view.outputHeight) / view.outputWidth
      // Every negative pixel whose crystals can reach into the view, and the surroundings development needs.
      const around = microscopeLayout(film, shot).marginUm / umPerPixel + apronFor(film, umPerPixel, 0)
      const x = Math.floor((view.centerXUm - view.widthUm / 2) / umPerPixel - around)
      const y = Math.floor((view.centerYUm - heightUm / 2) / umPerPixel - around)
      const width = Math.ceil((view.centerXUm + view.widthUm / 2) / umPerPixel + around) - x
      const height = Math.ceil((view.centerYUm + heightUm / 2) / umPerPixel + around) - y
      const region = { frameWidth, frameHeight, x, y, scale: 1, umPerPixel }

      const rgb = this.pipeline.submit(enc => this.tilesOf(scene).encode(enc, { x, y, width, height }))
      const light = this.pipeline.light(rgb, region, scene.plan, scene.params, coarse)
      this.gpu.release(rgb)
      const developed = this.pipeline.developed(light, region, scene.plan, coarse)
      const linear = this.pipeline.submit(enc => this.pipeline.microscope.encode(enc, light, developed, region, film, shot))
      this.gpu.release(light, developed)
      const values = await this.gpu.read(linear)
      this.gpu.release(linear)

      const data = screenPixels(values, shot, view)
      const image: OutputImage = { width: view.outputWidth, height: view.outputHeight, channels: 4, data, colorSpace: 'srgb' }
      const crystals = crystalsPerUm2(film) * view.widthUm * heightUm
      return { image, stats: { milliseconds: performance.now() - start, crystals, mode: 'explicit' } }
    })
  }

  /* ---------------------------------------------------------------- full development */

  async develop(options: DevelopOptions): Promise<{ image: OutputImage; stats: RenderStats }> {
    const { colorSpace, bits, maxSide, onProgress, signal } = options
    const plan = this.plan
    const start = performance.now()
    const slots = new Slots(this.gpu)
    // Between the steps of a development other sessions read, and may be told of a failure of ours.
    const failures = this.gpu.failures
    try {
      const { scene, coarse } = await this.queue(() => {
        signal?.throwIfAborted()
        const scene = this.scene(plan ?? this.configured())
        return { scene, coarse: this.coarse(scene, slots) }
      })
      // The tiles must come from the crop this job started with, whatever the previews show meanwhile.
      const reader = new SourceTiles(this.gpu, scene.picture.source, scene.geometry)
      const own = { ...scene, picture: { ...scene.picture, tiles: { key: cropKey(scene), reader } } }

      const { frameWidth, frameHeight, umPerPixel } = scene.geometry
      const shrink = maxSide ? Math.min(1, maxSide / Math.max(frameWidth, frameHeight)) : 1
      const width = Math.max(1, Math.round(frameWidth * shrink))
      const height = Math.max(1, Math.round(frameHeight * shrink))
      const smaller = width < frameWidth || height < frameHeight
      const result = allocate(width, height, bits)
      const sums = smaller ? new AreaAverage(frameWidth, frameHeight, width, height) : undefined
      const { output, film } = scene.plan
      const mode = options.grain === 'fast' ? 'statistical' : resolveMode(film, { scale: 1, umPerPixel }, 'auto', DEVELOP_LIMIT) as 'explicit' | 'statistical'
      const tiles = cut({ x: 0, y: 0, width: frameWidth, height: frameHeight }, this.sideFor(scene, mode), apronFor(film, umPerPixel, output.mode === 'scan' ? output.program.blurUm : 0))
      const seed = scene.plan.setup.recipe.seed

      for (const [index, tile] of tiles.entries()) {
        await this.queue(async () => {
          signal?.throwIfAborted()
          const { amount, region } = this.tileNegative(own, coarse, tile, mode)
          const xyz = this.pipeline.output(amount, region, own.plan)
          this.gpu.release(amount)
          const { inner, outer } = tile
          const part = this.gpu.field(inner.width, inner.height)
          this.pipeline.submit(enc => copyRect(enc, xyz, inner.x - outer.x, inner.y - outer.y, part, 0, 0, inner.width, inner.height))
          this.gpu.release(xyz)
          if (sums) sums.add(await this.gpu.read(part), inner)
          else await this.write(result, width, part, inner.x, inner.y, colorSpace, seed)
          this.gpu.release(part)
          await this.gpu.device.queue.onSubmittedWorkDone()
        })
        onProgress?.(index + 1, tiles.length)
      }

      if (sums) {
        const rows = Math.max(1, Math.floor(this.tileSize ** 2 / width))
        for (let y = 0; y < height; y += rows) {
          await this.queue(async () => {
            signal?.throwIfAborted()
            const band = this.gpu.upload(sums.rows(y, Math.min(rows, height - y)), width, Math.min(rows, height - y))
            await this.write(result, width, band, 0, y, colorSpace, seed)
            band.buffer.destroy()
          })
        }
      }
      signal?.throwIfAborted()
      this.gpu.soundSince(failures)
      const image: OutputImage = { width, height, channels: bits === 8 ? 4 : 3, data: result, colorSpace }
      const crystals = crystalsPerUm2(film) * frameWidth * frameHeight * umPerPixel ** 2
      return { image, stats: { milliseconds: performance.now() - start, crystals, mode } }
    } finally {
      slots.clear()
      // Tile-sized buffers are of no further use; give the memory back.
      this.gpu.trim()
    }
  }

  /** Encode an XYZ field and put it into the picture at (x, y). */
  private async write(into: OutputImage['data'], pictureWidth: number, xyz: Field, x: number, y: number, space: OutputSpace, seed: number): Promise<void> {
    const { width, height } = xyz
    const channels = into instanceof Uint8ClampedArray ? 4 : 3
    let pixels: ArrayLike<number> & { subarray(from: number, to: number): ArrayLike<number> }
    if (into instanceof Float32Array) {
      const linear = this.pipeline.submit(enc => this.pipeline.encode.linear(enc, xyz, space))
      pixels = await this.gpu.read(linear)
      this.gpu.release(linear)
    } else {
      const bits = into instanceof Uint16Array ? 16 : 8
      const encoded = this.pipeline.submit(enc => this.pipeline.encode.encode(enc, xyz, { space, bits, seed, origin: [x, y] }))
      const bytes = await this.gpu.readBuffer(encoded, width * height * (bits / 2))
      pixels = bits === 16 ? new Uint16Array(bytes) : new Uint8ClampedArray(bytes)
      encoded.destroy()
    }
    for (let row = 0; row < height; row++) {
      let to = ((y + row) * pictureWidth + x) * channels
      let from = row * width * 4
      if (channels === 4) into.set(pixels.subarray(from, from + width * 4), to)
      else for (let i = 0; i < width; i++, from += 4, to += 3) { into[to] = pixels[from]; into[to + 1] = pixels[from + 1]; into[to + 2] = pixels[from + 2] }
    }
  }

  /* ---------------------------------------------------------------- numbers */

  curves(): FilmCurves {
    const { film, setup } = this.configured()
    return filmCurves(film, setup.recipe.frame.format)
  }

  histogram(): Promise<{ bins: Uint32Array; clippedLow: number; clippedHigh: number }> {
    return this.queue(() => {
      const bins = new Uint32Array(256)
      let low = 0
      let high = 0
      const data = this.shown?.data ?? new Uint8ClampedArray(0)
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
        bins[Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)]++
        if (r === 0 && g === 0 && b === 0) low++
        if (r === 255 || g === 255 || b === 255) high++
      }
      const pixels = Math.max(1, data.length / 4)
      return { bins, clippedLow: low / pixels, clippedHigh: high / pixels }
    })
  }

  dispose(): void {
    if (this.disposed) return
    this.latest++
    this.tail = this.tail.then(() => this.forget())
    this.disposed = true
  }
}

/** Linear RGBA of the microscope → sRGB bytes of the size asked for, bilinear where it was computed smaller. */
function screenPixels(values: Float32Array, from: MicroscopeView, to: MicroscopeView): Uint8ClampedArray {
  const { outputWidth: width, outputHeight: height } = to
  const [w, h] = [from.outputWidth, from.outputHeight]
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0, i = 0; y < height; y++) {
    const v = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / height - 0.5))
    const top = Math.floor(v)
    const below = Math.min(h - 1, top + 1)
    for (let x = 0; x < width; x++) {
      const u = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / width - 0.5))
      const left = Math.floor(u)
      const right = Math.min(w - 1, left + 1)
      for (let c = 0; c < 4; c++, i++) {
        const upper = values[4 * (top * w + left) + c] * (1 - u + left) + values[4 * (top * w + right) + c] * (u - left)
        const lower = values[4 * (below * w + left) + c] * (1 - u + left) + values[4 * (below * w + right) + c] * (u - left)
        data[i] = c === 3 ? 255 : Math.round(255 * encodeTransfer(SPACES.srgb.trc, upper * (1 - v + top) + lower * (v - top)))
      }
    }
  }
  return data
}

/* ------------------------------------------------------------------ geometry of a preview */

/** The part of the negative a preview shows and the size of the picture of it. */
interface Window {
  /** Left and top edge and size in negative pixels. */
  x: number
  y: number
  rw: number
  rh: number
  /** Output pixels. */
  width: number
  height: number
  /** Negative pixels per output pixel; below 1 the picture is magnified. */
  scale: number
}

function windowOf({ frameWidth, frameHeight }: FrameGeometry, { rect = { x: 0, y: 0, width: 1, height: 1 }, maxWidth, maxHeight }: PreviewOptions): Window {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
  const rw = clamp(rect.width * frameWidth, 1, frameWidth)
  const rh = clamp(rect.height * frameHeight, 1, frameHeight)
  const k = Math.min(maxWidth / rw, maxHeight / rh)
  const width = Math.max(1, Math.round(rw * k))
  const height = Math.max(1, Math.round(rh * k))
  let scale = rw / width
  let x = clamp(rect.x * frameWidth, 0, frameWidth - rw)
  let y = clamp(rect.y * frameHeight, 0, frameHeight - rh)
  // At 1:1 an output pixel is a negative pixel, not a mixture of two.
  if (Math.abs(scale - 1) < 1e-3) { scale = 1; x = Math.round(x); y = Math.round(y) }
  return { x, y, rw, rh, width, height, scale }
}

/** The field that is computed for a window: the window plus a margin, at full resolution or at the pitch of the output. */
interface PreviewField {
  region: Region
  width: number
  height: number
  margin: number
}

function fieldFor({ frameWidth, frameHeight, umPerPixel }: FrameGeometry, window: Window, margin: number): PreviewField {
  const { x, y, scale } = window
  const frame = { frameWidth, frameHeight, umPerPixel }
  if (scale <= 1) {
    const left = Math.floor(x) - margin
    const top = Math.floor(y) - margin
    // The small constant keeps a window that ends on a pixel edge from asking for one more.
    const width = Math.ceil(x + window.width * scale - 1e-6) + margin - left
    const height = Math.ceil(y + window.height * scale - 1e-6) + margin - top
    return { region: { ...frame, x: left, y: top, scale: 1 }, width, height, margin }
  }
  // Snapped to the output grid, so that the grain stays where it is while the picture is dragged.
  const region = { ...frame, x: (Math.round(x / scale) - margin) * scale, y: (Math.round(y / scale) - margin) * scale, scale }
  return { region, width: window.width + 2 * margin, height: window.height + 2 * margin, margin }
}

/** Whole blocks of sensor pixels that cover a field, as far as the frame has them. */
function blockArea({ frameWidth, frameHeight }: FrameGeometry, { x, y, scale }: Region, width: number, height: number, block: number): Rect {
  const along = (start: number, length: number, frame: number): [number, number] => {
    const from = Math.max(0, Math.floor(start / block)) * block
    const to = Math.min(Math.floor(frame / block), Math.ceil((start + length) / block)) * block
    return [from, to - from]
  }
  const [left, w] = along(x, width * scale, frameWidth)
  const [top, h] = along(y, height * scale, frameHeight)
  return { x: left, y: top, width: w, height: h }
}

/* ------------------------------------------------------------------ full-resolution results */

function allocate(width: number, height: number, bits: 8 | 16 | 32): Uint8ClampedArray | Uint16Array | Float32Array {
  if (bits === 8) return new Uint8ClampedArray(width * height * 4)
  return bits === 16 ? new Uint16Array(width * height * 3) : new Float32Array(width * height * 3)
}

/**
 * Exact area average of a picture that arrives in pieces. In units of 1/(width·height of the output) every pixel edge of both
 * pictures is a whole number, so the shares are exact and the pieces need no overlap.
 */
class AreaAverage {
  private sum: Float32Array
  private from: [number, number]
  private to: [number, number]

  constructor(fromWidth: number, fromHeight: number, toWidth: number, toHeight: number) {
    this.from = [fromWidth, fromHeight]
    this.to = [toWidth, toHeight]
    this.sum = new Float32Array(toWidth * toHeight * 3)
  }

  /** `pixels` are RGBA (or XYZ1) of the source rectangle `rect`. */
  add(pixels: Float32Array, rect: Rect): void {
    const [fromW, fromH] = this.from
    const [toW, toH] = this.to
    // Output pixel a source pixel starts in, its share there, and the share that spills into the next one.
    const split = (p: number, from: number, to: number): [number, number, number] => {
      const first = Math.floor((p * to) / from)
      const inside = Math.min((p + 1) * to, (first + 1) * from) - p * to
      return [first, inside / from, (to - inside) / from]
    }
    const columns = Array.from({ length: rect.width }, (_, i) => split(rect.x + i, fromW, toW))
    for (let j = 0; j < rect.height; j++) {
      const [row, here, below] = split(rect.y + j, fromH, toH)
      for (let i = 0; i < rect.width; i++) {
        const [column, left, right] = columns[i]
        for (let c = 0; c < 3; c++) {
          const v = pixels[4 * (j * rect.width + i) + c]
          const at = 3 * (row * toW + column) + c
          this.sum[at] += v * left * here
          if (right > 0) this.sum[at + 3] += v * right * here
          if (below > 0) {
            this.sum[at + 3 * toW] += v * left * below
            if (right > 0) this.sum[at + 3 * toW + 3] += v * right * below
          }
        }
      }
    }
  }

  /** Rows of the result as RGBA, alpha 1. */
  rows(first: number, count: number): Float32Array {
    const width = this.to[0]
    const out = new Float32Array(width * count * 4).fill(1)
    for (let i = 0; i < width * count; i++) out.set(this.sum.subarray(3 * (first * width + i), 3 * (first * width + i) + 3), 4 * i)
    return out
  }
}

/** A film session on this GPU, one photo at a time. */
export function createSession(gpu: Gpu, options: SessionOptions = {}): FilmSession {
  return new Session(gpu, options)
}
