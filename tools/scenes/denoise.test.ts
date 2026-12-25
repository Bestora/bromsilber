import { describe, expect, it } from 'vitest'
import { denoise, FLOOR, luminance, type Render } from './denoise.ts'

const size = 64

/** Two surfaces meeting in the middle, each with a freckle pattern, lit evenly but sampled with noise. */
function noisy(noise: number, light: (x: number) => number): { render: Render; truth: Float32Array } {
  let seed = 1
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const pixels = size * size
  const render: Render = {
    width: size, height: size,
    color: new Float32Array(pixels * 3), albedo: new Float32Array(pixels * 3), normal: new Float32Array(pixels * 3),
    depth: new Float32Array(pixels).fill(50), variance: new Float32Array(pixels),
  }
  const truth = new Float32Array(pixels * 3)
  for (let p = 0; p < pixels; p++) {
    const x = p % size, y = (p / size) | 0
    const albedo = (x + y) % 5 === 0 ? 0.25 : 0.5
    // Box–Muller.
    const error = noise * Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random())
    render.albedo.fill(albedo, 3 * p, 3 * p + 3)
    render.normal.set([0, 0, 1], 3 * p)
    truth.fill(light(x) * (albedo + FLOOR), 3 * p, 3 * p + 3)
    render.color.fill((light(x) + error) * (albedo + FLOOR), 3 * p, 3 * p + 3)
    render.variance[p] = noise * noise
  }
  return { render, truth }
}

/** Root mean square of the relative error. */
const error = (image: Float32Array, truth: Float32Array) => Math.sqrt(image.reduce((sum, v, i) => sum + (v / truth[i]! - 1) ** 2, 0) / image.length)

describe('denoise', () => {
  it('removes noise in the light and keeps the texture of the surface', () => {
    const { render, truth } = noisy(0.05, () => 1)
    const before = error(render.color, truth)
    const after = error(denoise(render), truth)
    expect(before).toBeGreaterThan(0.04)
    // Were the freckles smoothed away, the error would be tens of percent.
    expect(after).toBeLessThan(before / 5)
  })

  it('does not smear a hard shadow edge', () => {
    const { render, truth } = noisy(0.02, x => (x < size / 2 ? 1 : 0.3))
    const out = denoise(render)
    expect(error(out, truth)).toBeLessThan(0.02)
    const row = 32 * size
    const at = (x: number) => out[3 * (row + x)]! / (render.albedo[3 * (row + x)]! + FLOOR)
    expect(at(size / 2 - 1)).toBeGreaterThan(0.93)
    expect(at(size / 2)).toBeLessThan(0.34)
  })

  it('leaves a noiseless picture as it is', () => {
    const { render, truth } = noisy(0, x => 1 + x / size)
    expect(error(denoise(render), truth)).toBeLessThan(0.005)
  })

  it('measures light with the Rec.2020 weights', () => {
    expect(luminance(1, 1, 1)).toBeCloseTo(1, 10)
  })
})
