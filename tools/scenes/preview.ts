/** Tone-mapped PNG previews of linear pictures, to judge viewpoint and content by eye. Not used by the app. */
import { writeFileSync } from 'node:fs'
import { deflateSync, crc32 } from 'node:zlib'
import type { LinearImage } from './radiance.ts'

export function writePng(file: string, width: number, height: number, rgb: Uint8Array): void {
  const chunk = (type: string, body: Uint8Array): Buffer => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(body.length, 0)
    head.write(type, 4, 'latin1')
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body, crc32(Buffer.from(type, 'latin1'))), 0)
    return Buffer.concat([head, body, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const raw = Buffer.alloc(height * (width * 3 + 1))
  for (let y = 0; y < height; y++) raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1)
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]))
}

const srgb = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)

/** Geometric mean luminance of the picture, ignoring the brightest and darkest percent. */
export function logAverage(img: LinearImage): number {
  const logs = new Float64Array(img.width * img.height)
  for (let i = 0; i < logs.length; i++) logs[i] = Math.log2(Math.max(1e-6, 0.2126 * img.data[i * 3]! + 0.7152 * img.data[i * 3 + 1]! + 0.0722 * img.data[i * 3 + 2]!))
  logs.sort()
  const a = Math.floor(logs.length * 0.01), b = Math.ceil(logs.length * 0.99)
  let sum = 0
  for (let i = a; i < b; i++) sum += logs[i]!
  return 2 ** (sum / (b - a))
}

/**
 * 8-bit sRGB rendering. `gain` scales the linear values first (0.18 = mid grey after it). Highlights above 0.6 roll off softly on
 * the brightest channel, so lamps keep their colour.
 */
export function toneMap(img: LinearImage, gain: number, knee = 0.6): Uint8Array {
  const out = new Uint8Array(img.width * img.height * 3)
  for (let i = 0; i < img.width * img.height; i++) {
    const r = img.data[i * 3]! * gain, g = img.data[i * 3 + 1]! * gain, b = img.data[i * 3 + 2]! * gain
    const max = Math.max(r, g, b)
    const s = max > knee ? (knee + (1 - knee) * (1 - Math.exp(-(max - knee) / (1 - knee)))) / max : 1
    out[i * 3] = Math.round(255 * srgb(Math.max(0, r * s)))
    out[i * 3 + 1] = Math.round(255 * srgb(Math.max(0, g * s)))
    out[i * 3 + 2] = Math.round(255 * srgb(Math.max(0, b * s)))
  }
  return out
}

/** Puts same-sized tiles next to each other, `columns` per row, on a mid grey card. */
export function contactSheet(tiles: Uint8Array[], width: number, height: number, columns: number, gap = 6): { width: number; height: number; data: Uint8Array } {
  const rows = Math.ceil(tiles.length / columns)
  const W = columns * (width + gap) + gap, H = rows * (height + gap) + gap
  const data = new Uint8Array(W * H * 3).fill(119)
  tiles.forEach((tile, t) => {
    const x = gap + (t % columns) * (width + gap), y = gap + Math.floor(t / columns) * (height + gap)
    for (let j = 0; j < height; j++) data.set(tile.subarray(j * width * 3, (j + 1) * width * 3), ((y + j) * W + x) * 3)
  })
  return { width: W, height: H, data }
}
