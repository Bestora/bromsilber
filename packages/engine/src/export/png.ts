/** PNG, RGB, 8 or 16 bit. Rows are filtered and compressed as a stream; the file is collected in pieces. */
import { checkImage, concat, deflate, rgbRows, utf8, type ExportImage } from './bytes.ts'
import { DEFAULT_DPI, writeExif, type ExportMeta } from './exif.ts'

export interface PngOptions extends ExportMeta {
  /** Text chunks, keyword (1–79 characters of Latin-1) → text. "Software" is filled in from `exif.software`. */
  text?: Record<string, string>
}

/** Uncompressed bytes handed to the compressor at once, and the size an IDAT chunk aims for. */
const BLOCK_BYTES = 1 << 18
const IDAT_BYTES = 1 << 20

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})

/** CRC-32 of ISO 3309, as PNG wants it. */
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  out.set(utf8(type), 4)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

function words(...values: number[]): Uint8Array {
  const out = new Uint8Array(values.length * 4)
  const view = new DataView(out.buffer)
  values.forEach((v, i) => view.setUint32(i * 4, v))
  return out
}

/** tEXt holds Latin-1 only; anything else goes into an uncompressed iTXt chunk as UTF-8. */
function textChunk(keyword: string, text: string): Uint8Array<ArrayBuffer> {
  const latin1 = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0))
  if (/^[\x00-\xff]*$/.test(text)) return chunk('tEXt', concat([latin1(keyword), [0], latin1(text)]))
  // compression flag, method, language and translated keyword are all empty
  return chunk('iTXt', concat([latin1(keyword), [0, 0, 0, 0, 0], utf8(text)]))
}

/**
 * Writes filter type and filtered bytes of one row into `out`. Only Average and Paeth compete, judged by the sum of the signed
 * differences: on photographs with grain this compresses as well as trying all five filters (within 0.5 %).
 */
function filterRow(row: Uint8Array, prior: Uint8Array, bpp: number, out: Uint8Array, average: Uint8Array): void {
  const paeth = out.subarray(1)
  let sumAverage = 0, sumPaeth = 0
  for (let i = 0; i < row.length; i++) {
    const a = i < bpp ? 0 : row[i - bpp]
    const b = prior[i]
    const c = i < bpp ? 0 : prior[i - bpp]
    const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c)
    const x = (row[i] - ((a + b) >> 1)) & 0xff
    const y = (row[i] - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff
    average[i] = x
    paeth[i] = y
    sumAverage += x < 128 ? x : 256 - x
    sumPaeth += y < 128 ? y : 256 - y
  }
  if (sumAverage < sumPaeth) {
    out[0] = 3
    paeth.set(average)
  } else out[0] = 4
}

/** Filtered image data in blocks of whole rows. */
function* filteredBlocks(image: ExportImage): Generator<Uint8Array<ArrayBuffer>> {
  const { width, height, data } = image
  const bpp = 3 * data.BYTES_PER_ELEMENT
  const rowBytes = width * bpp
  const rowsPerBlock = Math.max(1, Math.floor(BLOCK_BYTES / rowBytes))
  const average = new Uint8Array(rowBytes)
  let prior = new Uint8Array(rowBytes)
  for (let y = 0; y < height; y += rowsPerBlock) {
    const rows = Math.min(rowsPerBlock, height - y)
    const samples = rgbRows(image, y, y + rows)
    const raw = new Uint8Array(samples.buffer)
    // PNG stores 16 bit samples big-endian.
    if (samples instanceof Uint16Array) for (let i = 0; i < samples.length; i++) samples[i] = (samples[i] << 8) | (samples[i] >>> 8)
    const out = new Uint8Array(rows * (rowBytes + 1))
    for (let r = 0; r < rows; r++) {
      const row = raw.subarray(r * rowBytes, (r + 1) * rowBytes)
      filterRow(row, prior, bpp, out.subarray(r * (rowBytes + 1), (r + 1) * (rowBytes + 1)), average)
      prior = row
    }
    yield out
  }
}

/** The compressed image data as IDAT chunks of about a megabyte. */
async function idat(image: ExportImage): Promise<Blob[]> {
  const blocks = filteredBlocks(image)
  const reader = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      const next = blocks.next()
      if (next.done) controller.close()
      else controller.enqueue(next.value)
    },
  }).pipeThrough(new CompressionStream('deflate')).getReader()

  const chunks: Blob[] = []
  let pending: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (value) {
      pending.push(value)
      size += value.length
    }
    if (size >= IDAT_BYTES || (done && size > 0)) {
      chunks.push(new Blob([chunk('IDAT', concat(pending))]))
      pending = []
      size = 0
    }
    if (done) return chunks
  }
}

export async function writePng(image: ExportImage, options: PngOptions = {}): Promise<Blob> {
  checkImage(image)
  const { width, height, data } = image
  if (data instanceof Float32Array) throw new Error('PNG holds 8 or 16 bit integers; save float images as TIFF')
  const perMetre = Math.round((options.dpi ?? DEFAULT_DPI) / 0.0254)

  const parts: (Blob | Uint8Array<ArrayBuffer>)[] = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    // size, bit depth, colour type 2 = RGB, deflate, adaptive filtering, not interlaced
    chunk('IHDR', concat([words(width, height), [data.BYTES_PER_ELEMENT * 8, 2, 0, 0, 0]])),
  ]
  // profile name, terminator, compression method 0 = zlib
  if (options.icc) parts.push(chunk('iCCP', concat([utf8('ICC profile'), [0, 0], await deflate(new Uint8Array(options.icc))])))
  parts.push(chunk('pHYs', concat([words(perMetre, perMetre), [1]])))
  if (options.exif) parts.push(chunk('eXIf', writeExif(options)))
  const text = { ...(options.exif?.software && { Software: options.exif.software }), ...options.text }
  for (const [keyword, value] of Object.entries(text)) parts.push(textChunk(keyword, value))

  parts.push(...(await idat(image)), chunk('IEND', new Uint8Array(0)))
  return new Blob(parts, { type: 'image/png' })
}
