/**
 * A baseline JPEG encoder (ITU-T T.81) for Node, which has none: 8 bit, YCbCr without chroma subsampling so that coloured grain
 * stays, the example tables of annex K. Metadata is added afterwards by the engine's `writeJpeg`.
 */
import type { OutputImage } from '@bromsilber/engine/types/image'

/** Position in the 8×8 block of the n-th coefficient of the zigzag order. */
const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
]

/** Quantisation tables K.1 (luminance) and K.2 (chrominance), row by row. */
const QUANT = [
  [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
    18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99],
  [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99,
    ...Array<number>(32).fill(99)],
]

const hex = (text: string) => text.match(/\S\S/g)!.map(h => parseInt(h, 16))

/** Huffman tables K.3 to K.6 as the file stores them: the number of codes of each length 1..16, then the symbols. */
const HUFFMAN = [
  { id: 0x00, counts: hex('00 01 05 01 01 01 01 01 01 00 00 00 00 00 00 00'), symbols: hex('00 01 02 03 04 05 06 07 08 09 0a 0b') },
  { id: 0x10, counts: hex('00 02 01 03 03 02 04 03 05 05 04 04 00 00 01 7d'), symbols: hex(`
    01 02 03 00 04 11 05 12 21 31 41 06 13 51 61 07 22 71 14 32 81 91 a1 08 23 42 b1 c1 15 52 d1 f0 24 33 62 72 82 09 0a 16 17 18
    19 1a 25 26 27 28 29 2a 34 35 36 37 38 39 3a 43 44 45 46 47 48 49 4a 53 54 55 56 57 58 59 5a 63 64 65 66 67 68 69 6a 73 74 75
    76 77 78 79 7a 83 84 85 86 87 88 89 8a 92 93 94 95 96 97 98 99 9a a2 a3 a4 a5 a6 a7 a8 a9 aa b2 b3 b4 b5 b6 b7 b8 b9 ba c2 c3
    c4 c5 c6 c7 c8 c9 ca d2 d3 d4 d5 d6 d7 d8 d9 da e1 e2 e3 e4 e5 e6 e7 e8 e9 ea f1 f2 f3 f4 f5 f6 f7 f8 f9 fa`) },
  { id: 0x01, counts: hex('00 03 01 01 01 01 01 01 01 01 01 00 00 00 00 00'), symbols: hex('00 01 02 03 04 05 06 07 08 09 0a 0b') },
  { id: 0x11, counts: hex('00 02 01 02 04 04 03 04 07 05 04 04 00 01 02 77'), symbols: hex(`
    00 01 02 03 11 04 05 21 31 06 12 41 51 07 61 71 13 22 32 81 08 14 42 91 a1 b1 c1 09 23 33 52 f0 15 62 72 d1 0a 16 24 34 e1 25
    f1 17 18 19 1a 26 27 28 29 2a 35 36 37 38 39 3a 43 44 45 46 47 48 49 4a 53 54 55 56 57 58 59 5a 63 64 65 66 67 68 69 6a 73 74
    75 76 77 78 79 7a 82 83 84 85 86 87 88 89 8a 92 93 94 95 96 97 98 99 9a a2 a3 a4 a5 a6 a7 a8 a9 aa b2 b3 b4 b5 b6 b7 b8 b9 ba
    c2 c3 c4 c5 c6 c7 c8 c9 ca d2 d3 d4 d5 d6 d7 d8 d9 da e2 e3 e4 e5 e6 e7 e8 e9 ea f2 f3 f4 f5 f6 f7 f8 f9 fa`) },
]

/** Symbol → code and length. */
function codes({ counts, symbols }: { counts: number[]; symbols: number[] }): [number, number][] {
  const out: [number, number][] = []
  let code = 0
  let at = 0
  counts.forEach((count, i) => {
    for (let k = 0; k < count; k++) out[symbols[at++]] = [code++, i + 1]
    code <<= 1
  })
  return out
}

/** DCT basis: COSINE[u·8 + x] = c(u)/2 · cos((2x + 1)uπ/16). */
const COSINE = Float32Array.from({ length: 64 }, (_, i) => (i < 8 ? Math.SQRT1_2 : 1) * 0.5 * Math.cos(((2 * (i % 8) + 1) * (i >> 3) * Math.PI) / 16))

/** Bytes and bits, most significant first. In coded data a 0xff is followed by 0. */
class Writer {
  private buffer = new Uint8Array(1 << 16)
  private length = 0
  private bits = 0
  private count = 0

  byte(value: number): void {
    if (this.length === this.buffer.length) {
      const larger = new Uint8Array(this.length * 2)
      larger.set(this.buffer)
      this.buffer = larger
    }
    this.buffer[this.length++] = value
  }

  marker(code: number, payload?: number[]): void {
    this.byte(0xff)
    this.byte(code)
    if (!payload) return
    const length = payload.length + 2
    for (const v of [length >> 8, length & 0xff, ...payload]) this.byte(v)
  }

  put(value: number, size: number): void {
    for (let i = size - 1; i >= 0; i--) {
      this.bits = (this.bits << 1) | ((value >> i) & 1)
      if (++this.count < 8) continue
      this.byte(this.bits)
      if (this.bits === 0xff) this.byte(0)
      this.bits = this.count = 0
    }
  }

  /** The last byte is filled with ones. */
  flush(): void {
    if (this.count) this.put(0x7f, 8 - this.count)
  }

  result(): Uint8Array<ArrayBuffer> {
    return this.buffer.slice(0, this.length)
  }
}

/** Number of bits of |v|, and v itself as JPEG writes it (negative numbers as v − 1). */
function magnitude(v: number): [number, number] {
  const size = 32 - Math.clz32(Math.abs(v))
  return [size, (v < 0 ? v - 1 : v) & ((1 << size) - 1)]
}

export function encodeJpeg(image: Pick<OutputImage, 'width' | 'height' | 'channels' | 'data'>, quality = 92): Uint8Array<ArrayBuffer> {
  const { width, height, channels, data } = image
  if (!(data instanceof Uint8ClampedArray)) throw new Error('JPEG holds 8 bit only')
  if (width < 1 || height < 1 || width > 0xffff || height > 0xffff) throw new Error(`JPEG cannot hold ${width}×${height} pixels`)

  // The quality scale of the Independent JPEG Group: 50 is the table as printed.
  const scale = quality < 50 ? 5000 / quality : 200 - 2 * quality
  const quant = QUANT.map(table => table.map(v => Math.min(255, Math.max(1, Math.floor((v * scale + 50) / 100)))))
  const huffman = HUFFMAN.map(codes)

  const out = new Writer()
  out.marker(0xd8)
  quant.forEach((table, id) => out.marker(0xdb, [id, ...ZIGZAG.map(i => table[i])]))
  // baseline frame: 8 bit, size, three components of 1×1 samples, Y with table 0, Cb and Cr with table 1
  out.marker(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1])
  for (const { id, counts, symbols } of HUFFMAN) out.marker(0xc4, [id, ...counts, ...symbols])
  out.marker(0xda, [3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0])

  const blocks = [new Float32Array(64), new Float32Array(64), new Float32Array(64)]
  const rows = new Float32Array(64)
  const coefficients = new Int32Array(64)
  const previous = [0, 0, 0]

  const encodeBlock = (block: Float32Array, component: number) => {
    const table = component ? 1 : 0
    for (let y = 0; y < 8; y++) {
      for (let u = 0; u < 8; u++) {
        let sum = 0
        for (let x = 0; x < 8; x++) sum += block[y * 8 + x] * COSINE[u * 8 + x]
        rows[y * 8 + u] = sum
      }
    }
    for (let n = 0; n < 64; n++) {
      const u = ZIGZAG[n] & 7
      const v = ZIGZAG[n] >> 3
      let sum = 0
      for (let y = 0; y < 8; y++) sum += rows[y * 8 + u] * COSINE[v * 8 + y]
      coefficients[n] = Math.round(sum / quant[table][ZIGZAG[n]])
    }

    const dc = huffman[2 * table]
    const ac = huffman[2 * table + 1]
    const [size, bits] = magnitude(coefficients[0] - previous[component])
    previous[component] = coefficients[0]
    out.put(...dc[size])
    out.put(bits, size)
    let zeros = 0
    for (let n = 1; n < 64; n++) {
      if (!coefficients[n]) { zeros++; continue }
      // A run longer than 15 zeros is written as full runs (symbol f0) first.
      for (; zeros > 15; zeros -= 16) out.put(...ac[0xf0])
      const [s, b] = magnitude(coefficients[n])
      out.put(...ac[(zeros << 4) | s])
      out.put(b, s)
      zeros = 0
    }
    if (zeros) out.put(...ac[0]) // end of block
  }

  for (let top = 0; top < height; top += 8) {
    for (let left = 0; left < width; left += 8) {
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          // Blocks over the edge repeat the last row and column.
          const at = (Math.min(height - 1, top + y) * width + Math.min(width - 1, left + x)) * channels
          const r = data[at], g = data[at + 1], b = data[at + 2]
          const i = y * 8 + x
          blocks[0][i] = 0.299 * r + 0.587 * g + 0.114 * b - 128
          blocks[1][i] = -0.168736 * r - 0.331264 * g + 0.5 * b
          blocks[2][i] = 0.5 * r - 0.418688 * g - 0.081312 * b
        }
      }
      blocks.forEach(encodeBlock)
    }
  }
  out.flush()
  out.marker(0xd9)
  return out.result()
}
