/** `bromsilber info`: what the decoder reads from a file. */
import { EXIT, table, usage, type Io } from './io.ts'
import { parse } from './options.ts'
import { readPhoto } from './photo.ts'

const tidy = (value: number) => String(+value.toFixed(4))
const shutter = (s: number) => (s < 1 ? `1/${Math.round(1 / s)} s` : `${tidy(s)} s`)
const CFA = ['R', 'G', 'B']

export async function info(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } })
  if (positionals.length !== 1) throw usage('info needs one file: bromsilber info photo.CR3')
  const [path] = positionals
  const { source, type, bytes } = await readPhoto(path)
  const { data, preview, gainMaps, warnings, color, exif, ...rest } = source
  if (values.json) {
    io.out(JSON.stringify({ file: path, type, bytes, ...rest, color, exif, gainMaps: gainMaps?.length ?? 0, previewBytes: preview?.length ?? 0, warnings }, null, 2))
    return EXIT.ok
  }
  const rows: [string, string | undefined][] = [
    ['file', `${type.toUpperCase()}, ${(bytes / 1e6).toFixed(1)} MB`],
    ['camera', [exif.make, exif.model].filter(Boolean).join(' ') || undefined],
    ['lens', exif.lens],
    ['exposure', [exif.shutterS && shutter(exif.shutterS), exif.aperture && `f/${tidy(exif.aperture)}`, exif.iso && `ISO ${exif.iso}`,
      exif.focalLengthMm && `${tidy(exif.focalLengthMm)} mm`].filter(Boolean).join(', ') || undefined],
    ['taken', exif.takenAt],
    ['size', `${source.width}×${source.height} (${tidy((source.width * source.height) / 1e6)} MP, sensor orientation)`],
    ['orientation', String(source.orientation)],
    ['samples', source.layout === 'bayer' ? `Bayer mosaic ${source.cfa!.map(c => CFA[c]).join('')}` : 'three channels per pixel'],
    ['black', source.black.slice(0, source.layout === 'bayer' ? 4 : 3).map(tidy).join(' ')],
    ['white', source.white.slice(0, source.layout === 'bayer' ? 4 : 3).map(tidy).join(' ')],
    ['mid grey', `${tidy(100 * source.midGrey)} % of the range`],
    ['scene white', `x ${color.whiteXy[0].toFixed(4)}, y ${color.whiteXy[1].toFixed(4)}; camera RGB ${color.neutral.map(tidy).join(' ')}`],
    ['camera → XYZ', [0, 3, 6].map(i => color.toXyz.slice(i, i + 3).map(v => v.toFixed(4)).join(' ')).join(' | ')],
    ['shading maps', gainMaps?.length ? String(gainMaps.length) : 'none'],
    ['preview', preview ? `embedded JPEG, ${(preview.length / 1e3).toFixed(0)} kB` : 'none'],
    ...warnings.map((w): [string, string] => ['warning', w]),
  ]
  const [head, ...body] = rows.filter(([, v]) => v !== undefined) as [string, string][]
  io.out(table(head, body))
  return EXIT.ok
}
