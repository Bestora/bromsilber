/** data/looks.json has to follow the films: this measures a few of them again. */
import { describe, expect, it } from 'vitest'
import looks from '../../../../../data/looks.json'
import { film } from '../../../../../packages/engine/src/index.ts'
import { testGpu } from '../../../../../packages/engine/src/testing/index.ts'
import { chart, labOf, look } from '../../../../../tools/looks/measure.ts'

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
})
