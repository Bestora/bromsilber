import { describe, expect, it } from 'vitest'
import { clipHill, clipLine, sceneTones, TONE_RANGE, toneHill, toneSpan } from './tones.ts'

const grey = (v: number, pixels = 4) => Uint8ClampedArray.from({ length: pixels * 4 }, (_, i) => (i % 4 === 3 ? 255 : v))
const stopOf = (bin: number) => TONE_RANGE.from + ((bin + 0.5) / TONE_RANGE.bins) * (TONE_RANGE.to - TONE_RANGE.from)

describe('tones of the scene', () => {
  it('puts an 18 % grey card at zero stops and paper white above two', () => {
    const peak = (v: number) => stopOf(sceneTones(grey(v)).indexOf(1))
    expect(Math.abs(peak(118))).toBeLessThan(0.34)
    expect(peak(255)).toBeCloseTo(2.5, 0)
    expect(peak(0)).toBeCloseTo(-8.8, 0)
  })
  it('stands on the ground and moves with the exposure', () => {
    const tones = sceneTones(grey(118))
    const hill = toneHill(tones, -1.7, 0, 2)
    const moved = toneHill(tones, -1.7, 1, 2)
    expect(hill[0][1]).toBe(0)
    expect(hill.at(-1)![1]).toBe(0)
    expect(Math.max(...hill.map(p => p[1]))).toBeCloseTo(2)
    expect(moved[5][0] - hill[5][0]).toBeCloseTo(Math.log10(2))
    expect(hill.every((p, i) => i === 0 || p[0] > hill[i - 1][0])).toBe(true)
  })
  it('names the stops that hold most of the scene, ignoring a few stray pixels', () => {
    const picture = new Uint8ClampedArray([...grey(118, 97), ...grey(255, 2), ...grey(0, 1)])
    const [from, to] = toneSpan(sceneTones(picture))
    expect(Math.abs(from)).toBeLessThan(0.34)
    expect(to).toBe(from)
    const [dark, light] = toneSpan(sceneTones(new Uint8ClampedArray([...grey(30, 50), ...grey(230, 50)])))
    expect(dark).toBeLessThan(-3)
    expect(light).toBeGreaterThan(1.5)
  })
  it('closes a cut hill down to the ground', () => {
    expect(clipHill([[0, 0], [2, 2], [4, 0]], 1, 3)).toEqual([[1, 0], [1, 1], [2, 2], [3, 1], [3, 0]])
    expect(clipHill([[0, 0], [2, 2], [4, 0]], -1, 5)).toEqual([[0, 0], [2, 2], [4, 0]])
    expect(clipHill([[0, 0], [1, 0]], 5, 6)).toEqual([])
  })
  it('cuts lines exactly at the edges of the window', () => {
    expect(clipLine([[0, 0], [2, 2], [4, 2]], 1, 3)).toEqual([[1, 1], [2, 2], [3, 2]])
    expect(clipLine([[0, 0], [4, 4]], 1, 3)).toEqual([[1, 1], [3, 3]])
  })
})
