// Builds small synthetic DNGs (and lossless JPEG streams) for the formats no sample file covers.
import { deflateSync } from 'node:zlib'

export const SHORT = 3
export const LONG = 4
export const RATIONAL = 5
export const UNDEFINED = 7
export const SRATIONAL = 10
export const DOUBLE = 12
const BYTE = 1
export const ASCII_TEXT = 2
const LONG8 = 16

export type Tag = [tag: number, type: number, values: number[] | Uint8Array | string]

export interface IfdSpec {
  tags: Tag[]
  subIfds?: IfdSpec[]
  exif?: IfdSpec
  /** Stored strips or tiles; offsets and byte counts are added. */
  chunks?: Uint8Array[]
  tiled?: boolean
}

export function buildTiff(ifd0: IfdSpec, { littleEndian = true, big = false } = {}): Uint8Array {
  const out: number[] = []
  const word = big ? 8 : 4
  const put = (value: number, size: number, at = out.length) => {
    for (let i = 0; i < size; i++) out[at + (littleEndian ? i : size - 1 - i)] = Math.floor(value / 256 ** i) % 256
  }
  const append = (bytes: Uint8Array) => {
    if (out.length & 1) out.push(0)
    const at = out.length
    for (const b of bytes) out.push(b)
    return at
  }
  const encode = (type: number, values: number[] | Uint8Array | string): { bytes: number[]; count: number } => {
    if (typeof values === 'string') {
      const bytes = [...new TextEncoder().encode(values), 0]
      return { bytes, count: bytes.length }
    }
    if (values instanceof Uint8Array) return { bytes: [...values], count: values.length }
    const view = new DataView(new ArrayBuffer(8))
    const bytes: number[] = []
    const push = (size: number, write: () => void) => {
      write()
      bytes.push(...new Uint8Array(view.buffer, 0, size))
    }
    for (const v of values) {
      if (type === BYTE || type === ASCII_TEXT || type === UNDEFINED) push(1, () => view.setUint8(0, v))
      else if (type === SHORT) push(2, () => view.setUint16(0, v, littleEndian))
      else if (type === LONG) push(4, () => view.setUint32(0, v, littleEndian))
      else if (type === LONG8) push(8, () => view.setBigUint64(0, BigInt(v), littleEndian))
      else if (type === DOUBLE) push(8, () => view.setFloat64(0, v, littleEndian))
      else {
        push(8, () => {
          view.setInt32(0, Math.round(v * 10000), littleEndian)
          view.setInt32(4, 10000, littleEndian)
        })
      }
    }
    return { bytes, count: values.length }
  }

  const writeIfd = (spec: IfdSpec): number => {
    const tags = [...spec.tags]
    if (spec.chunks) {
      const offsets = spec.chunks.map(append)
      tags.push([spec.tiled ? 324 : 273, big ? LONG8 : LONG, offsets])
      tags.push([spec.tiled ? 325 : 279, LONG, spec.chunks.map((c) => c.length)])
    }
    if (spec.subIfds) tags.push([330, LONG, spec.subIfds.map(writeIfd)])
    if (spec.exif) tags.push([34665, LONG, [writeIfd(spec.exif)]])
    tags.sort((a, b) => a[0] - b[0])
    const entries = tags.map(([tag, type, values]) => {
      const { bytes, count } = encode(type, values)
      return { tag, type, count, bytes, at: bytes.length > word ? append(Uint8Array.from(bytes)) : -1 }
    })
    if (out.length & 1) out.push(0)
    const start = out.length
    put(entries.length, big ? 8 : 2)
    for (const e of entries) {
      put(e.tag, 2)
      put(e.type, 2)
      put(e.count, word)
      if (e.at >= 0) put(e.at, word)
      else for (let i = 0; i < word; i++) out.push(e.bytes[i] ?? 0)
    }
    put(0, word)
    return start
  }

  out.push(...(littleEndian ? [0x49, 0x49] : [0x4d, 0x4d]))
  put(big ? 43 : 42, 2)
  if (big) {
    put(8, 2)
    put(0, 2)
  }
  const pointer = out.length
  put(0, word)
  put(writeIfd(ifd0), word, pointer)
  return Uint8Array.from(out)
}

export interface RawSpec {
  width: number
  height: number
  bits: number
  samplesPerPixel?: number
  compression?: number
  predictor?: number
  chunks: Uint8Array[]
  /** Tile size; without it `chunks` are strips of `rowsPerStrip` rows. */
  tile?: [width: number, height: number]
  rowsPerStrip?: number
  extra?: Tag[]
  ifd0?: Tag[]
  exif?: Tag[]
}

/** A DNG with the raw image in a SubIFD, the way cameras lay it out. */
export function buildDng(spec: RawSpec, options: { littleEndian?: boolean; big?: boolean } = {}): Uint8Array {
  const spp = spec.samplesPerPixel ?? 1
  const tags: Tag[] = [
    [254, LONG, [0]],
    [256, LONG, [spec.width]],
    [257, LONG, [spec.height]],
    [258, SHORT, Array<number>(spp).fill(spec.bits)],
    [259, SHORT, [spec.compression ?? 1]],
    [262, SHORT, [spp === 1 ? 32803 : 34892]],
    [277, SHORT, [spp]],
  ]
  if (spec.predictor) tags.push([317, SHORT, [spec.predictor]])
  if (spec.tile) tags.push([322, LONG, [spec.tile[0]]], [323, LONG, [spec.tile[1]]])
  else tags.push([278, LONG, [spec.rowsPerStrip ?? spec.height]])
  if (spp === 1) tags.push([33421, SHORT, [2, 2]], [33422, BYTE, [0, 1, 1, 2]])
  // Later entries replace earlier ones with the same tag.
  const merged = [...new Map([...tags, ...(spec.extra ?? [])].map((t) => [t[0], t])).values()]
  return buildTiff(
    {
      tags: [[254, LONG, [1]], [50706, BYTE, [1, 7, 0, 0]], ...(spec.ifd0 ?? [])],
      subIfds: [{ tags: merged, chunks: spec.chunks, tiled: spec.tile !== undefined }],
      exif: spec.exif && { tags: spec.exif },
    },
    options,
  )
}

/** TIFF bit packing: rows start on a byte boundary, depths other than 8 and 16 are big-endian bit streams. */
export function pack(samples: ArrayLike<number>, rowSamples: number, bits: number, littleEndian = true): Uint8Array {
  const rows = samples.length / rowSamples
  const perRow = Math.ceil((rowSamples * bits) / 8)
  const out = new Uint8Array(perRow * rows)
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < rowSamples; x++) {
      const v = samples[y * rowSamples + x]
      if (bits === 16) new DataView(out.buffer).setUint16(y * perRow + 2 * x, v, littleEndian)
      else {
        for (let b = 0; b < bits; b++) {
          const at = x * bits + b
          if ((v >> (bits - 1 - b)) & 1) out[y * perRow + (at >> 3)] |= 128 >> (at & 7)
        }
      }
    }
  }
  return out
}

export const deflate = (bytes: Uint8Array): Uint8Array => new Uint8Array(deflateSync(bytes))

export interface JpegSpec {
  width: number
  height: number
  components: number
  precision: number
  predictor?: number
  pointTransform?: number
  restartInterval?: number
}

// Code lengths of the 17 categories, chosen so that short and 16 bit codes both occur.
const LENGTHS = [2, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 16]

/** Lossless JPEG (SOF3) encoder; `samples` are width · height · components interleaved. */
export function encodeLosslessJpeg(samples: ArrayLike<number>, spec: JpegSpec): Uint8Array {
  const { width, height, components, precision, predictor = 1, pointTransform = 0, restartInterval = 0 } = spec
  const out: number[] = [0xff, 0xd8]
  const segment = (marker: number, body: number[]) => out.push(0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body)
  const u16 = (v: number) => [v >> 8, v & 255]
  segment(0xc3, [precision, ...u16(height), ...u16(width), components, ...Array.from({ length: components }, (_, c) => [c, 0x11, 0]).flat()])
  const counts = Array.from({ length: 16 }, (_, i) => LENGTHS.filter((l) => l === i + 1).length)
  segment(0xc4, [0, ...counts, ...LENGTHS.map((_, i) => i)])
  if (restartInterval) segment(0xdd, u16(restartInterval))
  segment(0xda, [components, ...Array.from({ length: components }, (_, c) => [c, 0]).flat(), predictor, 0, pointTransform])

  const codes: number[] = []
  for (let i = 0, code = 0, length = LENGTHS[0]; i < LENGTHS.length; i++, code++) {
    code <<= LENGTHS[i] - length
    length = LENGTHS[i]
    codes.push(code)
  }
  let buffer = 0
  let count = 0
  const write = (value: number, bits: number) => {
    for (let b = bits - 1; b >= 0; b--) {
      buffer = (buffer << 1) | ((value >> b) & 1)
      if (++count === 8) {
        out.push(buffer)
        if (buffer === 255) out.push(0)
        buffer = count = 0
      }
    }
  }
  const flush = () => {
    if (count) write(0xff, 8 - count)
  }

  const rowLength = width * components
  const value = (i: number) => samples[i] >> pointTransform
  let firstLine = true
  let segmentStart = 0
  let mcu = 0
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, mcu++) {
      if (restartInterval && mcu && mcu % restartInterval === 0) {
        flush()
        out.push(0xff, 0xd0 + ((mcu / restartInterval - 1) & 7))
        firstLine = true
        segmentStart = i
      }
      for (let c = 0; c < components; c++, i++) {
        const a = value(i - components)
        const b = value(i - rowLength)
        const d = value(i - rowLength - components)
        let prediction: number
        if (firstLine) prediction = i - components < segmentStart ? 1 << (precision - pointTransform - 1) : a
        else if (x === 0) prediction = b
        else prediction = [a, b, d, a + b - d, a + ((b - d) >> 1), b + ((a - d) >> 1), (a + b) >> 1][predictor - 1]
        let diff = (value(i) - prediction) & 0xffff
        if (diff > 32768) diff -= 65536
        const category = diff === 32768 ? 16 : 32 - Math.clz32(Math.abs(diff))
        write(codes[category], LENGTHS[category])
        if (category > 0 && category < 16) write(diff > 0 ? diff : diff + (1 << category) - 1, category)
      }
    }
    firstLine = false
  }
  flush()
  out.push(0xff, 0xd9)
  return Uint8Array.from(out)
}

/** Deterministic test pattern: smooth with some noise, over the full range of `bits`. */
export function pattern(length: number, bits: number, seed = 1): Uint16Array {
  let state = seed
  return Uint16Array.from({ length }, (_, i) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0
    const smooth = (i * 37) % (1 << bits)
    return (state >>> 30 ? smooth ^ ((state >>> 16) & 15) : state >>> 16) & ((1 << bits) - 1)
  })
}

/** An opcode list (always big-endian) of [id, data] pairs. */
export function opcodeList(opcodes: [id: number, data: Uint8Array][]): Uint8Array {
  const out = new Uint8Array(4 + opcodes.reduce((n, [, d]) => n + 16 + d.length, 0))
  const view = new DataView(out.buffer)
  view.setUint32(0, opcodes.length)
  let at = 4
  for (const [id, data] of opcodes) {
    view.setUint32(at, id)
    view.setUint32(at + 4, 0x01030000)
    view.setUint32(at + 12, data.length)
    out.set(data, at + 16)
    at += 16 + data.length
  }
  return out
}

export interface GainSpec {
  area: [top: number, left: number, bottom: number, right: number]
  plane?: number
  planes?: number
  pitch?: [row: number, column: number]
  points: [rows: number, columns: number]
  mapPlanes?: number
  gains: number[]
}

export function gainMapData(spec: GainSpec): Uint8Array {
  const [rows, columns] = spec.points
  const out = new Uint8Array(76 + spec.gains.length * 4)
  const view = new DataView(out.buffer)
  const words = [...spec.area, spec.plane ?? 0, spec.planes ?? 1, ...(spec.pitch ?? [1, 1]), rows, columns]
  words.forEach((w, i) => view.setUint32(i * 4, w))
  const geometry = [rows > 1 ? 1 / (rows - 1) : 1, columns > 1 ? 1 / (columns - 1) : 1, 0, 0]
  geometry.forEach((g, i) => view.setFloat64(40 + i * 8, g))
  view.setUint32(72, spec.mapPlanes ?? 1)
  spec.gains.forEach((g, i) => view.setFloat32(76 + i * 4, g))
  return out
}
