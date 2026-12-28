/** Small test pictures made on the spot, so that no binary files live in the repository. */
import { crc32, deflateSync } from 'node:zlib'
import type { Page } from '@playwright/test'
import { buildDng, pack, RATIONAL, SHORT, SRATIONAL, ASCII_TEXT } from '../../../packages/raw/test/dng-writer.ts'

export interface TestFile {
  name: string
  mimeType: string
  buffer: Buffer
}

/** 8 bit RGB PNG with a diagonal colour gradient. */
export function png(name: string, width = 120, height = 80): TestFile {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8) // 8 bit, truecolour
  const rows = Buffer.alloc(height * (1 + width * 3))
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) rows.set([(255 * x) / width, (255 * y) / height, 128], y * (1 + width * 3) + 1 + x * 3)
  }
  const buffer = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
  return { name, mimeType: 'image/png', buffer }
}

/** Stops from mid grey of the neutral patches in the upper half of `dng()`, from left to right. */
export const WEDGE_STOPS = [-4, -3, -2, -1, 0, 1, 2]

/**
 * A linear DNG whose camera has sRGB primaries: a neutral wedge above, colour patches below. Being made of numbers, what
 * must come out neutral is known exactly.
 */
export function dng(name: string, width = 420, height = 280): TestFile {
  const colours = [[0.45, 0.04, 0.03], [0.05, 0.3, 0.05], [0.03, 0.06, 0.4], [0.55, 0.3, 0.2], [0.6, 0.5, 0.03], [0.1, 0.25, 0.5], [0.18, 0.18, 0.18]]
  const samples = new Uint16Array(width * height * 3)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = Math.floor((x * WEDGE_STOPS.length) / width)
      const grey = 0.18 * 2 ** WEDGE_STOPS[i]!
      const rgb = y < height / 2 ? [grey, grey, grey] : colours[i]!
      samples.set(rgb.map(v => Math.round(v * 65535)), (y * width + x) * 3)
    }
  }
  const bytes = buildDng({
    width,
    height,
    bits: 16,
    samplesPerPixel: 3,
    chunks: [pack(samples, width * 3, 16)],
    ifd0: [
      [271, ASCII_TEXT, 'bromsilber'],
      [272, ASCII_TEXT, 'Test chart'],
      [50708, ASCII_TEXT, 'bromsilber Test chart'],
      // XYZ under D65 to camera RGB: the sRGB matrix.
      [50721, SRATIONAL, [3.2406, -1.5372, -0.4986, -0.9689, 1.8758, 0.0415, 0.0557, -0.204, 1.057]],
      [50728, RATIONAL, [1, 1, 1]],
      [50778, SHORT, [21]],
    ],
  })
  return { name, mimeType: 'image/x-adobe-dng', buffer: Buffer.from(bytes) }
}

/** A photograph as a phone or camera saves it: blue sky over a green field with a bright lamp. Encoded by the browser. */
export async function jpeg(page: Page, name: string, width = 1200, height = 800): Promise<TestFile> {
  const data = await page.evaluate(async ({ width, height }) => {
    const canvas = Object.assign(document.createElement('canvas'), { width, height })
    const context = canvas.getContext('2d')!
    const sky = context.createLinearGradient(0, 0, 0, height / 2)
    sky.addColorStop(0, '#2f6fd0')
    sky.addColorStop(1, '#cfe2f7')
    context.fillStyle = sky
    context.fillRect(0, 0, width, height / 2)
    context.fillStyle = '#4f7a32'
    context.fillRect(0, height / 2, width, height / 2)
    context.fillStyle = '#fff'
    context.beginPath()
    context.arc(width * 0.7, height * 0.3, height * 0.08, 0, 2 * Math.PI)
    context.fill()
    return canvas.toDataURL('image/jpeg', 0.92)
  }, { width, height })
  return { name, mimeType: 'image/jpeg', buffer: Buffer.from(data.slice(data.indexOf(',') + 1), 'base64') }
}

/** Width and height from the frame header of a JPEG. */
export function jpegSize(bytes: Buffer): [number, number] {
  for (let at = 2; at < bytes.length - 9; at += 2 + bytes.readUInt16BE(at + 2)) {
    if (bytes[at] === 0xff && [0xc0, 0xc1, 0xc2].includes(bytes[at + 1]!)) return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)]
  }
  throw new Error('no frame header: not a JPEG')
}

/** Tags of the first directory of a TIFF written in Intel byte order. Of a list, its first value. */
export function tiffTags(bytes: Buffer): Map<number, number> {
  if (bytes.toString('latin1', 0, 2) !== 'II' || bytes.readUInt16LE(2) !== 42) throw new Error('not a little-endian TIFF')
  const at = bytes.readUInt32LE(4)
  const tags = new Map<number, number>()
  for (let i = 0; i < bytes.readUInt16LE(at); i++) {
    const entry = at + 2 + 12 * i
    const type = bytes.readUInt16LE(entry + 2), count = bytes.readUInt32LE(entry + 4)
    const size = type === 3 ? 2 : type === 4 ? 4 : 0
    if (!size) continue
    const value = count * size > 4 ? bytes.readUInt32LE(entry + 8) : entry + 8
    tags.set(bytes.readUInt16LE(entry), size === 2 ? bytes.readUInt16LE(value) : bytes.readUInt32LE(value))
  }
  return tags
}
