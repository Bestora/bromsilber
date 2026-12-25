// What a camera file says about itself: size, orientation and shooting data, read from the container alone. Only the
// few pieces that hold them are fetched from the Blob, so this takes milliseconds and no WebAssembly, and suits a whole
// card full of pictures.
import type { SourceExif } from '../../engine/src/types/image.ts'
import { readExif } from './dng/exif.ts'
import { alignedCrop, dngAreas } from './dng/read.ts'
import { ascii as tagText, numbers, TYPE_SIZE, type Ifd, type Tiff } from './dng/tiff.ts'
import { cr3Metadata } from './preview.ts'
import { ascii, sniff, tryTiff, type FileType } from './sniff.ts'

export interface RawInfo {
  type: FileType
  /**
   * Size of the picture the camera would output, in sensor orientation (before `orientation` is applied). Absent if the
   * file does not say it in a simple place (HEIC, rare raw formats). The decoder may keep a few pixels more or less of
   * the sensor's border, see README.md.
   */
  width?: number
  height?: number
  /** EXIF orientation 1..8. */
  orientation: number
  exif: SourceExif
}

/** Bytes of the file from `at`; fewer at its end, none outside it. */
type Read = (at: number, length: number) => Promise<Uint8Array>

const HEAD = 1 << 16
const PIECE = 1 << 14
/** No camera spreads its metadata over more; only a corrupt file makes the reader wander this much. */
const MOST = 1 << 23

function reader(file: Blob): Read {
  const pieces: { start: number; bytes: Uint8Array }[] = []
  let fetched = 0
  return async (at, length) => {
    if (!(at >= 0 && at < file.size && length > 0)) return new Uint8Array(0)
    const end = Math.min(file.size, at + length)
    let piece = pieces.find((p) => at >= p.start && end <= p.start + p.bytes.length)
    if (!piece) {
      const size = Math.min(file.size - at, Math.max(end - at, at === 0 ? HEAD : PIECE))
      if ((fetched += size) > MOST) throw new RangeError('the metadata of this file is spread too widely')
      piece = { start: at, bytes: new Uint8Array(await file.slice(at, at + size).arrayBuffer()) }
      pieces.push(piece)
    }
    return piece.bytes.subarray(at - piece.start, end - piece.start)
  }
}

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

/** Undefined for files that are none of the known kinds, or too broken to say anything. Does not throw for bad content. */
export async function readInfo(file: Blob): Promise<RawInfo | undefined> {
  const read = reader(file)
  const head = await read(0, HEAD)
  if (head.length < 16) return undefined
  try {
    if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return await jpegInfo(read, 0)
    if (ascii(head, 0, 8) === 'FUJIFILM') return await rafInfo(read, head)
    if (ascii(head, 0, 2) === 'II' || ascii(head, 0, 2) === 'MM') return await tiffInfo(read, head)
    const type = sniff(head)
    if (type === 'cr3') return await cr3Info(read)
    // Recognised, but not looked into: HEIC, and the old Sigma, Minolta and Canon raw formats.
    return type === 'heic' || type === 'raw' ? { type, orientation: 1, exif: {} } : undefined
  } catch {
    return undefined
  }
}

const orientationOf = (value: number | undefined) => (value !== undefined && Number.isInteger(value) && value >= 1 && value <= 8 ? value : 1)

/** `width` and `height` only if both are sensible. */
function sized(width: number | undefined, height: number | undefined): { width?: number; height?: number } {
  const good = (n: number | undefined): n is number => n !== undefined && Number.isInteger(n) && n >= 1 && n <= 1 << 16
  return good(width) && good(height) ? { width, height } : {}
}

/** The names as LibRaw spells them, so that a file reads the same here and after decoding. */
const MAKERS: [start: string, name: string][] = [
  ['canon', 'Canon'], ['nikon', 'Nikon'], ['sony', 'Sony'], ['fujifilm', 'Fujifilm'], ['olympus', 'Olympus'],
  ['om digital', 'OM Digital'], ['panasonic', 'Panasonic'], ['pentax', 'Pentax'], ['ricoh', 'Ricoh'], ['leica', 'Leica'],
  ['samsung', 'Samsung'], ['hasselblad', 'Hasselblad'], ['sigma', 'Sigma'],
]

/** For raw formats that LibRaw decodes: its spelling of the camera, and the camera's clock without a time zone. */
function asLibRaw(exif: SourceExif): SourceExif {
  const make = exif.make?.toLowerCase()
  const known = MAKERS.find(([start]) => make?.startsWith(start))?.[1]
  // Pentax cameras have been sold by Pentax, Hoya and Ricoh.
  const maker = exif.model?.startsWith('PENTAX') ? 'Pentax' : known
  if (maker) {
    exif.make = maker
    // "Canon EOS R5" → "EOS R5", "NIKON Z 6" → "Z 6".
    if (exif.model?.toLowerCase().startsWith(`${maker.toLowerCase()} `)) exif.model = exif.model.slice(maker.length + 1)
    else if (maker === 'Ricoh') exif.model = exif.model?.replace(/^RICOH /, '')
  }
  if (exif.takenAt) exif.takenAt = exif.takenAt.slice(0, 19)
  return exif
}

// ---- JPEG, and the JPEG inside a Fuji file --------------------------------------------------------------------

/** Walks the marker segments from `start`, reading only their headers and the Exif block. */
async function jpegInfo(read: Read, start: number): Promise<RawInfo | undefined> {
  const info: RawInfo = { type: 'jpeg', orientation: 1, exif: {} }
  let at = start + 2
  let exif = false
  for (let i = 0; i < 256; i++) {
    const head = await read(at, 10)
    if (head.length < 4 || head[0] !== 0xff) break
    const marker = head[1]
    if (marker === 0xff) {
      at++
      continue
    }
    // Start of scan or end of image: no more headers.
    if (marker === 0xda || marker === 0xd9) break
    const length = (head[2] << 8) | head[3]
    if (length < 2) break
    if (marker === 0xe1 && !exif && ascii(head, 4, 4) === 'Exif') {
      const tiff = tryTiff(await read(at + 10, length - 8))
      if (tiff) {
        exif = true
        info.exif = readExif(tiff, tiff.ifds[0])
        info.orientation = orientationOf(numbers(tiff, tiff.ifds[0], 274, 1)?.[0])
      }
    }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc && head.length >= 9) {
      Object.assign(info, sized((head[7] << 8) | head[8], (head[5] << 8) | head[6]))
      break
    }
    at += 2 + length
  }
  return info
}

/** Fuji: a header that points to a JPEG with the Exif and to a list of records about the sensor data. */
async function rafInfo(read: Read, head: Uint8Array): Promise<RawInfo | undefined> {
  const view = viewOf(head)
  if (head.length < 100) return undefined
  const jpeg = await jpegInfo(read, view.getUint32(84))
  const records = await read(view.getUint32(92), Math.min(view.getUint32(96), HEAD))
  const list = viewOf(records)
  const sizes = new Map<number, [height: number, width: number]>()
  for (let i = 0, at = 4; records.length >= 4 && i < list.getUint32(0) && at + 4 <= records.length; i++) {
    const length = list.getUint16(at + 2)
    if (length >= 4 && at + 8 <= records.length) sizes.set(list.getUint16(at), [list.getUint16(at + 4), list.getUint16(at + 6)])
    at += 4 + length
  }
  // 0x111 is the size of the camera's own pictures, 0x100 that of the sensor data.
  const size = sizes.get(0x111) ?? sizes.get(0x100)
  return { type: 'raw', ...sized(size?.[1], size?.[0]), orientation: jpeg?.orientation ?? 1, exif: asLibRaw(jpeg?.exif ?? {}) }
}

// ---- Canon CR3 ------------------------------------------------------------------------------------------------

/** An ISO base media file; the metadata are TIFF blocks in Canon's box inside `moov`. */
async function cr3Info(read: Read): Promise<RawInfo | undefined> {
  let moov: Uint8Array | undefined
  for (let at = 0, i = 0; i < 64 && !moov; i++) {
    const head = await read(at, 16)
    if (head.length < 8) break
    const view = viewOf(head)
    let size = view.getUint32(0)
    if (size === 1 && head.length === 16) size = view.getUint32(8) * 2 ** 32 + view.getUint32(12)
    if (ascii(head, 4, 4) === 'moov') moov = await read(at, Math.min(size || MOST, MOST / 2))
    if (size < 8) break
    at += size
  }
  if (!moov) return { type: 'cr3', orientation: 1, exif: {} }

  const block = (name: 'CMT1' | 'CMT2' | 'CMT3') => {
    const found = cr3Metadata(moov, name)
    return found && tryTiff(found)
  }
  const [camera, shot, maker] = [block('CMT1'), block('CMT2'), block('CMT3')]
  const exif: SourceExif = { ...(camera && readExif(camera, camera.ifds[0])), ...(shot && readExif(shot, shot.ifds[0])) }
  if (!exif.lens && maker) exif.lens = tagText(maker, maker.ifds[0], 0x95)
  if (!exif.lens) delete exif.lens

  const value = (tag: number) => camera && numbers(camera, camera.ifds[0], tag, 1)?.[0]
  let [width, height] = [value(256), value(257)]
  // AspectInfo: ratio, width and height of the picture inside the full frame (1:1, 16:9 … settings).
  const aspect = maker && numbers(maker, maker.ifds[0], 0x9a, 8)
  if (aspect && width && height && aspect[1] > 0 && aspect[1] <= width && aspect[2] > 0 && aspect[2] <= height) [width, height] = [aspect[1], aspect[2]]
  return { type: 'cr3', ...sized(width, height), orientation: orientationOf(value(274)), exif: asLibRaw(exif) }
}

// ---- TIFF based formats: DNG, CR2, NEF, ARW, PEF, ORF, RW2 …  --------------------------------------------------

/** Directory entries that are read; everything else in a directory is skipped. */
const WANTED = new Set([
  254, 256, 257, 259, 262, 271, 272, 274, 306, 330, 33421, 33434, 33437, 34665, 34855, 34866, 34867, 36867, 36881, 37378, 37386, 40962, 40963,
  42036, 50706, 50719, 50720, 50829,
])
/** Panasonic's own tags of the first directory: sensor borders, ISO and aspect ratio crop. */
const PANASONIC = [2, 3, 4, 5, 6, 7, 0x17, 0x2f, 0x30, 0x31, 0x32]
const MAKER_NOTE = 37500
const CFA = 32803
const LINEAR_RAW = 34892
/** TIFF compression schemes that only camera makers use for their sensor data. */
const RAW_COMPRESSIONS = [262, 32767, 32769, 32770, 34316, 34713, 65000, 65535]

interface Block {
  /** Holds copies of the wanted values only, so that the ordinary TIFF helpers work on them. */
  tiff: Tiff
  /** Reads the directory at `at`. All positions count from `base`. */
  directory(at: number, wanted: Set<number>): Promise<Directory | undefined>
}

interface Directory {
  ifd: Ifd
  next: number
  /** Where the maker note starts, if the directory has one; it is too large to copy. */
  makerNote?: number
}

function tiffBlock(read: Read, base: number, littleEndian: boolean, big = false): Block {
  const bytes = new Uint8Array(HEAD)
  let used = 0
  const tiff: Tiff = { bytes, view: viewOf(bytes), littleEndian, ifds: [] }
  const wordSize = big ? 8 : 4
  const countSize = big ? 8 : 2
  const entrySize = 4 + 2 * wordSize
  const word = (view: DataView, at: number) =>
    big ? Number(view.getBigUint64(at, littleEndian)) : view.getUint32(at, littleEndian)

  return {
    tiff,
    async directory(at, wanted) {
      const start = await read(base + at, countSize)
      if (at <= 0 || start.length < countSize) return undefined
      const declared = big ? word(viewOf(start), 0) : viewOf(start).getUint16(0, littleEndian)
      if (declared > 4096) return undefined
      const table = await read(base + at + countSize, declared * entrySize + wordSize)
      const view = viewOf(table)
      const out: Directory = { ifd: { entries: new Map(), subIfds: [] }, next: 0 }
      for (let e = 0; e < declared * entrySize && e + entrySize <= table.length; e += entrySize) {
        const tag = view.getUint16(e, littleEndian)
        if (!wanted.has(tag)) continue
        const type = view.getUint16(e + 2, littleEndian)
        const count = word(view, e + 4)
        const length = count * (TYPE_SIZE[type] ?? 0)
        const inline = e + 4 + wordSize
        if (tag === MAKER_NOTE) out.makerNote = length > wordSize ? word(view, inline) : undefined
        if (!(length > 0) || used + length > bytes.length) continue
        const value = length <= wordSize ? table.subarray(inline, inline + length) : await read(base + word(view, inline), length)
        if (value.length < length) continue
        bytes.set(value.subarray(0, length), used)
        out.ifd.entries.set(tag, { type, count, offset: used })
        used += length
      }
      if (table.length >= declared * entrySize + wordSize) out.next = word(view, declared * entrySize)
      return out
    },
  }
}

async function tiffInfo(read: Read, head: Uint8Array): Promise<RawInfo | undefined> {
  const littleEndian = head[0] === 0x49
  const view = viewOf(head)
  const magic = view.getUint16(2, littleEndian)
  const big = magic === 43
  // 42 TIFF, 43 BigTIFF, "RO" and "RS" Olympus, 0x55 Panasonic.
  const panasonic = magic === 0x55
  const olympus = magic === 0x4f52 || magic === 0x5352
  if (magic !== 42 && !big && !panasonic && !olympus) return undefined

  const block = tiffBlock(read, 0, littleEndian, big)
  const { tiff } = block
  const wanted = new Set([...WANTED, MAKER_NOTE, ...(panasonic ? PANASONIC : [])])
  const first = big ? Number(view.getBigUint64(8, littleEndian)) : view.getUint32(4, littleEndian)

  // Every directory of the file that can describe an image: the chain from the first one and their SubIFDs.
  const directories: Ifd[] = []
  const queue = [first]
  const seen = new Set<number>()
  let exifAt: number | undefined
  while (queue.length && directories.length < 24) {
    const at = queue.shift()!
    if (seen.has(at)) continue
    seen.add(at)
    const found = await block.directory(at, wanted)
    if (!found) continue
    if (!directories.length) exifAt = numbers(tiff, found.ifd, 34665, 1)?.[0]
    directories.push(found.ifd)
    queue.push(...(numbers(tiff, found.ifd, 330, 16) ?? []), found.next)
  }
  const ifd0 = directories[0]
  if (!ifd0) return undefined
  const exifDirectory = exifAt === undefined ? undefined : await block.directory(exifAt, wanted)
  ifd0.exif = exifDirectory?.ifd

  const value = (ifd: Ifd | undefined, tag: number) => (ifd ? numbers(tiff, ifd, tag, 8)?.[0] : undefined)
  const dng = ifd0.entries.has(50706)
  const isSensorData = (ifd: Ifd) =>
    [CFA, LINEAR_RAW].includes(value(ifd, 262) ?? -1) || (!dng && RAW_COMPRESSIONS.includes(value(ifd, 259) ?? 1))
  const area = (ifd: Ifd) => (value(ifd, 256) ?? 0) * (value(ifd, 257) ?? 0)
  // The main image has NewSubfileType 0; larger wins.
  const main = (ifd: Ifd) => ((value(ifd, 254) ?? 0) === 0 ? 1 : 0)
  const raw = directories.filter((ifd) => isSensorData(ifd) && area(ifd) > 1).sort((a, b) => main(b) - main(a) || area(b) - area(a))[0]
  const type: FileType = dng ? 'dng' : raw || panasonic || olympus || ascii(head, 8, 2) === 'CR' ? 'raw' : 'tiff'

  let size: { width?: number; height?: number } = {}
  let iso: number | undefined
  if (type === 'dng') {
    if (raw) size = dngSize(tiff, raw)
  } else if (panasonic) {
    size = panasonicSize((tag) => value(ifd0, tag))
    iso = value(ifd0, 0x17)
  } else if (type === 'raw') {
    const note = exifDirectory?.makerNote
    const maker: MakerNote = note === undefined ? {} : await makerNote(read, note, littleEndian)
    iso = maker.iso
    size = { width: maker.width, height: maker.height }
    // In the order of trust: the camera's crop, the Exif size of its pictures, the size of the sensor data.
    const crop = raw && numbers(tiff, raw, 50720, 2)
    size.width ??= sized(crop?.[0], crop?.[1]).width
    size.height ??= sized(crop?.[0], crop?.[1]).height
    const exifSize = sized(value(ifd0.exif, 40962), value(ifd0.exif, 40963))
    const stored = sized(value(raw ?? ifd0, 256), value(raw ?? ifd0, 257))
    size.width ??= exifSize.width ?? stored.width
    size.height ??= exifSize.height ?? stored.height
  } else if (!((value(ifd0, 254) ?? 0) & 1) && !ifd0.entries.has(330)) {
    // A plain TIFF picture. Where the first directory is only a thumbnail, the file is of a kind not known here.
    size = sized(value(ifd0, 256), value(ifd0, 257))
  }

  let exif = readExif(tiff, ifd0)
  // Panasonic and older Nikon cameras write the ISO only into tags of their own.
  if (exif.iso === undefined && iso) exif.iso = iso
  // DNG keeps the camera's own strings, as the DNG reader does.
  if (type === 'raw') exif = asLibRaw(exif)
  return { type, ...size, orientation: orientationOf(value(ifd0, 274) ?? value(raw, 274)), exif }
}

function dngSize(tiff: Tiff, raw: Ifd): { width?: number; height?: number } {
  const value = (tag: number) => numbers(tiff, raw, tag, 1)?.[0]
  const stored = sized(value(256), value(257))
  if (stored.width === undefined) return {}
  const { activeArea, defaultCrop } = dngAreas(tiff, raw, stored.width, stored.height!)
  const repeat = numbers(tiff, raw, 33421, 2)
  const bayer = value(262) === CFA && repeat?.[0] === 2 && repeat[1] === 2
  // As in the decoder: a crop to less than one 2×2 cell comes from a broken tag.
  const crop = defaultCrop.width >= 2 && defaultCrop.height >= 2 ? alignedCrop(defaultCrop, activeArea.width, activeArea.height, bayer) : activeArea
  return sized(crop.width, crop.height)
}

/** RW2: borders of the sensor, and inside them the crop of the aspect ratio chosen in the camera. */
function panasonicSize(value: (tag: number) => number | undefined): { width?: number; height?: number } {
  const between = (from: number, to: number) => {
    const [a, b] = [value(from), value(to)]
    return a !== undefined && b !== undefined && b > a ? b - a : undefined
  }
  const crop = sized(between(0x30, 0x32), between(0x2f, 0x31))
  return crop.width === undefined ? sized(between(5, 7), between(4, 6)) : crop
}

interface MakerNote {
  width?: number
  height?: number
  iso?: number
}

/** Nikon, Olympus and Pentax note in their maker note which part of the sensor data is the picture. */
async function makerNote(read: Read, at: number, littleEndian: boolean): Promise<MakerNote> {
  const head = await read(at, 18)
  if (head.length < 18) return {}
  const order = (position: number) => (head[position] === 0x49 ? true : head[position] === 0x4d ? false : littleEndian)
  /** The values of some tags of the directory at `position`, both counted from `base`. */
  const tags = async (base: number, position: number, le: boolean, wanted: number[]) => {
    const block = tiffBlock(read, base, le)
    const found = await block.directory(position, new Set(wanted))
    return {
      values: (tag: number) => (found && numbers(block.tiff, found.ifd, tag, 4)) ?? [],
      type: (tag: number) => found?.ifd.entries.get(tag)?.type,
    }
  }

  if (ascii(head, 0, 6) === 'Nikon\0') {
    // A TIFF file of its own. ISOSpeed is [0, value]; CropArea is left, top, width, height.
    const first = viewOf(head).getUint32(14, order(10))
    const nikon = await tags(at + 10, first, order(10), [0x02, 0x45])
    const [, , width, height] = nikon.values(0x45)
    return { ...sized(width, height), iso: nikon.values(0x02)[1] || undefined }
  }
  // Pentax, in two layouts: the older one counts positions from the start of the file.
  if (ascii(head, 0, 4) === 'AOC\0' || ascii(head, 0, 8) === 'PENTAX \0') {
    const old = head[0] === 0x41
    const pentax = await tags(old ? 0 : at, old ? at + 6 : 10, order(old ? 4 : 8), [0x39])
    const [width, height] = pentax.values(0x39)
    return sized(width, height)
  }
  const olympus = ascii(head, 0, 8) === 'OLYMPUS\0'
  if (olympus || ascii(head, 0, 9) === 'OM SYSTEM') {
    // Name, byte order, version; then the directory. ImageProcessing is a directory of its own inside it.
    const start = olympus ? 12 : 16
    const main = await tags(at, start, order(start - 4), [0x2040])
    // Type 13 is a pointer to a directory; cameras before about 2008 store it differently and are left alone.
    if (main.type(0x2040) !== 13) return {}
    const processing = await tags(at, main.values(0x2040)[0], order(start - 4), [0x614, 0x615])
    return sized(processing.values(0x614)[0], processing.values(0x615)[0])
  }
  return {}
}
