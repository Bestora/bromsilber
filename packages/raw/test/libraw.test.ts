// The decoder against DNG files built here, so every expected value is known and no camera files are needed.
import { beforeAll, describe, expect, it } from 'vitest'
import { openLibRaw, type LibRaw } from '../src/libraw.ts'

type Tag = [id: number, type: 'byte' | 'ascii' | 'short' | 'long' | 'rational' | 'srational', values: number[] | string]

const TYPES = {
  byte: [1, 1],
  ascii: [2, 1],
  short: [3, 2],
  long: [4, 4],
  rational: [5, 8],
  srational: [10, 8],
} as const

/** A minimal little endian TIFF with one image directory and one uncompressed 16 bit strip. */
function dng(width: number, height: number, samples: Uint16Array, extra: Tag[]): Uint8Array {
  const channels = samples.length / width / height
  const tags: Tag[] = [
    [254, 'long', [0]],
    [256, 'long', [width]],
    [257, 'long', [height]],
    [258, 'short', Array(channels).fill(16)],
    [259, 'short', [1]],
    [271, 'ascii', 'Bromsilber'],
    [272, 'ascii', 'Testkamera'],
    [273, 'long', [0]],
    [277, 'short', [channels]],
    [278, 'long', [height]],
    [279, 'long', [samples.byteLength]],
    [284, 'short', [1]],
    [50706, 'byte', [1, 4, 0, 0]],
    ...extra,
  ]
  tags.sort((a, b) => a[0] - b[0])

  const directory = 8
  let overflow = directory + 2 + tags.length * 12 + 4
  const file = new Uint8Array(overflow + 2048 + samples.byteLength)
  const view = new DataView(file.buffer)
  const strip = overflow + 2048
  view.setUint32(0, 0x002a4949, true)
  view.setUint32(4, directory, true)
  view.setUint16(directory, tags.length, true)

  tags.forEach(([id, type, raw], index) => {
    const values = typeof raw === 'string' ? [...raw, '\0'].map((c) => c.charCodeAt(0)) : id === 273 ? [strip] : raw
    const [code, size] = TYPES[type]
    const entry = directory + 2 + index * 12
    view.setUint16(entry, id, true)
    view.setUint16(entry + 2, code, true)
    view.setUint32(entry + 4, values.length, true)
    let at = entry + 8
    if (values.length * size > 4) {
      view.setUint32(at, overflow, true)
      at = overflow
      overflow += values.length * size + ((values.length * size) & 1)
    }
    for (const value of values) {
      if (size === 1) view.setUint8(at, value)
      else if (size === 2) view.setUint16(at, value, true)
      else if (size === 4) view.setUint32(at, value, true)
      else {
        view.setInt32(at, Math.round(value * 10000), true)
        view.setInt32(at + 4, 10000, true)
      }
      at += size
    }
  })
  file.set(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength), strip)
  return file
}

const COLOUR_MATRIX = [0.9, -0.3, -0.1, -0.4, 1.2, 0.2, -0.05, 0.15, 0.6]
const SHARED: Tag[] = [
  [50721, 'srational', COLOUR_MATRIX],
  [50728, 'rational', [0.5, 1, 0.8]],
  [50778, 'short', [21]],
]

// 72×56 sensor with a visible area starting 2 rows and 4 columns in, GBRG there.
const sensor = Uint16Array.from({ length: 72 * 56 }, (_, i) => 1000 + i)
const bayerFile = dng(72, 56, sensor, [
  ...SHARED,
  [262, 'short', [32803]],
  [274, 'short', [6]],
  [33421, 'short', [2, 2]],
  [33422, 'byte', [1, 2, 0, 1]],
  [50713, 'short', [2, 2]],
  [50714, 'rational', [60.25, 61, 62, 63.5]],
  [50717, 'long', [15000]],
  [50719, 'long', [2, 2]],
  [50720, 'long', [60, 48]],
  [50829, 'long', [2, 4, 54, 68]],
])

let libraw: LibRaw
beforeAll(async () => {
  libraw = await openLibRaw()
})

describe('Bayer files', () => {
  it('returns the untouched samples of the visible area', () => {
    const raw = libraw.read(bayerFile)
    expect([raw.layout, raw.width, raw.height]).toEqual(['bayer', 64, 52])
    const expected = new Uint16Array(64 * 52)
    for (let y = 0; y < 52; y++) expected.set(sensor.subarray((y + 2) * 72 + 4, (y + 2) * 72 + 68), y * 64)
    expect(raw.data).toEqual(expected)
    expect(raw.dataWarning).toBe(false)
  })

  it('describes pattern, levels, orientation and crop of that area', () => {
    const raw = libraw.read(bayerFile)
    expect(raw.cfa).toEqual([1, 2, 0, 1])
    expect(raw.black).toEqual([60.25, 61, 62, 63.5])
    expect(raw.white).toEqual([15000, 15000, 15000, 15000])
    expect(raw.orientation).toBe(6)
    expect(raw.crop).toEqual({ left: 2, top: 2, width: 60, height: 48 })
    expect(raw.exif.make).toBe('Bromsilber')
    expect(raw.exif.model).toBe('Testkamera')
    expect(raw.preview).toBeUndefined()
  })

  it('passes the colour data on', () => {
    const raw = libraw.read(bayerFile)
    expect(raw.cameraMul?.[0]).toBeCloseTo(2, 3)
    expect(raw.cameraMul?.[2]).toBeCloseTo(1.25, 3)
    expect(raw.dng?.version).toBe('1.4.0.0')
    expect(raw.dng?.asShotNeutral?.[0]).toBeCloseTo(0.5, 5)
    const calibration = raw.dng!.calibrations[0]
    expect(calibration.illuminant).toBe(21)
    calibration.colorMatrix!.forEach((value, i) => expect(value).toBeCloseTo(COLOUR_MATRIX[i], 4))
    expect(calibration.forwardMatrix).toBeUndefined()
    expect(raw.dng?.baselineExposure).toBeUndefined()
  })
})

describe('other layouts', () => {
  const width = 64
  const height = 48
  // A flat colour, so scaling (by 65535/4095, truncating) is the only thing that can change it.
  const linear = Uint16Array.from({ length: width * height * 3 }, (_, i) => [1024, 2048, 4095][i % 3])

  it('scales linear RGB to 16 bit without white balance, matrix or gamma', () => {
    const file = dng(width, height, linear, [...SHARED, [262, 'short', [34892]], [50717, 'long', [4095, 4095, 4095]]])
    const raw = libraw.read(file)
    expect([raw.layout, raw.width, raw.height, raw.data.length]).toEqual(['rgb', width, height, width * height * 3])
    expect([...raw.data.subarray(0, 3)]).toEqual([16387, 32775, 65534])
    expect([...raw.data.subarray(-3)]).toEqual([16387, 32775, 65534])
    expect(raw.black).toEqual([0, 0, 0, 0])
    expect(raw.white).toEqual([65535, 65535, 65535, 65535])
    expect(raw.cfa).toBeUndefined()
  })
})

describe('bad input', () => {
  it('rejects unreadable files and stays usable', () => {
    const noise = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7919 + 13) % 251)
    expect(() => libraw.read(new Uint8Array(0))).toThrow(/LibRaw/)
    expect(() => libraw.read(noise)).toThrow(/LibRaw/)
    expect(() => libraw.read(bayerFile.subarray(0, 60))).toThrow(/LibRaw/)
    expect(libraw.read(bayerFile).width).toBe(64)
  })

  it('does not silently accept truncated sensor data', () => {
    const cut = bayerFile.subarray(0, bayerFile.length - 3000)
    let warned = false
    try {
      warned = libraw.read(cut).dataWarning
    } catch {
      warned = true
    }
    expect(warned).toBe(true)
  })
})
