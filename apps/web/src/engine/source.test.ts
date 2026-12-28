import { describe, expect, it } from 'vitest'
import { sourceColorFromSpace } from '@bromsilber/engine/color/camera'
import { suggestLamps } from '@bromsilber/engine/source/lamps'
import type { SourceImage } from '@bromsilber/engine/types/image'
import { isScene, renderNeutral, shrinkSource } from './source.ts'

/** An even linear picture of 18 % grey. */
const grey = (width = 8, height = 4): SourceImage => ({
  width, height, layout: 'rgb', data: new Float32Array(width * height * 3).fill(0.18),
  black: [0, 0, 0, 0], white: [1, 1, 1, 1], color: sourceColorFromSpace('srgb'), midGrey: 0.18, orientation: 1, exif: {},
})

describe('source', () => {
  // The decoder is asked next, and it says what is wrong; a browser's own error would end up as "unknown".
  it('takes a file that cannot be read for no scene', async () => {
    const gone = { slice: () => ({ text: () => Promise.reject(new DOMException('gone', 'NotReadableError')) }) } as unknown as Blob
    expect(await isScene(gone)).toBe(false)
    expect(await isScene(new Blob(['BSCN....']))).toBe(true)
  })

  it('shrinks to camera RGB with the same colour description', () => {
    const small = shrinkSource(grey(64, 32), 16)
    expect([small.width, small.height]).toEqual([16, 8])
    expect(small.data[0]).toBeCloseTo(0.181, 2)
    expect(small.midGrey).toBe(0.18)
  })

  it('keeps a finished picture finished, so that its lamps glow in test pictures of it too', () => {
    const night = grey(64, 32)
    night.data.fill(0.01)
    for (let y = 8; y < 12; y++) night.data.fill(1, 3 * (y * 64 + 8), 3 * (y * 64 + 12))
    night.finished = true
    const small = shrinkSource(night, 32)
    expect(suggestLamps(small)).toBe(suggestLamps(night))
    expect(suggestLamps(small)).toBeGreaterThan(0)
    // Camera files stay camera files.
    expect(suggestLamps(shrinkSource(grey(), 4))).toBeUndefined()
  })

  it('renders a grey card grey, brighter with exposure', () => {
    const source = grey()
    const proxy = { data: new Float32Array([0.18, 0.18, 0.18, 1]), width: 1, height: 1 }
    const [r, g, b, a] = renderNeutral(proxy, source, 0, 'srgb')
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(1)
    expect(g).toBeGreaterThan(110)
    expect(g).toBeLessThan(126)
    expect(a).toBe(255)
    expect(renderNeutral(proxy, source, 1, 'srgb')[1]).toBeGreaterThan(g + 25)
  })
})
