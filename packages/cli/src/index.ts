/** The `bromsilber` command. */
import manifest from '../package.json' with { type: 'json' }
import { bench } from './bench.ts'
import { filmCommand } from './check.ts'
import { develop } from './develop.ts'
import { info } from './info.ts'
import { CliError, EXIT, messageOf, usage, type Io } from './io.ts'
import { list, LISTS } from './list.ts'
import { microscope } from './microscope.ts'

export { CliError, EXIT, type Io } from './io.ts'

const HELP = `bromsilber ${manifest.version}: analogue film for digital photos, crystal by crystal.

  bromsilber develop <files…> --film <id|film.json> [options]
  bromsilber microscope <file> --film <id> [--at 0.5,0.5] [--width 60] [--show clouds|crystals] [--size 1200]
  bromsilber info <file> [--json]
  bromsilber films | papers | scanners | developers | printers [--json]
  bromsilber film check <film.json> [--json]
  bromsilber bench [--film <id>] [--format super-8] [--size 1024] [--json]

Film and exposure
  --film <id|film.json>   a film of the library (bromsilber films) or a film file
  --recipe <file.json>    a saved recipe; the options below override it
  --ev <stops>            on top of the metered exposure, e.g. +1 or -0.7
  --push <stops>          push (+) or pull (-) development
  --developer <id>        black and white developer
  --format <name>         35mm (default), half-frame, super-35, super-16, super-8, 645, 6x6, 6x7, 6x9, 4x5, 8x10, 110, instax-mini, polaroid, pack-film
  --seed <n>              where the crystals lie (default: from the file name)

From negative to picture (default: as usual for the film)
  --scan <scanner>        scan, e.g. minilab
  --print <paper>         darkroom print
  --grade <00|0..5>       contrast of variable contrast paper
  --view <lightbox|projection>  the film itself

Result
  --size <pixels>         longest side; default is the full resolution
  --fast                  computed at the output size, like the app's preview (default 2048 px, 8 bit)
  --type <tiff|png|jpeg>  default tiff
  --bits <8|16>           default 16 for tiff, 8 otherwise
  --space <name>          srgb (default), display-p3, adobe-rgb, prophoto, rec2020
  --quality <1..100>      JPEG, default 92
  --out <directory>       default: the current directory; nothing is overwritten
  --save-recipe           write the recipe next to the picture
  --quiet                 paths only

Input: camera RAW files, DNG, TIFF and PNG.
Exit codes: 0 done, 1 failed, 2 wrong usage, 3 no graphics device, 130 interrupted.`

export async function main(argv: string[], io: Io): Promise<number> {
  const [command, ...args] = argv
  try {
    if (command === '--version' || command === '-v') io.out(manifest.version)
    else if (command === undefined) {
      io.err(HELP)
      return EXIT.usage
    } else if (command === 'help' || command === '--help' || command === '-h' || args.includes('--help') || args.includes('-h')) io.out(HELP)
    else if (command === 'develop') return await develop(args, io)
    else if (command === 'microscope') return await microscope(args, io)
    else if (command === 'info') return await info(args, io)
    else if (command === 'film') return await filmCommand(args, io)
    else if (command === 'bench') return await bench(args, io)
    else if (Object.hasOwn(LISTS, command)) return list(command, args, io)
    else throw usage(`Unknown command "${command}". \`bromsilber help\` lists the commands.`)
    return EXIT.ok
  } catch (error) {
    io.progress?.('')
    if (error instanceof CliError) {
      io.err(error.message)
      return error.exitCode
    }
    // Not foreseen: the trace helps with the bug report.
    io.err(`Unexpected error: ${messageOf(error)}`)
    if (error instanceof Error && error.stack) io.err(error.stack)
    return EXIT.failed
  }
}
