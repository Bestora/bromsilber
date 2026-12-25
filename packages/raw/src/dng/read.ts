// Reads the metadata of a DNG according to the DNG specification 1.7: finds the main raw image among the
// directories and collects everything needed to turn its samples into linear sensor values and colours.
import type { Mat3, Vec3, Vec4 } from '../../../engine/src/types/common.ts'
import { readExif } from './exif.ts'
import { illuminant } from './illuminant.ts'
import { gainMapsOf, ignoredOpcodes, warpsOf } from './opcodes.ts'
import { ascii, numbers, parseTiff, rawBytes, type Ifd, type Tiff } from './tiff.ts'
import type { DngColor, DngInfo, DngLayout, DngRect, DngStorage } from './types.ts'

const CFA = 32803
const LINEAR_RAW = 34892
// Limits that no sensor comes near, so that a corrupt size does not allocate gigabytes.
const MAX_SIDE = 1 << 16
const MAX_SAMPLES = 1 << 30

/** Returns undefined for anything that is not a DNG with a raw image; broken files never throw. */
export function readDng(bytes: Uint8Array): DngInfo | undefined {
  try {
    const tiff = parseTiff(bytes)
    return tiff && read(tiff)
  } catch (error) {
    // Out of bounds reads in structures that lie about their size.
    if (error instanceof RangeError) return undefined
    throw error
  }
}

function read(tiff: Tiff): DngInfo | undefined {
  const ifd0 = tiff.ifds[0]
  const dngVersion = numbers(tiff, ifd0, 50706, 4)
  if (!dngVersion) return undefined
  const all = tiff.ifds.flatMap(function flatten(ifd: Ifd): Ifd[] {
    return [ifd, ...ifd.subIfds.flatMap(flatten)]
  })
  const value = (ifd: Ifd, tag: number, fallback: number) => numbers(tiff, ifd, tag)?.[0] ?? fallback

  // The main image has NewSubfileType 0; previews, masks and enhanced versions do not.
  const rank = (ifd: Ifd) => (value(ifd, 254, 0) === 0 ? 2 ** 40 : 0) + value(ifd, 256, 0) * value(ifd, 257, 0)
  const raw = all.filter((ifd) => [CFA, LINEAR_RAW].includes(value(ifd, 262, -1))).sort((a, b) => rank(b) - rank(a))[0]
  if (!raw) return undefined

  const rawWidth = value(raw, 256, 0)
  const rawHeight = value(raw, 257, 0)
  const samplesPerPixel = value(raw, 277, 1)
  const size = (n: number, max: number) => Number.isInteger(n) && n >= 1 && n <= max
  if (!size(rawWidth, MAX_SIDE) || !size(rawHeight, MAX_SIDE) || !size(samplesPerPixel, 4)) return undefined
  if (rawWidth * rawHeight * samplesPerPixel > MAX_SAMPLES) return undefined
  const bitsPerSample = value(raw, 258, 1)
  const sampleFormat = value(raw, 339, 1)
  const photometric = value(raw, 262, 0)
  const warnings: string[] = []

  const { activeArea, defaultCrop } = dngAreas(tiff, raw, rawWidth, rawHeight, warnings)
  const { width, height } = activeArea

  let cfaPattern: DngInfo['cfaPattern']
  if (photometric === CFA && samplesPerPixel === 1) {
    const dim = numbers(tiff, raw, 33421, 2)
    const colors = numbers(tiff, raw, 33422, 256)
    if (dim?.length === 2 && colors && colors.length === dim[0] * dim[1] && colors.length > 0) cfaPattern = { rows: dim[0], columns: dim[1], colors }
  }
  let layout: DngLayout = 'other'
  let cfa: Vec4 | undefined
  if (cfaPattern?.rows === 2 && cfaPattern.columns === 2 && cfaPattern.colors.every((c) => c <= 2) && value(raw, 50711, 1) === 1) {
    layout = 'bayer'
    cfa = [...cfaPattern.colors] as Vec4
  } else if (photometric === LINEAR_RAW && (samplesPerPixel === 3 || samplesPerPixel === 1)) {
    layout = samplesPerPixel === 3 ? 'rgb' : 'mono'
  }

  const levels = readLevels(tiff, raw, { layout, samplesPerPixel, bitsPerSample, sampleFormat, width, height })

  const opcodes = (tag: number) => rawBytes(tiff, raw, tag)
  warnings.push(...ignoredOpcodes('OpcodeList1', opcodes(51008)))
  const gainMaps = gainMapsOf(opcodes(51009), { layout, width, height }, warnings)
  const warpRectilinear = warpsOf(opcodes(51022), warnings)

  const noise = numbers(tiff, raw, 51041, 16) ?? numbers(tiff, ifd0, 51041, 16)
  const orientation = numbers(tiff, ifd0, 274, 1)?.[0] ?? value(raw, 274, 1)
  const finite = (tag: number, fallback: number) => {
    const v = numbers(tiff, ifd0, tag, 1)?.[0] ?? numbers(tiff, raw, tag, 1)?.[0]
    return v !== undefined && Number.isFinite(v) ? v : fallback
  }

  return {
    dngVersion,
    width,
    height,
    rawWidth,
    rawHeight,
    activeArea,
    defaultCrop,
    defaultScale: pair(tiff, raw, 50718, [1, 1]),
    layout,
    samplesPerPixel,
    bitsPerSample,
    sampleFormat,
    compression: value(raw, 259, 1),
    photometric,
    cfaPattern,
    cfa,
    ...levels,
    color: readColor(tiff, [ifd0, raw]),
    baselineExposure: finite(50730, 0),
    baselineNoise: finite(50731, 1),
    noiseProfile: noise && Array.from({ length: noise.length >> 1 }, (_, i) => ({ scale: noise[2 * i], offset: noise[2 * i + 1] })),
    orientation: Number.isInteger(orientation) && orientation >= 1 && orientation <= 8 ? orientation : 1,
    exif: readExif(tiff, ifd0),
    gainMaps,
    warpRectilinear,
    preview: findPreview(tiff, all.filter((ifd) => ifd !== raw)),
    storage: readStorage(tiff, raw, rawWidth, rawHeight),
    warnings,
  }
}

/** A tag of two numbers, horizontal then vertical. */
function pair(tiff: Tiff, ifd: Ifd, tag: number, fallback: [number, number]): [number, number] {
  const v = numbers(tiff, ifd, tag, 2)
  return v?.length === 2 && v.every((n) => Number.isFinite(n) && n >= 0) ? [v[0], v[1]] : fallback
}

/** ActiveArea inside the stored image, and DefaultCrop inside the ActiveArea. */
export function dngAreas(tiff: Tiff, raw: Ifd, rawWidth: number, rawHeight: number, warnings: string[] = []): { activeArea: DngRect; defaultCrop: DngRect } {
  // ActiveArea is top, left, bottom, right.
  const area = numbers(tiff, raw, 50829, 4)
  let activeArea: DngRect = { x: 0, y: 0, width: rawWidth, height: rawHeight }
  if (area?.length === 4) {
    const [top, left, bottom, right] = area
    if (top >= 0 && left >= 0 && bottom > top && right > left && bottom <= rawHeight && right <= rawWidth) {
      activeArea = { x: left, y: top, width: right - left, height: bottom - top }
    } else warnings.push('ActiveArea is outside the image and ignored')
  }
  const { width, height } = activeArea

  const [cropX, cropY] = pair(tiff, raw, 50719, [0, 0]).map(Math.round)
  const [cropW, cropH] = pair(tiff, raw, 50720, [width, height])
  let defaultCrop: DngRect = { x: 0, y: 0, width, height }
  if (cropX < width && cropY < height) {
    defaultCrop = { x: cropX, y: cropY, width: Math.min(Math.round(cropW) || width, width - cropX), height: Math.min(Math.round(cropH) || height, height - cropY) }
  } else warnings.push('DefaultCrop is outside the image and ignored')
  return { activeArea, defaultCrop }
}

/**
 * A crop as it is applied to a picture of the given size. Bayer origins move to even coordinates so that the pattern
 * stays the same.
 */
export function alignedCrop(rect: DngRect, width: number, height: number, bayer: boolean): DngRect {
  const x = bayer ? rect.x & ~1 : rect.x
  const y = bayer ? rect.y & ~1 : rect.y
  return { x, y, width: Math.min(width, rect.x + rect.width) - x, height: Math.min(height, rect.y + rect.height) - y }
}

interface LevelShape {
  layout: DngLayout
  samplesPerPixel: number
  bitsPerSample: number
  sampleFormat: number
  width: number
  height: number
}

function readLevels(tiff: Tiff, raw: Ifd, shape: LevelShape): Pick<DngInfo, 'blackLevel' | 'whiteLevel' | 'linearizationTable' | 'black' | 'white'> {
  const { layout, samplesPerPixel: spp } = shape
  const repeat = numbers(tiff, raw, 50713, 2)
  const valid = (n: number | undefined) => (n !== undefined && Number.isInteger(n) && n >= 1 && n <= 64 ? n : 1)
  const rows = valid(repeat?.[0])
  const columns = valid(repeat?.[1])
  const stored = numbers(tiff, raw, 50714, 1 << 14)?.map((v) => (Number.isFinite(v) ? v : 0))
  const values = Array.from({ length: rows * columns * spp }, (_, i) => stored?.[stored.length === rows * columns * spp ? i : i % stored.length] ?? 0)
  const delta = (tag: number, length: number) => {
    const v = numbers(tiff, raw, tag, MAX_SIDE)
    return v?.length === length && v.every(Number.isFinite) ? v : undefined
  }
  const deltaH = delta(50715, shape.width)
  const deltaV = delta(50716, shape.height)
  const mean = (v: number[] | undefined) => (v ? v.reduce((a, b) => a + b, 0) / v.length : 0)
  const offset = mean(deltaH) + mean(deltaV)

  // Mean black of the pixels that share a CFA position (bayer) or a channel.
  const average = (position: number): number => {
    let sum = 0
    let n = 0
    for (let r = 0; r < rows * 2; r++) {
      for (let c = 0; c < columns * 2; c++) {
        if (layout === 'bayer' && (r & 1) * 2 + (c & 1) !== position) continue
        const sample = layout === 'rgb' ? (position === 3 ? 1 : position) : 0
        sum += values[((r % rows) * columns + (c % columns)) * spp + sample]
        n++
      }
    }
    return sum / n + offset
  }
  const black: Vec4 = [average(0), average(1), average(2), average(3)]

  const max = shape.sampleFormat === 3 ? 1 : 2 ** shape.bitsPerSample - 1
  const whites = numbers(tiff, raw, 50717, 8)
  const whiteLevel = Array.from({ length: spp }, (_, i) => whites?.[i] ?? whites?.[0] ?? max)
  const w = (i: number) => whiteLevel[Math.min(i, spp - 1)]
  const white: Vec4 = layout === 'rgb' ? [w(0), w(1), w(2), w(1)] : [w(0), w(0), w(0), w(0)]

  const table = numbers(tiff, raw, 50712, 1 << 16)
  return { blackLevel: { rows, columns, values, deltaH, deltaV }, whiteLevel, linearizationTable: table && Uint16Array.from(table), black, white }
}

function readColor(tiff: Tiff, places: Ifd[]): DngColor {
  // The colour tags belong into IFD0; a few writers put them next to the raw image.
  const get = (tag: number, count: number): number[] | undefined => {
    for (const ifd of places) {
      const v = numbers(tiff, ifd, tag, count)
      if (v?.length === count && v.every(Number.isFinite)) return v
    }
    return undefined
  }
  const text = (tag: number) => places.map((ifd) => ascii(tiff, ifd, tag)).find((v) => v !== undefined) ?? ''
  const matrix = (tag: number) => get(tag, 9) as Mat3 | undefined
  const light = (codeTag: number, dataTag: number) => {
    const code = get(codeTag, 1)?.[0]
    return code === undefined ? undefined : illuminant(code, places.map((ifd) => rawBytes(tiff, ifd, dataTag)).find((v) => v), tiff.littleEndian)
  }
  // CameraCalibration is only valid for the profile it was made for.
  const calibrated = text(50931) === text(50932)

  const color: DngColor = {
    colorMatrix1: matrix(50721),
    colorMatrix2: matrix(50722),
    forwardMatrix1: matrix(50964),
    forwardMatrix2: matrix(50965),
    cameraCalibration1: calibrated ? matrix(50723) : undefined,
    cameraCalibration2: calibrated ? matrix(50724) : undefined,
    analogBalance: (get(50727, 3) as Vec3 | undefined) ?? [1, 1, 1],
    illuminant1: light(50778, 52533),
    illuminant2: light(50779, 52534),
    asShotNeutral: get(50728, 3) as Vec3 | undefined,
    asShotWhiteXy: get(50729, 2) as [number, number] | undefined,
  }
  for (const key of Object.keys(color) as (keyof DngColor)[]) if (color[key] === undefined) delete color[key]
  return color
}

function readStorage(tiff: Tiff, raw: Ifd, width: number, height: number): DngStorage {
  const value = (tag: number, fallback: number) => numbers(tiff, raw, tag, 1)?.[0] ?? fallback
  const positive = (tag: number, fallback: number) => {
    const v = Math.floor(value(tag, fallback))
    return v >= 1 ? v : fallback
  }
  const tiled = raw.entries.has(322)
  return {
    littleEndian: tiff.littleEndian,
    tiled,
    chunkWidth: tiled ? positive(322, width) : width,
    // RowsPerStrip is often 2^32 − 1, meaning a single strip.
    chunkHeight: tiled ? positive(323, height) : Math.min(positive(278, height), height),
    offsets: numbers(tiff, raw, tiled ? 324 : 273) ?? [],
    byteCounts: numbers(tiff, raw, tiled ? 325 : 279) ?? [],
    predictor: value(317, 1),
    planarConfiguration: value(284, 1),
    rowInterleave: positive(50975, 1),
    columnInterleave: positive(52547, 1),
  }
}

/** The largest baseline JPEG that is stored in one piece. */
function findPreview(tiff: Tiff, ifds: Ifd[]): DngInfo['preview'] {
  let best: DngInfo['preview']
  for (const ifd of ifds) {
    const one = (tag: number) => numbers(tiff, ifd, tag, 1)?.[0]
    const compression = one(259)
    const color = [2, 6].includes(one(262) ?? -1) && (compression === 7 || compression === 6)
    const offset = one(513) ?? (color ? (one(273) ?? one(324)) : undefined)
    const length = one(514) ?? (color ? (one(279) ?? one(325)) : undefined)
    if (offset === undefined || length === undefined || offset + length > tiff.bytes.length) continue
    if (tiff.bytes[offset] !== 0xff || tiff.bytes[offset + 1] !== 0xd8) continue
    const width = one(256) ?? 0
    const height = one(257) ?? 0
    if (!best || width * height > best.width * best.height || (width * height === best.width * best.height && length > best.length)) {
      best = { offset, length, width, height }
    }
  }
  return best
}
