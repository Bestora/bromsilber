/**
 * Renders synthetic scenes (colour chart, skin, sky, fine texture, grey wedge; lamps at night) through several films, scanned,
 * printed and as the film itself, to judge the whole chain by eye.
 *
 *     node tools/render/synthetic.ts [outdir] [--only=name,…]      default: $SP/out/session
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { createSession, film, sourceColorFromSpace, writePng } from '../../packages/engine/src/index.ts'
import type { FilmSetup, OutputImage, PreviewOptions, Recipe, SourceImage } from '../../packages/engine/src/index.ts'
import { testGpu } from '../../packages/engine/src/testing/index.ts'

type Rgb = [number, number, number]

const WIDTH = 1536
const HEIGHT = 1024

const srgb = (hex: number): Rgb => {
  const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return [linear((hex >> 16) / 255), linear(((hex >> 8) & 255) / 255), linear((hex & 255) / 255)]
}
const scaled = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k]
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const smooth = (from: number, to: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - from) / (to - from))); return t * t * (3 - 2 * t) }

/** Value noise in 0..1, for clouds, pores and cobbles. */
function noise(x: number, y: number): number {
  const hash = (i: number, j: number) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s) }
  const [i, j] = [Math.floor(x), Math.floor(y)]
  const [u, v] = [smooth(0, 1, x - i), smooth(0, 1, y - j)]
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v
}

/** The 24 patches of a ColorChecker, as published sRGB values. */
const CHART = [
  0x735244, 0xc29682, 0x627a9d, 0x576c43, 0x8580b1, 0x67bdaa, 0xd67e2c, 0x505ba6, 0xc15a63, 0x5e3c6c, 0x9dbc40, 0xe0a32e,
  0x383d96, 0x469449, 0xaf363c, 0xe7c71f, 0xbb5695, 0x0885a1, 0xf3f3f2, 0xc8c8c8, 0xa0a0a0, 0x7a7a79, 0x555555, 0x343434,
].map(srgb)
const SKIN = [0xf1c9b0, 0xd9a183, 0xb27a5a, 0x8a5a41, 0x5c3b2a].map(srgb)

/** A sunny day; 0.18 is mid grey, a white surface 0.9. */
function day(x: number, y: number): Rgb {
  // colour chart
  if (x < 624 && y < 416) {
    const [i, j] = [Math.floor((x - 24) / 96), Math.floor((y - 24) / 96)]
    const inside = i >= 0 && i < 6 && j >= 0 && j < 4 && (x - 24) % 96 < 88 && (y - 24) % 96 < 88
    return inside ? CHART[j * 6 + i] : [0.02, 0.02, 0.02]
  }
  // grey wedge at the bottom, -6 … +5 stops around mid grey
  if (y >= 928) { const v = 0.18 * 2 ** (Math.floor((x / WIDTH) * 12) - 6); return [v, v, v] }
  // faces: shaded ellipses of different skin tones with pores and a highlight
  if (y >= 416 && y < 704) {
    const n = Math.floor(x / 192)
    if (n < 5) {
      const [dx, dy] = [(x - 96 - 192 * n) / 78, (y - 560) / 118]
      const r = dx * dx + dy * dy
      if (r < 1) {
        const light = 0.35 + 0.95 * Math.max(0, 0.75 * Math.sqrt(1 - r) - 0.45 * dx - 0.3 * dy)
        const gloss = 0.25 * Math.exp(-((dx + 0.35) ** 2 + (dy + 0.35) ** 2) * 14)
        const lips = Math.exp(-(dx * dx * 12 + (dy - 0.45) ** 2 * 120))
        const base = mix(SKIN[n], srgb(0xa04448), lips * 0.8)
        const c = scaled(base, light * (0.94 + 0.12 * noise(x / 3, y / 3)))
        return [c[0] + gloss, c[1] + gloss, c[2] + gloss]
      }
      return scaled(srgb(0x6d7468), 0.5 + 0.6 * (x / 960))
    }
  }
  // fine texture: stripes of rising frequency, a radial star and foliage
  if (y >= 704) {
    if (x < 512) { const period = 2 + 22 * (1 - x / 512) ** 2; const on = Math.sin((2 * Math.PI * x) / period) > 0; return y < 816 ? (on ? [0.7, 0.7, 0.7] : [0.04, 0.04, 0.04]) : on ? srgb(0xb04030) : srgb(0x307060) }
    if (x < 736) { const [dx, dy] = [x - 624, y - 816]; const on = Math.sin(Math.atan2(dy, dx) * 48) > 0; return Math.hypot(dx, dy) < 104 ? (on ? [0.8, 0.8, 0.8] : [0.03, 0.03, 0.03]) : [0.18, 0.18, 0.18] }
    const leaf = noise(x / 9, y / 9) * 0.6 + noise(x / 3, y / 3) * 0.4
    return mix(srgb(0x1d2a12), srgb(0x9ab545), smooth(0.25, 0.75, leaf))
  }
  // sky with clouds, sun disc and a white wall below
  const h = y / 704
  let sky = mix(srgb(0x3f6fbf), srgb(0xc4daf0), smooth(0, 0.95, h))
  sky = scaled(sky, 1.15)
  const cloud = smooth(0.52, 0.8, noise(x / 110, y / 45) * 0.65 + noise(x / 37, y / 17) * 0.35)
  sky = mix(sky, [1.15, 1.13, 1.1], cloud)
  if (Math.hypot(x - 1420, y - 80) < 22) return [60, 54, 44]
  if (x >= 960 && y >= 480) {
    const wall = x >= 1056 && x < 1200 && y >= 520 && y < 660 ? srgb(0x8c2f25) : x >= 1280 && x < 1420 && y >= 520 && y < 660 ? [0.02, 0.025, 0.03] as Rgb : [0.82, 0.8, 0.76] as Rgb
    return scaled(wall, 0.92 + 0.16 * noise(x / 4, y / 4))
  }
  return sky
}

/** A street at night: the lamps reach hundreds of times the level of mid grey, the surroundings a few stops below it. */
function night(x: number, y: number): Rgb {
  const lamp = (cx: number, cy: number, r: number) => Math.hypot(x - cx, y - cy) < r
  // bare bulbs of rising power, tungsten
  const tungsten: Rgb = [1.6, 1, 0.48]
  for (const [k, power] of [4, 16, 64, 256].entries()) if (lamp(160 + 250 * k, 150, 11)) return scaled(tungsten, power)
  if (lamp(1180, 150, 5)) return scaled(tungsten, 600)
  if (lamp(1360, 150, 34)) return scaled([1, 1, 1], 6)
  // neon tubes
  const tube = (x0: number, x1: number, cy: number) => x >= x0 && x < x1 && Math.abs(y - cy) < 5
  if (tube(120, 520, 320)) return [28, 1.2, 0.8]
  if (tube(600, 1000, 320)) return [0.5, 3, 30]
  if (tube(1080, 1420, 320)) return [1, 22, 9]
  // lit windows with people's silhouettes
  if (x >= 120 && x < 420 && y >= 430 && y < 640) {
    const person = Math.hypot(x - 270, y - 520) < 34 || (Math.abs(x - 270) < 60 && y > 560)
    const frame = (x - 120) % 100 < 8 || (y - 430) % 105 < 8
    return person ? [0.03, 0.02, 0.015] : frame ? [0.02, 0.018, 0.015] : scaled([1.3, 0.85, 0.4], 0.8 + 0.4 * noise(x / 30, y / 30))
  }
  // colour chart and faces lit by a street lamp
  if (x >= 520 && x < 1000 && y >= 430 && y < 640) {
    const [i, j] = [Math.floor((x - 520) / 80), Math.floor((y - 430) / 70)]
    return (x - 520) % 80 < 72 && (y - 430) % 70 < 62 ? scaled(CHART[j * 6 + i], 0.45) : [0.004, 0.004, 0.005]
  }
  if (Math.hypot((x - 1200) / 70, (y - 545) / 100) < 1) {
    const light = 0.15 + 0.9 * Math.max(0, 0.6 - (x - 1200) / 120)
    return scaled(SKIN[1], light * (0.93 + 0.14 * noise(x / 3, y / 3)))
  }
  // wet cobbles with reflections of the tubes
  if (y >= 700) {
    const stone = noise(x / 14, y / 7)
    const gleam = smooth(0.55, 0.9, stone) * Math.exp(-(y - 700) / 180)
    const tint: Rgb = x < 560 ? [1, 0.12, 0.08] : x < 1040 ? [0.1, 0.25, 1] : [0.1, 0.8, 0.4]
    const base = 0.006 + 0.02 * stone
    return [base + gleam * tint[0] * 0.5, base + gleam * tint[1] * 0.5, base * 1.15 + gleam * tint[2] * 0.5]
  }
  const sky = mix([0.004, 0.007, 0.018], [0.014, 0.012, 0.014], y / 700)
  return scaled(sky, 0.9 + 0.2 * noise(x / 200, y / 90))
}

function source(scene: (x: number, y: number) => Rgb): SourceImage {
  const data = new Float32Array(WIDTH * HEIGHT * 3)
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      // 2×2 samples per pixel: a camera averages over its pixel.
      for (const [dx, dy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const c = scene(x + dx, y + dy)
        for (let k = 0; k < 3; k++) data[3 * (y * WIDTH + x) + k] += c[k] / 4
      }
    }
  }
  return { width: WIDTH, height: HEIGHT, layout: 'rgb', data, black: [0, 0, 0, 0], white: [1000, 1000, 1000, 1000], color: sourceColorFromSpace('srgb'), midGrey: 0.18 / 1000, orientation: 1, exif: { shutterS: 1 / 125 } }
}

const scan = (inversion: 'profiled' | 'basic' = 'profiled', scannerId = 'minilab'): Recipe['output'] => ({ mode: 'scan', scannerId, inversion, brightness: 0, contrast: 1, balance: [0, 0, 0], black: 0, white: 1 })
const print = (paperId: string, grade?: number): Recipe['output'] => ({ mode: 'print', paperId, exposure: 0, filters: [0, 0, 0], grade })
const direct = (view: 'lightbox' | 'projection'): Recipe['output'] => ({ mode: 'direct', view, brightness: 0 })

interface Shot {
  name: string
  scene: 'day' | 'night'
  film: string
  output: Recipe['output']
  white?: 'film' | 'corrected'
  ev?: number
  options?: Partial<PreviewOptions>
}

const WHOLE: Partial<PreviewOptions> = { maxWidth: 768, maxHeight: 512 }
/** A part of the frame at close to one pixel per source pixel; just below 1:1, so that grain is drawn statistically. */
const detail = (x: number, y: number): Partial<PreviewOptions> => ({ rect: { x: x / WIDTH, y: y / HEIGHT, width: 384 / WIDTH, height: 256 / HEIGHT }, maxWidth: 382, maxHeight: 256 })

const SHOTS: Shot[] = [
  { name: 'day-portra400-scan', scene: 'day', film: 'kodak-portra-400', output: scan() },
  { name: 'day-portra400-print', scene: 'day', film: 'kodak-portra-400', output: print('kodak-portra-endura-paper') },
  { name: 'day-portra400-scan-basic', scene: 'day', film: 'kodak-portra-400', output: scan('basic') },
  { name: 'day-portra400-negative', scene: 'day', film: 'kodak-portra-400', output: direct('lightbox') },
  { name: 'day-gold200-print', scene: 'day', film: 'kodak-gold-200', output: print('fuji-crystal-archive-dpii') },
  { name: 'day-ektar100-scan', scene: 'day', film: 'kodak-ektar-100', output: scan('profiled', 'drum') },
  { name: 'day-velvia50-scan', scene: 'day', film: 'fuji-velvia-50', output: scan() },
  { name: 'day-velvia50-projected', scene: 'day', film: 'fuji-velvia-50', output: direct('projection') },
  { name: 'day-hp5-scan', scene: 'day', film: 'ilford-hp5-plus', output: scan() },
  { name: 'day-hp5-print', scene: 'day', film: 'ilford-hp5-plus', output: print('ilford-multigrade-fb-classic', 2) },
  { name: 'day-trix-print', scene: 'day', film: 'kodak-tri-x-400', output: print('ilford-multigrade-rc-deluxe', 3) },
  { name: 'day-detail-portra400', scene: 'day', film: 'kodak-portra-400', output: scan(), options: detail(200, 420) },
  { name: 'day-detail-hp5', scene: 'day', film: 'ilford-hp5-plus', output: scan(), options: detail(200, 420) },
  { name: 'night-800t-scan', scene: 'night', film: 'nachtschicht-800t', output: scan(), white: 'film' },
  { name: 'night-800t-negative', scene: 'night', film: 'nachtschicht-800t', output: direct('lightbox'), white: 'film' },
  { name: 'night-800t-halation', scene: 'night', film: 'nachtschicht-800t', output: scan(), white: 'film', options: { view: 'halation' } },
  { name: 'night-vision500t-print', scene: 'night', film: 'kodak-vision3-500t-5219', output: print('kodak-vision-2383'), white: 'film' },
  { name: 'night-portra800-scan', scene: 'night', film: 'kodak-portra-800', output: scan(), white: 'corrected' },
  { name: 'night-hp5-print', scene: 'night', film: 'ilford-hp5-plus', output: print('ilford-multigrade-fb-classic', 2), white: 'film' },
  { name: 'night-detail-800t', scene: 'night', film: 'nachtschicht-800t', output: scan(), white: 'film', options: detail(720, 40) },
]

const only = process.argv.find(a => a.startsWith('--only='))?.slice(7).split(',')
const out = process.argv.slice(2).find(a => !a.startsWith('--')) ?? `${process.env.SP ?? '.'}/out/session`
mkdirSync(out, { recursive: true })

async function save(name: string, image: OutputImage): Promise<void> {
  writeFileSync(`${out}/${name}.png`, new Uint8Array(await (await writePng(image)).arrayBuffer()))
}

const gpu = await testGpu()
const scenes = { day, night }
for (const sceneName of ['day', 'night'] as const) {
  const shots = SHOTS.filter(s => s.scene === sceneName && (!only || only.some(o => s.name.includes(o))))
  if (!shots.length) continue
  const session = createSession(gpu)
  await session.load(source(scenes[sceneName]))
  for (const shot of shots) {
    const stock = film(shot.film)
    const setup: FilmSetup = {
      film: stock,
      recipe: {
        schema: 'recipe/1', filmId: stock.id, frame: { format: '35mm' }, seed: 1,
        exposure: { ev: shot.ev ?? 0, white: shot.white ?? 'corrected' },
        development: { pushStops: 0, celsiusOffset: 0, agitation: 'normal' },
        output: shot.output,
      },
    }
    session.configure(setup)
    const { image, stats } = await session.preview({ ...WHOLE, ...shot.options } as PreviewOptions)
    await save(shot.name, image)
    console.log(`${shot.name}: ${(stats.milliseconds / 1000).toFixed(1)} s, ${stats.crystals.toExponential(1)} crystals, ${stats.mode}`)
  }
  session.dispose()
}
process.exit(0)
