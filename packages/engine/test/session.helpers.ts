/** Synthetic photos, a cheap film and helpers shared by the session tests. */
import { afterEach, beforeAll, vi } from 'vitest'
import type { DevelopOptions, FilmSession, FilmSetup } from '../src/contracts.ts'
import { sourceColorFromSpace } from '../src/color/camera.ts'
import type { Gpu } from '../src/gpu/gpu.ts'
import { createSession, type SessionOptions } from '../src/render/session.ts'
import { scanner } from '../src/scan/scanners.ts'
import { testGpu } from '../src/testing/index.ts'
import { sampleNegative } from '../src/testing/sample-films.ts'
import type { FilmStock } from '../src/types/film.ts'
import type { SourceImage } from '../src/types/image.ts'
import type { Recipe } from '../src/types/recipe.ts'

/**
 * The sample negative with a hundred times fewer and hundred times heavier crystals: the same curve, but crystal by crystal stays
 * affordable on a software GPU. Scatter and inhibitor diffusion are widened so that tiles need a real apron at the coarse pitch of
 * these small pictures (30 µm per pixel).
 */
export const stock: FilmStock = {
  ...sampleNegative,
  emulsions: sampleNegative.emulsions.map(e => ({
    ...e,
    scatter: { coreUm: 25, wideUm: 60, wideWeight: 0.2 },
    crystals: e.crystals.map(c => ({ ...c, coveragePerUm2: c.coveragePerUm2 / 100, densityPerCrystal: c.densityPerCrystal * 100 })),
  })),
  interimage: { ...sampleNegative.interimage, diffusionUm: 90 },
}

/**
 * The film has ten times the grain of a real one. Through the lab machine's contrast curve that would shift the mean brightness by up to
 * 15 levels (real films: 2 at most), so these tests scan without its one slope for all films.
 */
export const plainScanner = { ...scanner('minilab'), gamma: undefined }

export const scan = { mode: 'scan', scannerId: 'minilab', inversion: 'profiled', brightness: 0, contrast: 1, balance: [0, 0, 0], black: 0, white: 1 } as const

export function setup(change: Partial<Recipe> = {}, film: FilmStock = stock): FilmSetup {
  return {
    film,
    scanner: plainScanner,
    recipe: {
      schema: 'recipe/1', filmId: film.id, frame: { format: 'super-8' }, seed: 7,
      exposure: { ev: 0, white: 'film' },
      development: { pushStops: 0, celsiusOffset: 0, agitation: 'reduced' },
      output: { ...scan, balance: [0, 0, 0] },
      ...change,
    },
  }
}

/** Colours, edges and a small lamp far above white. */
function pattern(x: number, y: number, w: number, h: number): [number, number, number] {
  if (Math.hypot(x - 0.7 * w, y - 0.3 * h) < 0.04 * w) return [6, 5, 3]
  if (x < 0.25 * w && y < 0.25 * h) return [0.7, 0.05, 0.03]
  const stripe = x > 0.5 * w && y > 0.6 * h && (x >> 2) % 2 === 0
  const v = stripe ? 0.5 : 0.04 + 0.4 * (x / w)
  return [v, 0.18, 0.3 - 0.25 * (y / h)]
}

export function rgbSource(width = 192, height = 128, orientation = 1): SourceImage {
  const data = new Float32Array(width * height * 3)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(pattern(x, y, width, height), 3 * (y * width + x))
  return {
    width, height, layout: 'rgb', data, black: [0, 0, 0, 0], white: [8, 8, 8, 8], color: sourceColorFromSpace('linear-rec2020'),
    midGrey: 0.18 / 8, orientation, exif: { shutterS: 1 / 125 },
  }
}

export function bayerSource(width = 192, height = 128): SourceImage {
  const data = new Uint16Array(width * height)
  const cfa: [number, number, number, number] = [0, 1, 1, 2]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data[y * width + x] = 512 + Math.round((15000 / 8) * pattern(x, y, width, height)[cfa[(y & 1) * 2 + (x & 1)]])
  }
  return { ...rgbSource(width, height), layout: 'bayer', data, cfa, black: [512, 512, 512, 512], white: [15512, 15512, 15512, 15512] }
}

export let gpu: Gpu
const open: FilmSession[] = []
beforeAll(async () => { gpu = await testGpu() })
afterEach(() => {
  vi.restoreAllMocks()
  for (const s of open.splice(0)) s.dispose()
})

/** A session that is closed after the test. */
export function emptySession(options?: SessionOptions): FilmSession {
  const s = createSession(gpu, options)
  open.push(s)
  return s
}

export async function session(source: SourceImage, wanted = setup(), options?: SessionOptions): Promise<FilmSession> {
  const s = emptySession(options)
  await s.load(source)
  s.configure(wanted)
  return s
}

export const develop = async (s: FilmSession, options: Partial<DevelopOptions> = {}) => (await s.develop({ colorSpace: 'srgb', bits: 16, ...options })).image

/** RGB of a rectangle of an image as a flat array. */
export function crop(image: { width: number; channels: number; data: ArrayLike<number> }, x: number, y: number, w: number, h: number): number[] {
  const out: number[] = []
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) for (let c = 0; c < 3; c++) out.push(image.data[(j * image.width + i) * image.channels + c])
  return out
}
export const mean = (v: ArrayLike<number>) => Array.from(v).reduce((a, b) => a + b, 0) / v.length
