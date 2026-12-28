/**
 * Develops the pictures on the three strips of film of the first page and writes them as PNG. They are then scaled to 660 × 440 and saved as
 * WebP (quality 80) in apps/web/src/components/roll/start.
 *
 *   node tools/render/start.ts <folder of camera files> <out folder> [name,name …]
 *
 * Camera files, both CC0 from https://raw.pixls.us: s23.dng (Samsung Galaxy S23, 16:9) and pixel8pro.dng (Google Pixel 8 Pro, 16bit 4:3). The
 * other pictures come from the sample scenes of the app.
 */
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createSession, developer, film, mainFormat, scanner, writePng } from '../../packages/engine/src/index.ts'
import { testGpu } from '../../packages/engine/src/testing/index.ts'
import { decode } from '../../packages/raw/src/index.ts'
import { decodeScene } from '../scenes/load.ts'

type Crop = [x: number, y: number, width: number, height: number]
const WHOLE: Crop = [0, 0, 1, 1]
const FRAMES: [name: string, source: string, filmId: string, crop: Crop][] = [
  ['velvia-1', 's23.dng', 'fuji-velvia-50', [0.1, 0, 0.843, 1]],
  ['velvia-2', 'landscape', 'fuji-velvia-50', WHOLE],
  ['velvia-3', 's23.dng', 'fuji-velvia-50', [0.44, 0.2, 0.5, 0.593]],
  ['velvia-4', 'landscape', 'fuji-velvia-50', [0.3, 0.42, 0.58, 0.58]],
  ['cinestill-1', 'night-large', 'cinestill-800t', WHOLE],
  ['cinestill-2', 'night-large', 'cinestill-800t', [0.45, 0.05, 0.55, 0.55]],
  ['cinestill-3', 'night-large', 'cinestill-800t', [0.02, 0.4, 0.55, 0.55]],
  ['cinestill-4', 'interior', 'cinestill-800t', WHOLE],
  ['trix-1', 'pixel8pro.dng', 'kodak-tri-x-400', [0, 0.06, 1, 0.889]],
  ['trix-2', 'interior', 'kodak-tri-x-400', WHOLE],
  ['trix-3', 'night-large', 'kodak-tri-x-400', [0.3, 0.2, 0.7, 0.7]],
  ['trix-4', 'portrait', 'kodak-tri-x-400', [0.05, 0.05, 0.9, 0.9]],
]

const [camera, out, only] = process.argv.slice(2)
if (!camera || !out) throw new Error('usage: node tools/render/start.ts <folder of camera files> <out folder> [name,name …]')
const gpu = await testGpu()
for (const [name, source, filmId, [x, y, width, height]] of FRAMES) {
  if (only && !only.split(',').includes(name)) continue
  const session = createSession(gpu)
  const photo = source.endsWith('.dng')
    ? await decode(new Uint8Array(await readFile(path.join(camera, source))))
    : await decodeScene(new Uint8Array(await readFile(new URL(`../../apps/web/public/scenes/${source}.bin`, import.meta.url))))
  const stock = film(filmId)
  const { suggestedEv } = await session.load(photo)
  session.configure({
    film: stock,
    recipe: {
      schema: 'recipe/1', filmId, seed: 7, frame: { format: mainFormat(stock), crop: { x, y, width, height } },
      exposure: { ev: suggestedEv, white: stock.balanceKelvin < 4000 || source.startsWith('night') ? 'film' : 'corrected' },
      development: { pushStops: 0, celsiusOffset: 0, agitation: 'normal', developerId: stock.process.developer },
      output: { mode: 'scan', scannerId: 'minilab', inversion: 'profiled', brightness: 0, contrast: 1, balance: [0, 0, 0], black: 0, white: 1 },
    },
    scanner: scanner('minilab'),
    developer: stock.process.developer && stock.kind.startsWith('bw') ? developer(stock.process.developer) : undefined,
  })
  const { image } = await session.preview({ maxWidth: 720, maxHeight: 720 })
  await writeFile(path.join(out, `${name}.png`), new Uint8Array(await (await writePng(image)).arrayBuffer()))
  console.log(name, filmId, `${image.width}×${image.height}`)
}
process.exit(0)
