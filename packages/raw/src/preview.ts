// The JPEG a camera embeds in its file, found by reading the container only: milliseconds instead of a decode.
import { numbers } from './dng/tiff.ts'
import { allIfds, ascii, boxes, sniff, tryTiff, type Box, type FileType } from './sniff.ts'

/** Canon's uuid boxes in CR3: metadata inside `moov`, and the preview at the top level. */
const CANON_METADATA = '85c0b687820f11e08111f4ce462b6a48'
const CANON_PREVIEW = 'eaf42b5e1c984b88b9fbb7dc406e4d16'

export interface Jpeg {
  width: number
  height: number
  /** Start-of-frame marker: 0xc0..0xc2 are pictures, 0xc3 is the lossless coding of sensor data. */
  frame: number
  /** The Exif segment's TIFF block, if the JPEG has one. */
  exif?: { start: number; end: number }
  /** End of the image (behind EOI), only if asked for. */
  end?: number
}

/** Where the first end of image marker at or behind a position is, or -1. */
type FindEnd = (from: number) => number

/** Remembers the last answer: a file with thousands of starts and one end is searched once, not once per start. */
function endFinder(bytes: Uint8Array): FindEnd {
  let searched = Infinity
  let found = -1
  return (from) => {
    // In entropy coded data 0xff is always followed by 0 or a restart marker; anything else ends a scan.
    if (from >= searched && (found < 0 || from <= found)) return found
    searched = from
    for (found = bytes.indexOf(0xff, from); found >= 0 && bytes[found + 1] !== 0xd9; found = bytes.indexOf(0xff, found + 1));
    return found
  }
}

/** Far more segments than any camera writes (an ICC profile takes at most 255); only a damaged file has more. */
const MOST_SEGMENTS = 1024

/** Walks the marker segments of a JPEG at `from`. Returns undefined if there is none. */
export function readJpeg(bytes: Uint8Array, from = 0, findEnd?: FindEnd): Jpeg | undefined {
  if (bytes[from] !== 0xff || bytes[from + 1] !== 0xd8) return undefined
  const jpeg: Jpeg = { width: 0, height: 0, frame: 0 }
  for (let at = from + 2, segments = 0; at + 4 <= bytes.length && bytes[at] === 0xff && segments < MOST_SEGMENTS; segments++) {
    const marker = bytes[at + 1]
    if (marker === 0xff) {
      at++
      continue
    }
    const length = (bytes[at + 2] << 8) | bytes[at + 3]
    if (marker === 0xe1 && !jpeg.exif && ascii(bytes, at + 4, 4) === 'Exif') jpeg.exif = { start: at + 10, end: at + 2 + length }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      jpeg.frame = marker
      jpeg.height = (bytes[at + 5] << 8) | bytes[at + 6]
      jpeg.width = (bytes[at + 7] << 8) | bytes[at + 8]
    }
    if (marker === 0xda) {
      const end = findEnd?.(at + 2 + length) ?? -1
      if (end >= 0) jpeg.end = end + 2
      return jpeg.frame ? jpeg : undefined
    }
    at += 2 + length
  }
  return undefined
}

const isPicture = (jpeg: Jpeg | undefined): boolean => jpeg !== undefined && jpeg.frame <= 0xc2

/** A subarray that holds the largest embedded picture. */
type Found = Uint8Array | undefined

const uuid = (bytes: Uint8Array, box: Box): string => Array.from(bytes.subarray(box.start, box.start + 16), (b) => b.toString(16).padStart(2, '0')).join('')

/** The TIFF blocks CMT1 (IFD0 of the camera), CMT2 (Exif), CMT3 (maker notes), … of a CR3. */
export function cr3Metadata(bytes: Uint8Array, name: 'CMT1' | 'CMT2' | 'CMT3'): Uint8Array | undefined {
  const moov = boxes(bytes).find((box) => box.type === 'moov')
  if (!moov) return undefined
  const canon = boxes(bytes, moov.start, moov.end).find((box) => box.type === 'uuid' && uuid(bytes, box) === CANON_METADATA)
  const found = canon && boxes(bytes, canon.start + 16, canon.end).find((box) => box.type === name)
  return found && bytes.subarray(found.start, found.end)
}

/** 1620 × 1080, enough for thumbnails and far quicker than the full size JPEG CR3 also holds. */
function cr3Preview(bytes: Uint8Array): Found {
  const box = boxes(bytes).find((b) => b.type === 'uuid' && uuid(bytes, b) === CANON_PREVIEW)
  if (!box) return undefined
  // Behind the uuid: eight bytes of flags and counts, then the PRVW box, whose JPEG starts 16 bytes in.
  const prvw = boxes(bytes, box.start + 24, box.end).find((b) => b.type === 'PRVW')
  const jpeg = prvw && bytes.subarray(prvw.start + 16, prvw.end)
  return jpeg && isPicture(readJpeg(jpeg)) ? jpeg : undefined
}

/** Fuji names position and length of its JPEG in the header. */
function rafPreview(bytes: Uint8Array): Found {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const offset = view.getUint32(84)
  const jpeg = bytes.subarray(offset, offset + view.getUint32(88))
  return isPicture(readJpeg(jpeg)) ? jpeg : undefined
}

/** Photometric interpretations: transparency mask, colour filter array, LinearRaw, depth map, semantic mask. */
const NOT_A_PICTURE = [4, 32803, 34892, 51177, 52527]

/** DNG, NEF, ARW, CR2, PEF …: the JPEG is a strip, a tile or a `JPEGInterchangeFormat` block of some directory. */
function tiffPreview(bytes: Uint8Array): Found {
  const tiff = tryTiff(bytes)
  if (!tiff) return undefined
  let best: Found
  for (const ifd of allIfds(tiff)) {
    // Lossy DNGs store the sensor data as ordinary JPEG too, and masks and depth maps are not pictures of the scene.
    if (NOT_A_PICTURE.includes(numbers(tiff, ifd, 262, 1)?.[0] ?? -1)) continue
    for (const [offsetTag, lengthTag] of [[513, 514], [273, 279], [324, 325]]) {
      const offset = numbers(tiff, ifd, offsetTag, 1)?.[0]
      const length = numbers(tiff, ifd, lengthTag, 1)?.[0]
      if (offset === undefined || length === undefined || offset + length > bytes.length) continue
      const jpeg = bytes.subarray(offset, offset + length)
      if (length > (best?.length ?? 0) && isPicture(readJpeg(jpeg))) best = jpeg
    }
  }
  return best
}

/** Last resort (Panasonic, Olympus, Sigma …): look for JPEG starts in the bytes. */
function scanPreview(bytes: Uint8Array): Found {
  let best: Found
  const findEnd = endFinder(bytes)
  // A camera file holds a handful of JPEGs; chance adds one in 16 MB. Only a crafted file has this many starts.
  let tries = 1000
  for (let at = bytes.indexOf(0xff); at >= 0 && tries > 0; at = bytes.indexOf(0xff, at + 1)) {
    if (bytes[at + 1] !== 0xd8 || bytes[at + 2] !== 0xff) continue
    tries--
    const jpeg = readJpeg(bytes, at, findEnd)
    if (jpeg?.end && isPicture(jpeg) && jpeg.end - at > (best?.length ?? 0)) {
      best = bytes.subarray(at, jpeg.end)
      at = jpeg.end - 1
    }
  }
  return best
}

/** EXIF orientation of the camera file itself; 1 if it does not say. */
function fileOrientation(bytes: Uint8Array, type: FileType): number {
  const block = type === 'cr3' ? cr3Metadata(bytes, 'CMT1') : bytes
  const tiff = block && tryTiff(block)
  return (tiff && numbers(tiff, tiff.ifds[0], 274, 1)?.[0]) || 1
}

/**
 * Cameras store previews the way the sensor saw them and note the rotation beside them. Writing it into the JPEG's
 * own Exif lets every viewer show the picture upright. Returns a copy.
 */
export function orientJpeg(jpeg: Uint8Array, orientation: number): Uint8Array<ArrayBuffer> {
  const info = readJpeg(jpeg)
  if (!info || orientation < 2 || orientation > 8) return new Uint8Array(jpeg)
  // A quarter turned camera but a portrait preview: already upright.
  if (orientation >= 5 && info.height > info.width) return new Uint8Array(jpeg)
  if (info.exif) {
    const own = new Uint8Array(jpeg)
    const block = own.subarray(info.exif.start, info.exif.end)
    const tiff = tryTiff(block)
    const entry = tiff?.ifds[0].entries.get(274)
    if (tiff && entry) {
      if ((numbers(tiff, tiff.ifds[0], 274, 1)?.[0] ?? 1) === 1) new DataView(block.buffer, block.byteOffset + entry.offset, 2).setUint16(0, orientation, tiff.littleEndian)
      return own
    }
  }
  // APP1 with a big endian TIFF block of one entry: Orientation, SHORT.
  const app1 = [0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]
  const out = new Uint8Array(jpeg.length + app1.length)
  out.set(jpeg.subarray(0, 2))
  out.set(app1, 2)
  out.set(jpeg.subarray(2), 2 + app1.length)
  return out
}

/** The largest useful JPEG inside a camera or TIFF file, tagged so that it displays upright. */
export function embeddedPreview(bytes: Uint8Array, type: FileType = sniff(bytes)): Uint8Array<ArrayBuffer> | undefined {
  if (type !== 'dng' && type !== 'cr3' && type !== 'raw' && type !== 'tiff' && type !== 'unknown') return undefined
  try {
    const fuji = ascii(bytes, 0, 8) === 'FUJIFILM' && bytes.length > 92
    const found = (type === 'cr3' ? cr3Preview(bytes) : fuji ? rafPreview(bytes) : tiffPreview(bytes)) ?? (type === 'tiff' || type === 'unknown' ? undefined : scanPreview(bytes))
    return found && orientJpeg(found, fileOrientation(bytes, type))
  } catch {
    // A preview is a convenience: a broken container just has none.
    return undefined
  }
}
