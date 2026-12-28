// Just enough PNG to read what jxl-oxide hands out, the only way its WebAssembly build returns pixels:
// 8 or 16 bit, not interlaced, grey or RGB with or without alpha.
import { inflate } from './inflate.ts'

export interface Pixels {
  width: number
  height: number
  /** 1 grey or 3 RGB; alpha is dropped. */
  channels: number
  /** Range of the values: 8 → 0..255, 16 → 0..65535. */
  depth: number
  data: Uint16Array
}

export async function readPng(png: Uint8Array): Promise<Pixels> {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  let width = 0
  let height = 0
  let depth = 0
  let type = -1
  const parts: Uint8Array[] = []
  for (let at = 8; at + 12 <= png.length; ) {
    const length = view.getUint32(at)
    const name = String.fromCharCode(...png.subarray(at + 4, at + 8))
    if (name === 'IHDR') {
      width = view.getUint32(at + 8)
      height = view.getUint32(at + 12)
      depth = png[at + 16]
      type = png[at + 17]
      if (png[at + 20] !== 0) type = -1
    } else if (name === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + length))
    at += 12 + length
  }
  // Colour types: 0 grey, 2 RGB, 4 grey + alpha, 6 RGBA.
  const stored = [1, 0, 3, 0, 2, 0, 4][type]
  if (!stored || (depth !== 8 && depth !== 16) || !width || !height) throw new Error('unsupported PNG')

  // Deflate cannot pack tighter than about 1032 : 1, so a header that claims more than that lies, and is not believed with
  // an allocation. 2^28 pixels are beyond any camera or scanner.
  const packed = parts.reduce((n, p) => n + p.length, 0)
  if (width * height > 1 << 28 || (((width * stored * depth) / 8 + 1) * height) / 1032 > packed) throw new Error('impossible PNG size')

  let compressed = parts[0]
  if (parts.length !== 1) {
    compressed = new Uint8Array(packed)
    let at = 0
    for (const p of parts) {
      compressed.set(p, at)
      at += p.length
    }
  }
  const bpp = (stored * depth) / 8
  const perRow = width * bpp
  const bytes = await inflate(compressed, (perRow + 1) * height)

  const channels = stored >= 3 ? 3 : 1
  const data = new Uint16Array(width * height * channels)
  let previous: Uint8Array = new Uint8Array(perRow)
  for (let y = 0; y < height; y++) {
    const start = y * (perRow + 1)
    const filter = bytes[start]
    const row = bytes.subarray(start + 1, start + 1 + perRow)
    unfilter(filter, row, previous, bpp)
    previous = row
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < channels; c++) {
        const p = x * bpp + (c * depth) / 8
        data[(y * width + x) * channels + c] = depth === 8 ? row[p] : (row[p] << 8) | row[p + 1]
      }
    }
  }
  return { width, height, channels, depth, data }
}

/** Reverses the PNG row filter in place (PNG specification, section 9). */
function unfilter(filter: number, row: Uint8Array, above: Uint8Array, bpp: number): void {
  if (filter === 1) for (let i = bpp; i < row.length; i++) row[i] += row[i - bpp]
  else if (filter === 2) for (let i = 0; i < row.length; i++) row[i] += above[i]
  else if (filter === 3) for (let i = 0; i < row.length; i++) row[i] += ((i < bpp ? 0 : row[i - bpp]) + above[i]) >> 1
  else if (filter === 4) {
    for (let i = 0; i < row.length; i++) {
      const a = i < bpp ? 0 : row[i - bpp]
      const b = above[i]
      const c = i < bpp ? 0 : above[i - bpp]
      const pa = Math.abs(b - c)
      const pb = Math.abs(a - c)
      const pc = Math.abs(a + b - 2 * c)
      row[i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
    }
  } else if (filter !== 0) throw new Error('corrupt PNG')
}
