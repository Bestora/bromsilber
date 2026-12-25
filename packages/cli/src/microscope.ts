/** `bromsilber microscope`: the crystals or dye clouds of one spot of the negative. */
import { basename } from 'node:path'
import { exportName } from '@bromsilber/engine/export/names'
import { createSession } from '@bromsilber/engine/render/session'
import { frameGeometry } from '@bromsilber/engine/source/geometry'
import { loadInto, RECIPE_OPTIONS, treatmentOf } from './develop.ts'
import { nodeGpu } from './gpu.ts'
import { EXIT, usage, type Io } from './io.ts'
import { choice, number, parse, text } from './options.ts'
import { encodeImage, EXTENSION, writeNew } from './output.ts'
import { readPhoto } from './photo.ts'

const OPTIONS = {
  ...RECIPE_OPTIONS,
  at: { type: 'string' }, width: { type: 'string' }, size: { type: 'string' }, show: { type: 'string' },
  out: { type: 'string' }, type: { type: 'string' },
} as const

/** "0.5,0.5": across and down in the upright picture, 0..1. */
function spot(value = '0.5,0.5'): [number, number] {
  const parts = value.split(',').map(p => (p.trim() === '' ? NaN : Number(p)))
  if (parts.length !== 2 || !parts.every(p => p >= 0 && p <= 1)) throw usage(`--at takes two numbers from 0 to 1, such as 0.5,0.5, not "${value}"`)
  return [parts[0], parts[1]]
}

export async function microscope(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(args, OPTIONS)
  if (positionals.length !== 1) throw usage('microscope needs one photo: bromsilber microscope photo.CR3 --film kodak-tri-x-400 --at 0.5,0.5 --width 60')
  const [path] = positionals
  const [x, y] = spot(text(values, 'at'))
  const widthUm = number(values, 'width', 2, 2000) ?? 60
  const outputWidth = number(values, 'size', 64, 4096, true) ?? 1200
  const outputHeight = Math.round((outputWidth * 2) / 3)
  const show = choice(values, 'show', ['clouds', 'crystals']) ?? 'clouds'
  const type = choice(values, 'type', ['tiff', 'png', 'jpeg']) ?? 'png'
  const treatment = await treatmentOf(values)

  const device = await nodeGpu()
  const session = createSession(device.gpu)
  try {
    const { source } = await readPhoto(path)
    const { setup } = await loadInto(session, source, treatment, path)
    const { frameWidth, frameHeight, umPerPixel } = frameGeometry(source, setup.recipe.frame)
    const { image } = await session.microscope({
      centerXUm: x * frameWidth * umPerPixel,
      centerYUm: y * frameHeight * umPerPixel,
      widthUm, outputWidth, outputHeight,
      seed: setup.recipe.seed,
      show,
      lanes: [true, true, true, true],
    })
    device.check()
    const description = `${setup.film.name}, ${show}, ${widthUm} µm wide`
    const data = await encodeImage(image, type, { ...source.exif, description })
    const name = exportName(basename(path), `${setup.film.name} ${show} ${widthUm}um`, 0, EXTENSION[type])
    io.out(writeNew(text(values, 'out') ?? '.', name, data))
    const height = (widthUm * outputHeight) / outputWidth
    io.err(`${widthUm} × ${+height.toFixed(1)} µm of the negative, ${(widthUm / outputWidth).toPrecision(3)} µm per pixel`)
  } finally {
    session.dispose()
  }
  return EXIT.ok
}
