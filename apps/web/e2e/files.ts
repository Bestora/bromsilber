/** Small test pictures made on the spot, so that no binary files live in the repository. */
import { crc32, deflateSync } from 'node:zlib'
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
