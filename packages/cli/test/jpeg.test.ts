import { expect, it } from 'vitest'
import { encodeJpeg } from '../src/jpeg.ts'

/** A decoder for exactly this kind of file (baseline, three components, no subsampling), reading the tables from the file. */
function decode(jpeg: Uint8Array): { width: number; height: number; data: number[] } {
  const quant: number[][] = []
  const huffman: Map<string, number>[] = []
  let width = 0, height = 0, at = 2
  for (;;) {
    const marker = jpeg[at + 1]
    const body = jpeg.subarray(at + 4, at + 2 + ((jpeg[at + 2] << 8) | jpeg[at + 3]))
    if (marker === 0xdb) quant[body[0]] = [...body.subarray(1)]
    if (marker === 0xc0) [height, width] = [(body[1] << 8) | body[2], (body[3] << 8) | body[4]]
    if (marker === 0xc4) {
      const table = new Map<string, number>()
      let code = 0, symbol = 17
      for (let length = 1; length <= 16; length++, code <<= 1) for (let k = 0; k < body[length]; k++) table.set((code++).toString(2).padStart(length, '0'), body[symbol++])
      huffman[(body[0] >> 4) * 2 + (body[0] & 1)] = table
    }
    at += 4 + body.length
    if (marker === 0xda) break
  }

  let bits = ''
  for (; !(jpeg[at] === 0xff && jpeg[at + 1] === 0xd9); at++) {
    bits += jpeg[at].toString(2).padStart(8, '0')
    if (jpeg[at] === 0xff) at++ // stuffed zero
  }
  let bit = 0
  const symbol = (table: Map<string, number>) => {
    for (let n = 1; n <= 16; n++) {
      const found = table.get(bits.slice(bit, bit + n))
      if (found !== undefined) { bit += n; return found }
    }
    throw new Error('bad code')
  }
  const value = (size: number) => {
    const v = size ? parseInt(bits.slice(bit, (bit += size)), 2) : 0
    return size && v < 1 << (size - 1) ? v - (1 << size) + 1 : v
  }

  // zigzag order by walking the diagonals
  const zigzag = Array.from({ length: 64 }, (_, i) => i).sort((a, b) => {
    const key = (i: number) => { const s = (i >> 3) + (i & 7); return s * 64 + (s % 2 ? i >> 3 : i & 7) }
    return key(a) - key(b)
  })
  const data = new Array<number>(width * height * 3)
  const previous = [0, 0, 0]
  for (let top = 0; top < height; top += 8) {
    for (let left = 0; left < width; left += 8) {
      const planes = [0, 1, 2].map(c => {
        const table = c ? 1 : 0
        const k = new Array<number>(64).fill(0)
        previous[c] += value(symbol(huffman[table]))
        k[0] = previous[c] * quant[table][0]
        for (let n = 1; n < 64; n++) {
          const s = symbol(huffman[2 + table])
          if (s === 0) break
          n += s >> 4
          k[zigzag[n]] = value(s & 15) * quant[table][n]
        }
        const basis = (u: number, x: number) => (u ? 1 : Math.SQRT1_2) * 0.5 * Math.cos(((2 * x + 1) * u * Math.PI) / 16)
        return Array.from({ length: 64 }, (_, i) => k.reduce((sum, v, j) => sum + v * basis(j & 7, i & 7) * basis(j >> 3, i >> 3), 0))
      })
      for (let y = 0; y < Math.min(8, height - top); y++) {
        for (let x = 0; x < Math.min(8, width - left); x++) {
          const [Y, cb, cr] = planes.map(p => p[y * 8 + x])
          data.splice(3 * ((top + y) * width + left + x), 3, Y + 128 + 1.402 * cr, Y + 128 - 0.344136 * cb - 0.714136 * cr, Y + 128 + 1.772 * cb)
        }
      }
    }
  }
  return { width, height, data }
}

it('writes a baseline JPEG that decodes to the picture', () => {
  const width = 29, height = 19
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // smooth gradients, a hard edge and a little grain
      const grain = ((x * 7919 + y * 104729) % 17) - 8
      data.set([8 * x + grain, x > 14 ? 230 : 30, 12 * y, 255], 4 * (y * width + x))
    }
  }
  const image = { width, height, channels: 4 as const, data }
  const error = (quality: number) => {
    const out = decode(encodeJpeg(image, quality))
    expect([out.width, out.height]).toEqual([width, height])
    let sum = 0
    for (let i = 0; i < width * height; i++) for (let c = 0; c < 3; c++) sum += (out.data[3 * i + c] - data[4 * i + c]) ** 2
    return Math.sqrt(sum / (3 * width * height))
  }
  expect(error(100)).toBeLessThan(1.5)
  expect(error(92)).toBeLessThan(6)
  expect(error(20)).toBeGreaterThan(error(92))
})

it('refuses what JPEG cannot hold', () => {
  expect(() => encodeJpeg({ width: 1, height: 1, channels: 3, data: new Uint16Array(3) })).toThrow('8 bit')
})
