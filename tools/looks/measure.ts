/**
 * What the pictures of a film look like, in numbers: the colour chart exposed on it, developed and shown the way the app shows the
 * film by default (negatives scanned, black and white printed, slides on the light table).
 */
import { readFile } from 'node:fs/promises'
import { createSession, developer, papers, scanner, type FilmSession } from '../../packages/engine/src/index.ts'
import { compileFilm } from '../../packages/engine/src/film/compile.ts'
import { granularityOf } from '../../packages/engine/src/film/curves.ts'
import type { Gpu } from '../../packages/engine/src/gpu/gpu.ts'
import type { FilmStock } from '../../packages/engine/src/types/film.ts'
import { FORMAT_MM, mainFormat } from '../../packages/engine/src/types/recipe.ts'
import { defaultRecipe } from '../../apps/web/src/stores/recipe.ts'
import { decodeScene } from '../scenes/load.ts'

/** Pixels of the small chart per patch. A pixel is a millimetre and a half of film, so that no light spreads from one patch to the next. */
const SIDE = 4
const COLUMNS = 6, ROWS = 4
/** Centres of the 24 patches in the 768 × 512 of tools/scenes/chart.ts. */
const PATCHES = Array.from({ length: COLUMNS * ROWS }, (_, i) => [124 + (i % COLUMNS) * 104, 72 + Math.floor(i / COLUMNS) * 88] as const)

/** CIELAB (D65) of 8 bit sRGB. */
export function labOf(rgb: ArrayLike<number>): [number, number, number] {
  const [r, g, b] = Array.from(rgb, v => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number]
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116)
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047)
  const y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b)
  const z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

export interface Look {
  /** CIELAB of the 24 patches, one after the other. */
  lab: number[]
  /** RMS granularity × 1000, as it looks when the usual size of the film is enlarged to the same print as 35 mm. */
  grain: number
  /** Light that comes back from behind the film, summed over the layers. */
  glow: number
}

/** The 24 patches without the board around them, as a picture of 24 × 16 pixels: enough for even areas, and quick. */
export async function chart(gpu: Gpu): Promise<FilmSession> {
  const scene = await decodeScene(new Uint8Array(await readFile(new URL('../../apps/web/public/scenes/chart.bin', import.meta.url))))
  const width = COLUMNS * SIDE, height = ROWS * SIDE
  const data = new Float32Array(width * height * 3)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [cx, cy] = PATCHES[Math.floor(y / SIDE) * COLUMNS + Math.floor(x / SIDE)]!
    for (let c = 0; c < 3; c++) data[(y * width + x) * 3 + c] = scene.data[(cy * scene.width + cx) * 3 + c]!
  }
  const session = createSession(gpu)
  await session.load({ ...scene, width, height, data })
  return session
}

/** Sets a film up as the app shows it by default. */
export function showAsApp(session: FilmSession, stock: FilmStock): void {
  const recipe = defaultRecipe(stock, { papers: [...papers] })
  const { output, development } = recipe
  session.configure({
    film: stock, recipe,
    paper: output.mode === 'print' ? papers.find(p => p.id === output.paperId) : undefined,
    scanner: output.mode === 'scan' ? scanner(output.scannerId) : undefined,
    developer: development.developerId ? developer(development.developerId) : undefined,
  })
}

export async function look(session: FilmSession, stock: FilmStock): Promise<Look> {
  showAsApp(session, stock)
  const { image } = await session.preview({ maxWidth: COLUMNS * SIDE, maxHeight: ROWS * SIDE, grain: 'off' })
  const lab = PATCHES.flatMap((_, i) => {
    const at = ((Math.floor(i / COLUMNS) * SIDE + 1) * image.width + (i % COLUMNS) * SIDE + 1) * image.channels
    return labOf(image.data.subarray(at, at + 3))
  })
  const [w, h] = FORMAT_MM[mainFormat(stock)]
  const rms = granularityOf(compileFilm(stock, { development: { pushStops: 0, celsiusOffset: 0, agitation: 'normal' }, shutterS: 1 / 125 }))
  return { lab, grain: rms / Math.sqrt((w * h) / (36 * 24)), glow: stock.halation.gain.reduce((a, b) => a + b, 0) }
}
