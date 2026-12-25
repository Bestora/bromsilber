import { describe, expect, it } from 'vitest'
import { apronFor, cut } from '../src/render/tiles.ts'
import { maxDiff } from '../src/testing/index.ts'
import { bayerSource, crop, develop, rgbSource, session, setup } from './session.helpers.ts'

describe('full development', () => {
  it('tiles cover a rectangle exactly once, all computed at one size with the apron around them', () => {
    const tiles = cut({ x: -5, y: 3, width: 250, height: 90 }, 100, 8)
    expect(tiles.map(t => [t.inner.x, t.inner.width])).toEqual([[-5, 100], [95, 100], [195, 50]])
    for (const { inner, outer } of tiles) {
      expect([outer.width, outer.height]).toEqual([116, 106])
      expect(outer.x).toBeLessThanOrEqual(inner.x - 8)
      expect(outer.x + outer.width).toBeGreaterThanOrEqual(inner.x + inner.width + 8)
    }
  })

  const scanned = setup().recipe.output
  // Dodging and burning is placed by the position in the frame, which every tile has to know.
  const printed = {
    mode: 'print', paperId: 'kodak-portra-endura-paper', exposure: 0, filters: [0, 0, 0],
    local: [{ shape: 'circle', x: 0.4, y: 0.5, size: 0.2, feather: 0.5, stops: 1 }],
  } as const
  it.each([['scanned RGB', rgbSource, scanned], ['printed Bayer', bayerSource, printed]])('develops %s tiles without visible joins', async (_, make, output) => {
    const wanted = setup({ exposure: { ev: 0, white: 'film', vignetteStops: 1 }, output: structuredClone(output) as never })
    const whole = await develop(await session(make(), wanted, { tileSize: 4096 }))
    const tiled = await develop(await session(make(), wanted, { tileSize: 64 }))
    // 16-bit codes: 40 is a sixth of a step of an 8-bit picture.
    expect(maxDiff(whole.data, tiled.data)).toBeLessThan(40)
  })

  it('gives tiles an apron as wide as what spreads sideways', () => {
    const film = { scatter: { coreUm: [25, 25, 25, 0], wideUm: [60, 60, 60, 0], wideWeight: [0.2, 0.2, 0.2, 0] }, cloudUm: [1, 1, 1, 0], development: { inhibition: [[1, 0, 0, 0]], inhibitorUm: 90, time: 1 } }
    expect(apronFor(film as never, 30, 0)).toBeGreaterThanOrEqual(9 + 12)
  })

  it('downscales a development by exact area averaging', async () => {
    const s = await session(rgbSource(96, 64), setup(), { tileSize: 24 })
    const full = await develop(s, { bits: 32, colorSpace: 'linear-rec2020' })
    const small = await develop(s, { bits: 32, colorSpace: 'linear-rec2020', maxSide: 40 })
    expect([small.width, small.height]).toEqual([40, 27])
    const expected = new Float64Array(40 * 27 * 3)
    for (let j = 0; j < 27; j++) {
      for (let i = 0; i < 40; i++) {
        for (let y = 0; y < 64; y++) {
          const h = Math.max(0, Math.min(y + 1, ((j + 1) * 64) / 27) - Math.max(y, (j * 64) / 27))
          for (let x = 0; x < 96 && h > 0; x++) {
            const w = Math.max(0, Math.min(x + 1, (i + 1) * 2.4) - Math.max(x, i * 2.4))
            for (let c = 0; c < 3; c++) expected[3 * (j * 40 + i) + c] += (w * h * full.data[3 * (y * 96 + x) + c]) / (2.4 * (64 / 27))
          }
        }
      }
    }
    expect(maxDiff(small.data, expected)).toBeLessThan(1e-4)
  })

  it('keeps a running development on the settings it started with, lets previews in between, and can be aborted', async () => {
    const s = await session(rgbSource(), setup(), { tileSize: 64 })
    const alone = await develop(s)
    const order: string[] = []
    let between: Promise<unknown> | undefined
    const during = await develop(s, {
      onProgress: (done, total) => {
        order.push(`tile ${done}/${total}`)
        if (done !== 1) return
        s.configure(setup({ exposure: { ev: 2, white: 'film' } }))
        between = s.preview({ maxWidth: 48, maxHeight: 32 }).then(() => order.push('preview'))
      },
    })
    await between
    expect(maxDiff(during.data, alone.data)).toBe(0)
    expect(order.indexOf('preview')).toBeGreaterThan(0)
    expect(order.indexOf('preview')).toBeLessThan(order.indexOf('tile 6/6'))

    const stop = new AbortController()
    let tiles = 0
    await expect(develop(s, { signal: stop.signal, onProgress: done => { tiles = done; stop.abort() } })).rejects.toMatchObject({ name: 'AbortError' })
    expect(tiles).toBe(1)
    expect((await s.preview({ maxWidth: 48, maxHeight: 32 })).image.width).toBe(48)
  })
})
