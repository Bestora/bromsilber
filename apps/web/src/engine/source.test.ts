import { describe, expect, it } from 'vitest'
import { sourceColorFromSpace } from '@bromsilber/engine/color/camera'
import type { SourceImage } from '@bromsilber/engine/types/image'
import { renderNeutral, shrinkSource } from './source.ts'

/** An even linear picture of 18 % grey. */
const grey = (width = 8, height = 4): SourceImage => ({
  width, height, layout: 'rgb', data: new Float32Array(width * height * 3).fill(0.18),
  black: [0, 0, 0, 0], white: [1, 1, 1, 1], color: sourceColorFromSpace('srgb'), midGrey: 0.18, orientation: 1, exif: {},
})

describe('source', () => {
  it('shrinks to camera RGB with the same colour description', () => {
    const small = shrinkSource(grey(64, 32), 16)
    expect([small.width, small.height]).toEqual([16, 8])
    expect(small.data[0]).toBeCloseTo(0.181, 2)
    expect(small.midGrey).toBe(0.18)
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
