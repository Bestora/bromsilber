/** data/looks.json has to follow the films: this measures a few of them again. */
import { describe, expect, it } from 'vitest'
import looks from '../../../../../data/looks.json'
import { readFile } from 'node:fs/promises'
import { createSession, film, films } from '../../../../../packages/engine/src/index.ts'
import { testGpu } from '../../../../../packages/engine/src/testing/index.ts'
import { chart, labOf, look, showAsApp } from '../../../../../tools/looks/measure.ts'
import { decodeScene } from '../../../../../tools/scenes/load.ts'
import { shrinkSource } from '../../engine/source.ts'
import { createDuel } from './duel.ts'
import { contenders, GLANCE_FILM, shares, WISH } from './looks.ts'

describe('looks of films', () => {
  it('knows CIELAB', () => {
    labOf([255, 255, 255]).forEach((v, i) => expect(v).toBeCloseTo([100, 0, 0][i]!, 0))
    expect(labOf([119, 119, 119])[0]).toBeCloseTo(50, 0)
    const [, a, b] = labOf([255, 0, 0])
    expect([Math.round(a), Math.round(b)]).toEqual([80, 67])
  })

  it('is up to date', async () => {
    // One of each kind of picture: scan, darkroom print, slide, cinema print, instant print. If it fails: node tools/looks/build.ts
    const session = await chart(await testGpu())
    for (const id of ['kodak-gold-200', 'kodak-tri-x-400', 'fuji-velvia-50', 'kodak-vision3-500t-5219', 'polaroid-600']) {
      const kept = (looks.films as Record<string, number[]>)[id]!, { lab, grain, glow } = await look(session, film(id))
      lab.forEach((v, i) => expect(Math.abs(v - kept[i]!), `${id}, patch ${Math.floor(i / 3) + 1}, ${'Lab'[i % 3]}`).toBeLessThan(1.6))
      expect(kept[72]).toBe(Math.round(grain * 10))
      expect(kept[73]).toBe(Math.round(glow * 100))
    }
  }, 60_000)

  it('tells how different a real photo looks on two films', async () => {
    // Otherwise people are asked to choose between two pictures that look the same.
    const session = createSession(await testGpu())
    await session.load(shrinkSource(await decodeScene(new Uint8Array(await readFile(new URL('../../../public/scenes/landscape.bin', import.meta.url)))), 96))
    const picture = async (id: string) => {
      showAsApp(session, film(id))
      return (await session.preview({ maxWidth: 60, maxHeight: 40, grain: 'off' })).image.data
    }
    const labs = (data: ArrayLike<number>) => Array.from({ length: data.length / 4 }, (_, i) => labOf([data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!]))
    const weight = shares(await picture(GLANCE_FILM), GLANCE_FILM)
    const field = { colour: ['kodak-portra-400', 'kodak-ektar-100', 'polaroid-600', 'fuji-velvia-50', 'kodak-verita-200d-5206'], bw: ['kodak-tri-x-400', 'fuji-neopan-1600', 'kodak-plus-x-125', 'rollei-ortho-25', 'polaroid-664'] }
    for (const group of ['colour', 'bw'] as const) {
      const duel = createDuel(contenders(films.map(({ id }) => film(id)), group, () => false, weight), WISH[group])
      const seen: ReturnType<typeof labs>[] = []
      for (const id of field[group]) seen.push(labs(await picture(id)))
      for (let a = 0; a < seen.length; a++) for (let b = 0; b < a; b++) {
        const n = seen[a]!.length
        const brighter = seen[a]!.reduce((sum, p, i) => sum + p[0]! - seen[b]![i]![0]!, 0) / n
        const real = Math.sqrt(seen[a]!.reduce((sum, p, i) => sum + p.reduce((s, v, c) => s + (v - seen[b]![i]![c]!) ** 2, 0), 0) / n - brighter ** 2)
        const told = duel.difference(field[group][a]!, field[group][b]!)
        expect(Math.abs(real - told), `${field[group][a]} beside ${field[group][b]}: ${real.toFixed(1)}, foretold ${told.toFixed(1)}`).toBeLessThan(1.5 + 0.2 * told)
      }
    }
  }, 60_000)
})
