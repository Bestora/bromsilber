import { describe, expect, it } from 'vitest'
import { suggestEv } from '../src/film/metering.ts'
import { hash, unit } from '../src/math/rng.ts'

type Part = [count: number, stops: number]

/** A frame of `count` pixels per part, each at a level in stops relative to mid grey. */
const frame = (...parts: Part[]): Float32Array =>
  Float32Array.from(parts.flatMap(([count, stops]) => Array.from({ length: count }, () => 0.18 * 2 ** stops)))

/** A surface with texture: levels spread evenly by ±1.5 stops around its middle. */
const textured = (count: number, stops: number): Part[] =>
  Array.from({ length: count }, (_, i) => [1, stops + 3 * (unit(hash(1, i)) - 0.5)])

/** A night street: black sky, dim walls, lit windows and lamps. `lamps` is their share of 10000 pixels. */
const nightStreet = (lamps: number): Part[] => [[4000, -8], ...textured(5300 - lamps, -4.5), ...textured(700, -0.5), [lamps, 3.5]]

describe('suggestEv', () => {
  it('trusts the camera for any ordinary brightness', () => {
    for (const key of [-1, -0.7, 0, 0.7]) {
      expect(suggestEv(frame(...textured(4000, key)))).toBeCloseTo(0, 1)
      expect(suggestEv(frame(...textured(4000, key)), true)).toBeCloseTo(0, 1)
    }
  })

  it('lifts an underexposed frame and pulls down an overexposed one by part of the error', () => {
    // 1.2 stops below the trusted range, median −2.2: 0.8 · 1.2 · 0.9.
    expect(suggestEv(frame(...textured(4000, -2.2)))).toBeCloseTo(0.86, 1)
    expect(suggestEv(frame(...textured(4000, -2.2)), true)).toBeCloseTo(0.45, 1)
    expect(suggestEv(frame(...textured(4000, 1.5)))).toBeCloseTo(-0.6, 1)
  })

  it('lets a night stay a night, however many lamps it has', () => {
    for (const lamps of [0, 100, 300]) expect(suggestEv(frame(...nightStreet(lamps)))).toBeCloseTo(0, 5)
    for (const lamps of [100, 300]) expect(suggestEv(frame(...nightStreet(lamps)), true)).toBeCloseTo(0, 5)
    // Dusk, median −3: half of the lift a brighter frame would get.
    expect(suggestEv(frame([100, -3]))).toBeCloseTo(0.75, 1)
    expect(suggestEv(frame([100, -5]))).toBe(0)
  })

  it('does not lift a lit night street whose lamps are already bright', () => {
    // The median, −2, alone looks like a frame two stops under.
    const street: Part[] = [[2000, -4], [6000, -2], [1700, -0.3]]
    expect(suggestEv(frame(...street, [300, -2]))).toBeGreaterThan(0.6)
    expect(suggestEv(frame(...street, [300, 5]))).toBe(0)
    // Lamps that clipped at +3 leave half a stop.
    expect(suggestEv(frame(...street, [300, 3]))).toBeCloseTo(0.5, 1)
  })

  it('stays within its limits and never prints a darker capture brighter', () => {
    const scene = textured(2000, 0)
    for (const reversal of [false, true]) {
      let previous = -Infinity
      for (let shift = -9; shift <= 6; shift += 0.25) {
        const ev = suggestEv(frame(...scene.map(([n, stops]): Part => [n, stops + shift])), reversal)
        expect(ev).toBeGreaterThanOrEqual(-1)
        expect(ev).toBeLessThanOrEqual(reversal ? 0.5 : 1.5)
        // Equal only where a slide is held at its ceiling.
        expect(shift + ev).toBeGreaterThan(previous - 1e-9)
        previous = shift + ev
      }
    }
    expect(suggestEv(frame([100, 6]))).toBe(-1)
  })

  it('answers 0 for nothing to meter', () => {
    expect(suggestEv(new Float32Array(100))).toBe(0)
    expect(suggestEv([])).toBe(0)
    expect(suggestEv([NaN, -1, 0])).toBe(0)
    expect(suggestEv(frame([100, -12]))).toBe(0)
    expect(Number.isFinite(suggestEv([Infinity, 0.18, NaN]))).toBe(true)
  })

  it('ignores black surroundings', () => {
    // A plain average of the logarithms would read −10 here.
    expect(suggestEv(frame([9000, -11], ...textured(1000, -0.5)))).toBeCloseTo(0, 5)
    // The subject alone decides, also when it is too bright.
    expect(suggestEv(frame([9900, -11], [100, 1.5]))).toBeCloseTo(-0.6, 1)
  })

  it('ignores lights', () => {
    const scene = textured(4000, 1.2)
    const plain = suggestEv(frame(...scene))
    for (const lamps of [40, 400]) expect(suggestEv(frame(...scene, [lamps, 7]))).toBeCloseTo(plain, 2)
  })

  it('keeps bright areas on reversal film, but lets small lamps burn out', () => {
    const sky: Part[] = [[9000, -0.5], [1000, 3]]
    expect(suggestEv(frame(...sky))).toBe(0)
    expect(suggestEv(frame(...sky), true)).toBeCloseTo(2.3 - 3, 1)
    expect(suggestEv(frame([9700, -0.5], [300, 3]), true)).toBe(0)
    // Never more than a stop of protection.
    expect(suggestEv(frame([9000, -0.5], [1000, 6]), true)).toBe(-1)
  })
})
