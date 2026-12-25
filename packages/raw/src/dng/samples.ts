// Decodes the raw samples of a DNG: strips or tiles → ActiveArea, linearised. LibRaw reads most DNGs;
// this is for the ones it may not handle (LinearRaw phone files, JPEG XL).
import { inflate } from './inflate.ts'
import { jxlDecoder, type JxlDecoder } from './jxl.ts'
import { decodeLosslessJpeg } from './ljpeg.ts'
import type { DngInfo } from './types.ts'
import { rowBytes, unpack, type SampleLayout } from './unpack.ts'

export interface DngSamples {
  /** ActiveArea, sensor orientation. */
  width: number
  height: number
  channels: number
  /**
   * width · height · channels values after the LinearizationTable, comparable with `info.black` and `info.white`.
   * Float32 for floating point files and where the black level had to be corrected per pixel.
   */
  data: Uint16Array | Float32Array
}

export interface DecodeOptions {
  /** Replaces the built in libjxl for compression 52546. */
  jxl?: JxlDecoder
}

const UNCOMPRESSED = 1
const JPEG = 7
const DEFLATE = 8
const ADOBE_DEFLATE = 32946
const JPEG_XL = 52546

interface Chunk {
  width: number
  height: number
  /** width · height · samplesPerPixel. */
  data: Uint16Array | Float32Array
}

export async function decodeDngSamples(bytes: Uint8Array, info: DngInfo, options: DecodeOptions = {}): Promise<DngSamples> {
  const { rawWidth, rawHeight, samplesPerPixel: spp, activeArea, width, height, storage } = info
  const { chunkWidth, chunkHeight, offsets, byteCounts } = storage
  if (storage.planarConfiguration !== 1 && spp > 1) throw new Error('DNG: separate colour planes are not supported')
  const across = Math.ceil(rawWidth / chunkWidth)
  const down = Math.ceil(rawHeight / chunkHeight)
  if (offsets.length < across * down || byteCounts.length < across * down) throw new Error('DNG: tile or strip table is incomplete')
  // Tiles may be larger than the image, but not by any amount a corrupt file claims.
  // 1 GB of samples; the largest sensors (150 megapixels, three planes) stay below.
  if (chunkWidth * chunkHeight * spp > 1 << 28 || width * height * spp > 1 << 29) throw new Error('DNG: the image is too large for the memory')
  if (info.sampleFormat !== 1 && info.sampleFormat !== 3) throw new Error(`DNG: sample format ${info.sampleFormat} is not supported`)

  // Checked before the output is allocated, so that a corrupt size or table does not first take gigabytes.
  for (let i = 0; i < across * down; i++) {
    if (!(offsets[i] >= 0 && byteCounts[i] > 0 && offsets[i] + byteCounts[i] <= bytes.length)) throw new Error('DNG: tile or strip is outside the file')
  }
  if (info.compression === UNCOMPRESSED && (rawWidth * rawHeight * spp * info.bitsPerSample) / 8 > bytes.length) {
    throw new Error('DNG: tile or strip is too short')
  }

  const columns = interleaveMap(rawWidth, storage.columnInterleave)
  const rows = interleaveMap(rawHeight, storage.rowInterleave)
  const table = info.sampleFormat === 3 ? undefined : info.linearizationTable
  const length = width * height * spp
  // One strip or tile that is the whole picture (Samsung) needs no second buffer beside the decoded one.
  const asStored =
    across * down === 1 && !table && storage.rowInterleave === 1 && storage.columnInterleave === 1 && width === rawWidth && height === rawHeight
  let out: Uint16Array | Float32Array | undefined
  // One JPEG XL decoder per file, loaded only if a tile asks: its WebAssembly memory goes with it.
  const jxl = options.jxl ?? jxlDecoder()

  for (let j = 0; j < down; j++) {
    for (let i = 0; i < across; i++) {
      const offset = offsets[j * across + i]
      const byteCount = byteCounts[j * across + i]
      const x0 = i * chunkWidth
      const y0 = j * chunkHeight
      // Tiles are always full size (padded at the edges); the last strip is just shorter.
      const wanted = { width: chunkWidth, height: storage.tiled ? chunkHeight : Math.min(chunkHeight, rawHeight - y0) }
      const chunk = await decodeChunk(bytes.subarray(offset, offset + byteCount), info, wanted, jxl)
      if (asStored && chunk.width === width && chunk.data.length === length) {
        out = chunk.data
        continue
      }
      out ??= info.sampleFormat === 3 ? new Float32Array(length) : new Uint16Array(length)

      const copyWidth = Math.min(chunk.width, rawWidth - x0)
      const copyHeight = Math.min(chunk.height, rawHeight - y0)
      for (let y = 0; y < copyHeight; y++) {
        const oy = rows[y0 + y] - activeArea.y
        if (oy < 0 || oy >= height) continue
        const from = y * chunk.width * spp
        const to = oy * width * spp
        if (storage.columnInterleave === 1) {
          // The common case: a run of neighbouring samples.
          const first = Math.max(0, activeArea.x - x0)
          const end = Math.min(copyWidth, activeArea.x + width - x0)
          const shift = to + (x0 - activeArea.x) * spp - from
          if (table) for (let k = from + first * spp; k < from + end * spp; k++) out[k + shift] = table[Math.min(chunk.data[k], table.length - 1)]
          else if (end > first) out.set(chunk.data.subarray(from + first * spp, from + end * spp), from + first * spp + shift)
          continue
        }
        for (let x = 0; x < copyWidth; x++) {
          const ox = columns[x0 + x] - activeArea.x
          if (ox < 0 || ox >= width) continue
          for (let s = 0; s < spp; s++) {
            const v = chunk.data[from + x * spp + s]
            out[to + ox * spp + s] = table ? table[Math.min(v, table.length - 1)] : v
          }
        }
      }
    }
  }
  return { width, height, channels: spp, data: removeBlackResidual(out!, info) }
}

/**
 * DNG 1.7 may store an image as interleaved fields, e.g. all even rows followed by all odd rows.
 * Returns for every stored position the position in the image.
 */
function interleaveMap(length: number, factor: number): Int32Array {
  const map = new Int32Array(length)
  let stored = 0
  for (let field = 0; field < factor && stored < length; field++) for (let p = field; p < length; p += factor) map[stored++] = p
  return map
}

async function decodeChunk(data: Uint8Array, info: DngInfo, wanted: { width: number; height: number }, jxl: JxlDecoder): Promise<Chunk> {
  const { compression, samplesPerPixel: spp, bitsPerSample: bits, sampleFormat, storage } = info
  const layout: SampleLayout = {
    rowSamples: wanted.width * spp,
    rows: wanted.height,
    bits,
    float: sampleFormat === 3,
    littleEndian: storage.littleEndian,
    predictor: storage.predictor,
    samplesPerPixel: spp,
  }
  if (compression === UNCOMPRESSED) return { ...wanted, data: unpack(data, layout) }
  if (compression === DEFLATE || compression === ADOBE_DEFLATE) {
    return { ...wanted, data: unpack(await inflate(data, rowBytes(layout) * layout.rows), layout) }
  }
  if (compression === JPEG) return fromJpeg(data, spp, wanted)
  if (compression === JPEG_XL) {
    if (sampleFormat === 3) throw new Error('DNG: floating point JPEG XL is not supported')
    const image = await jxl(data)
    if (image.channels !== spp || image.width > wanted.width || image.height > wanted.height) {
      throw new Error('DNG: JPEG XL tile does not match the directory')
    }
    // The PNG uses the full 8 or 16 bit range; WhiteLevel refers to the depth of the codestream (BitsPerSample).
    const scale = (2 ** bits - 1) / (2 ** image.depth - 1)
    if (scale !== 1) for (let i = 0; i < image.data.length; i++) image.data[i] = Math.round(image.data[i] * scale)
    return image
  }
  throw new Error(`DNG: compression ${compression} is not supported`)
}

/**
 * The JPEG frame need not have the shape of the tile: Bayer data is usually coded as two components of half
 * the width. The decoded values are simply the tile's samples in row order.
 */
function fromJpeg(data: Uint8Array, spp: number, wanted: { width: number; height: number }): Chunk {
  const size = wanted.width * wanted.height * spp
  const jpeg = decodeLosslessJpeg(data, size)
  if (jpeg.samples.length === size) return { ...wanted, data: jpeg.samples }
  // A smaller frame for a tile at the edge.
  const width = (jpeg.width * jpeg.components) / spp
  if (!Number.isInteger(width) || width > wanted.width || jpeg.height > wanted.height) throw new Error('DNG: JPEG frame does not match the tile')
  return { width, height: jpeg.height, data: jpeg.samples }
}

/** Where the black level varies within a CFA position or channel (deltas, large repeat patterns), remove the difference. */
function removeBlackResidual(data: Uint16Array | Float32Array, info: DngInfo): Uint16Array | Float32Array {
  const { width, height, samplesPerPixel: spp, layout, black } = info
  const { rows, columns, values, deltaH, deltaV } = info.blackLevel
  const base = (r: number, c: number, s: number) => black[layout === 'bayer' ? (r & 1) * 2 + (c & 1) : layout === 'rgb' ? s : 0]
  const full = (r: number, c: number, s: number) => values[((r % rows) * columns + (c % columns)) * spp + s] + (deltaV?.[r] ?? 0) + (deltaH?.[c] ?? 0)

  // Deltas make every row or column different; a pattern alone repeats after twice its size.
  const needed = (): boolean => {
    for (let r = 0; r < (deltaV ? height : rows * 2); r++) {
      for (let c = 0; c < (deltaH ? width : columns * 2); c++) {
        for (let s = 0; s < spp; s++) if (Math.abs(full(r, c, s) - base(r, c, s)) > 1e-6) return true
      }
    }
    return false
  }
  if (!needed()) return data

  const out = Float32Array.from(data)
  for (let r = 0, i = 0; r < height; r++) {
    for (let c = 0; c < width; c++) for (let s = 0; s < spp; s++, i++) out[i] -= full(r, c, s) - base(r, c, s)
  }
  return out
}
