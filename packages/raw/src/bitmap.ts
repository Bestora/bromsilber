// Ordinary pictures (JPEG, PNG, WebP, AVIF, TIFF …) → linear RGB. TIFF and 16 bit PNG are read here, so that they keep
// their precision; the rest is decoded by the browser, or by a decoder the caller supplies (Node).
import { suggestLamps } from '@bromsilber/engine/source/lamps'
import { readExif } from './dng/exif.ts'
import { inflate } from './dng/inflate.ts'
import { readPng } from './dng/png.ts'
import { numbers, type Ifd, type Tiff } from './dng/tiff.ts'
import { unpack } from './dng/unpack.ts'
import { DecodeError, HEIC_HELP } from './errors.ts'
import { applyGainMap, findGainMap, type FoundGainMap } from './gainmap.ts'
import { embeddedProfile, exifBlock, namedProfile, withoutProfile, type RgbProfile } from './profile.ts'
import { tryTiff, type FileType } from './sniff.ts'

export interface Pixels {
  width: number
  height: number
  /** 1 grey, 3 RGB or 4 RGBA (alpha is ignored). */
  channels: number
  /** 8 or 16 bit, by the array type, using the full range. */
  data: Uint8Array | Uint8ClampedArray | Uint16Array
  /** EXIF orientation that is still to be applied. Omitted: the pixels are as stored, the file's tag holds. */
  orientation?: number
  /** Set when the decoder converted the colours itself; overrides the profile in the file. */
  colorSpace?: 'srgb' | 'display-p3'
}

/** `convert`: the file's profile cannot be read here, so the decoder should convert to a space it names. */
export type ImageDecoder = (bytes: Uint8Array, type: FileType, options: { convert: boolean }) => Promise<Pixels>

const MIME: Partial<Record<FileType, string>> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', heic: 'image/heic', gif: 'image/gif', tiff: 'image/tiff' }
/** Canvases have size limits (about 16 million pixels on iPhones), so large pictures are read in strips. */
const STRIP_PIXELS = 1 << 22
/** Panoramas can be wider than any canvas, so strips are cut across as well. */
const STRIP_WIDTH = 1 << 13

export const browserDecoder: ImageDecoder = async (bytes, type, { convert }) => {
  if (typeof createImageBitmap !== 'function') throw new DecodeError('unsupported-format', `no decoder for ${type} files: pass options.decodeImage`)
  const colorSpace = convert ? 'display-p3' : 'srgb'
  let bitmap: ImageBitmap
  try {
    // With conversion off the numbers arrive as stored, and the profile is applied with full precision afterwards.
    bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: MIME[type] }), {
      imageOrientation: 'from-image',
      premultiplyAlpha: 'none',
      colorSpaceConversion: convert ? 'default' : 'none',
    })
  } catch (cause) {
    // Browsers do not say why. TIFF, HEIC and AVIF are formats that some of them cannot read at all.
    throw new DecodeError(type === 'heic' || type === 'avif' ? 'unsupported-format' : 'damaged', `the browser cannot decode this ${type} file`, { cause })
  }
  const { width, height } = bitmap
  try {
    return readBitmap(bitmap, colorSpace, convert)
  } catch (cause) {
    if (cause instanceof DecodeError) throw cause
    // What can fail here is memory: a canvas the browser refuses (iPhones are strict) or the array for the pixels.
    throw new DecodeError('memory', `${width} × ${height} pixels: ${cause instanceof Error ? cause.message : cause}`, { cause })
  } finally {
    bitmap.close()
  }
}

function readBitmap(bitmap: ImageBitmap, colorSpace: 'srgb' | 'display-p3', convert: boolean): Pixels {
  const { width, height } = bitmap
  // The same limit as for the formats read here.
  if (width * height > 1 << 28) throw new DecodeError('memory', `${width} × ${height} pixels`)
  const columns = Math.min(width, STRIP_WIDTH)
  const rows = Math.max(1, Math.min(height, Math.floor(STRIP_PIXELS / columns)))
  const canvas = new OffscreenCanvas(columns, rows)
  const context = canvas.getContext('2d', { willReadFrequently: true, colorSpace }) as OffscreenCanvasRenderingContext2D
  const data = new Uint8Array(width * height * 3)
  // A browser without wide gamut canvases (Firefox) ignores the wish for one and hands out sRGB.
  let given: 'srgb' | 'display-p3' = 'srgb'
  for (let top = 0; top < height; top += rows) {
    const count = Math.min(rows, height - top)
    for (let left = 0; left < width; left += columns) {
      const across = Math.min(columns, width - left)
      context.clearRect(0, 0, columns, rows)
      context.drawImage(bitmap, left, top, across, count, 0, 0, across, count)
      const image = context.getImageData(0, 0, across, count, { colorSpace })
      if (image.colorSpace === 'display-p3') given = 'display-p3'
      const rgba = image.data
      for (let y = 0, i = 0; y < count; y++) {
        for (let x = 0, o = ((top + y) * width + left) * 3; x < across; x++, i += 4, o += 3) {
          data[o] = rgba[i]
          data[o + 1] = rgba[i + 1]
          data[o + 2] = rgba[i + 2]
        }
      }
    }
  }
  return { width, height, channels: 3, data, orientation: 1, colorSpace: convert ? given : undefined }
}

/** TIFF 6.0 LZW: codes of 9 to 12 bits, most significant bit first, widening one code early. */
export function unpackLzw(data: Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length)
  // A table entry is a piece of the output: where it starts and how long it is.
  const starts = new Int32Array(4096)
  const sizes = new Int32Array(4096)
  let next = 258
  let width = 9
  let previous = -1
  let previousStart = 0
  let n = 0
  for (let bit = 0; bit + width <= data.length * 8 && n < length; ) {
    // A code of up to 12 bits lies within three bytes (reading past the end gives zeros).
    const at = bit >> 3
    const code = (((data[at] << 16) | (data[at + 1] << 8) | data[at + 2]) >> (24 - width - (bit & 7))) & ((1 << width) - 1)
    bit += width
    if (code === 257) break
    if (code === 256) {
      next = 258
      width = 9
      previous = -1
      continue
    }
    const start = n
    if (code < 256) out[n++] = code
    else if (code < next) for (let i = 0; i < sizes[code] && n < length; i++) out[n++] = out[starts[code] + i]
    else if (code === next && previous >= 0) {
      // The code being defined right now: the previous piece followed by its own first byte.
      for (let i = 0; i < start - previousStart && n < length; i++) out[n++] = out[previousStart + i]
      if (n < length) out[n++] = out[previousStart]
    } else throw new DecodeError('damaged', 'corrupt LZW data')
    if (previous >= 0 && next < 4096) {
      starts[next] = previousStart
      sizes[next] = start - previousStart + 1
      next++
      if (next === (1 << width) - 1 && width < 12) width++
    }
    previous = code
    previousStart = start
  }
  if (n < length) throw new DecodeError('damaged', 'truncated LZW data')
  return out
}

/** Run length coding of TIFF compression 32773. */
export function unpackBits(data: Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length)
  let n = 0
  for (let i = 0; i < data.length && n < length; ) {
    const header = (data[i++] << 24) >> 24
    if (header >= 0) {
      out.set(data.subarray(i, i + Math.min(header + 1, length - n)), n)
      n += header + 1
      i += header + 1
    } else if (header > -128) {
      out.fill(data[i++], n, n + 1 - header)
      n += 1 - header
    }
  }
  if (n < length) throw new DecodeError('damaged', 'truncated PackBits data')
  return out
}

/** The first image of a TIFF file: grey or RGB, 8 or 16 bit, strips or tiles. */
export async function readTiff(bytes: Uint8Array): Promise<Pixels> {
  const tiff: Tiff | undefined = tryTiff(bytes)
  if (!tiff) throw new DecodeError('damaged', 'not a readable TIFF file')
  const ifd: Ifd = tiff.ifds[0]
  const value = (tag: number, fallback: number) => numbers(tiff, ifd, tag)?.[0] ?? fallback
  const width = value(256, 0)
  const height = value(257, 0)
  const spp = value(277, 1)
  const bits = value(258, 1)
  const compression = value(259, 1)
  const photometric = value(262, -1)
  const predictor = value(317, 1)
  const unsupported = (what: string) => new DecodeError('unsupported-format', `TIFF with ${what}`)
  if (![0, 1, 2].includes(photometric)) throw unsupported(`photometric interpretation ${photometric}`)
  if (bits !== 8 && bits !== 16) throw unsupported(`${bits} bits per sample`)
  if (value(339, 1) !== 1) throw unsupported('floating point or signed samples')
  if (value(284, 1) !== 1 && spp > 1) throw unsupported('separate colour planes')
  if (![1, 5, 8, 32946, 32773].includes(compression)) throw unsupported(`compression ${compression}`)
  if (predictor !== 1 && predictor !== 2) throw unsupported(`predictor ${predictor}`)
  const channels = photometric === 2 ? 3 : 1
  if (!(width >= 1 && height >= 1 && width * height <= 1 << 28 && spp >= channels && spp <= 8)) throw new DecodeError('damaged', 'impossible TIFF size')

  const tiled = ifd.entries.has(322)
  const chunkWidth = tiled ? value(322, width) : width
  const chunkHeight = tiled ? value(323, height) : Math.min(value(278, height), height)
  const offsets = numbers(tiff, ifd, tiled ? 324 : 273) ?? []
  const counts = numbers(tiff, ifd, tiled ? 325 : 279) ?? []
  const across = Math.ceil(width / chunkWidth)
  const down = Math.ceil(height / chunkHeight)
  if (!(chunkWidth >= 1 && chunkHeight >= 1 && chunkWidth * chunkHeight * spp <= 1 << 28)) throw new DecodeError('damaged', 'impossible TIFF tiles')
  if (offsets.length < across * down || counts.length < across * down) throw new DecodeError('damaged', 'incomplete TIFF strip table')

  // The whole table first: a file whose header claims a picture that its data cannot hold must not get the memory for it.
  // No compression read here packs tighter than 4096 : 1.
  let stored = 0
  for (let i = 0; i < across * down; i++) {
    if (offsets[i] + counts[i] > bytes.length) throw new DecodeError('damaged', 'the file is truncated')
    stored += counts[i]
  }
  if ((width * height * spp * (bits / 8)) / (compression === 1 ? 1 : 4096) > stored) throw new DecodeError('damaged', 'the file is truncated')

  const data = bits === 8 ? new Uint8Array(width * height * channels) : new Uint16Array(width * height * channels)
  for (let j = 0; j < down; j++) {
    for (let i = 0; i < across; i++) {
      const offset = offsets[j * across + i]
      const count = counts[j * across + i]
      const rows = tiled ? chunkHeight : Math.min(chunkHeight, height - j * chunkHeight)
      const size = rows * chunkWidth * spp * (bits / 8)
      let chunk = bytes.subarray(offset, offset + count)
      if (compression === 5) chunk = unpackLzw(chunk, size)
      else if (compression === 32773) chunk = unpackBits(chunk, size)
      else if (compression !== 1) chunk = await inflate(chunk, size)
      const samples = unpack(chunk, { rowSamples: chunkWidth * spp, rows, bits, float: false, littleEndian: tiff.littleEndian, predictor, samplesPerPixel: spp })
      const columns = Math.min(chunkWidth, width - i * chunkWidth)
      for (let y = 0; y < Math.min(rows, height - j * chunkHeight); y++) {
        let from = y * chunkWidth * spp
        let to = ((j * chunkHeight + y) * width + i * chunkWidth) * channels
        for (let x = 0; x < columns; x++, from += spp, to += channels) for (let c = 0; c < channels; c++) data[to + c] = samples[from + c]
      }
    }
  }
  // WhiteIsZero stores negatives.
  if (photometric === 0) for (let i = 0; i < data.length; i++) data[i] = (bits === 8 ? 255 : 65535) - data[i]
  return { width, height, channels, data }
}

async function pixelsOf(bytes: Uint8Array, type: FileType, convert: boolean, decodeImage?: ImageDecoder): Promise<Pixels> {
  if (type === 'tiff') return readTiff(bytes)
  // Canvases only hand out 8 bit, so 16 bit PNG is read here; 8 bit too when there is nothing else to do it.
  if (type === 'png' && !convert && (bytes[24] === 16 || (!decodeImage && typeof createImageBitmap !== 'function'))) {
    try {
      const png = await readPng(bytes)
      const data = png.depth === 16 ? png.data : Uint8Array.from(png.data)
      return { width: png.width, height: png.height, channels: png.channels, data }
    } catch (cause) {
      // Interlaced and palette files are left to a full decoder; without one, say what is really wrong.
      if (!decodeImage && typeof createImageBitmap !== 'function') {
        const unsupported = cause instanceof Error && cause.message === 'unsupported PNG'
        throw new DecodeError(unsupported ? 'unsupported-format' : 'damaged', unsupported ? 'this kind of PNG needs options.decodeImage' : String(cause), { cause })
      }
    }
  }
  return (decodeImage ?? browserDecoder)(bytes, type, { convert })
}

/** Grey or RGB(A) code values → linear RGB, 16 bit. */
function linearise({ width, height, channels, data }: Pixels, profile: RgbProfile): Uint16Array<ArrayBuffer> {
  const max = data instanceof Uint16Array ? 65535 : 255
  const tables = profile.curves.map((curve) => Uint16Array.from({ length: max + 1 }, (_, v) => Math.round(Math.min(1, Math.max(0, curve(v / max))) * 65535)))
  const out = new Uint16Array(width * height * 3)
  const step = channels
  const green = channels >= 3 ? 1 : 0
  const blue = channels >= 3 ? 2 : 0
  const [r, g, b] = tables
  for (let i = 0, o = 0; o < out.length; i += step, o += 3) {
    out[o] = r[data[i]]
    out[o + 1] = g[data[i + green]]
    out[o + 2] = b[data[i + blue]]
  }
  return out
}

/** The light above white from the gain map of an HDR photo, into the linear data. False: the photo stays as it is. */
async function brighten(data: Uint16Array, pixels: Pixels, map: FoundGainMap, turned: number, decodeImage?: ImageDecoder): Promise<boolean> {
  try {
    const found = await (decodeImage ?? browserDecoder)(map.jpeg, 'jpeg', { convert: false })
    return applyGainMap(data, pixels.width, pixels.height, found, map, turned)
  } catch {
    // A map that cannot be read is no reason to lose the photo.
    return false
  }
}

export async function decodePicture(bytes: Uint8Array, type: FileType, decodeImage?: ImageDecoder) {
  const found = await embeddedProfile(bytes, type)
  // AVIF and HEIC describe their colours in several places; the browser knows them all.
  const convert = found === 'unsupported' || type === 'avif' || type === 'heic'
  const map = type === 'jpeg' ? findGainMap(bytes) : undefined
  // The decoder gets the photo without its gain map, so that no browser can have applied it already …
  const photo = map ? bytes.subarray(0, map.start) : bytes
  // … and without its colour profile where that is applied here.
  const shown = found && !convert ? withoutProfile(photo, type) : photo
  const pixels = await pixelsOf(shown, type, convert && type !== 'tiff', decodeImage).catch((cause: unknown) => {
    if (type !== 'heic' || (cause instanceof DecodeError && cause.code === 'memory')) throw cause
    throw new DecodeError('unsupported-format', HEIC_HELP.en, { cause })
  })
  const { width, height, channels, data } = pixels
  if (!(width >= 1 && height >= 1) || ![1, 3, 4].includes(channels) || data.length < width * height * channels) throw new DecodeError('damaged', 'the image decoder returned too little data')

  const warnings: string[] = []
  let profile: RgbProfile
  if (pixels.colorSpace) profile = namedProfile(pixels.colorSpace)
  else if (found === 'unsupported') {
    profile = namedProfile('srgb')
    warnings.push('The colour profile of this picture cannot be read; sRGB is assumed')
  } else profile = found ?? namedProfile('srgb')

  const block = exifBlock(bytes, type)
  const tiff = block && tryTiff(block)
  const stored = (tiff && numbers(tiff, tiff.ifds[0], 274, 1)?.[0]) || 1
  const orientation = pixels.orientation ?? (stored >= 1 && stored <= 8 ? stored : 1)
  const linear = linearise(pixels, profile)
  // The light sources are judged on the picture as it is shown, so before the map has raised anything.
  const lampsAsShown = map && suggestLamps({ data: linear, width, height, black: [0, 0, 0, 0], white: [65535, 65535, 65535, 65535], finished: true })
  // A decoder that has turned the photo leaves the map to be turned the same way.
  const turned = pixels.orientation === 1 && stored >= 1 && stored <= 8 ? stored : 1
  // By day the map mostly lifts the sky, a stop and more: film would record it paler than the photo everybody knows. So the map counts
  // where light sources stand in a dark picture, which is what a photo without it lacks.
  const headroom = map && lampsAsShown && (await brighten(linear, pixels, map, turned, decodeImage)) ? map.headroom : undefined
  const white = 65535 / (headroom ?? 1)
  return {
    width,
    height,
    layout: 'rgb' as const,
    data: linear,
    black: [0, 0, 0, 0] as [number, number, number, number],
    white: [white, white, white, white] as [number, number, number, number],
    // Values above white are light from the gain map, not clipping.
    ...(headroom ? { headroom, highlightsRestored: true, lampsAsShown } : {}),
    color: { toXyz: profile.toXyz, whiteXy: profile.white, neutral: [1, 1, 1] as [number, number, number] },
    // A finished picture already places a grey card at 18 % of its white.
    midGrey: 0.18,
    finished: true,
    orientation,
    exif: tiff ? readExif(tiff, tiff.ifds[0]) : {},
    warnings,
  }
}
