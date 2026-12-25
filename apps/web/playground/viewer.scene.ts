/**
 * Stand-in engine for the viewer's playground: a painted harbour of 6000 × 4000 px that can be rendered at any crop, and
 * crystals drawn from the real film data. It imitates what the engine shows, not how it computes it.
 */
import type { FilmSetup, MicroscopeView, PreviewView, RenderStats } from '@bromsilber/engine/contracts'
import type { Emulsion, FilmStock } from '@bromsilber/engine/types/film'
import { imageSwatch } from '../src/components/viewer/crystals.ts'
import { createFakeEngine } from '../src/engine/fake.ts'
import type { AppEngine } from '../src/engine/types.ts'

export const SIZE = { width: 6000, height: 4000 }
const UM_PER_PIXEL = 6

/** Deterministic 0..1 from integers. */
function hash(a: number, b: number, c = 0): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c + 0x165667b1, 0x27d4eb2f)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}

/** The scene, in image pixels. */
function paint(c: CanvasRenderingContext2D) {
  const gradient = (y0: number, y1: number, stops: string[]) => {
    const g = c.createLinearGradient(0, y0, 0, y1)
    stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s))
    return g
  }
  const rect = (fill: string | CanvasGradient, x: number, y: number, w: number, h: number) => ((c.fillStyle = fill), c.fillRect(x, y, w, h))
  const disc = (fill: string | CanvasGradient, x: number, y: number, r: number) => {
    c.fillStyle = fill
    c.beginPath()
    c.arc(x, y, r, 0, Math.PI * 2)
    c.fill()
  }
  const line = (stroke: string, width: number, points: number[]) => {
    c.strokeStyle = stroke
    c.lineWidth = width
    c.beginPath()
    c.moveTo(points[0], points[1])
    for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1])
    c.stroke()
  }

  rect(gradient(0, 2500, ['#27466f', '#5d83a8', '#c3ab95', '#f0b778']), 0, 0, 6000, 2500)
  const glow = c.createRadialGradient(4300, 1900, 40, 4300, 1900, 900)
  glow.addColorStop(0, 'rgba(255,236,190,0.95)')
  glow.addColorStop(1, 'rgba(255,190,120,0)')
  rect(glow, 3200, 900, 2400, 1700)
  disc('#fff6dc', 4300, 1900, 130)
  for (let i = 0; i < 26; i++) {
    c.fillStyle = `rgba(250,226,206,${0.1 + hash(i, 1) * 0.22})`
    c.beginPath()
    c.ellipse(hash(i, 2) * 6000, 260 + hash(i, 3) * 1300, 220 + hash(i, 4) * 520, 28 + hash(i, 5) * 50, 0, 0, Math.PI * 2)
    c.fill()
  }
  c.fillStyle = '#3d4a58'
  c.beginPath()
  c.moveTo(0, 2250)
  for (const [x, y] of [[500, 2010], [1100, 2150], [1900, 1880], [2700, 2190], [3500, 2260], [5000, 2180], [6000, 2030]]) c.lineTo(x, y)
  c.lineTo(6000, 2500)
  c.lineTo(0, 2500)
  c.fill()

  // Houses along the quay.
  const colours = ['#8f4436', '#c9b79a', '#46606e', '#b9783f', '#d9d2c3', '#59443c']
  for (let i = 0, x = 80; x < 3300; i++) {
    const w = 260 + hash(i, 11) * 180
    const h = 420 + hash(i, 12) * 430
    const top = 2560 - h
    rect(colours[i % colours.length], x, top, w, h)
    c.fillStyle = '#2b2422'
    c.beginPath()
    c.moveTo(x - 14, top)
    c.lineTo(x + w / 2, top - 90 - hash(i, 13) * 120)
    c.lineTo(x + w + 14, top)
    c.fill()
    for (let row = 0; row < Math.floor((h - 80) / 130); row++)
      for (let col = 0; col < Math.floor((w - 40) / 90); col++) {
        const wx = x + 36 + col * 90, wy = top + 54 + row * 130
        rect(hash(i, row, col) > 0.62 ? '#ffd48a' : '#1d2630', wx, wy, 46, 70)
        rect('#e9e2d4', wx + 21, wy, 4, 70)
        rect('#e9e2d4', wx, wy + 32, 46, 4)
      }
    x += w + 10
  }
  rect('#5a5b60', 0, 2495, 6000, 70)
  rect('#3a302b', 0, 2560, 6000, 90)
  rect(gradient(2650, 4000, ['#8a7b72', '#40505f', '#14202e']), 0, 2650, 6000, 1350)
  for (let i = 0; i < 900; i++) {
    const y = 2670 + hash(i, 21) ** 1.3 * 1320
    const near = (y - 2650) / 1350
    const sun = hash(i, 24) > 0.6
    const x = sun ? 4300 + (hash(i, 22) - 0.5) * (240 + near * 900) : hash(i, 22) * 6000
    rect(sun ? `rgba(255,214,150,${0.7 - near * 0.4})` : `rgba(190,200,210,${0.08 + hash(i, 25) * 0.18})`, x, y, 30 + hash(i, 23) * 170, 4 + near * 9)
  }
  // Boats with masts and rigging: fine lines to zoom into.
  for (const [bx, by, s, hull] of [[900, 3050, 1, '#a63a2c'], [2350, 3360, 1.35, '#e8e3d6'], [5150, 3000, 0.8, '#25384f']] as const) {
    c.fillStyle = hull
    c.beginPath()
    c.moveTo(bx - 420 * s, by)
    c.lineTo(bx + 430 * s, by)
    c.lineTo(bx + 320 * s, by + 150 * s)
    c.lineTo(bx - 330 * s, by + 150 * s)
    c.fill()
    rect('#f2ede0', bx - 150 * s, by - 120 * s, 240 * s, 120 * s)
    rect('#1d2630', bx - 110 * s, by - 90 * s, 60 * s, 50 * s)
    rect('#1d2630', bx - 20 * s, by - 90 * s, 60 * s, 50 * s)
    line('#2a211c', 16 * s, [bx + 130 * s, by, bx + 130 * s, by - 1150 * s])
    line('#2a211c', 4 * s, [bx - 420 * s, by, bx + 130 * s, by - 1150 * s, bx + 430 * s, by])
    for (let k = 1; k < 8; k++) line('rgba(30,22,18,0.8)', 2, [bx + 130 * s - (550 * s * k) / 8, by - (1150 * s * (8 - k)) / 8, bx + 130 * s, by - (1150 * s * (8 - k)) / 8 + 40])
    disc('#ffe0a0', bx + 130 * s, by - 1150 * s, 14 * s)
  }
  c.fillStyle = '#efe8da'
  c.font = '600 58px sans-serif'
  c.fillText('HAFENKANTE 27', 2420, 3470)
}

const canvasOf = (width: number, height: number) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) })
const context = (canvas: HTMLCanvasElement) => canvas.getContext('2d', { willReadFrequently: true })!

interface Rect { x: number; y: number; width: number; height: number }

function scene(maxWidth: number, maxHeight: number, rect: Rect = { x: 0, y: 0, width: 1, height: 1 }): HTMLCanvasElement {
  const sw = rect.width * SIZE.width, sh = rect.height * SIZE.height
  const k = Math.min(maxWidth / sw, maxHeight / sh)
  const canvas = canvasOf(sw * k, sh * k)
  const c = context(canvas)
  c.setTransform(k, 0, 0, k, -rect.x * SIZE.width * k, -rect.y * SIZE.height * k)
  paint(c)
  c.setTransform(1, 0, 0, 1, 0, 0)
  return canvas
}

/** Tone, colour and grain, or one of the other views. */
function develop(canvas: HTMLCanvasElement, film: FilmStock | undefined, view: PreviewView, rect: Rect = { x: 0, y: 0, width: 1, height: 1 }): HTMLCanvasElement {
  const c = context(canvas)
  const pixels = c.getImageData(0, 0, canvas.width, canvas.height)
  const d = pixels.data
  const mono = film?.kind.startsWith('bw') ?? false
  const perPixel = (rect.width * SIZE.width) / canvas.width
  for (let y = 0, i = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++, i += 4) {
      const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b
      // Grain lives in the negative: same place, same noise, coarser than one image pixel.
      const ix = Math.floor((rect.x * SIZE.width + x * perPixel) / 2), iy = Math.floor((rect.y * SIZE.height + y * perPixel) / 2)
      const grain = ((hash(ix, iy) - 0.5) * 0.11 * (1 - Math.abs(l - 0.45))) / Math.max(1, Math.sqrt(perPixel / 2))
      let out: [number, number, number]
      if (view === 'exposure') out = [l, l, l]
      else if (view === 'halation') { const h = Math.max(0, l - 0.72) * 3; out = [h, h * 0.25, h * 0.08] }
      else if (view === 'bath') { const v = 0.85 - l * 0.4; out = [v, v, v] }
      else {
        const curve = (v: number) => 0.035 + 0.93 * v * v * (3 - 2 * v) * 0.6 + v * 0.93 * 0.4
        if (mono) { const v = curve(0.3 * r + 0.6 * g + 0.1 * b) + grain; out = [v, v, v] }
        else out = [curve(r) * 1.03 + grain, curve(g) + grain, curve(b) * 0.93 + 0.02 + grain]
        if (view === 'negative') out = mono ? [0.85 - out[0] * 0.75, 0.85 - out[0] * 0.75, 0.85 - out[0] * 0.75] : [0.86 - out[0] * 0.55, 0.56 - out[1] * 0.42, 0.36 - out[2] * 0.3]
      }
      d[i] = out[0] * 255
      d[i + 1] = out[1] * 255
      d[i + 2] = out[2] * 255
    }
  }
  c.putImageData(pixels, 0, 0)
  return canvas
}

/* ------------------------------------------------------------------ microscope */

let light: Uint8ClampedArray | undefined
function sceneLight(xUm: number, yUm: number): number {
  light ??= context(scene(3000, 2000)).getImageData(0, 0, 3000, 2000).data
  const x = Math.min(2999, Math.max(0, Math.floor(xUm / UM_PER_PIXEL / 2)))
  const y = Math.min(1999, Math.max(0, Math.floor(yUm / UM_PER_PIXEL / 2)))
  const i = (y * 3000 + x) * 4
  return (0.2126 * light[i] + 0.7152 * light[i + 1] + 0.0722 * light[i + 2]) / 255
}

function outline(c: CanvasRenderingContext2D, habit: string, x: number, y: number, r: number, turn: number, seed: number) {
  c.beginPath()
  const corners = habit === 'cubic' ? 4 : habit === 'irregular' ? 9 : 6
  for (let i = 0; i < corners; i++) {
    const a = turn + (i / corners) * Math.PI * 2
    // Tabular crystals are flat triangles and hexagons: every other corner pulled in a little.
    const k = habit === 'tabular' ? (i % 2 && seed > 0.6 ? 0.72 : 1.08) : habit === 'irregular' ? 0.65 + hash(i, Math.floor(seed * 1e6)) * 0.6 : 1.15
    c[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r * k, y + Math.sin(a) * r * k)
  }
  c.closePath()
}

function crystals(film: FilmStock, view: MicroscopeView): { canvas: HTMLCanvasElement; count: number } {
  const canvas = canvasOf(view.outputWidth, view.outputHeight)
  const c = context(canvas)
  const pxPerUm = canvas.width / view.widthUm
  const heightUm = canvas.height / pxPerUm
  const left = view.centerXUm - view.widthUm / 2
  const top = view.centerYUm - heightUm / 2
  const silver = film.emulsions.every(e => e.image.type === 'silver')
  const emulsions: Emulsion[] = film.emulsions.filter(e => view.lanes[e.lane])
  const count = emulsions.flatMap(e => e.crystals).reduce((n, p) => n + p.coveragePerUm2, 0) * view.widthUm * heightUm
  const show = view.show

  c.fillStyle = show === 'crystals' ? '#d6ccab' : silver ? '#c9c7c2' : '#d9a06c'
  c.fillRect(0, 0, canvas.width, canvas.height)

  if (count > 120_000) {
    // Too far out to draw them one by one: noise of the same mean.
    const pixels = c.getImageData(0, 0, canvas.width, canvas.height)
    for (let y = 0, i = 0; y < canvas.height; y++)
      for (let x = 0; x < canvas.width; x++, i += 4) {
        const l = sceneLight(left + x / pxPerUm, top + y / pxPerUm)
        const k = 1 - Math.min(1, l * 0.8 + (hash(Math.round(left * pxPerUm) + x, Math.round(top * pxPerUm) + y) - 0.5) * 0.5) * 0.75
        for (let j = 0; j < 3; j++) pixels.data[i + j] *= k
      }
    c.putImageData(pixels, 0, 0)
    return { canvas, count }
  }

  const cell = Math.max(3, Math.sqrt(view.widthUm * heightUm / 6000))
  if (show === 'clouds' && !silver) c.globalCompositeOperation = 'multiply'
  // Bottom layer first, so that the top one lies on top.
  for (const emulsion of [...emulsions].reverse()) {
    const dye = imageSwatch(emulsion.image.density, 1.4)
    emulsion.crystals.forEach((population, p) => {
      const mean = population.coveragePerUm2 * cell * cell
      const key = emulsion.lane * 8 + p + view.seed * 64
      for (let gy = Math.floor((top - cell) / cell); gy * cell < top + heightUm + cell; gy++)
        for (let gx = Math.floor((left - cell) / cell); gx * cell < left + view.widthUm + cell; gx++) {
          const n = Math.floor(mean + hash(gx, gy, key))
          for (let k = 0; k < n; k++) {
            const s = (j: number) => hash(gx * 1009 + k, gy * 2003 + j, key)
            const xUm = (gx + s(1)) * cell, yUm = (gy + s(2)) * cell
            const gauss = Math.sqrt(-2 * Math.log(s(3) + 1e-9)) * Math.cos(2 * Math.PI * s(4))
            const r = (population.diameterUm * Math.exp(population.sizeSpread * gauss)) / 2
            const x = (xUm - left) * pxPerUm, y = (yUm - top) * pxPerUm, rp = r * pxPerUm
            const bigger = population.diameterUm > 0.8 ? 1.25 : population.diameterUm > 0.5 ? 1 : 0.7
            const developed = s(5) < Math.min(0.95, sceneLight(xUm, yUm) * bigger * 0.75 + 0.03)
            if (show === 'crystals') {
              outline(c, population.habit, x, y, Math.max(0.5, rp), s(6) * 6.3, s(7))
              c.fillStyle = developed ? '#14110e' : 'rgba(240,226,160,0.82)'
              c.fill()
              if (!developed && rp > 3) {
                c.lineWidth = Math.max(0.6, rp * 0.06)
                c.strokeStyle = 'rgba(96,80,30,0.7)'
                c.stroke()
              }
              // The latent image specks on a developed crystal, when close enough to see them.
              if (developed && rp > 14) {
                c.fillStyle = 'rgba(150,140,125,0.55)'
                for (let q = 0; q < 5; q++) c.fillRect(x + (s(10 + q) - 0.5) * rp, y + (s(20 + q) - 0.5) * rp, rp * 0.04, rp * 0.04)
              }
            } else if (developed) {
              if (silver) {
                outline(c, 'irregular', x, y, Math.max(0.5, rp * 1.1), s(6) * 6.3, s(7))
                const overlap = emulsion.crystals.reduce((n, q) => n + q.coveragePerUm2 * Math.PI * (q.diameterUm / 2) ** 2, 0)
                c.fillStyle = `rgba(12,11,10,${Math.min(0.92, 2.5 / Math.max(1, overlap))})`
                c.fill()
              } else {
                const cloud = Math.max(rp, emulsion.image.cloudUm * pxPerUm)
                // Faint enough that a normal exposure stays see-through however many clouds overlap.
                const overlap = emulsion.crystals.reduce((n, q) => n + q.coveragePerUm2, 0) * Math.PI * emulsion.image.cloudUm ** 2
                const strength = Math.min(0.75, 2.2 / Math.max(1, overlap))
                if (cloud < 1.5) {
                  c.fillStyle = dye
                  c.globalAlpha = strength
                  c.fillRect(x, y, 1.5, 1.5)
                  c.globalAlpha = 1
                } else {
                  const g = c.createRadialGradient(x, y, 0, x, y, cloud)
                  g.addColorStop(0, dye.replace(')', ` / ${strength})`))
                  g.addColorStop(1, dye.replace(')', ' / 0)'))
                  c.fillStyle = g
                  c.fillRect(x - cloud, y - cloud, 2 * cloud, 2 * cloud)
                }
              }
            }
          }
        }
    })
  }
  return { canvas, count }
}

/* ------------------------------------------------------------------ engine */

export interface Behaviour {
  /** Every picture takes at least this long. */
  latencyMs: number
  state: 'ok' | 'loading' | 'file-error' | 'render-error'
  /** What has been asked for, for scripts. */
  log: string[]
}

export function sceneEngine(behaviour: Behaviour): AppEngine {
  const base = createFakeEngine()
  let setup: FilmSetup | undefined
  let loaded = false
  let last: Uint8ClampedArray | undefined
  const rendered = new Set<(r: { stats: RenderStats; draft: boolean }) => void>()
  const wait = () => new Promise(resolve => setTimeout(resolve, behaviour.latencyMs))
  const jpeg = (canvas: HTMLCanvasElement) => new Promise<Blob>(resolve => canvas.toBlob(b => resolve(b!), 'image/jpeg', 0.9))
  const thumb = () => jpeg(develop(scene(480, 320), setup?.film, 'final'))

  return {
    ...base,
    async load() {
      if (behaviour.state === 'loading') await new Promise(() => {})
      if (behaviour.state === 'file-error') throw new Error('harbour.dng is cut off after 12 of 31 MB. Copy the file from the camera again.')
      loaded = true
      return { ...SIZE, suggestedEv: 0.33, exif: { iso: 100, shutterS: 1 / 250, aperture: 5.6 } }
    },
    unload: () => void (loaded = false),
    configure: next => void (base.configure(next), (setup = structuredClone(next))),
    curves: async film => base.curves(film ?? setup?.film),
    async inspect() {
      return { ...SIZE, exif: {}, preview: await jpeg(scene(480, 320)) }
    },
    thumbnail: async () => (loaded ? thumb() : undefined),
    async preview(options) {
      if (!loaded) return undefined
      await wait()
      if (behaviour.state === 'render-error') throw new Error('The graphics processor ran out of memory. Close other tabs that use it.')
      behaviour.log.push(`preview ${options.view ?? 'final'} ${options.maxWidth}x${options.maxHeight} ${JSON.stringify(options.rect)}`)
      const start = performance.now()
      const canvas = develop(scene(options.maxWidth, options.maxHeight, options.rect), setup?.film, options.view ?? 'final', options.rect)
      if (!options.rect || options.rect.width === 1) last = context(canvas).getImageData(0, 0, canvas.width, canvas.height).data
      const stats: RenderStats = { milliseconds: performance.now() - start, crystals: 4.2e9, mode: 'statistical' }
      rendered.forEach(l => l({ stats, draft: false }))
      return { bitmap: await createImageBitmap(canvas), stats }
    },
    async microscope(view) {
      if (!loaded || !setup) return undefined
      await wait()
      behaviour.log.push(`microscope ${view.widthUm.toFixed(1)}um ${view.outputWidth}x${view.outputHeight} ${view.show} ${view.lanes}`)
      const start = performance.now()
      const { canvas, count } = crystals(setup.film, view)
      return { bitmap: await createImageBitmap(canvas), stats: { milliseconds: performance.now() - start, crystals: count, mode: 'explicit' } }
    },
    async original(maxWidth, maxHeight) {
      await wait()
      return createImageBitmap(scene(maxWidth, maxHeight))
    },
    async histogram() {
      const bins = new Array<number>(256).fill(0)
      const linear = (v: number) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4)
      let low = 0, high = 0, n = 0
      for (let i = 0; last && i < last.length; i += 4, n++) {
        const y = 0.2126 * linear(last[i]) + 0.7152 * linear(last[i + 1]) + 0.0722 * linear(last[i + 2])
        bins[Math.min(255, Math.max(0, Math.floor(((Math.log2(y + 1e-6) + 12) / 16) * 256)))]++
        if (y < 0.001) low++
        if (y > 0.98) high++
      }
      return { bins, clippedLow: low / (n || 1), clippedHigh: high / (n || 1) }
    },
    onRendered: listener => (rendered.add(listener), () => void rendered.delete(listener)),
  }
}
