// Gain maps: the second picture inside an HDR photo of a phone, which says for every place how much brighter than the
// JPEG the light really was. Three ways of writing it are read:
//  · Ultra HDR (Android 14 and later): XMP `hdrgm:` in the map, https://developer.android.com/media/platform/hdr-image-format
//  · ISO 21496-1: a binary block in an APP2 segment of the map (layout as libultrahdr reads it, Apache 2.0)
//  · Apple: an auxiliary image, its headroom in the maker note of the photo, "Applying Apple HDR effect to your photos"
//    (developer.apple.com). HEIC files keep theirs out of reach of the browser and stay as they are.
// Whatever is missing or makes no sense means: no gain map, the photo is read as before.
import { rawBytes } from './dng/tiff.ts'
import { ascii, tryTiff } from './sniff.ts'

type Triple = [number, number, number]

/** The values of the Ultra HDR specification, per channel. `min` and `max` are log2 of the gain, offsets in linear light. */
export interface GainCurve {
  min: Triple
  max: Triple
  gamma: Triple
  offsetSdr: Triple
  offsetHdr: Triple
}

export interface FoundGainMap {
  /** Where the map starts in the file: everything before it is the photo alone. */
  start: number
  /** The map as a JPEG of its own, without Exif, so that no decoder turns it. */
  jpeg: Uint8Array
  /** Gain of channel `c` for a map value 0..1. */
  boost: (value: number, c: number) => number
  offsetSdr: Triple
  offsetHdr: Triple
  /** The brightest value the file can hold, as a factor of SDR white. */
  headroom: number
}

/** Ten stops; phones write up to about four. Anything beyond is a broken file. */
const MAX_HEADROOM = 1 << 10
const XMP_ID = 'http://ns.adobe.com/xap/1.0/\0'
const ISO_ID = 'urn:iso:std:iso:ts:21496:-1\0'
const APPLE_TYPE = 'urn:com:apple:photo:2020:aux:hdrgainmap'

interface Segment {
  marker: number
  /** The segment with its marker and length. */
  at: number
  end: number
  /** Position of the payload. */
  data: number
}

/** The segments in front of the picture data of the JPEG at `from`; empty if there is no JPEG. */
function segments(bytes: Uint8Array, from: number): Segment[] {
  const out: Segment[] = []
  if (bytes[from] !== 0xff || bytes[from + 1] !== 0xd8) return out
  for (let at = from + 2; at + 4 <= bytes.length && bytes[at] === 0xff; ) {
    const marker = bytes[at + 1]
    if (marker === 0xff) {
      at++
      continue
    }
    if (marker === 0xda || marker === 0xd9) break
    const end = at + 2 + ((bytes[at + 2] << 8) | bytes[at + 3])
    if (end > bytes.length || end < at + 4) break
    out.push({ marker, at, end, data: at + 4 })
    at = end
  }
  return out
}

/** The payloads of the APPn segments that start with `id`. */
const payloads = (bytes: Uint8Array, list: Segment[], marker: number, id: string): Uint8Array[] =>
  list.filter((s) => s.marker === marker && ascii(bytes, s.data, id.length) === id).map((s) => bytes.subarray(s.data + id.length, s.end))

const xmpOf = (bytes: Uint8Array, list: Segment[]): string => payloads(bytes, list, 0xe1, XMP_ID).map((p) => new TextDecoder().decode(p)).join('\n')

/** Where further images of the file may start: the index of the Multi-Picture Format, or the XMP container directory. */
function candidates(bytes: Uint8Array, primary: Segment[]): number[] {
  const out: number[] = []
  const mpf = payloads(bytes, primary, 0xe2, 'MPF\0')[0]
  const tiff = mpf && tryTiff(mpf)
  const entry = tiff?.ifds[0].entries.get(0xb002)
  if (tiff && entry) {
    // 16 bytes per image: attributes, size, offset from the start of this TIFF block (0: the first image), dependents.
    for (let at = entry.offset; at + 16 <= entry.offset + entry.count; at += 16) {
      const offset = tiff.view.getUint32(at + 8, tiff.littleEndian)
      if (offset) out.push(mpf.byteOffset - bytes.byteOffset + offset)
    }
  }
  // The items follow one another and end with the file, so their lengths count from the end.
  const items = [...xmpOf(bytes, primary).matchAll(/<Container:Item\b[^>]*>/g)].map(([tag]) => ({
    map: /Item:Semantic="GainMap"/.test(tag),
    length: Number(/Item:Length="(\d+)"/.exec(tag)?.[1] ?? 0),
  }))
  const first = items.findIndex((item) => item.map)
  if (first > 0) out.push(bytes.length - items.slice(first).reduce((sum, item) => sum + item.length, 0))
  return out.filter((at) => at > 2 && at + 4 < bytes.length)
}

/** `hdrgm:Name="v"`, `<hdrgm:Name>v</hdrgm:Name>` or three of them in an rdf:Seq. Undefined: not there. NaN: nonsense. */
function xmpValues(xmp: string, name: string): Triple | undefined {
  const attribute = new RegExp(`hdrgm:${name}\\s*=\\s*["']([^"']*)["']`).exec(xmp)?.[1]
  const element = attribute === undefined ? new RegExp(`<hdrgm:${name}>([\\s\\S]*?)</hdrgm:${name}>`).exec(xmp)?.[1] : undefined
  const text = attribute ?? element
  if (text === undefined) return undefined
  const list = [...text.matchAll(/<rdf:li[^>]*>([^<]*)<\/rdf:li>/g)].map((m) => m[1])
  const values = (list.length ? list : [text]).map((v) => (v.trim() === '' ? NaN : Number(v)))
  return values.length === 3 ? (values as Triple) : [values[0], values.length === 1 ? values[0] : NaN, values.length === 1 ? values[0] : NaN]
}

function fromXmp(xmp: string): GainCurve | undefined {
  if (!/hdrgm:Version/.test(xmp) || /hdrgm:BaseRenditionIsHDR\s*=\s*["']True/i.test(xmp)) return undefined
  const max = xmpValues(xmp, 'GainMapMax')
  // Both are required by the specification.
  if (!max || !xmpValues(xmp, 'HDRCapacityMax')) return undefined
  const value = (name: string, fallback: number): Triple => xmpValues(xmp, name) ?? [fallback, fallback, fallback]
  return { min: value('GainMapMin', 0), max, gamma: value('Gamma', 1), offsetSdr: value('OffsetSDR', 1 / 64), offsetHdr: value('OffsetHDR', 1 / 64) }
}

/** ISO 21496-1, big endian: versions, flags, the two headrooms, then five fractions per channel. */
function fromIso(block: Uint8Array): GainCurve | undefined {
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength)
  // The photo itself only holds the four bytes of the version.
  if (block.length < 5 || view.getUint16(0) !== 0) return undefined
  const flags = view.getUint8(4)
  const channels = flags & 0x80 ? 3 : 1
  const common = flags & 0x08 ? 1 : 0
  if (block.length < 5 + (common ? 4 * (3 + 5 * channels) : 8 * (2 + 5 * channels))) return undefined
  let at = 5
  const word = (signed: boolean): number => {
    const v = signed ? view.getInt32(at) : view.getUint32(at)
    at += 4
    return v
  }
  const denominator = common ? word(false) : 0
  const fraction = (signed: boolean): number => {
    const n = word(signed)
    return n / (common ? denominator : word(false))
  }
  const [base, alternate] = [fraction(false), fraction(false)]
  // A photo whose own picture is the HDR one is not what we expect to see.
  if (!(alternate > base)) return undefined
  const read = Array.from({ length: channels }, () => [fraction(true), fraction(true), fraction(false), fraction(true), fraction(true)])
  const channel = (k: number): Triple => [0, 1, 2].map((c) => read[Math.min(c, channels - 1)][k]) as Triple
  return { min: channel(0), max: channel(1), gamma: channel(2), offsetSdr: channel(3), offsetHdr: channel(4) }
}

/** Apple's headroom from tags 0x21 and 0x30 of the maker note (formula published by Apple). */
function appleHeadroom(bytes: Uint8Array, primary: Segment[]): number | undefined {
  const exif = payloads(bytes, primary, 0xe1, 'Exif\0\0')[0]
  const tiff = exif && tryTiff(exif)
  const note = tiff?.ifds[0].exif && rawBytes(tiff, tiff.ifds[0].exif, 0x927c)
  // "Apple iOS\0", a version, then "MM" and one IFD whose offsets count from the start of the note.
  if (!note || note.length < 16 || ascii(note, 0, 9) !== 'Apple iOS' || ascii(note, 12, 2) !== 'MM') return undefined
  const view = new DataView(note.buffer, note.byteOffset, note.byteLength)
  const found = new Map<number, number>()
  for (let i = 0, at = 16; i < view.getUint16(14) && at + 12 <= note.length; i++, at += 12) {
    const offset = view.getUint32(at + 8)
    // SRATIONAL
    if (view.getUint16(at + 2) === 10 && offset + 8 <= note.length) found.set(view.getUint16(at), view.getInt32(offset) / view.getInt32(offset + 4))
  }
  const [a, b] = [found.get(0x21), found.get(0x30)]
  if (a === undefined || b === undefined || !Number.isFinite(a) || !Number.isFinite(b)) return undefined
  const stops = a < 1 ? (b <= 0.01 ? -20 * b + 1.8 : -0.101 * b + 1.601) : b <= 0.01 ? -70 * b + 3 : -0.303 * b + 2.303
  return 2 ** Math.max(stops, 0)
}

function curveMap(curve: GainCurve): Pick<FoundGainMap, 'boost' | 'offsetSdr' | 'offsetHdr' | 'headroom'> | undefined {
  const { min, max, gamma, offsetSdr, offsetHdr } = curve
  const sane = [0, 1, 2].every(
    (c) => Math.abs(min[c]) <= 16 && Math.abs(max[c]) <= 16 && max[c] >= min[c] && gamma[c] >= 0.01 && gamma[c] <= 100 && offsetSdr[c] >= 0 && offsetSdr[c] <= 1 && offsetHdr[c] >= 0 && offsetHdr[c] <= 1,
  )
  if (!sane) return undefined
  return {
    boost: (value, c) => 2 ** (min[c] + (max[c] - min[c]) * value ** (1 / gamma[c])),
    offsetSdr,
    offsetHdr,
    headroom: Math.max(...[0, 1, 2].map((c) => (1 + offsetSdr[c]) * 2 ** max[c] - offsetHdr[c])),
  }
}

/** Rec. 709 transfer function backwards: Apple stores its map with it. */
const rec709 = (v: number): number => (v < 0.081 ? v / 4.5 : ((v + 0.099) / 1.099) ** (1 / 0.45))

/** The gain map of a JPEG, if it has one that can be trusted. */
export function findGainMap(bytes: Uint8Array): FoundGainMap | undefined {
  const primary = segments(bytes, 0)
  for (const start of candidates(bytes, primary)) {
    const own = segments(bytes, start)
    if (!own.length) continue
    const xmp = xmpOf(bytes, own)
    const iso = payloads(bytes, own, 0xe2, ISO_ID)[0]
    const curve = (iso && fromIso(iso)) ?? fromXmp(xmp)
    let map = curve && curveMap(curve)
    if (!map && xmp.includes(APPLE_TYPE) && xmp.includes('HDRGainMapVersion')) {
      const headroom = appleHeadroom(bytes, primary)
      const zero: Triple = [0, 0, 0]
      if (headroom) map = { boost: (value) => 1 + (headroom - 1) * rec709(value), offsetSdr: zero, offsetHdr: zero, headroom }
    }
    if (!map || !(map.headroom > 1.001 && map.headroom <= MAX_HEADROOM)) continue
    // Without the Exif segments; the data behind the last one stays as it is.
    const skip = own.filter((s) => s.marker === 0xe1 && ascii(bytes, s.data, 4) === 'Exif')
    const parts: Uint8Array[] = []
    let from = start
    for (const s of skip) {
      parts.push(bytes.subarray(from, s.at))
      from = s.end
    }
    parts.push(bytes.subarray(from))
    const jpeg = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
    parts.reduce((at, p) => (jpeg.set(p, at), at + p.length), 0)
    return { start, jpeg, ...map }
  }
  return undefined
}

export interface MapPixels {
  width: number
  height: number
  channels: number
  data: Uint8Array | Uint8ClampedArray | Uint16Array
}

/** For every position along one axis of the photo: the two map values around it (as offsets into the map) and their weight. */
function axis(length: number, nodes: number, stride: number, reversed: boolean) {
  const lo = new Int32Array(length)
  const hi = new Int32Array(length)
  const weight = new Float64Array(length)
  for (let i = 0; i < length; i++) {
    const u = (i + 0.5) / length
    // Pixel centres of the map lie at (j + ½) / nodes; beyond the outer ones the border value holds.
    const g = Math.min(nodes - 1, Math.max(0, (reversed ? 1 - u : u) * nodes - 0.5))
    const j = Math.floor(g)
    lo[i] = j * stride
    hi[i] = Math.min(j + 1, nodes - 1) * stride
    weight[i] = g - j
  }
  return { lo, hi, weight }
}

/** For EXIF orientations 1..8: whether the stored picture is transposed, and which stored axes run backwards. */
const TURNS: [boolean, boolean, boolean][] = [
  [false, false, false], [false, true, false], [false, true, true], [false, false, true],
  [true, false, false], [true, false, true], [true, true, true], [true, true, false],
]

/**
 * Applies the map to linear RGB (65535 = SDR white), in place: hdr = (sdr + offsetSdr)·gain − offsetHdr, stored as hdr / headroom.
 * The map is sampled bilinearly. `turned` is the EXIF orientation the decoder has already applied to the photo (1: none); the
 * map lies as the photo is stored. Returns false, and leaves the data alone, if the map does not fit the photo.
 */
export function applyGainMap(data: Uint16Array, width: number, height: number, map: MapPixels, gain: FoundGainMap, turned: number): boolean {
  const [transposed, backX, backY] = TURNS[turned - 1] ?? TURNS[0]
  const [storedWidth, storedHeight] = transposed ? [height, width] : [width, height]
  const { width: w, height: h, channels } = map
  const fits = w >= 1 && h >= 1 && w * h <= width * height && channels >= 1 && map.data.length >= w * h * channels
  // The same shape as the photo, up to rounding.
  if (!fits || Math.abs(w - (storedWidth * h) / storedHeight) > Math.max(2, 0.02 * w)) return false

  // Stored x runs along the photo's columns, or along its rows if it has been turned by a quarter.
  const [nodesAcross, strideAcross, backAcross] = transposed ? [h, w * channels, backY] : [w, channels, backX]
  const [nodesDown, strideDown, backDown] = transposed ? [w, channels, backX] : [h, w * channels, backY]
  const across = axis(width, nodesAcross, 1, backAcross)
  const down = axis(height, nodesDown, strideDown, backDown)

  // Phones write one grey map for all three channels: then every pixel needs its gain only once.
  const values = map.data
  const same = (t: Triple): boolean => t[0] === t[1] && t[1] === t[2]
  const grey = channels < 3 || values.every((v, i) => i % channels >= 3 || v === values[i - (i % channels)])
  const one = grey && same(gain.offsetSdr) && same(gain.offsetHdr) && [0, 0.5, 1].every((v) => same([gain.boost(v, 0), gain.boost(v, 1), gain.boost(v, 2)]))

  // A table per channel: the gain as a function of the interpolated map value.
  const STEPS = 4095
  const scale = STEPS / (values instanceof Uint16Array ? 65535 : 255)
  const per = 1 / gain.headroom
  // One row of the map, interpolated between its neighbours down the photo.
  const line = new Float32Array(nodesAcross)
  for (let c = 0; c < (one ? 1 : 3); c++) {
    const table = Float32Array.from({ length: STEPS + 1 }, (_, i) => gain.boost(i / STEPS, c) * per)
    const channel = channels >= 3 ? c : 0
    const add = gain.offsetSdr[c] * 65535
    const take = gain.offsetHdr[c] * 65535 * per
    const samples = one ? 3 : 1
    for (let y = 0; y < height; y++) {
      const fy = down.weight[y]
      for (let j = 0, top = down.lo[y] + channel, bottom = down.hi[y] + channel; j < nodesAcross; j++, top += strideAcross, bottom += strideAcross) {
        line[j] = (values[top] * (1 - fy) + values[bottom] * fy) * scale
      }
      for (let x = 0, o = 3 * y * width + c; x < width; x++, o += 3) {
        const fx = across.weight[x]
        const boost = table[(line[across.lo[x]] * (1 - fx) + line[across.hi[x]] * fx + 0.5) | 0]
        for (let k = o; k < o + samples; k++) {
          const v = (data[k] + add) * boost - take
          data[k] = v <= 0 ? 0 : v >= 65535 ? 65535 : (v + 0.5) | 0
        }
      }
    }
  }
  return true
}
