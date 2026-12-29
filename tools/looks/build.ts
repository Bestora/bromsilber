/**
 * Measures what the pictures of every film look like and writes data/looks.json, by which the app helps to choose a film.
 * To be run again after films were fitted, or after the way they are shown has changed:
 *
 *   node tools/looks/build.ts [part/parts]     with a part, the result is written next to the file, to be joined by `join`
 *   node tools/looks/build.ts join parts
 */
import { readFile, rm, writeFile } from 'node:fs/promises'
import { film, films } from '../../packages/engine/src/index.ts'
import { testGpu } from '../../packages/engine/src/testing/index.ts'
import { chart, look, type Look } from './measure.ts'

const FILE = new URL('../../data/looks.json', import.meta.url)
const partFile = (part: number) => new URL(`../../data/looks.${part}.tmp`, import.meta.url)

/** Whole numbers: half a unit of CIELAB cannot be seen. */
const compact = ({ lab, grain, glow }: Look): number[] => [...lab.map(Math.round), Math.round(grain * 10), Math.round(glow * 100)]

async function save(looks: Record<string, number[]>): Promise<void> {
  const lines = Object.keys(looks).sort().map(id => `    ${JSON.stringify(id)}: ${JSON.stringify(looks[id])}`)
  const about = 'Written by tools/looks/build.ts. Per film: CIELAB of the 24 patches of a colour chart as the app shows it by default, RMS granularity x 10000 on the scale of 35 mm, halation x 100.'
  await writeFile(FILE, `{\n  "about": ${JSON.stringify(about)},\n  "films": {\n${lines.join(',\n')}\n  }\n}\n`)
  console.log(`data/looks.json: ${lines.length} films`)
}

const [what, count] = process.argv.slice(2)
if (what === 'join') {
  const parts = await Promise.all(Array.from({ length: Number(count) }, async (_, i) => JSON.parse(await readFile(partFile(i), 'utf8')) as Record<string, number[]>))
  await save(Object.assign({}, ...parts) as Record<string, number[]>)
  for (let i = 0; i < Number(count); i++) await rm(partFile(i))
} else {
  const [part, parts] = what ? what.split('/').map(Number) as [number, number] : [0, 1]
  const session = await chart(await testGpu())
  const looks: Record<string, number[]> = {}
  for (const { id } of films.filter((_, i) => i % parts === part)) looks[id] = compact(await look(session, film(id)))
  if (parts > 1) await writeFile(partFile(part), JSON.stringify(looks))
  else await save(looks)
}
process.exit(0)
