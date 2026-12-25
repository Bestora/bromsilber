/** `bromsilber bench`: how fast this computer develops. */
import { sourceColorFromSpace } from '@bromsilber/engine/color/camera'
import type { FilmSession, FilmSetup } from '@bromsilber/engine/contracts'
import { describeFilm } from '@bromsilber/engine/film/validate'
import { createSession } from '@bromsilber/engine/render/session'
import { frameGeometry } from '@bromsilber/engine/source/geometry'
import type { SourceImage } from '@bromsilber/engine/types/image'
import { FORMAT_MM, type FilmFormat } from '@bromsilber/engine/types/recipe'
import { loadFilm } from './film.ts'
import { nodeGpu } from './gpu.ts'
import { duration, EXIT, large, table, usage, type Io } from './io.ts'
import { choice, number, parse, text } from './options.ts'
import { buildRecipe } from './recipe.ts'

/** A Bayer mosaic with a grey ramp and a few colour patches, so that every stage has work to do. */
export function testPicture(width: number, height: number): SourceImage {
  const cfa: [number, number, number, number] = [0, 1, 1, 2]
  const data = new Uint16Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const patch = y < height / 3 ? Math.floor((6 * x) / width) : -1
      const channel = cfa[(y & 1) * 2 + (x & 1)]
      const value = patch < 0 ? (x / width) ** 2 : (((patch + 1) >> (2 - channel)) & 1) * 0.3 + 0.05
      data[y * width + x] = 512 + Math.round(15000 * value)
    }
  }
  return {
    width, height, layout: 'bayer', data, cfa, black: [512, 512, 512, 512], white: [15512, 15512, 15512, 15512],
    color: sourceColorFromSpace('linear-rec2020'), midGrey: 0.128, orientation: 1, exif: { shutterS: 1 / 125 },
  }
}

async function timed(session: FilmSession): Promise<number> {
  const start = performance.now()
  await session.develop({ colorSpace: 'srgb', bits: 16 })
  return (performance.now() - start) / 1000
}

export async function bench(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(args, { film: { type: 'string' }, format: { type: 'string' }, size: { type: 'string' }, json: { type: 'boolean' } })
  if (positionals.length) throw usage('bench takes options only')
  const film = await loadFilm(text(values, 'film') ?? 'kodak-portra-400')
  // Every crystal of the frame is simulated, so the small cine frame keeps the run short; the rate is what matters.
  const format = choice(values, 'format', Object.keys(FORMAT_MM) as FilmFormat[]) ?? 'super-8'
  const width = number(values, 'size', 64, 8192, true) ?? 1024
  const source = testPicture(width, Math.round((width * 2) / 3))
  const setup: FilmSetup = { film, recipe: buildRecipe(film, {}, { format }, 1) }

  const device = await nodeGpu()
  const session = createSession(device.gpu)
  try {
    session.configure(setup)
    await session.load(source)
    io.progress?.('warming up (shaders are compiled)')
    const first = await timed(session)
    io.progress?.('measuring')
    const seconds = await timed(session)
    io.progress?.('')
    device.check()

    const geometry = frameGeometry(source, setup.recipe.frame)
    const perUm2 = describeFilm(film).crystalsPerUm2
    const crystals = perUm2 * geometry.frameWidth * geometry.frameHeight * geometry.umPerPixel ** 2
    const [w, h] = FORMAT_MM['35mm']
    const result = {
      adapter: device.adapter, film: film.id, format, width: source.width, height: source.height,
      crystals, seconds, firstSeconds: first, crystalsPerSecond: crystals / seconds,
      // The crystals only: demosaicing and the other stages grow with the number of pixels of the photo.
      secondsPer35mmFrame: (perUm2 * w * h * 1e6) / (crystals / seconds),
    }
    if (values.json) io.out(JSON.stringify(result, null, 2))
    else {
      io.out(table(['graphics', result.adapter], [
        ['picture', `${source.width}×${source.height} synthetic, ${film.name}, ${format}`],
        ['first run', duration(first)],
        ['second run', `${duration(seconds)} for ${large(crystals)} crystals`],
        ['speed', `${large(result.crystalsPerSecond)} crystals/s`],
        ['one 35 mm frame', `about ${duration(result.secondsPer35mmFrame)} of crystal work`],
      ]))
    }
  } finally {
    session.dispose()
  }
  return EXIT.ok
}
