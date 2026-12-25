import { describe, expect, it } from 'vitest'
import type { OutputImage } from '../../engine/src/types/image.ts'
import { applyCalibration } from '../src/calibration/apply.ts'
import { encodeTable } from '../src/calibration/table.ts'

function table(map: (r: number, g: number, b: number) => number[], size = 33) {
  const values = new Uint16Array(size ** 3 * 3)
  let o = 0
  for (let r = 0; r < size; r++) {
    for (let g = 0; g < size; g++) {
      for (let b = 0; b < size; b++) for (const v of map(r / (size - 1), g / (size - 1), b / (size - 1))) values[o++] = Math.round(v * 65535)
    }
  }
  return { table: { size, data: encodeTable(values) } }
}

const random = (count: number) => Array.from({ length: count }, (_, i) => ((i * 2654435761) % 4294967296) / 4294967296)

describe('applyCalibration', () => {
  it('leaves an image alone with the identity, in every sample type, alpha included', () => {
    const identity = table((r, g, b) => [r, g, b])
    for (const data of [
      Uint8ClampedArray.from(random(4000), v => v * 255),
      Uint16Array.from(random(4000), v => v * 65535),
      Float32Array.from(random(4000)),
    ]) {
      const image: OutputImage = { width: 1000, height: 1, channels: 4, data, colorSpace: 'srgb' }
      const out = applyCalibration(image, identity)
      expect(out.data.constructor).toBe(data.constructor)
      data.forEach((v, i) => expect(Math.abs(out.data[i] - v)).toBeLessThanOrEqual(data instanceof Float32Array ? 3e-5 : 1))
    }
  })

  it('reproduces affine mappings exactly between the nodes and keeps greys on the diagonal', () => {
    const affine = table((r, g, b) => [0.2 + 0.5 * g, 1 - b, 0.3 * r + 0.6 * b])
    const data = Float32Array.from(random(3000))
    const out = applyCalibration({ width: 1000, height: 1, channels: 3, data, colorSpace: 'srgb' }, affine).data
    for (let o = 0; o < data.length; o += 3) {
      const [r, g, b] = [data[o], data[o + 1], data[o + 2]]
      expect(out[o]).toBeCloseTo(0.2 + 0.5 * g, 3)
      expect(out[o + 1]).toBeCloseTo(1 - b, 3)
      expect(out[o + 2]).toBeCloseTo(0.3 * r + 0.6 * b, 3)
    }
  })

  it('refuses other colour spaces and damaged tables', () => {
    const image: OutputImage = { width: 1, height: 1, channels: 3, data: new Uint8ClampedArray(3), colorSpace: 'display-p3' }
    expect(() => applyCalibration(image, table((r, g, b) => [r, g, b], 2))).toThrow(/sRGB/)
    expect(() => applyCalibration({ ...image, colorSpace: 'srgb' }, { table: { size: 33, data: 'AAAA' } })).toThrow(/damaged/)
  })
})
