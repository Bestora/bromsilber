// The colour space of an ordinary picture: from its embedded ICC profile (matrix and curve RGB profiles such as
// sRGB, Display P3, Adobe RGB, ProPhoto), from its CICP code or from the Exif hint cameras use for Adobe RGB.
import { apply3, inv3, mul3 } from '@bromsilber/engine/math/linalg'
import { adaptationMatrix, BRADFORD, xyzToXy } from '@bromsilber/engine/color/cat'
import { D50_XY, D50_XYZ, D65_XY, decodeTransfer, SPACES } from '@bromsilber/engine/color/spaces'
import type { Mat3, Vec3, Xy } from '@bromsilber/engine/types/common'
import { numbers, rawBytes } from './dng/tiff.ts'
import { inflate } from './dng/inflate.ts'
import { readJpeg } from './preview.ts'
import { ascii, boxes, tryTiff, type Box, type FileType } from './sniff.ts'

export interface RgbProfile {
  /** Linear RGB → XYZ under the profile's own white, white has Y = 1. */
  toXyz: Mat3
  white: Xy
  /** Encoded value 0..1 → linear light, per channel. */
  curves: ((v: number) => number)[]
}

export function namedProfile(name: 'srgb' | 'display-p3' | 'adobe-rgb' | 'rec2020'): RgbProfile {
  const { toXyz, white, trc } = SPACES[name]
  const curve = (v: number) => decodeTransfer(trc, v)
  return { toXyz, white, curves: [curve, curve, curve] }
}

/** `curveType` and `parametricCurveType` of ICC.1. */
function iccCurve(data: Uint8Array): ((v: number) => number) | undefined {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const type = ascii(data, 0, 4)
  if (type === 'curv') {
    const n = view.getUint32(8)
    if (n === 0) return (v) => v
    if (n === 1) {
      const gamma = view.getUint16(12) / 256
      return (v) => v ** gamma
    }
    // The count comes from the file: not an entry more than the tag holds.
    if (12 + 2 * n > data.length) return undefined
    const table = Float64Array.from({ length: n }, (_, i) => view.getUint16(12 + 2 * i) / 65535)
    return (v) => {
      const x = v * (n - 1)
      const i = Math.min(Math.floor(x), n - 2)
      return table[i] + (x - i) * (table[i + 1] - table[i])
    }
  }
  if (type !== 'para') return undefined
  const kind = view.getUint16(8)
  if (kind > 4) return undefined
  const [g, a = 1, b = 0, c = 0, d = 0, e = 0, f = 0] = Array.from({ length: [1, 3, 4, 5, 7][kind] }, (_, i) => view.getInt32(12 + 4 * i) / 65536)
  const power = (v: number) => Math.max(0, a * v + b) ** g
  if (kind === 0) return (v) => v ** g
  if (kind === 1) return (v) => (v >= -b / a ? power(v) : 0)
  if (kind === 2) return (v) => (v >= -b / a ? power(v) + c : c)
  // Types 3 and 4: a straight line below d.
  return (v) => (v >= d ? power(v) + e : c * v + f)
}

/**
 * Matrix and curve RGB profiles, and grey profiles with one curve (black and white scans, often with gamma 1.8).
 * Undefined for everything else (lookup tables, CMYK).
 */
export function parseIcc(icc: Uint8Array): RgbProfile | undefined {
  const space = ascii(icc, 16, 4)
  if (icc.length < 132 || (space !== 'RGB ' && space !== 'GRAY') || ascii(icc, 20, 4) !== 'XYZ ') return undefined
  const view = new DataView(icc.buffer, icc.byteOffset, icc.byteLength)
  const tags = new Map<string, Uint8Array>()
  for (let i = 0; i < view.getUint32(128) && 144 + 12 * i <= icc.length; i++) {
    const entry = 132 + 12 * i
    const offset = view.getUint32(entry + 4)
    tags.set(ascii(icc, entry, 4), icc.subarray(offset, offset + view.getUint32(entry + 8)))
  }
  const curveOf = (name: string) => {
    const data = tags.get(name)
    return data && data.length >= 12 ? iccCurve(data) : undefined
  }
  if (space === 'GRAY') {
    const curve = curveOf('kTRC')
    // Grey has no primaries: equal parts of the sRGB ones give its white.
    return curve && { ...namedProfile('srgb'), curves: [curve, curve, curve] }
  }
  const fixed = (name: string, count: number): number[] | undefined => {
    const data = tags.get(name)
    if (!data || data.length < 8 + 4 * count) return undefined
    const values = new DataView(data.buffer, data.byteOffset, data.byteLength)
    return Array.from({ length: count }, (_, i) => values.getInt32(8 + 4 * i) / 65536)
  }
  const [r, g, b] = ['rXYZ', 'gXYZ', 'bXYZ'].map((name) => fixed(name, 3))
  const curves = ['rTRC', 'gTRC', 'bTRC'].map(curveOf)
  if (!r || !g || !b || curves.some((c) => !c)) return undefined
  const d50: Mat3 = [r[0], g[0], b[0], r[1], g[1], b[1], r[2], g[2], b[2]]
  // The primaries are adapted to D50; `chad` says from which white. Without it, D65 is what display spaces have.
  const chad = (fixed('chad', 9) as Mat3 | undefined) ?? adaptationMatrix(D65_XY, D50_XY, BRADFORD)
  const native = inv3(chad)
  const toXyz = mul3(native, d50)
  const Y = apply3(toXyz, [1, 1, 1] as Vec3)[1]
  // Zeroed or singular matrices would turn every pixel into NaN.
  if (!(Y > 0) || ![...toXyz, ...native].every(Number.isFinite)) return undefined
  return { toXyz: toXyz.map((v) => v / Y) as Mat3, white: xyzToXy(apply3(native, D50_XYZ)), curves: curves as RgbProfile['curves'] }
}

/** ITU-T H.273 colour primaries and transfer characteristics, as far as still pictures use them. */
function cicp(primaries: number, transfer: number): RgbProfile | 'unsupported' {
  const name = primaries === 1 || primaries === 2 ? 'srgb' : primaries === 12 ? 'display-p3' : primaries === 9 ? 'rec2020' : undefined
  // HDR curves (PQ, HLG) need tone mapping, which is the browser's job.
  if (!name || ![1, 2, 6, 13, 14, 15].includes(transfer)) return 'unsupported'
  const profile = namedProfile(name)
  if (transfer === 13 || transfer === 2) return { ...profile, curves: namedProfile('srgb').curves }
  return { ...profile, curves: namedProfile('rec2020').curves }
}

/** The TIFF block with the camera data of a JPEG, PNG or WebP (a TIFF file is its own). */
export function exifBlock(bytes: Uint8Array, type: FileType): Uint8Array | undefined {
  if (type === 'tiff') return bytes
  if (type === 'jpeg') {
    const exif = readJpeg(bytes)?.exif
    return exif && bytes.subarray(exif.start, exif.end)
  }
  if (type === 'png') return pngChunk(bytes, 'eXIf')
  if (type === 'webp') {
    const chunk = webpChunk(bytes, 'EXIF')
    // Some writers keep the JPEG prefix.
    return chunk && (ascii(chunk, 0, 4) === 'Exif' ? chunk.subarray(6) : chunk)
  }
  return undefined
}

function pngChunk(bytes: Uint8Array, name: string): Uint8Array | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let at = 8; at + 12 <= bytes.length; at += 12 + view.getUint32(at)) {
    if (ascii(bytes, at + 4, 4) === name) return bytes.subarray(at + 8, at + 8 + view.getUint32(at))
  }
  return undefined
}

function webpChunk(bytes: Uint8Array, name: string): Uint8Array | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // Chunks are padded to even length.
  for (let at = 12; at + 8 <= bytes.length; ) {
    // Plain arithmetic: bit operations would wrap a huge length to a negative one, and the walk would never end.
    const size = view.getUint32(at + 4, true)
    if (ascii(bytes, at, 4) === name) return bytes.subarray(at + 8, at + 8 + size)
    at += 8 + size + (size % 2)
  }
  return undefined
}

/** Large profiles are split over several APP2 segments. */
function jpegIcc(bytes: Uint8Array): Uint8Array | undefined {
  const parts: Uint8Array[] = []
  for (let at = 2; at + 18 <= bytes.length && bytes[at] === 0xff && bytes[at + 1] !== 0xda; ) {
    const length = (bytes[at + 2] << 8) | bytes[at + 3]
    if (bytes[at + 1] === 0xe2 && ascii(bytes, at + 4, 11) === 'ICC_PROFILE') parts[bytes[at + 16]] = bytes.subarray(at + 18, at + 2 + length)
    at += 2 + length
  }
  const found = parts.filter(Boolean)
  if (!found.length) return undefined
  const out = new Uint8Array(found.reduce((n, p) => n + p.length, 0))
  found.reduce((at, p) => (out.set(p, at), at + p.length), 0)
  return out
}

/**
 * The file without its colour profile, for a decoder that is to hand out the stored numbers. Not every browser follows
 * `colorSpaceConversion: 'none'` (WebKit may convert all the same), and the profile would then be applied twice. With
 * no profile there is nothing to convert.
 */
export function withoutProfile(bytes: Uint8Array, type: FileType): Uint8Array {
  const cut: [from: number, to: number][] = []
  if (type === 'jpeg') {
    for (let at = 2; at + 4 <= bytes.length && bytes[at] === 0xff && bytes[at + 1] !== 0xda; ) {
      const end = at + 2 + ((bytes[at + 2] << 8) | bytes[at + 3])
      if (bytes[at + 1] === 0xe2 && ascii(bytes, at + 4, 11) === 'ICC_PROFILE') cut.push([at, end])
      at = end
    }
  } else if (type === 'png') {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    for (let at = 8; at + 12 <= bytes.length; ) {
      const end = at + 12 + view.getUint32(at)
      const name = ascii(bytes, at + 4, 4)
      if (name === 'iCCP' || name === 'cICP') cut.push([at, end])
      at = end
    }
  }
  if (!cut.length) return bytes
  const kept: Uint8Array[] = []
  let from = 0
  for (const [start, end] of cut) {
    kept.push(bytes.subarray(from, start))
    from = end
  }
  kept.push(bytes.subarray(from))
  const out = new Uint8Array(kept.reduce((n, p) => n + p.length, 0))
  kept.reduce((at, p) => (out.set(p, at), at + p.length), 0)
  return out
}

/**
 * A grey profile is applied here only where the values are read by our own code (TIFF, 16 bit PNG). The browser's
 * decoder converts grey itself, which also holds where it ignores the wish for the stored numbers.
 */
function iccProfileOf(icc: Uint8Array, ours: boolean): RgbProfile | 'unsupported' {
  return (ours || ascii(icc, 16, 4) !== 'GRAY' ? parseIcc(icc) : undefined) ?? 'unsupported'
}

async function pngProfile(bytes: Uint8Array): Promise<RgbProfile | 'unsupported' | undefined> {
  const code = pngChunk(bytes, 'cICP')
  if (code) return cicp(code[0], code[1])
  const chunk = pngChunk(bytes, 'iCCP')
  if (!chunk) return undefined
  // Name, zero, compression method, zlib stream. The profile states its own size in its first four bytes.
  const data = chunk.subarray(chunk.indexOf(0) + 2)
  const head = await inflate(data, 4)
  const size = new DataView(head.buffer).getUint32(0)
  if (size > 1 << 24) return 'unsupported'
  return iccProfileOf(await inflate(data, size), bytes[24] === 16)
}

/** AVIF and HEIC: the `colr` box among the item properties. */
function isoProfile(bytes: Uint8Array): RgbProfile | 'unsupported' | undefined {
  const child = (parent: Box | undefined, type: string, skip = 0) => parent && boxes(bytes, parent.start + skip, parent.end).find((b) => b.type === type)
  const meta = boxes(bytes).find((b) => b.type === 'meta')
  const colr = child(child(child(meta, 'iprp', 4), 'ipco'), 'colr')
  if (!colr) return undefined
  const kind = ascii(bytes, colr.start, 4)
  if (kind === 'nclx') return cicp((bytes[colr.start + 4] << 8) | bytes[colr.start + 5], (bytes[colr.start + 6] << 8) | bytes[colr.start + 7])
  return parseIcc(bytes.subarray(colr.start + 4, colr.end)) ?? 'unsupported'
}

/** Cameras set to Adobe RGB often embed no profile, only the DCF mark "R03" in the interoperability directory. */
function isDcfAdobeRgb(block: Uint8Array): boolean {
  const tiff = tryTiff(block)
  const exif = tiff?.ifds[0].exif
  const pointer = tiff && exif && numbers(tiff, exif, 40965, 1)?.[0]
  if (!tiff || !pointer || pointer + 14 > block.length) return false
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength)
  for (let i = 0; i < view.getUint16(pointer, tiff.littleEndian) && pointer + 14 + 12 * i <= block.length; i++) {
    const entry = pointer + 2 + 12 * i
    if (view.getUint16(entry, tiff.littleEndian) === 1) return ascii(block, entry + 8, 3) === 'R03'
  }
  return false
}

/** `undefined`: the file names no colour space (take sRGB). `unsupported`: it names one that cannot be read here. */
export async function embeddedProfile(bytes: Uint8Array, type: FileType): Promise<RgbProfile | 'unsupported' | undefined> {
  try {
    if (type === 'png') return await pngProfile(bytes)
    if (type === 'avif' || type === 'heic') return isoProfile(bytes)
    let icc: Uint8Array | undefined
    if (type === 'jpeg') icc = jpegIcc(bytes)
    else if (type === 'webp') icc = webpChunk(bytes, 'ICCP')
    else if (type === 'tiff') {
      const tiff = tryTiff(bytes)
      icc = tiff && rawBytes(tiff, tiff.ifds[0], 34675)
    }
    if (icc) return iccProfileOf(icc, type === 'tiff')
    const exif = type === 'jpeg' ? exifBlock(bytes, type) : undefined
    return exif && isDcfAdobeRgb(exif) ? namedProfile('adobe-rgb') : undefined
  } catch {
    return 'unsupported'
  }
}
