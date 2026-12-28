/**
 * Develop a photo or a sample scene with one film and write a PNG.
 *   node tools/render/film.ts <raw file | scene name> <film id> <out.png> [--print <paper id>] [--side 1200] [--ev 0] [--grade 2]
 */
import { readFile, writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { createSession, developer, film, paper, scanner, writePng, type Recipe } from '../../packages/engine/src/index.ts'
import { testGpu } from '../../packages/engine/src/testing/index.ts'
import { decode } from '../../packages/raw/src/index.ts'
import { decodeScene } from '../scenes/load.ts'

const { positionals, values } = parseArgs({ allowPositionals: true, options: { print: { type: 'string' }, side: { type: 'string' }, ev: { type: 'string' }, grade: { type: 'string' } } })
const [input, filmId, out] = positionals
const source = /[./]/.test(input)
  ? await decode(new Uint8Array(await readFile(input)))
  : await decodeScene(new Uint8Array(await readFile(new URL(`../../apps/web/public/scenes/${input}.bin`, import.meta.url))))
const session = createSession(await testGpu())
const stock = film(filmId)
const { suggestedEv } = await session.load(source)
const recipe: Recipe = {
  schema: 'recipe/1', filmId, seed: 7, frame: { format: stock.packaging?.format ?? '35mm' },
  exposure: { ev: suggestedEv + Number(values.ev ?? 0), white: stock.balanceKelvin < 4000 || input.startsWith('night') ? 'film' : 'corrected' },
  development: { pushStops: 0, celsiusOffset: 0, agitation: 'normal', developerId: stock.process.developer },
  output: values.print
    ? { mode: 'print', paperId: values.print, exposure: 0, filters: [0, 0, 0], grade: Number(values.grade ?? 2) }
    : { mode: 'scan', scannerId: 'minilab', inversion: 'profiled', brightness: 0, contrast: 1, balance: [0, 0, 0], black: 0, white: 1 },
}
session.configure({ film: stock, recipe, paper: values.print ? paper(values.print) : undefined, scanner: scanner('minilab'), developer: stock.process.developer && stock.kind.startsWith('bw') ? developer(stock.process.developer) : undefined })
const side = Number(values.side ?? 1200)
const { image, stats } = await session.preview({ maxWidth: side, maxHeight: side })
await writeFile(out, new Uint8Array(await (await writePng(image)).arrayBuffer()))
console.log(filmId, `${image.width}×${image.height}`, `${stats.milliseconds.toFixed(0)} ms`, `EV ${recipe.exposure.ev.toFixed(2)}`)
process.exit(0)
