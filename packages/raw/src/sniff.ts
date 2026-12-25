// What a file is, told from its bytes: names and MIME types get lost or lie, the content does not.
import { numbers, parseTiff, type Ifd, type Tiff } from './dng/tiff.ts'

/** `raw`: a camera file other than DNG and CR3. `unknown` files are still offered to the RAW decoder. */
export type FileType = 'dng' | 'cr3' | 'raw' | 'jpeg' | 'png' | 'tiff' | 'webp' | 'avif' | 'heic' | 'gif' | 'unknown'

const CFA = 32803
const LINEAR_RAW = 34892
/** TIFF compression schemes that only camera makers use for their sensor data. */
const RAW_COMPRESSIONS = [262, 32767, 32769, 32770, 34316, 34713, 65000, 65535]

export const ascii = (bytes: Uint8Array, from: number, length: number): string => String.fromCharCode(...bytes.subarray(from, from + length))

export function sniff(bytes: Uint8Array): FileType {
  if (bytes.length < 12) return 'unknown'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg'
  if (bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG') return 'png'
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'webp'
  if (ascii(bytes, 0, 4) === 'GIF8') return 'gif'
  if (ascii(bytes, 4, 4) === 'ftyp') {
    const brand = ascii(bytes, 8, 4)
    if (brand === 'crx ') return 'cr3'
    // Some AVIF writers name the general image brand `mif1` first and AVIF only among the compatible brands.
    const size = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0)
    const brands = ascii(bytes, 8, Math.min(Math.max(0, size - 8), 64))
    if (brand === 'avif' || brand === 'avis' || (brand === 'mif1' && brands.includes('avif'))) return 'avif'
    if (/^(hei|hev|mif1|msf1)/.test(brand)) return 'heic'
    return 'unknown'
  }
  // Fuji, Olympus, Panasonic, Sigma, Minolta and the old Canon CIFF have their own signatures.
  if (ascii(bytes, 0, 8) === 'FUJIFILM' || /^(IIRO|IIRS|MMOR|IIU\0|FOVb|\0MRM)/.test(ascii(bytes, 0, 4))) return 'raw'
  if (ascii(bytes, 6, 8) === 'HEAPCCDR') return 'raw'
  const order = ascii(bytes, 0, 2)
  if (order !== 'II' && order !== 'MM') return 'unknown'
  return sniffTiff(bytes)
}

/** Most RAW formats are TIFF files; what makes them one is inside. */
function sniffTiff(bytes: Uint8Array): FileType {
  // Canon CR2 and Phase One IIQ announce themselves behind the header.
  if (ascii(bytes, 8, 2) === 'CR' || ascii(bytes, 8, 4) === 'IIII') return 'raw'
  const tiff = tryTiff(bytes)
  if (!tiff) return 'unknown'
  if (tiff.ifds[0].entries.has(50706)) return 'dng'
  const isRaw = allIfds(tiff).some((ifd) => {
    const photometric = numbers(tiff, ifd, 262, 1)?.[0]
    return photometric === CFA || photometric === LINEAR_RAW || RAW_COMPRESSIONS.includes(numbers(tiff, ifd, 259, 1)?.[0] ?? 1)
  })
  return isRaw ? 'raw' : 'tiff'
}

/** `parseTiff` that treats structures lying about their size like any other non-TIFF. */
export function tryTiff(bytes: Uint8Array): Tiff | undefined {
  try {
    return parseTiff(bytes)
  } catch {
    return undefined
  }
}

export function allIfds(tiff: Tiff): Ifd[] {
  return tiff.ifds.flatMap(function flatten(ifd: Ifd): Ifd[] {
    return [ifd, ...ifd.subIfds.flatMap(flatten)]
  })
}

export interface Box {
  type: string
  /** Payload: behind the header. */
  start: number
  end: number
  /** The box claims more bytes than there are. */
  truncated: boolean
}

/** The boxes of an ISO base media file (CR3, AVIF, HEIC) between two positions. */
export function boxes(bytes: Uint8Array, from = 0, to = bytes.length): Box[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const out: Box[] = []
  for (let at = from; at + 8 <= to; ) {
    let size = view.getUint32(at)
    let header = 8
    if (size === 1 && at + 16 <= to) {
      size = view.getUint32(at + 8) * 2 ** 32 + view.getUint32(at + 12)
      header = 16
    } else if (size === 0) size = to - at
    if (size < header) break
    out.push({ type: ascii(bytes, at + 4, 4), start: at + header, end: Math.min(at + size, to), truncated: at + size > to })
    at += size
  }
  return out
}

/** True if the container points beyond the end of the file, as after an interrupted copy. */
export function isCutOff(bytes: Uint8Array, type: FileType): boolean {
  if (type === 'cr3') return boxes(bytes).some((box) => box.truncated)
  // A TIFF header whose first directory lies beyond the end.
  const header = ascii(bytes, 0, 4)
  if ((header === 'II*\0' || header === 'MM\0*') && bytes.length >= 8) {
    if (new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, header[0] === 'I') >= bytes.length) return true
  }
  if (type === 'raw' && ascii(bytes, 0, 8) === 'FUJIFILM' && bytes.length > 108) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    // Position and length of the sensor data.
    return view.getUint32(100) + view.getUint32(104) > bytes.length
  }
  if (type !== 'raw' && type !== 'dng' && type !== 'tiff') return false
  const tiff = tryTiff(bytes)
  if (!tiff) return false
  return allIfds(tiff).some((ifd) =>
    [[273, 279], [324, 325]].some(([offsetTag, countTag]) => {
      const offsets = numbers(tiff, ifd, offsetTag)
      const counts = numbers(tiff, ifd, countTag)
      return offsets?.some((offset, i) => offset + (counts?.[i] ?? 0) > bytes.length) ?? false
    }),
  )
}
