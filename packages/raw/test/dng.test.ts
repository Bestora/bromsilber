import { describe, expect, it } from 'vitest'
import { decodeDngSamples, readDng, type DngInfo } from '../src/dng/index.ts'
import { decodeLosslessJpeg } from '../src/dng/ljpeg.ts'
import {
  ASCII_TEXT, SHORT, LONG, RATIONAL, SRATIONAL, UNDEFINED, DOUBLE,
  buildDng, buildTiff, deflate, encodeLosslessJpeg, gainMapData, opcodeList, pack, pattern, type RawSpec, type Tag,
} from './dng-writer.ts'

async function decode(dng: Uint8Array) {
  const info = readDng(dng)!
  return { info, ...(await decodeDngSamples(dng, info)) }
}

/** Cuts a width × height image into full size tiles, padded with zeros. */
function tiles(image: Uint16Array, width: number, height: number, tw: number, th: number): Uint16Array[] {
  const out: Uint16Array[] = []
  for (let y0 = 0; y0 < height; y0 += th) {
    for (let x0 = 0; x0 < width; x0 += tw) {
      const tile = new Uint16Array(tw * th)
      for (let y = 0; y < th && y0 + y < height; y++) tile.set(image.subarray((y0 + y) * width + x0, (y0 + y) * width + Math.min(width, x0 + tw)), y * tw)
      out.push(tile)
    }
  }
  return out
}

describe('containers and uncompressed data', () => {
  const [width, height] = [14, 10]
  for (const littleEndian of [true, false]) {
    for (const big of [false, true]) {
      it(`reads ${big ? 'BigTIFF' : 'TIFF'} ${littleEndian ? 'II' : 'MM'} in tiles and strips, 8 to 16 bit`, async () => {
        for (const bits of [8, 10, 12, 14, 16]) {
          const image = pattern(width * height, bits)
          const tiled = tiles(image, width, height, 6, 4).map((t) => pack(t, 6, bits, littleEndian))
          const strips = [0, 1, 2].map((i) => pack(image.subarray(i * 4 * width, (i + 1) * 4 * width), width, bits, littleEndian))
          for (const spec of [{ tile: [6, 4] as [number, number], chunks: tiled }, { rowsPerStrip: 4, chunks: strips }]) {
            const out = await decode(buildDng({ width, height, bits, ...spec }, { littleEndian, big }))
            expect(out.info.storage.littleEndian).toBe(littleEndian)
            expect([out.width, out.height, out.channels]).toEqual([width, height, 1])
            expect(out.data).toEqual(image)
          }
        }
      })
    }
  }
})

describe('metadata and levels', () => {
  const matrix = [0.8, -0.2, -0.1, -0.5, 1.4, 0.1, -0.15, 0.3, 0.45]
  const ifd0: Tag[] = [
    [271, ASCII_TEXT, 'Maker'],
    [274, SHORT, [6]],
    [50721, SRATIONAL, matrix],
    [50727, RATIONAL, [1, 1, 1]],
    [50729, RATIONAL, [0.3127, 0.329]],
    [50730, SRATIONAL, [-0.5]],
    [50778, SHORT, [17]],
    [50779, SHORT, [255]],
  ]
  // IlluminantData: type 0, then x and y as rationals in the file's byte order.
  const data = new DataView(new ArrayBuffer(18))
  ;[3127, 10000, 3290, 10000].forEach((v, i) => data.setUint32(2 + i * 4, v, true))
  ifd0.push([52534, UNDEFINED, new Uint8Array(data.buffer)])

  const spec: RawSpec = {
    width: 8,
    height: 6,
    bits: 16,
    chunks: [pack(Uint16Array.from({ length: 48 }, (_, i) => i), 8, 16)],
    ifd0,
    exif: [[33434, RATIONAL, [0.01]], [33437, RATIONAL, [2.8]], [34855, SHORT, [200]], [36867, ASCII_TEXT, '2026:12:24 10:11:12']],
    extra: [
      [50829, LONG, [2, 2, 6, 8]],
      [50719, LONG, [2, 0]],
      [50720, LONG, [4, 4]],
      [50713, SHORT, [2, 2]],
      [50714, RATIONAL, [1, 2, 3, 4]],
      [50717, SHORT, [1000]],
      [50712, SHORT, Array.from({ length: 40 }, (_, i) => i * 10)],
      [51041, DOUBLE, [2e-5, 1e-7]],
    ],
  }

  it('collects colour, exposure and geometry', () => {
    const info = readDng(buildDng(spec))!
    expect(info.layout).toBe('bayer')
    expect(info.cfa).toEqual([0, 1, 1, 2])
    expect([info.width, info.height, info.rawWidth, info.rawHeight]).toEqual([6, 4, 8, 6])
    expect(info.activeArea).toEqual({ x: 2, y: 2, width: 6, height: 4 })
    expect(info.defaultCrop).toEqual({ x: 2, y: 0, width: 4, height: 4 })
    expect(info.black).toEqual([1, 2, 3, 4])
    expect(info.white).toEqual([1000, 1000, 1000, 1000])
    expect(info.color.colorMatrix1).toEqual(matrix)
    expect(info.color.colorMatrix2).toBeUndefined()
    expect(info.color.asShotWhiteXy).toEqual([0.3127, 0.329])
    expect(info.color.illuminant1).toEqual({ code: 17, cct: 2850, xy: [0.44757, 0.40745] })
    expect(info.color.illuminant2!.xy).toEqual([0.3127, 0.329])
    expect(info.color.illuminant2!.cct).toBeGreaterThan(6400)
    expect(info.color.illuminant2!.cct).toBeLessThan(6600)
    expect(info.orientation).toBe(6)
    expect(info.baselineExposure).toBe(-0.5)
    expect(info.baselineNoise).toBe(1)
    expect(info.noiseProfile).toEqual([{ scale: 2e-5, offset: 1e-7 }])
    expect(info.exif).toEqual({ make: 'Maker', shutterS: 0.01, aperture: 2.8, iso: 200, takenAt: '2026-12-24T10:11:12' })
  })

  it('crops to the ActiveArea and applies the LinearizationTable', async () => {
    const out = await decode(buildDng(spec))
    const expected = [0, 1, 2, 3].flatMap((y) => [0, 1, 2, 3, 4, 5].map((x) => Math.min((y + 2) * 8 + x + 2, 39) * 10))
    expect([...out.data]).toEqual(expected)
  })

  it('removes BlackLevel deltas from the samples', async () => {
    const deltaH = [1, -1, 1, -1]
    const deltaV = [0, 2]
    const out = await decode(
      buildDng({
        width: 4,
        height: 2,
        bits: 16,
        chunks: [pack(new Uint16Array(8).fill(100), 4, 16)],
        extra: [[50714, SHORT, [64]], [50715, SRATIONAL, deltaH], [50716, SRATIONAL, deltaV]],
      }),
    )
    expect(out.info.black).toEqual([65, 65, 65, 65])
    expect(out.data).toBeInstanceOf(Float32Array)
    // sample − black[position] is what the file means: 100 − (64 + deltaH + deltaV).
    for (let i = 0; i < 8; i++) expect(out.data[i] - 65).toBe(100 - 64 - deltaH[i % 4] - deltaV[i >> 2])
  })

  it('averages a BlackLevel pattern larger than the CFA', async () => {
    const values = [10, 20, 30, 40, 14, 20, 30, 40]
    const out = await decode(
      buildDng({ width: 4, height: 4, bits: 16, chunks: [pack(new Uint16Array(16).fill(100), 4, 16)], extra: [[50713, SHORT, [4, 2]], [50714, SHORT, values]] }),
    )
    expect(out.info.black).toEqual([12, 20, 30, 40])
    expect([out.data[0], out.data[1], out.data[8]]).toEqual([102, 100, 98])
  })

  it('drops CameraCalibration made for another profile', () => {
    const calibration: Tag = [50723, SRATIONAL, matrix]
    const read = (extra: Tag[]) => readDng(buildDng({ ...spec, ifd0: [calibration, ...extra] }))!.color.cameraCalibration1
    expect(read([])).toBeDefined()
    expect(read([[50931, ASCII_TEXT, 'a'], [50932, ASCII_TEXT, 'b']])).toBeUndefined()
  })
})

describe('opcodes', () => {
  const dng = (list: Uint8Array, spp = 1) =>
    buildDng({ width: 8, height: 6, bits: 16, samplesPerPixel: spp, chunks: [new Uint8Array(96 * spp)], extra: [[51009, UNDEFINED, list]] })
  const gains = [1, 1.5, 2, 2.5]

  it('maps pitched GainMaps to CFA positions', () => {
    const map = (top: number, left: number) => gainMapData({ area: [top, left, 6, 8], pitch: [2, 2], points: [2, 2], gains })
    const info = readDng(dng(opcodeList([[9, map(0, 0)], [9, map(0, 1)], [9, map(1, 0)], [9, map(1, 1)]])))!
    expect(info.gainMaps.map((g) => g.planes)).toEqual([[0], [1], [2], [3]])
    expect(info.gainMaps[0]).toMatchObject({ columns: 2, rows: 2, originX: 0, originY: 0, spacingX: 1, spacingY: 1 })
    expect([...info.gainMaps[0].gains]).toEqual(gains)
  })

  it('applies an unpitched map to every position and drops unit maps', () => {
    const one = gainMapData({ area: [0, 0, 6, 8], points: [2, 2], gains })
    const unit = gainMapData({ area: [0, 0, 6, 8], points: [1, 1], gains: [1] })
    const info = readDng(dng(opcodeList([[9, one], [9, unit]])))!
    expect(info.gainMaps.map((g) => g.planes)).toEqual([[0, 1, 2, 3]])
    expect(info.warnings).toEqual([])
  })

  it('splits map planes over RGB channels', () => {
    const map = gainMapData({ area: [0, 0, 6, 8], planes: 3, mapPlanes: 3, points: [1, 2], gains: [2, 3, 4, 5, 6, 7] })
    const info = readDng(dng(opcodeList([[9, map]]), 3))!
    expect(info.gainMaps.map((g) => [g.planes, [...g.gains]])).toEqual([[[0], [2, 5]], [[1], [3, 6]], [[2], [4, 7]]])
  })

  it('warns about what it does not apply', () => {
    const partial = gainMapData({ area: [0, 0, 3, 8], points: [2, 2], gains })
    const info = readDng(dng(opcodeList([[9, partial], [8, new Uint8Array(4)]])))!
    expect(info.gainMaps).toEqual([])
    expect(info.warnings).toEqual(['OpcodeList2: GainMap skipped (covers only part of the image)', 'OpcodeList2: opcode 8 (MapPolynomial) is not applied'])
  })

  it('reports WarpRectilinear', () => {
    const data = new DataView(new ArrayBuffer(68))
    data.setUint32(0, 1)
    ;[1, 0.1, 0.2, 0.3, 0, 0, 0.5, 0.4].forEach((v, i) => data.setFloat64(4 + i * 8, v))
    const info = readDng(
      buildDng({ width: 2, height: 2, bits: 16, chunks: [new Uint8Array(8)], extra: [[51022, UNDEFINED, opcodeList([[1, new Uint8Array(data.buffer)]])]] }),
    )!
    expect(info.warpRectilinear).toEqual([{ coefficients: [[1, 0.1, 0.2, 0.3, 0, 0]], center: [0.5, 0.4] }])
  })
})

describe('lossless JPEG', () => {
  it('round-trips every predictor, component count, restart interval and point transform', () => {
    for (let predictor = 1; predictor <= 7; predictor++) {
      for (const [components, precision, pointTransform, restartInterval] of [[1, 16, 0, 0], [2, 14, 0, 9], [3, 12, 0, 18], [4, 10, 2, 5]]) {
        const [width, height] = [9, 7]
        const samples = pattern(width * height * components, precision, predictor).map((v) => (v >> pointTransform) << pointTransform)
        const jpeg = encodeLosslessJpeg(samples, { width, height, components, precision, predictor, pointTransform, restartInterval })
        const out = decodeLosslessJpeg(jpeg)
        expect(out).toMatchObject({ width, height, components, precision })
        expect(out.samples).toEqual(samples)
      }
    }
  })

  it('handles differences of 32768', () => {
    const samples = Uint16Array.from([0, 32768, 0, 65535, 32767, 0])
    expect(decodeLosslessJpeg(encodeLosslessJpeg(samples, { width: 6, height: 1, components: 1, precision: 16 })).samples).toEqual(samples)
  })

  it('decodes tiles whose frame has half the width and two components, and two rows per line', async () => {
    const [width, height] = [20, 12]
    const image = pattern(width * height, 14)
    for (const [w, h] of [[4, 6], [8, 3]]) {
      const chunks = tiles(image, width, height, 8, 6).map((t) => encodeLosslessJpeg(t, { width: w, height: h, components: 2, precision: 14, restartInterval: w }))
      expect((await decode(buildDng({ width, height, bits: 14, compression: 7, tile: [8, 6], chunks }))).data).toEqual(image)
    }
  })

  it('decodes an RGB strip image and a smaller frame for the last strip', async () => {
    const image = pattern(8 * 6 * 3, 12)
    const strip = (from: number, rows: number) =>
      encodeLosslessJpeg(image.subarray(from * 24, (from + rows) * 24), { width: 8, height: rows, components: 3, precision: 12 })
    const out = await decode(buildDng({ width: 8, height: 6, bits: 12, samplesPerPixel: 3, compression: 7, rowsPerStrip: 4, chunks: [strip(0, 4), strip(4, 2)] }))
    expect(out.info.layout).toBe('rgb')
    expect(out.data).toEqual(image)
  })

  it('rejects truncated and foreign streams', () => {
    const jpeg = encodeLosslessJpeg(pattern(64, 16), { width: 8, height: 8, components: 1, precision: 16 })
    expect(() => decodeLosslessJpeg(jpeg.subarray(0, jpeg.length - 40))).toThrow('lossless JPEG')
    expect(() => decodeLosslessJpeg(Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 2]))).toThrow('SOF0')
  })
})

describe('deflate, floats and interleaving', () => {
  it('inflates integer tiles with horizontal differencing', async () => {
    const [width, height] = [12, 8]
    const image = pattern(width * height, 16)
    for (const [predictor, step] of [[1, 0], [2, 1], [34892, 2], [34893, 4]]) {
      const diff = image.map((v, i) => (step && i % width >= step ? v - image[i - step] : v))
      const out = await decode(buildDng({ width, height, bits: 16, compression: 8, predictor, chunks: [deflate(pack(diff, width, 16))] }))
      expect(out.data).toEqual(image)
    }
  })

  it('decodes 16, 24 and 32 bit floats with and without the floating point predictor', async () => {
    const values = [0, 1, 0.5, -2, 1.5, 0.25, 4, 0.125]
    const half = [0x0000, 0x3c00, 0x3800, 0xc000, 0x3e00, 0x3400, 0x4400, 0x3000]
    const fp24 = [0x000000, 0x3f0000, 0x3e0000, 0xc00000, 0x3f8000, 0x3d0000, 0x410000, 0x3c0000]
    const fp32 = [...new Uint32Array(Float32Array.from(values).buffer)]
    for (const [bits, words] of [[16, half], [24, fp24], [32, fp32]] as const) {
      const size = bits / 8
      for (const predictor of [1, 3]) {
        // Two rows of four samples, big-endian bytes.
        const rows = [0, 1].map((y) => {
          const row = new Uint8Array(4 * size)
          for (let x = 0; x < 4; x++) {
            for (let b = 0; b < size; b++) row[predictor === 3 ? b * 4 + x : x * size + b] = (words[y * 4 + x] >>> (8 * (size - 1 - b))) & 255
          }
          return predictor === 3 ? row.map((v, i) => (i ? v - row[i - 1] : v)) : row
        })
        const dng = buildDng(
          { width: 4, height: 2, bits, compression: 8, predictor, extra: [[339, SHORT, [3]]], chunks: [deflate(Uint8Array.from(rows.flatMap((r) => [...r])))] },
          { littleEndian: false },
        )
        const out = await decode(dng)
        expect(out.info.white[0]).toBe(1)
        expect([...out.data]).toEqual(values)
      }
    }
  })

  it('reorders row and column fields', async () => {
    const [width, height] = [6, 5]
    const image = pattern(width * height, 16)
    const order = (n: number) => [...Array(n).keys()].filter((i) => i % 2 === 0).concat([...Array(n).keys()].filter((i) => i % 2 === 1))
    const stored = Uint16Array.from(order(height).flatMap((y) => order(width).map((x) => image[y * width + x])))
    const out = await decode(buildDng({ width, height, bits: 16, chunks: [pack(stored, width, 16)], extra: [[50975, SHORT, [2]], [52547, SHORT, [2]]] }))
    expect(out.data).toEqual(image)
  })
})

describe('broken input', () => {
  const image = pattern(64, 12)
  const good = buildDng({
    width: 8,
    height: 8,
    bits: 12,
    compression: 7,
    chunks: [encodeLosslessJpeg(image, { width: 4, height: 8, components: 2, precision: 12 })],
    extra: [[51009, UNDEFINED, opcodeList([[9, gainMapData({ area: [0, 0, 8, 8], points: [2, 2], gains: [1, 2, 3, 4] })]])]],
  })

  it('returns undefined for what is not a DNG', () => {
    expect(readDng(new Uint8Array(0))).toBeUndefined()
    expect(readDng(new TextEncoder().encode('not a tiff at all'))).toBeUndefined()
    expect(readDng(buildTiff({ tags: [[256, LONG, [1]], [262, SHORT, [32803]]] }))).toBeUndefined()
  })

  it('survives a directory that points to itself', () => {
    const loop = buildTiff({ tags: [[50706, LONG, [1]]] })
    new DataView(loop.buffer).setUint32(loop.length - 4, new DataView(loop.buffer).getUint32(4, true), true)
    expect(readDng(loop)).toBeUndefined()
  })

  it('never throws from readDng and only rejects with Error from the decoder', async () => {
    let seed = 7
    const random = (n: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
      return (seed >>> 8) % n
    }
    for (let trial = 0; trial < 2000; trial++) {
      let bytes = good.slice()
      for (let k = 0; k <= random(6); k++) bytes[random(bytes.length)] = [0, 1, 0x7f, 0xff][random(4)]
      if (trial % 3 === 0) bytes = bytes.subarray(0, random(bytes.length))
      const info: DngInfo | undefined = readDng(bytes)
      if (!info || info.width * info.height > 1e5) continue
      await decodeDngSamples(bytes, info).catch((e: unknown) => expect(e).toBeInstanceOf(Error))
    }
  })
})
