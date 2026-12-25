/**
 * The browser encodes JPEG; this puts the profile, the Exif data and the print resolution into its file. The picture itself
 * is copied byte for byte.
 */
import { concat, utf8 } from './bytes.ts'
import { DEFAULT_DPI, readExif, withResolution, writeExif, type ExportMeta, type Tag } from './exif.ts'

const APP0 = 0xe0, APP1 = 0xe1, APP2 = 0xe2, SOS = 0xda

const JFIF = utf8('JFIF\0'), JFXX = utf8('JFXX\0'), EXIF = utf8('Exif\0\0'), ICC = utf8('ICC_PROFILE\0')

/** The two length bytes count themselves. */
const MAX_PAYLOAD = 0xffff - 2
/** After the identifier, the number of the piece and the number of pieces. */
const MAX_ICC_PIECE = MAX_PAYLOAD - ICC.length - 2

interface Segment { marker: number; payload: Uint8Array; all: Uint8Array }

/**
 * Header segments, and the file from the image data on. `rest` is missing when the file ends or breaks before that,
 * as it does when only its beginning was read.
 */
function split(jpeg: Uint8Array): { segments: Segment[]; rest?: Uint8Array } {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('Not a JPEG file')
  const segments: Segment[] = []
  let at = 2
  while (at + 4 <= jpeg.length && jpeg[at] === 0xff) {
    const marker = jpeg[at + 1]
    if (marker === SOS) return { segments, rest: jpeg.subarray(at) }
    if (marker === 0xff) { at++; continue } // fill byte
    const end = at + 2 + ((jpeg[at + 2] << 8) | jpeg[at + 3])
    if (end > jpeg.length) break
    segments.push({ marker, payload: jpeg.subarray(at + 4, end), all: jpeg.subarray(at, end) })
    at = end
  }
  return { segments }
}

/** Tags Exif demands of JPEG files only. Size from the frame header (SOF0 baseline, SOF1 extended, SOF2 progressive). */
function jpegTags(segments: Segment[]): [Tag[], Tag[]] {
  const frame = segments.find(s => s.marker >= 0xc0 && s.marker <= 0xc2)
  if (!frame) throw new Error('Damaged JPEG file: no frame header')
  const p = frame.payload // precision, height, width, …
  return [
    [{ tag: 531, type: 'short', value: [1] }], // YCbCr positioning: centred
    [
      { tag: 37121, type: 'undefined', value: new Uint8Array([1, 2, 3, 0]) }, // components: Y, Cb, Cr
      { tag: 40962, type: 'long', value: [(p[3] << 8) | p[4]] },
      { tag: 40963, type: 'long', value: [(p[1] << 8) | p[2]] },
    ],
  ]
}

const is = (s: Segment, marker: number, id: Uint8Array) => s.marker === marker && id.every((byte, i) => s.payload[i] === byte)

function segment(marker: number, payload: Uint8Array): Uint8Array {
  if (payload.length > MAX_PAYLOAD) throw new Error('Metadata does not fit into a JPEG segment')
  const length = payload.length + 2
  return concat([[0xff, marker, length >> 8, length & 0xff], payload])
}

function iccSegments(icc: Uint8Array): Uint8Array[] {
  const count = Math.ceil(icc.length / MAX_ICC_PIECE)
  if (count > 255) throw new Error('ICC profile too large for a JPEG file')
  return Array.from({ length: count }, (_, i) =>
    segment(APP2, concat([ICC, [i + 1, count], icc.subarray(i * MAX_ICC_PIECE, (i + 1) * MAX_ICC_PIECE)])))
}

/**
 * Sets the print resolution and, when given, replaces the ICC profile and the Exif data. What is not given stays as the file has
 * it, except that Exif data of the encoder must not contradict the resolution: many programs prefer it to the JFIF header.
 */
export function writeJpeg(jpeg: Uint8Array<ArrayBuffer>, meta: ExportMeta): Blob {
  const { segments, rest } = split(jpeg)
  if (!rest) throw new Error('Damaged JPEG file: no image data')
  const dpi = Math.round(meta.dpi ?? DEFAULT_DPI)
  // JFIF 1.02, unit 1 = dots per inch, no thumbnail
  const jfif = segment(APP0, concat([JFIF, [1, 2, 1, dpi >> 8, dpi & 0xff, dpi >> 8, dpi & 0xff, 0, 0]]))
  const added = [jfif]
  if (meta.exif) added.push(segment(APP1, concat([EXIF, writeExif(meta, ...jpegTags(segments))])))
  if (meta.icc) added.push(...iccSegments(meta.icc))

  const kept = segments
    .filter(s => !is(s, APP0, JFIF) && !is(s, APP0, JFXX) && !(meta.exif && is(s, APP1, EXIF)) && !(meta.icc && is(s, APP2, ICC)))
    .map(s => (is(s, APP1, EXIF) ? segment(APP1, concat([EXIF, withResolution(s.payload.subarray(EXIF.length), dpi)])) : s.all))
  const parts = [new Uint8Array([0xff, 0xd8]), ...added, ...kept, rest]
  return new Blob(parts as Uint8Array<ArrayBuffer>[], { type: 'image/jpeg' })
}

/** Exif data of a JPEG file or of its first part, `undefined` if it carries none. */
export function readJpegExif(jpeg: Uint8Array): ReturnType<typeof readExif> {
  const found = split(jpeg).segments.find(s => is(s, APP1, EXIF))
  return found && readExif(found.payload.subarray(EXIF.length))
}
