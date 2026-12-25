/**
 * The small part of TIFF 6.0 and Exif 2.32 the writers need. An Exif block is itself a TIFF file without pixels, so TIFF files,
 * PNG eXIf chunks and JPEG APP1 segments all share these directories.
 */
import type { SourceExif } from '../types/image.ts'
import { concat, utf8 } from './bytes.ts'

export interface ExifData extends SourceExif {
  /** Default "bromsilber". */
  software?: string
  /** Free text, e.g. film and development. */
  description?: string
}

/** What all three file formats can carry besides pixels. */
export interface ExportMeta {
  /** ICC profile of the colour space the pixels are in. Without one, readers assume sRGB. */
  icc?: Uint8Array
  /** Print resolution in pixels per inch, default 300. */
  dpi?: number
  exif?: ExifData
}

export const DEFAULT_DPI = 300

const TYPE = { byte: 1, ascii: 2, short: 3, long: 4, rational: 5, undefined: 7 } as const

/** One directory entry. Text for `ascii`, bytes for `undefined`, numbers otherwise (rationals as plain decimals ≥ 0). */
export interface Tag {
  tag: number
  type: keyof typeof TYPE
  value: string | Uint8Array | number[]
}

const TAG = {
  description: 270, make: 271, model: 272, orientation: 274, xResolution: 282, yResolution: 283, resolutionUnit: 296,
  software: 305, dateTime: 306, exifIfd: 34665,
  exposureTime: 33434, fNumber: 33437, iso: 34855, sensitivityType: 34864, isoSpeed: 34867, exifVersion: 36864, takenAt: 36867, offsetTime: 36881, focalLength: 37386,
  flashpixVersion: 40960, colorSpace: 40961, lens: 42036,
} as const

const KNOWN: ReadonlySet<number> = new Set(Object.values(TAG))

/** Fraction for a positive decimal number; shutter speeds stay readable ("1/250"). */
function rational(value: number): [number, number] {
  if (!(value > 0 && value < 4e9)) return [0, 1]
  const inverse = Math.round(1 / value)
  if (inverse > 1 && Math.abs(1 / value - inverse) < 1e-3 * inverse) return [1, inverse]
  let denominator = value < 4e5 ? 10000 : 1
  let numerator = Math.round(value * denominator)
  let a = numerator, b = denominator
  while (b) [a, b] = [b, a % b]
  return [numerator / a, denominator / a]
}

function valueBytes({ type, value }: Tag): { bytes: Uint8Array; count: number } {
  if (typeof value === 'string') {
    // NUL ends an ASCII value; anything behind it (camera makers pad with several) makes libtiff complain.
    const bytes = utf8(value.split('\0')[0] + '\0')
    return { bytes, count: bytes.length }
  }
  if (value instanceof Uint8Array) return { bytes: value, count: value.length }
  const size = type === 'byte' ? 1 : type === 'short' ? 2 : type === 'rational' ? 8 : 4
  const bytes = new Uint8Array(value.length * size)
  const view = new DataView(bytes.buffer)
  value.forEach((v, i) => {
    if (type === 'byte') view.setUint8(i, v)
    else if (type === 'short') view.setUint16(i * 2, v, true)
    else if (type === 'long') view.setUint32(i * 4, v, true)
    else rational(v).forEach((part, j) => view.setUint32(i * 8 + j * 4, part, true))
  })
  return { bytes, count: value.length }
}

/** One image file directory placed at file offset `at`, followed by the values that do not fit into their entry. */
function ifd(tags: Tag[], at: number): Uint8Array {
  const sorted = [...tags].sort((a, b) => a.tag - b.tag)
  const table = new Uint8Array(2 + 12 * sorted.length + 4) // the last four bytes stay 0: no next directory
  const view = new DataView(table.buffer)
  view.setUint16(0, sorted.length, true)
  const outside: Uint8Array[] = []
  let end = at + table.length
  sorted.forEach((t, i) => {
    const entry = 2 + 12 * i
    const { bytes, count } = valueBytes(t)
    view.setUint16(entry, t.tag, true)
    view.setUint16(entry + 2, TYPE[t.type], true)
    view.setUint32(entry + 4, count, true)
    if (bytes.length <= 4) table.set(bytes, entry + 8)
    else {
      view.setUint32(entry + 8, end, true)
      const padded = bytes.length % 2 ? concat([bytes, [0]]) : bytes // offsets must be even
      outside.push(padded)
      end += padded.length
    }
  })
  return concat([table, ...outside])
}

/** A little-endian TIFF header with the main directory and the Exif directory. The length does not depend on the numbers in the tags. */
export function directories(main: Tag[], photo: Tag[]): Uint8Array<ArrayBuffer> {
  const header = [0x49, 0x49, 42, 0, 8, 0, 0, 0]
  const pointer = (offset: number): Tag => ({ tag: TAG.exifIfd, type: 'long', value: [offset] })
  const exifAt = header.length + ifd([...main, pointer(0)], header.length).length
  return concat([header, ifd([...main, pointer(exifAt)], header.length), ifd(photo, exifAt)])
}

/** "2026-12-24T17:05:09+01:00" or the Exif spelling → Exif wall time and, if given, the offset to UTC. */
function exifTime(text: string | undefined): { time: string; offset?: string } | undefined {
  const m = text?.match(/^(\d{4})[-:](\d\d)[-:](\d\d)[T ](\d\d):(\d\d):(\d\d)(?:\.\d+)?(Z|[+-]\d\d:?\d\d)?/)
  if (!m || m[1] === '0000') return undefined // cameras without a set clock write zeros
  const [, year, month, day, hour, minute, second, zone] = m
  const offset = zone === 'Z' ? '+00:00' : zone?.replace(/^(...):?/, '$1:')
  return { time: `${year}:${month}:${day} ${hour}:${minute}:${second}`, offset }
}

/** Tags of the main directory that describe the picture. */
export function mainTags(meta: ExportMeta): Tag[] {
  const exif = meta.exif ?? {}
  const dpi = meta.dpi ?? DEFAULT_DPI
  const tags: Tag[] = [
    { tag: TAG.orientation, type: 'short', value: [1] }, // the engine delivers upright images
    { tag: TAG.xResolution, type: 'rational', value: [dpi] },
    { tag: TAG.yResolution, type: 'rational', value: [dpi] },
    { tag: TAG.resolutionUnit, type: 'short', value: [2] }, // inch
    { tag: TAG.software, type: 'ascii', value: exif.software ?? 'bromsilber' },
  ]
  const text = (tag: number, value: string | undefined) => value && tags.push({ tag, type: 'ascii', value })
  text(TAG.description, exif.description)
  text(TAG.make, exif.make)
  text(TAG.model, exif.model)
  text(TAG.dateTime, exifTime(exif.takenAt)?.time)
  return tags
}

/** Tags of the Exif directory: how the photograph was taken. */
export function photoTags(meta: ExportMeta): Tag[] {
  const exif = meta.exif ?? {}
  const tags: Tag[] = [
    { tag: TAG.exifVersion, type: 'undefined', value: utf8('0232') },
    { tag: TAG.flashpixVersion, type: 'undefined', value: utf8('0100') }, // required by the standard
    // 1 = sRGB, 0xFFFF = "see the profile"
    { tag: TAG.colorSpace, type: 'short', value: [meta.icc ? 0xffff : 1] },
  ]
  // Unknown values are left out: a camera file may hold 0, infinity or worse, which would end up as nonsense here.
  const number = (tag: number, type: 'rational' | 'short' | 'long', value: number | undefined) =>
    value !== undefined && value > 0 && value < 4e9 && tags.push({ tag, type, value: [value] })
  number(TAG.exposureTime, 'rational', exif.shutterS)
  number(TAG.fNumber, 'rational', exif.aperture)
  number(TAG.focalLength, 'rational', exif.focalLengthMm)
  const iso = exif.iso && Math.round(exif.iso)
  number(TAG.iso, 'short', iso && Math.min(iso, 0xffff))
  // The 16 bit tag saturates; the true value then goes into ISOSpeed (SensitivityType 3).
  if (iso && iso > 0xffff) {
    number(TAG.sensitivityType, 'short', 3)
    number(TAG.isoSpeed, 'long', iso)
  }
  if (exif.lens) tags.push({ tag: TAG.lens, type: 'ascii', value: exif.lens })
  const taken = exifTime(exif.takenAt)
  if (taken) tags.push({ tag: TAG.takenAt, type: 'ascii', value: taken.time })
  if (taken?.offset) tags.push({ tag: TAG.offsetTime, type: 'ascii', value: taken.offset })
  return tags
}

/** A complete Exif block: the payload of a PNG eXIf chunk and, after "Exif\0\0", of a JPEG APP1 segment, which needs a few more tags. */
export function writeExif(meta: ExportMeta, main: Tag[] = [], photo: Tag[] = []): Uint8Array<ArrayBuffer> {
  return directories([...mainTags(meta), ...main], [...photoTags(meta), ...photo])
}

/** `true` for a little-endian TIFF header, `false` for a big-endian one, `undefined` if it is neither. */
function byteOrder(view: DataView): boolean | undefined {
  if (view.byteLength < 8) return undefined
  const order = view.getUint16(0)
  const little = order === 0x4949
  return (little || order === 0x4d4d) && view.getUint16(2, little) === 42 ? little : undefined
}

/** The entries of the directory at `at` whose values lie inside the block; `start` is where they are. */
function* entries(view: DataView, at: number, little: boolean): Generator<{ tag: number; type: number; count: number; start: number }> {
  if (at < 8 || at + 2 > view.byteLength) return
  const end = at + 2 + 12 * view.getUint16(at, little)
  for (let entry = at + 2; entry < end && entry + 12 <= view.byteLength; entry += 12) {
    const type = view.getUint16(entry + 2, little)
    const count = view.getUint32(entry + 4, little)
    // bytes per value of the TIFF types 1..10
    const size = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8][type]
    if (!size || !count) continue
    const start = size * count <= 4 ? entry + 8 : view.getUint32(entry + 8, little)
    if (start + size * count <= view.byteLength) yield { tag: view.getUint16(entry, little), type, count, start }
  }
}

/**
 * The tags of a directory that are known here, rationals as decimals. Of a list only the first number is kept. Both limits, and
 * the one on the length of texts, keep a damaged file whose entries all claim large values from exhausting the memory.
 */
function readIfd(view: DataView, at: number, little: boolean): Map<number, string | number> {
  const out = new Map<number, string | number>()
  for (const { tag, type, count, start } of entries(view, at, little)) {
    if (!KNOWN.has(tag)) continue
    if (type === TYPE.ascii) {
      const text = new TextDecoder().decode(new Uint8Array(view.buffer, view.byteOffset + start, Math.min(count, 0x10000)))
      out.set(tag, text.split('\0')[0].trim())
    } else if (type === TYPE.short) out.set(tag, view.getUint16(start, little))
    else if (type === TYPE.long) out.set(tag, view.getUint32(start, little))
    else if (type === TYPE.rational) out.set(tag, view.getUint32(start, little) / view.getUint32(start + 4, little))
  }
  return out
}

/** A copy of an Exif block with the print resolution of its main directory, if it states one, set to `dpi`. */
export function withResolution(block: Uint8Array, dpi: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(block)
  const view = new DataView(out.buffer)
  const little = byteOrder(view)
  if (little === undefined) return out
  for (const { tag, type, start } of entries(view, view.getUint32(4, little), little)) {
    if (tag === TAG.resolutionUnit && type === TYPE.short) view.setUint16(start, 2, little) // inch
    if ((tag === TAG.xResolution || tag === TAG.yResolution) && type === TYPE.rational)
      rational(dpi).forEach((part, i) => view.setUint32(start + 4 * i, part, little))
  }
  return out
}

/** Reads an Exif block or the header of a TIFF file, either byte order. `undefined` if it is neither. */
export function readExif(tiff: Uint8Array): (ExifData & { orientation?: number }) | undefined {
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
  const little = byteOrder(view)
  if (little === undefined) return undefined
  const main = readIfd(view, view.getUint32(4, little), little)
  const pointer = main.get(TAG.exifIfd)
  const photo = typeof pointer === 'number' ? readIfd(view, pointer, little) : new Map<number, string | number>()

  const text = (map: typeof main, tag: number) => {
    const v = map.get(tag)
    return typeof v === 'string' && v ? v : undefined
  }
  const number = (map: typeof main, tag: number) => {
    const v = map.get(tag)
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined
  }
  const taken = exifTime(text(photo, TAG.takenAt) ?? text(main, TAG.dateTime))
  const offset = text(photo, TAG.offsetTime) ?? ''
  const iso = number(photo, TAG.iso)
  const data = {
    make: text(main, TAG.make),
    model: text(main, TAG.model),
    lens: text(photo, TAG.lens),
    iso: iso === 0xffff ? (number(photo, TAG.isoSpeed) ?? iso) : iso,
    shutterS: number(photo, TAG.exposureTime),
    aperture: number(photo, TAG.fNumber),
    focalLengthMm: number(photo, TAG.focalLength),
    takenAt: taken && taken.time.replace(/^(\d+):(\d+):(\d+) /, '$1-$2-$3T') + offset,
    software: text(main, TAG.software),
    description: text(main, TAG.description),
    orientation: number(main, TAG.orientation),
  }
  return Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined))
}
