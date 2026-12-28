/**
 * A stand-in engine with the same interface, running on the page's canvas: `?fake` in the address, or unit tests. It draws the
 * open picture (or a painted scene for camera files) with a rough film look, so the interface can be built without WebGPU.
 */
import type { FilmSetup, RenderStats } from '@bromsilber/engine/contracts'
import type { SourceExif } from '@bromsilber/engine/types/image'
import type { FrameSettings } from '@bromsilber/engine/types/recipe'
import { decodeScene, loadScene } from '../../../../tools/scenes/load.ts'
import type { EngineClient, ExportOptions } from '../contracts.ts'
import { defaultRecipe, mergeRecipe } from '../stores/recipe.ts'
import { applyLook, fakeCurves, histogramOf, lookOf, noise } from './approximate.ts'
import { abortError, EngineError } from './errors.ts'
import { latestWins } from './latest.ts'
import { isScene, renderNeutral, shrinkSource } from './source.ts'
import type { SourceImage } from '@bromsilber/engine/types/image'
import { writeTiff } from '@bromsilber/engine/export/tiff'
import type { AppEngine, DevelopJob, DisplaySettings } from './types.ts'

type Scene = 'chart' | 'portrait' | 'night' | 'landscape'
type Drawable = HTMLCanvasElement | ImageBitmap

const canvasOf = (width: number, height: number) => {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}
const context = (canvas: HTMLCanvasElement) => canvas.getContext('2d', { willReadFrequently: true })!

/** A painted 3:2 picture for camera files and test pictures. */
export function paintScene(scene: Scene, width = 1500, height = 1000): HTMLCanvasElement {
  const canvas = canvasOf(width, height)
  const c = context(canvas)
  c.scale(canvas.width / 300, canvas.height / 200)
  const fill = (colour: string | CanvasGradient, x: number, y: number, w: number, h: number) => ((c.fillStyle = colour), c.fillRect(x, y, w, h))
  const disc = (colour: string, x: number, y: number, rx: number, ry = rx) => {
    c.fillStyle = colour
    c.beginPath()
    c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
    c.fill()
  }
  const fade = (from: string, to: string, y0: number, y1: number) => {
    const g = c.createLinearGradient(0, y0, 0, y1)
    g.addColorStop(0, from)
    g.addColorStop(1, to)
    return g
  }
  if (scene === 'chart') {
    fill('#777', 0, 0, 300, 200)
    const patches = ['#735244', '#c29682', '#627a9d', '#576c43', '#8580b1', '#67bdaa', '#d67e2c', '#505ba6', '#c15a63', '#5e3c6c', '#9dbc40', '#e0a32e',
      '#383d96', '#469449', '#af363c', '#e7c71f', '#bb5695', '#0885a1', '#f3f3f2', '#c8c8c8', '#a0a0a0', '#7a7a79', '#555', '#343434']
    patches.forEach((p, i) => fill(p, 12 + (i % 6) * 47, 14 + Math.floor(i / 6) * 44, 41, 38))
  } else if (scene === 'night') {
    fill(fade('#070b18', '#1d2338', 0, 200), 0, 0, 300, 200)
    fill('#0b0d12', 0, 120, 300, 80)
    for (let i = 0; i < 60; i++) fill(noise(i, 1, 7) > 0.6 ? '#ffd690' : '#3b3326', 10 + noise(i, 2, 7) * 270, 60 + noise(i, 3, 7) * 90, 5, 4)
    for (const [x, y, colour] of [[52, 118, '#fff3d0'], [160, 96, '#ff6a3c'], [238, 132, '#9fe8ff']] as const) disc(colour, x, y, 6)
  } else if (scene === 'portrait') {
    fill(fade('#8c8f86', '#4d524b', 0, 200), 0, 0, 300, 200)
    disc('#3a2a22', 150, 92, 52, 62)
    disc('#d9a88c', 150, 100, 39, 50)
    disc('#2b1d17', 136, 92, 5, 3)
    disc('#2b1d17', 165, 92, 5, 3)
    disc('#a8564f', 150, 126, 14, 4)
    disc('#7a2f36', 150, 215, 88, 62)
  } else {
    fill(fade('#3f78b8', '#cfe0ea', 0, 115), 0, 0, 300, 200)
    disc('#fff8e4', 228, 44, 14)
    disc('#ffffff', 78, 50, 46, 13)
    c.fillStyle = '#4c6070'
    c.beginPath()
    c.moveTo(0, 132); c.lineTo(66, 74); c.lineTo(128, 124); c.lineTo(188, 86); c.lineTo(300, 138); c.lineTo(300, 200); c.lineTo(0, 200)
    c.fill()
    fill(fade('#7d8a37', '#39451b', 130, 200), 0, 136, 300, 64)
    disc('#b8452f', 96, 160, 12, 9)
    fill('#e9e2d2', 88, 166, 17, 14)
  }
  return canvas
}

/** A scene without film on a canvas, as large as a preview needs it. */
function sceneCanvas(source: SourceImage): HTMLCanvasElement {
  const small = shrinkSource(source, 768)
  const rgba = new Float32Array(small.width * small.height * 4)
  for (let i = 0; i < small.width * small.height; i++) rgba.set((small.data as Float32Array).subarray(i * 3, i * 3 + 3), i * 4)
  const canvas = canvasOf(small.width, small.height)
  const pixels = renderNeutral({ data: rgba, width: small.width, height: small.height }, small, 0, 'srgb') as Uint8ClampedArray<ArrayBuffer>
  context(canvas).putImageData(new ImageData(pixels, small.width, small.height), 0, 0)
  return canvas
}

/** The app's sample scenes without film, so that test pictures look like photographs; painted ones where there is no file. */
const scenes = new Map<Scene, Promise<HTMLCanvasElement>>()
function testPicture(scene: Scene): Promise<HTMLCanvasElement> {
  let picture = scenes.get(scene)
  if (!picture) {
    picture = loadScene(scene, { base: import.meta.env.BASE_URL }).then(sceneCanvas, () => paintScene(scene, 600, 400))
    scenes.set(scene, picture)
  }
  return picture
}

async function decode(file: Blob): Promise<Drawable> {
  try {
    if (await isScene(file)) return sceneCanvas(await decodeScene(await file.arrayBuffer()))
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    return paintScene('landscape')
  }
}

/** Quarter turns, then the crop, as the engine applies them. */
function framed(picture: Drawable, { turns = 0, crop }: FrameSettings): Drawable {
  if (!turns && !crop) return picture
  const sideways = turns % 2 === 1
  const width = sideways ? picture.height : picture.width
  const height = sideways ? picture.width : picture.height
  const { x, y, width: w, height: h } = crop ?? { x: 0, y: 0, width: 1, height: 1 }
  const canvas = canvasOf(width * w, height * h)
  const c = context(canvas)
  c.translate(-x * width + width / 2, -y * height + height / 2)
  c.rotate((turns * Math.PI) / 2)
  c.drawImage(picture, -picture.width / 2, -picture.height / 2)
  return canvas
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new EngineError('memory'))), type, quality))
const toJpeg = (canvas: HTMLCanvasElement, quality = 0.9) => toBlob(canvas, 'image/jpeg', quality)

/** The canvas has 8 bits: deeper files hold the same steps, spread over the wider range. */
function tiffOf(canvas: HTMLCanvasElement, bits: ExportOptions['bits']): Promise<Blob> {
  const { width, height } = canvas
  const rgba = context(canvas).getImageData(0, 0, width, height).data
  const data = bits === 32 ? Float32Array.from(rgba, v => v / 255) : bits === 16 ? Uint16Array.from(rgba, v => v * 257) : rgba
  return writeTiff({ width, height, channels: 4, data }, { deflate: true })
}

function render(picture: Drawable, setup: FilmSetup | undefined, maxWidth: number, maxHeight: number, rect = { x: 0, y: 0, width: 1, height: 1 }): HTMLCanvasElement {
  const sw = picture.width * rect.width, sh = picture.height * rect.height
  const k = Math.min(maxWidth / sw, maxHeight / sh)
  const canvas = canvasOf(sw * k, sh * k)
  const c = context(canvas)
  c.drawImage(picture, picture.width * rect.x, picture.height * rect.y, sw, sh, 0, 0, canvas.width, canvas.height)
  if (!setup) return canvas
  const look = lookOf(setup.film, setup.recipe)
  const pixels = c.getImageData(0, 0, canvas.width, canvas.height)
  applyLook(pixels.data, canvas.width, look, setup.recipe.seed, Math.min(1, canvas.width / rect.width / 1600))
  c.putImageData(pixels, 0, 0)
  if (look.glow > 0.02) {
    // A blurred copy of the brightest parts, screened on top in the colour of halation.
    const small = canvasOf(canvas.width / 8, canvas.height / 8)
    const s = context(small)
    s.filter = 'brightness(0.55) contrast(4) blur(2px)'
    s.drawImage(canvas, 0, 0, small.width, small.height)
    s.filter = 'none'
    s.globalCompositeOperation = 'multiply'
    s.fillStyle = look.monochrome ? '#fff' : '#ff6030'
    s.fillRect(0, 0, small.width, small.height)
    c.globalCompositeOperation = 'screen'
    c.globalAlpha = look.glow
    c.drawImage(small, 0, 0, canvas.width, canvas.height)
    c.globalCompositeOperation = 'source-over'
    c.globalAlpha = 1
  }
  return canvas
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(abortError())
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => (clearTimeout(timer), reject(abortError())), { once: true })
  })

export function createFakeEngine(): AppEngine {
  let picture: Drawable | undefined
  let exif: SourceExif = {}
  let setup: FilmSetup | undefined
  let dragging = false
  let display: DisplaySettings = { colorSpace: 'srgb', dragMaxSide: 960 }
  let lastPixels: Uint8ClampedArray | undefined
  let loads = 0
  const listeners = { rendered: new Set<(r: { stats: RenderStats; draft: boolean }) => void>(), busy: new Set<(b: boolean) => void>() }

  const stats = (from: number): RenderStats => ({ milliseconds: performance.now() - from, crystals: 4.2e9, mode: 'statistical' })

  const preview = latestWins(async (options: Parameters<EngineClient['preview']>[0]) => {
    if (!picture || !setup) return undefined
    const from = performance.now()
    const draft = dragging
    const k = draft && display.dragMaxSide ? Math.min(1, display.dragMaxSide / Math.max(options.maxWidth, options.maxHeight)) : 1
    const neutral = options.view === 'exposure' ? undefined : setup
    const canvas = render(framed(picture, setup.recipe.frame), neutral, options.maxWidth * k, options.maxHeight * k, options.rect)
    lastPixels = context(canvas).getImageData(0, 0, canvas.width, canvas.height).data
    const result = { bitmap: await createImageBitmap(canvas), stats: stats(from) }
    listeners.rendered.forEach(l => l({ stats: result.stats, draft }))
    return result
  }, busy => listeners.busy.forEach(l => l(busy)))

  async function developed(wanted: FilmSetup | undefined, from: Drawable, options: ExportOptions, onProgress: (share: number) => void, signal: AbortSignal) {
    for (let i = 0; i <= 10; i++) {
      await wait(30, signal)
      onProgress(i / 10)
    }
    const source = wanted ? framed(from, wanted.recipe.frame) : from
    const side = options.maxSide ?? Math.max(source.width, source.height)
    return render(source, wanted, side, side)
  }

  return {
    ready: Promise.resolve({ adapter: 'stand-in' }),

    async load(_photoId, file) {
      const ticket = ++loads
      picture = undefined
      const decoded = await decode(file)
      // As in the worker: a newer load wins, however long this one took.
      if (ticket !== loads) throw abortError()
      picture = decoded
      const scene = await isScene(file)
      exif = scene ? {} : { iso: 100, shutterS: 1 / 250, aperture: 5.6 }
      return { width: picture.width, height: picture.height, suggestedEv: scene ? 0 : 0.33, suggestedLamps: scene ? undefined : 4, exif }
    },
    unload() {
      loads++
      picture = undefined
    },
    unconfigure() {
      setup = undefined
    },
    configure(next) {
      setup = structuredClone(next)
    },
    preview,

    async microscope(view) {
      if (!setup) return undefined
      const from = performance.now()
      const canvas = canvasOf(view.outputWidth, view.outputHeight)
      const c = context(canvas)
      c.fillStyle = view.show === 'crystals' ? '#d8cfa8' : '#c9c4bd'
      c.fillRect(0, 0, canvas.width, canvas.height)
      const pxPerUm = canvas.width / view.widthUm
      const count = Math.min(6000, Math.round(view.widthUm * (view.widthUm * canvas.height / canvas.width) * 0.8))
      for (let i = 0; i < count; i++) {
        const developed = noise(i, 3, view.seed) < 0.45
        c.fillStyle = developed ? '#141210' : view.show === 'crystals' ? '#a59552' : 'rgb(120 112 100 / 0.25)'
        c.beginPath()
        c.arc(noise(i, 1, view.seed) * canvas.width, noise(i, 2, view.seed) * canvas.height, Math.max(0.6, (0.2 + noise(i, 4, view.seed) * 0.5) * pxPerUm), 0, Math.PI * 2)
        c.fill()
      }
      return { bitmap: await createImageBitmap(canvas), stats: { ...stats(from), crystals: count, mode: 'explicit' } }
    },

    async original(maxWidth, maxHeight) {
      if (!picture) throw new EngineError('noPhoto')
      return createImageBitmap(render(setup ? framed(picture, setup.recipe.frame) : picture, undefined, maxWidth, maxHeight))
    },

    async sample(film, { scene, width, height, recipe }) {
      const from = scene === 'current' ? picture : await testPicture(scene)
      if (!from) return undefined
      const base = defaultRecipe(film, { seed: 7 })
      const merged = mergeRecipe(base, recipe ?? {}, { film: () => film, papers: [] })
      return createImageBitmap(render(from, { film, recipe: merged }, width, height))
    },

    async curves(film) {
      const wanted = film ?? setup?.film
      if (!wanted) throw new EngineError('noPhoto')
      return fakeCurves(wanted, film ? undefined : setup?.recipe)
    },

    async histogram() {
      return histogramOf(lastPixels ?? new Uint8ClampedArray(4))
    },

    async develop(options, onProgress, signal) {
      if (!picture) throw new EngineError('noPhoto')
      const canvas = await developed(setup, picture, options, onProgress, signal)
      // The file the station announces: a TIFF or PNG must not arrive as a JPEG under that name.
      if (options.format === 'tiff') return tiffOf(canvas, options.bits)
      return options.format === 'png' ? toBlob(canvas, 'image/png') : toJpeg(canvas, options.quality)
    },

    async developForPrint(maxSide, onProgress, signal) {
      if (!picture) throw new EngineError('noPhoto')
      const canvas = await developed(setup, picture, { format: 'tiff', bits: 16, colorSpace: 'display-p3', maxSide }, onProgress, signal)
      const pixels = context(canvas).getImageData(0, 0, canvas.width, canvas.height).data
      const data = new Uint16Array(canvas.width * canvas.height * 3)
      for (let i = 0, o = 0; i < pixels.length; i += 4, o += 3) for (let k = 0; k < 3; k++) data[o + k] = pixels[i + k] * 257
      return { width: canvas.width, height: canvas.height, data }
    },

    async inspect(file) {
      const bitmap = await decode(file)
      const canvas = render(bitmap, undefined, 480, 480)
      return { width: bitmap.width, height: bitmap.height, exif: {}, preview: await toJpeg(canvas) }
    },

    async thumbnail(maxSide) {
      return picture && setup && toJpeg(render(framed(picture, setup.recipe.frame), setup, maxSide, maxSide))
    },

    async renderThumbnail({ file, setup: wanted, maxSide }) {
      return toJpeg(render(framed(await decode(file), wanted.recipe.frame), wanted, maxSide, maxSide))
    },

    idle: () => true,

    async developPhoto(job: DevelopJob, onProgress, signal) {
      const from = await decode(job.file)
      const wanted = structuredClone(job.setup)
      if (job.meter) wanted.recipe.exposure.ev = 0.33
      const canvas = await developed(wanted, from, job.options, onProgress, signal)
      return {
        blob: await toJpeg(canvas, job.options.quality),
        thumbnail: await toJpeg(render(from, wanted, 480, 480)),
        width: canvas.width,
        height: canvas.height,
        suggestedEv: 0.33,
        exif: {},
      }
    },

    setDisplay: next => void (display = { ...next }),
    setDragging: value => void (dragging = value),
    onRendered: l => (listeners.rendered.add(l), () => void listeners.rendered.delete(l)),
    onBusy: l => (listeners.busy.add(l), () => void listeners.busy.delete(l)),
    onError: () => () => {},
    onRestored: () => () => {},
  }
}
