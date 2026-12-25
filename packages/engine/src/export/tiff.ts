/**
 * Baseline TIFF, RGB: 8 or 16 bit integers, or 32 bit floats, decided by the array type of the image.
 * The image is converted and compressed strip by strip, so besides the pixels and the file only one strip is in memory.
 */
import { checkImage, deflate, rgbRows, type ExportImage } from './bytes.ts'
import { directories, mainTags, photoTags, type ExportMeta, type Tag } from './exif.ts'

export interface TiffOptions extends ExportMeta {
  /** Deflate (zip) compression, for integers with the horizontal predictor. Lossless, understood by all common programs. */
  deflate?: boolean
}

/** Uncompressed size a strip aims for: large enough to compress well, small enough to keep memory flat. */
const STRIP_BYTES = 1 << 18

export async function writeTiff(image: ExportImage, options: TiffOptions = {}): Promise<Blob> {
  checkImage(image)
  const { width, height, data } = image
  const float = data instanceof Float32Array
  const bits = data.BYTES_PER_ELEMENT * 8
  // The integer predictor is meaningless for floats and the float predictor is not read everywhere.
  const predict = options.deflate && !float
  const rowsPerStrip = Math.max(1, Math.floor(STRIP_BYTES / (width * 3 * data.BYTES_PER_ELEMENT)))

  const strips: Blob[] = []
  for (let y = 0; y < height; y += rowsPerStrip) {
    const rows = Math.min(rowsPerStrip, height - y)
    const samples = rgbRows(image, y, y + rows)
    if (predict) {
      // Each sample becomes the difference to its left neighbour of the same channel; right to left, modulo 2^bits.
      for (let row = 0; row < rows; row++)
        for (let i = (row + 1) * width * 3 - 1; i >= row * width * 3 + 3; i--) samples[i] -= samples[i - 3]
    }
    const bytes = new Uint8Array(samples.buffer)
    // A Blob per strip lets the browser move finished strips out of the JavaScript heap.
    strips.push(new Blob([options.deflate ? await deflate(bytes) : bytes]))
  }

  const header = (offsets: number[]) => {
    const tags: Tag[] = [
      ...mainTags(options),
      { tag: 256, type: 'long', value: [width] },
      { tag: 257, type: 'long', value: [height] },
      { tag: 258, type: 'short', value: [bits, bits, bits] },
      { tag: 259, type: 'short', value: [options.deflate ? 8 : 1] }, // compression
      { tag: 262, type: 'short', value: [2] }, // RGB
      { tag: 273, type: 'long', value: offsets },
      { tag: 277, type: 'short', value: [3] }, // samples per pixel
      { tag: 278, type: 'long', value: [rowsPerStrip] },
      { tag: 279, type: 'long', value: strips.map(s => s.size) },
      { tag: 284, type: 'short', value: [1] }, // interleaved
      { tag: 339, type: 'short', value: Array(3).fill(float ? 3 : 1) }, // sample format
    ]
    if (predict) tags.push({ tag: 317, type: 'short', value: [2] })
    if (options.icc) tags.push({ tag: 34675, type: 'undefined', value: options.icc })
    return directories(tags, photoTags(options))
  }

  // The directories come first; their length is known before the offsets are.
  let at = header(strips.map(() => 0)).length
  const offsets = strips.map(strip => (at += strip.size) - strip.size)
  return new Blob([header(offsets), ...strips], { type: 'image/tiff' })
}
