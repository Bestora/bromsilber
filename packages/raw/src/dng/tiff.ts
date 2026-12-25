// Container layer: classic TIFF and BigTIFF, both byte orders. Camera files are often slightly broken,
// so an entry that points outside the file is dropped instead of failing the whole read.

export interface TiffEntry {
  type: number
  count: number
  /** Position of the first value byte in the file (inline values included). */
  offset: number
}

export interface Ifd {
  entries: Map<number, TiffEntry>
  subIfds: Ifd[]
  exif?: Ifd
}

export interface Tiff {
  bytes: Uint8Array
  view: DataView
  littleEndian: boolean
  /** Top level directory chain (IFD0, IFD1, …). */
  ifds: Ifd[]
}

const SUB_IFDS = 330
const EXIF_IFD = 34665
/** Bytes per value of the TIFF field types 1..18; 0 marks unused type numbers. */
export const TYPE_SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4, 0, 0, 8, 8, 8]
// Far above anything a camera writes; they only stop corrupt files from looping or exhausting memory.
const MAX_IFDS = 64
const MAX_ENTRIES = 4096

export function parseTiff(bytes: Uint8Array): Tiff | undefined {
  if (bytes.length < 8) return undefined
  const order = bytes[0] === bytes[1] ? bytes[0] : 0
  if (order !== 0x49 && order !== 0x4d) return undefined
  const littleEndian = order === 0x49
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const magic = view.getUint16(2, littleEndian)
  const big = magic === 43
  if (magic !== 42 && !big) return undefined
  if (big && (bytes.length < 16 || view.getUint16(4, littleEndian) !== 8)) return undefined

  const tiff: Tiff = { bytes, view, littleEndian, ifds: [] }
  const visited = new Set<number>()
  const u16 = (at: number) => view.getUint16(at, littleEndian)
  const word = (at: number) => (big ? readUint64(view, at, littleEndian) : view.getUint32(at, littleEndian))
  const wordSize = big ? 8 : 4
  const countSize = big ? 8 : 2
  const entrySize = 4 + 2 * wordSize

  function readIfd(at: number): { ifd: Ifd; next: number } | undefined {
    if (at < 8 || at + countSize > bytes.length || visited.has(at) || visited.size >= MAX_IFDS) return undefined
    visited.add(at)
    const declared = big ? readUint64(view, at, littleEndian) : u16(at)
    const start = at + countSize
    const count = Math.min(declared, MAX_ENTRIES, Math.floor((bytes.length - start) / entrySize))
    const ifd: Ifd = { entries: new Map(), subIfds: [] }
    for (let i = 0; i < count; i++) {
      const e = start + i * entrySize
      const type = u16(e + 2)
      const size = TYPE_SIZE[type] ?? 0
      if (size === 0) continue
      const n = word(e + 4)
      const length = n * size
      const inline = e + 4 + wordSize
      const offset = length <= wordSize ? inline : word(inline)
      if (offset + length <= bytes.length) ifd.entries.set(u16(e), { type, count: n, offset })
    }
    const end = start + declared * entrySize
    const next = end + wordSize <= bytes.length ? word(end) : 0

    for (const child of numbers(tiff, ifd, SUB_IFDS, MAX_IFDS) ?? []) {
      // A SubIFD may itself be the head of a chain.
      for (let p = child; p; ) {
        const read = readIfd(p)
        if (!read) break
        ifd.subIfds.push(read.ifd)
        p = read.next
      }
    }
    const exif = numbers(tiff, ifd, EXIF_IFD, 1)?.[0]
    if (exif) ifd.exif = readIfd(exif)?.ifd
    return { ifd, next }
  }

  for (let p = word(big ? 8 : 4); p; ) {
    const read = readIfd(p)
    if (!read) break
    tiff.ifds.push(read.ifd)
    p = read.next
  }
  return tiff.ifds.length ? tiff : undefined
}

/** Offsets beyond 2^53 come out inexact, but they fail every bounds check anyway. */
function readUint64(view: DataView, at: number, littleEndian: boolean): number {
  const a = view.getUint32(at, littleEndian)
  const b = view.getUint32(at + 4, littleEndian)
  return littleEndian ? b * 2 ** 32 + a : a * 2 ** 32 + b
}

/** Numeric values of a tag (rationals divided out). `limit` guards against huge arrays in the wrong tag. */
export function numbers(tiff: Tiff, ifd: Ifd, tag: number, limit = 1 << 20): number[] | undefined {
  const entry = ifd.entries.get(tag)
  if (!entry || entry.count === 0 || entry.count > limit) return undefined
  const { view, littleEndian: le } = tiff
  const size = TYPE_SIZE[entry.type]
  const out = new Array<number>(entry.count)
  for (let i = 0; i < entry.count; i++) {
    const p = entry.offset + i * size
    switch (entry.type) {
      case 3: out[i] = view.getUint16(p, le); break
      case 4: case 13: out[i] = view.getUint32(p, le); break
      case 5: out[i] = view.getUint32(p, le) / view.getUint32(p + 4, le); break
      case 6: out[i] = view.getInt8(p); break
      case 8: out[i] = view.getInt16(p, le); break
      case 9: out[i] = view.getInt32(p, le); break
      case 10: out[i] = view.getInt32(p, le) / view.getInt32(p + 4, le); break
      case 11: out[i] = view.getFloat32(p, le); break
      case 12: out[i] = view.getFloat64(p, le); break
      case 16: case 18: out[i] = readUint64(view, p, le); break
      case 17: out[i] = Number(view.getBigInt64(p, le)); break
      default: out[i] = view.getUint8(p)
    }
  }
  return out
}

/** The value bytes of a tag, as stored. */
export function rawBytes(tiff: Tiff, ifd: Ifd, tag: number): Uint8Array | undefined {
  const entry = ifd.entries.get(tag)
  if (!entry) return undefined
  return tiff.bytes.subarray(entry.offset, entry.offset + entry.count * TYPE_SIZE[entry.type])
}

export function ascii(tiff: Tiff, ifd: Ifd, tag: number): string | undefined {
  const raw = rawBytes(tiff, ifd, tag)
  if (!raw || raw.length > 4096) return undefined
  const end = raw.indexOf(0)
  const text = new TextDecoder().decode(end < 0 ? raw : raw.subarray(0, end)).trim()
  return text || undefined
}
