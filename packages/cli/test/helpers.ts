import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll } from 'vitest'
import { writeTiff } from '@bromsilber/engine/export/tiff'
import { film } from '@bromsilber/engine/film/library'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { main } from '../src/index.ts'

/** Runs the command in this process. */
export async function run(...argv: string[]): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = []
  const err: string[] = []
  const code = await main(argv, { out: t => out.push(t), err: t => err.push(t) })
  return { code, out: out.join('\n'), err: err.join('\n') }
}

const folders: string[] = []
afterAll(() => folders.forEach(path => rmSync(path, { recursive: true, force: true })))

export function folder(): string {
  const path = mkdtempSync(join(tmpdir(), 'bromsilber-cli-'))
  folders.push(path)
  return path
}

export function writeJson(directory: string, name: string, value: unknown): string {
  const path = join(directory, name)
  writeFileSync(path, JSON.stringify(value))
  return path
}

/**
 * A film of the library with a hundred times fewer and hundred times heavier crystals: nearly the same curves, but every crystal
 * stays affordable on a software GPU.
 */
export function coarseFilm(id: string): FilmStock {
  const stock = film(id)
  for (const emulsion of stock.emulsions) {
    for (const c of emulsion.crystals) {
      c.coveragePerUm2 /= 100
      c.densityPerCrystal *= 100
    }
  }
  return stock
}

/** A grey ramp with a red corner, 16 bit. */
export async function writePicture(directory: string, name: string, width = 48, height = 32): Promise<string> {
  const data = new Uint16Array(width * height * 3)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = 3000 + Math.round((50000 * x) / width)
      data.set(x < width / 4 && y < height / 4 ? [50000, 8000, 6000] : [v, v, v], 3 * (y * width + x))
    }
  }
  const path = join(directory, name)
  writeFileSync(path, new Uint8Array(await (await writeTiff({ width, height, channels: 3, data })).arrayBuffer()))
  return path
}
