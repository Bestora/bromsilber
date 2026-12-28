/** `bromsilber develop`: photos → film → pictures. */
import { basename, extname } from 'node:path'
import type { FilmSession, FilmSetup } from '@bromsilber/engine/contracts'
import { exportName } from '@bromsilber/engine/export/names'
import { describeFilm } from '@bromsilber/engine/film/validate'
import { paper } from '@bromsilber/engine/print/papers'
import { createSession } from '@bromsilber/engine/render/session'
import { frameGeometry } from '@bromsilber/engine/source/geometry'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { OutputImage, OutputSpace, SourceImage } from '@bromsilber/engine/types/image'
import { FORMAT_MM, type FilmFormat, type Recipe } from '@bromsilber/engine/types/recipe'
import { loadFilm, readJson } from './film.ts'
import { nodeGpu, type NodeGpu } from './gpu.ts'
import { CliError, duration, EXIT, large, messageOf, progressLine, usage, type Io } from './io.ts'
import { choice, number, parse, text, type Values } from './options.ts'
import { encodeImage, EXTENSION, writeNew } from './output.ts'
import { readPhoto } from './photo.ts'
import { buildRecipe, checkRecipe, seedFrom, type Choices, type RecipeFile } from './recipe.ts'

/** Longest side of a `--fast` picture without `--size`. */
const FAST_SIDE = 2048

const FORMATS = Object.keys(FORMAT_MM) as FilmFormat[]
const SPACES = ['srgb', 'display-p3', 'adobe-rgb', 'prophoto', 'rec2020'] as const

/** Options that describe how a photo is treated; `microscope` takes them too. */
export const RECIPE_OPTIONS = {
  film: { type: 'string' }, recipe: { type: 'string' }, format: { type: 'string' }, ev: { type: 'string' }, push: { type: 'string' },
  developer: { type: 'string' }, seed: { type: 'string' },
} as const

const OPTIONS = {
  ...RECIPE_OPTIONS,
  print: { type: 'string' }, grade: { type: 'string' }, scan: { type: 'string' }, view: { type: 'string' },
  size: { type: 'string' }, fast: { type: 'boolean' }, out: { type: 'string' }, type: { type: 'string' }, bits: { type: 'string' },
  space: { type: 'string' }, quality: { type: 'string' }, 'save-recipe': { type: 'boolean' }, quiet: { type: 'boolean' },
} as const

/** What the options and the recipe file ask for, the same for every photo of a run. */
export interface Treatment {
  film: FilmStock
  file: RecipeFile
  choices: Choices
  /** Stops on top of the metered exposure; replaces the exposure of the recipe file. */
  ev: number | undefined
}

export async function treatmentOf(values: Values): Promise<Treatment> {
  const path = text(values, 'recipe')
  const file = path === undefined ? {} : checkRecipe(await readJson(path, 'recipe'))
  const given = text(values, 'film')
  if (given === undefined && file.filmId === undefined) throw usage('No film: give --film <id or film.json>, or a --recipe that names one')
  const film = await loadFilm(given ?? file.filmId!)
  const gradeText = text(values, 'grade')
  const choices: Choices = {
    format: choice(values, 'format', FORMATS),
    push: number(values, 'push', -3, 4),
    developer: text(values, 'developer'),
    paper: text(values, 'print'),
    // Grade 00 is written like that in the darkroom; the engine calls it -1.
    grade: gradeText === '00' ? -1 : number(values, 'grade', -1, 5),
    scanner: text(values, 'scan'),
    view: choice(values, 'view', ['lightbox', 'projection']),
    seed: number(values, 'seed', 0, 0xffffffff, true),
  }
  if ([choices.paper, choices.scanner, choices.view].filter(v => v !== undefined).length > 1) throw usage('--print, --scan and --view exclude each other')
  const treatment = { film, file, choices, ev: number(values, 'ev', -10, 10) }
  // Mistakes in options and recipe show before the first photo is decoded.
  buildRecipe(film, file, choices, 0)
  return treatment
}

/** Puts a photo into the session and settles its exposure. */
export async function loadInto(session: FilmSession, source: SourceImage, treatment: Treatment, name: string): Promise<{ setup: FilmSetup; metered: number | undefined }> {
  const { film, file, choices, ev } = treatment
  const recipe = buildRecipe(film, file, choices, seedFrom(basename(name)))
  const setup: FilmSetup = { film, recipe }
  // Configured before loading: the film decides how the light meter reads the photo.
  session.configure(setup)
  const { suggestedEv } = await session.load(source)
  let metered: number | undefined
  if (ev !== undefined || file.exposure?.ev === undefined) {
    // To a sixth of a stop, as in the app.
    metered = Math.round(suggestedEv * 6) / 6
    recipe.exposure.ev = metered + (ev ?? 0)
  }
  session.configure(setup)
  return { setup, metered }
}

interface Job {
  treatment: Treatment
  size: number | undefined
  fast: boolean
  type: 'tiff' | 'png' | 'jpeg'
  bits: 8 | 16
  space: OutputSpace
  quality: number
  directory: string
  saveRecipe: boolean
  quiet: boolean
}

function jobOf(values: Values, treatment: Treatment): Job {
  const fast = values.fast === true
  const type = choice(values, 'type', ['tiff', 'png', 'jpeg']) ?? 'tiff'
  const bits = choice(values, 'bits', ['8', '16']) ?? (type === 'tiff' && !fast ? '16' : '8')
  const space = choice(values, 'space', SPACES) ?? 'srgb'
  if (bits === '16' && type === 'jpeg') throw usage('JPEG holds 8 bit only: use --type tiff or png for 16 bit')
  if (bits === '16' && fast) throw usage('--fast makes 8 bit pictures: leave out --bits 16')
  if (fast && space !== 'srgb' && space !== 'display-p3') throw usage('--fast knows the colour spaces srgb and display-p3 only')
  return {
    treatment,
    size: number(values, 'size', 16, 100_000, true),
    fast,
    type,
    bits: bits === '16' ? 16 : 8,
    space,
    quality: number(values, 'quality', 1, 100, true) ?? 92,
    directory: text(values, 'out') ?? '.',
    saveRecipe: values['save-recipe'] === true,
    quiet: values.quiet === true,
  }
}

const describe = ({ film, recipe }: FilmSetup): string => {
  const push = recipe.development.pushStops
  const output = recipe.output
  return [
    film.name,
    push ? `${push > 0 ? 'push' : 'pull'} ${Math.abs(push)}` : '',
    output.mode === 'print' ? `${paper(output.paperId).name}${output.grade === undefined ? '' : ` grade ${output.grade}`}` : '',
  ].filter(Boolean).join(', ')
}

async function developOne(path: string, job: Job, session: FilmSession, device: NodeGpu, io: Io): Promise<void> {
  const note = (message: string) => { if (!job.quiet) io.err(message) }
  const start = performance.now()
  io.progress?.(`${basename(path)}: reading`)
  const { source } = await readPhoto(path)
  io.progress?.('')
  for (const warning of source.warnings) io.err(`${basename(path)}: ${warning}`)

  io.progress?.(`${basename(path)}: preparing the film`)
  const { setup, metered } = await loadInto(session, source, job.treatment, path)
  const { recipe, film } = setup
  const geometry = frameGeometry(source, recipe.frame)
  const { frameWidth, frameHeight, umPerPixel } = geometry
  const side = Math.max(frameWidth, frameHeight)
  const wanted = job.size ?? (job.fast ? FAST_SIDE : undefined)
  // At full size there is nothing a preview could save.
  const preview = job.fast && wanted! < side
  const crystals = describeFilm(film).crystalsPerUm2 * frameWidth * frameHeight * umPerPixel ** 2
  io.progress?.('')
  note(`${basename(path)}: ${frameWidth}×${frameHeight}, ${describe(setup)}, EV ${recipe.exposure.ev.toFixed(2)}${metered === undefined ? '' : ` (metered ${metered >= 0 ? '+' : ''}${metered.toFixed(2)})`}`)

  const developing = performance.now()
  const seconds = () => (performance.now() - developing) / 1000
  let image: OutputImage
  let how: string
  if (preview) {
    io.progress?.('developing (fast)')
    const result = await session.preview({ maxWidth: wanted!, maxHeight: wanted!, colorSpace: job.space as 'srgb' | 'display-p3' })
    image = result.image
    how = result.stats.mode === 'explicit' ? 'crystal by crystal' : 'grain statistical'
  } else {
    io.progress?.(progressLine(0, 1, crystals, 0))
    const result = await session.develop({
      colorSpace: job.space, bits: job.bits, maxSide: wanted,
      // `--fast` holds at full size too: without this every crystal of the frame would be simulated after all.
      grain: job.fast ? 'fast' : 'crystals',
      onProgress: (done, total) => io.progress?.(progressLine(done, total, crystals, seconds())),
    })
    image = result.image
    // From what the engine did, not from what was asked for.
    how = result.stats.mode === 'explicit' ? `${large(crystals / seconds())} crystals/s` : 'grain statistical'
  }
  io.progress?.('')
  device.check()

  const data = await encodeImage(image, job.type, { ...source.exif, description: describe(setup) }, job.quality)
  const name = exportName(path, film.name, recipe.development.pushStops, EXTENSION[job.type])
  const written = writeNew(job.directory, name, data)
  io.out(written)
  if (job.saveRecipe) {
    const saved: Recipe = recipe
    io.out(writeNew(job.directory, `${basename(written, extname(written))}.recipe.json`, `${JSON.stringify(saved, null, 2)}\n`))
  }
  note(`  ${image.width}×${image.height} in ${duration((performance.now() - start) / 1000)}, ${large(crystals)} crystals on the frame, ${how}`)
}

export async function develop(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(args, OPTIONS)
  if (!positionals.length) throw usage('develop needs at least one photo: bromsilber develop photo.CR3 --film kodak-portra-400')
  const job = jobOf(values, await treatmentOf(values))
  const device = await nodeGpu()
  const session = createSession(device.gpu)
  let failures = 0
  try {
    for (const path of positionals) {
      try {
        await developOne(path, job, session, device, io)
      } catch (error) {
        io.progress?.('')
        // One bad file must not stop the rest of the roll.
        if (!(error instanceof CliError) && positionals.length === 1) throw error
        io.err(`${error instanceof CliError ? '' : `${path}: `}${messageOf(error)}`)
        // What the graphics device reported meanwhile is the likely cause; it must not count against the next photo.
        try { device.check() } catch (cause) { io.err(messageOf(cause)) }
        failures++
      }
    }
  } finally {
    session.dispose()
  }
  if (failures && positionals.length > 1) io.err(`${failures} of ${positionals.length} photos failed`)
  return failures ? EXIT.failed : EXIT.ok
}
