// The front door of the package: type detection, previews, ordinary pictures, DNG assembly, errors and the worker client.
// Camera files are only read if $RAWS points at the samples; everything else is built here.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { describe, expect, it } from 'vitest'
import { adaptationMatrix, BRADFORD } from '@bromsilber/engine/color/cat'
import { iccProfile } from '@bromsilber/engine/color/icc'
import { D65_XY, decodeTransfer, SPACES } from '@bromsilber/engine/color/spaces'
import { inv3, mul3 } from '@bromsilber/engine/math/linalg'
import { writeJpeg } from '@bromsilber/engine/export/jpeg'
import { writePng } from '@bromsilber/engine/export/png'
import { writeTiff } from '@bromsilber/engine/export/tiff'
import { unpackBits, unpackLzw, type ImageDecoder } from '../src/bitmap.ts'
import { RawDecoder, type WorkerLike } from '../src/client.ts'
import { cropImage, decode, preview, type DecodedImage } from '../src/decode.ts'
import { DecodeError } from '../src/errors.ts'
import { orientJpeg, readJpeg } from '../src/preview.ts'
import { parseIcc } from '../src/profile.ts'
import { sniff } from '../src/sniff.ts'
import type { DecodeRequest, DecodeResponse } from '../src/worker.ts'
import { buildDng, buildTiff, gainMapData, LONG, opcodeList, pack, RATIONAL, SHORT, SRATIONAL, UNDEFINED, type RawSpec, type Tag } from './dng-writer.ts'

const text = (s: string, length = 16) => Uint8Array.from({ length }, (_, i) => s.charCodeAt(i) || 0)
const base64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64'))
const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer())

/** A JPEG that is all markers: enough for everything but decoding pixels. */
const jpegShell = (width: number, height: number) =>
  Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0, 0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0, 0xff, 0xd9])

describe('sniff', () => {
  it('knows files by their content', () => {
    expect(sniff(jpegShell(4, 4))).toBe('jpeg')
    expect(sniff(text('\x89PNG\r\n\x1a\n'))).toBe('png')
    expect(sniff(text('RIFF\0\0\0\0WEBPVP8 '))).toBe('webp')
    expect(sniff(text('\0\0\0\x18ftypcrx '))).toBe('cr3')
    expect(sniff(text('\0\0\0\x1cftypavif'))).toBe('avif')
    expect(sniff(text('\0\0\0\x18ftypmif1\0\0\0\0mif1avif', 24))).toBe('avif')
    expect(sniff(text('\0\0\0\x18ftypheic'))).toBe('heic')
    expect(sniff(text('FUJIFILMCCD-RAW '))).toBe('raw')
    expect(sniff(text('IIRO\x08\0\0\0'))).toBe('raw')
    expect(sniff(text('II*\0\x10\0\0\0CR\x02\0'))).toBe('raw')
    expect(sniff(text('hello world, hello'))).toBe('unknown')
  })

  it('tells DNG, camera TIFF and picture TIFF apart', () => {
    const tiff = (photometric: number) => buildTiff({ tags: [[256, LONG, [1]], [262, SHORT, [2]]], subIfds: [{ tags: [[262, SHORT, [photometric]]] }] })
    expect(sniff(tiff(2))).toBe('tiff')
    expect(sniff(tiff(32803))).toBe('raw')
    expect(sniff(buildDng({ width: 4, height: 4, bits: 16, chunks: [new Uint8Array(32)] }))).toBe('dng')
  })
})

describe('preview', () => {
  const orientationOf = (jpeg: Uint8Array) => {
    const exif = readJpeg(jpeg)!.exif!
    const block = jpeg.subarray(exif.start, exif.end)
    return new DataView(block.buffer, block.byteOffset).getUint16(18)
  }

  it('writes the rotation into a JPEG that does not carry it', () => {
    const turned = orientJpeg(jpegShell(60, 40), 6)
    expect(orientationOf(turned)).toBe(6)
    expect(readJpeg(turned)).toMatchObject({ width: 60, height: 40 })
    // A tag that says "as stored" is corrected in place, a set one is believed.
    const upright = orientJpeg(jpegShell(60, 40), 3)
    expect(orientationOf(orientJpeg(upright, 8))).toBe(3)
  })

  it('leaves a portrait preview of a turned camera alone', () => {
    expect(orientJpeg(jpegShell(40, 60), 6)).toEqual(jpegShell(40, 60))
  })

  it('takes the largest JPEG of a camera TIFF and turns it', async () => {
    const small = jpegShell(16, 12)
    const large = new Uint8Array([...jpegShell(160, 120), ...new Uint8Array(50)])
    const file = buildTiff({
      tags: [[262, SHORT, [32803]], [274, SHORT, [8]]],
      subIfds: [{ tags: [], chunks: [small] }, { tags: [[259, SHORT, [6]]], chunks: [large] }],
    })
    const found = await bytesOf((await preview(file))!)
    expect(readJpeg(found)).toMatchObject({ width: 160 })
    expect(orientationOf(found)).toBe(8)
  })

  it('is undefined for files without one', async () => {
    expect(await preview(text('nothing to see here'))).toBeUndefined()
    expect(await preview(jpegShell(4, 4))).toBeUndefined()
  })
})

describe('ordinary pictures', () => {
  const rgb = Uint8ClampedArray.from([255, 0, 0, 0, 128, 0, 0, 0, 64, 200, 200, 200])
  const linear = (space: keyof typeof SPACES, v: number) => Math.round(decodeTransfer(SPACES[space].trc, v / 255) * 65535)

  it('reads the matrix and curves of the engine profiles', () => {
    for (const space of ['srgb', 'display-p3', 'adobe-rgb', 'prophoto'] as const) {
      const profile = parseIcc(iccProfile(space))!
      SPACES[space].toXyz.forEach((v, i) => expect(profile.toXyz[i]).toBeCloseTo(v, 3))
      expect(profile.white[0]).toBeCloseTo(SPACES[space].white[0], 3)
      expect(profile.curves[1](0.5)).toBeCloseTo(decodeTransfer(SPACES[space].trc, 0.5), 3)
    }
  })

  it('linearises an 8 bit PNG with its embedded profile, without any image decoder', async () => {
    const png = await writePng({ width: 2, height: 2, channels: 3, data: rgb } as Parameters<typeof writePng>[0], { icc: iccProfile('adobe-rgb') })
    const image = await decode(png)
    expect(image).toMatchObject({ width: 2, height: 2, layout: 'rgb', midGrey: 0.18, finished: true, orientation: 1, warnings: [] })
    expect([...image.data.subarray(3, 6)]).toEqual([0, linear('adobe-rgb', 128), 0])
    expect(image.color.toXyz[0]).toBeCloseTo(SPACES['adobe-rgb'].toXyz[0], 3)
  })

  it('keeps 16 bits of a PNG and a TIFF', async () => {
    const data = Uint16Array.from({ length: 12 }, (_, i) => 30000 + i)
    for (const write of [writePng, writeTiff]) {
      const image = await decode(await write({ width: 2, height: 2, channels: 3, data }))
      const want = [...data].map((v) => Math.round(decodeTransfer(SPACES.srgb.trc, v / 65535) * 65535))
      expect([...image.data]).toEqual(want)
    }
  })

  it('reads LZW and PackBits TIFFs written by libtiff', async () => {
    // 6 × 4 pixels of (40x, 60y, 200); the LZW one with horizontal prediction.
    const lzw = 'SUkqACoAAACAAAAMgUQKCgCDwmBAAeQSDQ+ERAAHiHRGLQqBLSKxiMQECwAAAQMAAQAAAAYAAAABAQMAAQAAAAQAAAACAQMAAwAAALQAAAADAQMAAQAAAAUAAAAGAQMAAQAAAAIAAAARAQQAAQAAAAgAAAAVAQMAAQAAAAMAAAAWAQMAAQAAAAQAAAAXAQQAAQAAACIAAAAcAQMAAQAAAAEAAAA9AQMAAQAAAAIAAAAAAAAACAAIAAgA'
    const packBits = 'SUkqAFQAAAD/AA/IKADIUADIeADIoADIyADIEQA8yCg8yFA8yHg8yKA8yMg8yBEAeMgoeMhQeMh4eMigeMjIeMgRALTIKLTIULTIeLTIoLTIyLTICgAAAQMAAQAAAAYAAAABAQMAAQAAAAQAAAACAQMAAwAAANIAAAADAQMAAQAAAAWAAAAGAQMAAQAAAAIAAAARAQQAAQAAAAgAAAAVAQMAAQAAAAMAAAAWAQMAAQAAAAQAAAAXAQQAAQAAAEwAAAAcAQMAAQAAAAEAAAAAAAAACAAIAAgA'
    const want = Array.from({ length: 72 }, (_, i) => linear('srgb', [(i % 18 / 3 | 0) * 40, (i / 18 | 0) * 60, 200][i % 3]))
    for (const file of [lzw, packBits]) expect([...(await decode(base64(file))).data]).toEqual(want)
    expect(() => unpackLzw(Uint8Array.of(0x80, 0x00), 10)).toThrow(DecodeError)
    expect(() => unpackBits(Uint8Array.of(5, 1), 10)).toThrow(DecodeError)
  })

  it('takes orientation and Adobe RGB (DCF R03) from the Exif of a JPEG', async () => {
    // Exif block: IFD0 → Exif IFD → interoperability IFD with InteroperabilityIndex "R03".
    const block = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 2, 1, 18, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0x87, 0x69, 0, 4, 0, 0, 0, 1, 0, 0, 0, 38, 0, 0, 0, 0,
      0, 1, 0xa0, 0x05, 0, 4, 0, 0, 0, 1, 0, 0, 0, 56, 0, 0, 0, 0, 0, 1, 0, 1, 0, 2, 0, 0, 0, 4, 0x52, 0x30, 0x33, 0, 0, 0, 0, 0]
    const shell = jpegShell(2, 2)
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, block.length + 8, ...text('Exif', 6), ...block, ...shell.subarray(2)])
    const decodeImage: ImageDecoder = async () => ({ width: 2, height: 2, channels: 3, data: rgb })
    const image = await decode(jpeg, { decodeImage })
    expect(image.orientation).toBe(6)
    expect(image.color.toXyz[0]).toBeCloseTo(SPACES['adobe-rgb'].toXyz[0], 3)
    // A decoder that has turned the picture itself says so.
    const turned = await decode(jpeg, { decodeImage: async (...args) => ({ ...(await decodeImage(...args)), orientation: 1 }) })
    expect(turned.orientation).toBe(1)
  })

  it('asks the decoder to convert what it cannot read', async () => {
    const lut = iccProfile('srgb').slice()
    lut.set(text('Lab ', 4), 20)
    const jpeg = await bytesOf(writeJpeg(jpegShell(2, 2), { icc: lut }))
    let asked: boolean | undefined
    const image = await decode(jpeg, {
      decodeImage: async (_bytes, _type, { convert }) => {
        asked = convert
        return { width: 2, height: 2, channels: 3, data: rgb, colorSpace: 'display-p3' }
      },
    })
    expect(asked).toBe(true)
    expect(image.color.toXyz[0]).toBeCloseTo(SPACES['display-p3'].toXyz[0], 6)
  })
})

/** Black 100, white 1100, D65 matrix of sRGB primaries, neutral grey as shot. `tags` replace those of IFD0. */
function dng(extra: Partial<RawSpec> = {}, tags: Tag[] = []): Uint8Array {
  const [width, height] = [12, 8]
  const ifd0: Tag[] = [[50721, SRATIONAL, [3.2406, -1.5372, -0.4986, -0.9689, 1.8758, 0.0415, 0.0557, -0.204, 1.057]], [50778, SHORT, [21]], [50728, RATIONAL, [1, 1, 1]], [50730, SRATIONAL, [1]], [274, SHORT, [3]]]
  return buildDng({
    width,
    height,
    bits: 16,
    chunks: [pack(Uint16Array.from({ length: width * height }, (_, i) => 100 + i), width, 16)],
    ...extra,
    ifd0: [...new Map([...ifd0, ...tags].map((tag) => [tag[0], tag])).values()],
  })
}

const maxOf = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.max(...Array.from(a, (v, i) => Math.abs(v - b[i])))

describe('DNG', () => {
  it('assembles samples, colour, mid grey and orientation', async () => {
    const image = await decode(dng({ extra: [[50714, SHORT, [100]], [50717, LONG, [1100]]] }))
    expect(image).toMatchObject({ width: 12, height: 8, layout: 'bayer', cfa: [0, 1, 1, 2], black: [100, 100, 100, 100], white: [1100, 1100, 1100, 1100], orientation: 3 })
    // BaselineExposure of one stop halves the mid grey point.
    expect(image.midGrey).toBeCloseTo(0.064, 6)
    expect(image.color.neutral).toEqual([1, 1, 1])
    expect(image.color.whiteXy[0]).toBeCloseTo(0.3127, 3)
  })

  it('borrows the colour separation of a phone sensor where a mosaic only has sRGB matrices', async () => {
    const d65 = [3.2406, -1.5372, -0.4986, -0.9689, 1.8758, 0.0415, 0.0557, -0.204, 1.057]
    const a = mul3(inv3(SPACES.srgb.toXyz), adaptationMatrix([0.44757, 0.40745], D65_XY, BRADFORD))
    const tags: Tag[] = [[50722, SRATIONAL, d65], [50721, SRATIONAL, [...a]], [50778, SHORT, [17]], [50779, SHORT, [21]], [50728, RATIONAL, [0.45, 1, 0.68]]]
    const mosaic = await decode(dng({}, tags))
    expect(mosaic.warnings.join()).toContain('only those of sRGB')
    // Demosaiced samples may really be in sRGB.
    const rgb = await decode(dng({ samplesPerPixel: 3, chunks: [pack(new Uint16Array(12 * 8 * 3), 36, 16)] }, tags))
    expect(rgb.warnings.join()).not.toContain('only those of sRGB')
    expect(maxOf(mosaic.color.toXyz, rgb.color.toXyz)).toBeGreaterThan(0.1)
  })

  it('crops to DefaultCrop on even coordinates and moves the gain maps with it', async () => {
    const map = gainMapData({ area: [0, 0, 8, 12], points: [2, 2], gains: [1, 2, 1, 2] })
    const image = await decode(dng({ extra: [[50719, SHORT, [3, 2]], [50720, SHORT, [6, 4]], [51009, UNDEFINED, opcodeList([[9, map]])]] }))
    // x 3..9 starts at 2, so that the pattern stays RGGB.
    expect(image).toMatchObject({ width: 7, height: 4, cfa: [0, 1, 1, 2] })
    expect(image.data[0]).toBe(100 + 2 * 12 + 2)
    const [gain] = image.gainMaps!
    // The node at the right edge of the full image, seen from the cropped one.
    expect(gain.originX + gain.spacingX).toBeCloseTo((12 - 2) / 7, 6)
    expect(gain.originY).toBeCloseTo(-2 / 4, 6)
  })

  it('cuts interleaved RGB without moving the origin', () => {
    const image = { width: 3, height: 2, layout: 'rgb', data: Uint16Array.from({ length: 18 }, (_, i) => i) } as DecodedImage
    expect([...cropImage(image, { x: 1, y: 1, width: 2, height: 1 }).data]).toEqual([12, 13, 14, 15, 16, 17])
  })

  it('opens a file with a broken colour profile and says so', async () => {
    const zero = Array<number>(9).fill(0)
    const image = await decode(dng({ extra: [[50714, SHORT, [100]]] }, [[50721, SRATIONAL, zero]]))
    expect([...image.color.toXyz, ...image.color.neutral].every(Number.isFinite)).toBe(true)
    expect(image.warnings.join()).toContain('profile in this file is broken')
  })

  it('refuses levels and sizes the engine cannot work with, and ignores absurd tags', async () => {
    await expect(decode(dng({ extra: [[50714, SHORT, [2000]], [50717, LONG, [1000]]] }))).rejects.toMatchObject({ code: 'damaged' })
    await expect(decode(buildDng({ width: 1, height: 16, bits: 16, chunks: [new Uint8Array(32)] }))).rejects.toMatchObject({ code: 'damaged' })
    await expect(decode(dng({ width: 60000, height: 60000 }))).rejects.toMatchObject({ code: 'memory' })
    expect(await decode(dng({ extra: [[50720, SHORT, [1, 1]]] }))).toMatchObject({ width: 12, height: 8 })
    expect(await decode(dng({ extra: [[50719, SHORT, [40, 0]]] }))).toMatchObject({ width: 12, height: 8 })
    expect((await decode(dng({}, [[50730, SRATIONAL, [1000]]]))).midGrey).toBeCloseTo(0.128 / 256, 9)
  })

  it('gives the replicated channels of a monochrome file the same shading, and skips maps without spacing', async () => {
    const map = gainMapData({ area: [0, 0, 8, 12], points: [2, 2], gains: [1, 2, 1, 2] })
    const mono = await decode(dng({ extra: [[262, SHORT, [34892]], [51009, UNDEFINED, opcodeList([[9, map]])]] }))
    expect([mono.layout, mono.data.length, mono.gainMaps![0].planes]).toEqual(['rgb', 12 * 8 * 3, [0, 1, 2]])
    const flat = map.slice()
    // MapSpacingV and H.
    flat.fill(0, 40, 56)
    const image = await decode(dng({ extra: [[51009, UNDEFINED, opcodeList([[9, flat]])]] }))
    expect(image.gainMaps).toBeUndefined()
    expect(image.warnings.join()).toContain('GainMap skipped')
  })

  it('does not take the JPEG coded samples of a lossy DNG for its preview', async () => {
    const file = buildTiff({ tags: [], subIfds: [{ tags: [[262, SHORT, [34892]]], chunks: [jpegShell(160, 120)] }, { tags: [[262, SHORT, [6]]], chunks: [jpegShell(16, 12)] }] })
    expect(readJpeg(await bytesOf((await preview(file))!))).toMatchObject({ width: 16 })
  })

  it('says what is wrong with a file it cannot read', async () => {
    const failure = async (bytes: Uint8Array) => (await decode(bytes).catch((e: unknown) => e)) as DecodeError
    expect((await failure(new Uint8Array(0))).code).toBe('damaged')
    const noise = await failure(Uint8Array.from({ length: 4000 }, (_, i) => (i * 131) & 255))
    expect([noise.code, noise.message.startsWith('This kind of file cannot be opened')]).toEqual(['unsupported-format', true])
    const cut = await failure(dng().subarray(0, 150))
    expect(cut.message).toContain('This file is damaged')
  })
})

/** A worker that answers only when told to. */
function fakeWorker() {
  const log: { requests: DecodeRequest[]; workers: (WorkerLike & { dead: boolean })[] } = { requests: [], workers: [] }
  const createWorker = () => {
    const worker = {
      dead: false,
      onmessage: null as WorkerLike['onmessage'],
      onerror: null as WorkerLike['onerror'],
      postMessage: (request: DecodeRequest) => void log.requests.push(request),
      terminate() {
        this.dead = true
      },
    }
    log.workers.push(worker)
    return worker
  }
  const answer = (response: DecodeResponse) => log.workers.at(-1)!.onmessage!({ data: response })
  const image = { width: 7 } as DecodedImage
  return { log, createWorker, answer, image }
}

describe('RawDecoder', () => {
  it('sends one file at a time and keeps the caller\'s bytes', async () => {
    const { log, createWorker, answer, image } = fakeWorker()
    const decoder = new RawDecoder({ createWorker })
    const bytes = Uint8Array.of(1, 2, 3)
    const first = decoder.decode(bytes)
    const second = decoder.decode(bytes.buffer)
    expect(log.requests).toHaveLength(1)
    expect(log.requests[0].file).toEqual(bytes)
    expect(log.requests[0].file).not.toBe(bytes)
    answer({ id: 1, image })
    expect(await first).toBe(image)
    answer({ id: 2, code: 'unsupported-camera', detail: 'x' })
    await expect(second).rejects.toThrow('This camera is not supported yet (x)')
    expect(log.workers).toHaveLength(1)
  })

  it('ends the worker on abort, timeout and crash, and carries on with the next file', async () => {
    const { log, createWorker, answer, image } = fakeWorker()
    const decoder = new RawDecoder({ createWorker })
    const abort = new AbortController()
    const running = decoder.decode(Uint8Array.of(1), { signal: abort.signal })
    const waiting = new AbortController()
    const queued = decoder.decode(Uint8Array.of(2), { signal: waiting.signal })
    const slow = decoder.decode(Uint8Array.of(3), { timeoutMs: 5 })
    waiting.abort()
    await expect(queued).rejects.toMatchObject({ name: 'AbortError' })
    abort.abort()
    await expect(running).rejects.toMatchObject({ name: 'AbortError' })
    await expect(slow).rejects.toMatchObject({ code: 'timeout' })
    expect(log.workers.map((w) => w.dead)).toEqual([true, true])

    const crashed = decoder.decode(Uint8Array.of(4))
    const after = decoder.decode(Uint8Array.of(5))
    log.workers.at(-1)!.onerror!({ message: 'boom' })
    await expect(crashed).rejects.toMatchObject({ code: 'worker' })
    answer({ id: log.requests.at(-1)!.id, image })
    expect(await after).toBe(image)

    const left = decoder.decode(Uint8Array.of(6))
    decoder.dispose()
    await expect(left).rejects.toMatchObject({ name: 'AbortError' })
    await expect(decoder.decode(Uint8Array.of(7), { signal: abort.signal })).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('works with the real worker, here as a Node worker thread', async () => {
    const createWorker = (): WorkerLike => {
      const thread = new Worker(new URL('../src/worker.ts', import.meta.url))
      const worker: WorkerLike = {
        onmessage: null,
        onerror: null,
        postMessage: (message, transfer) => thread.postMessage(message, transfer),
        terminate: () => void thread.terminate(),
      }
      thread.on('message', (data: DecodeResponse) => worker.onmessage?.({ data }))
      thread.on('error', (error) => worker.onerror?.(error))
      return worker
    }
    const decoder = new RawDecoder({ createWorker })
    try {
      const image = await decoder.decode(dng())
      expect([image.width, image.data.constructor.name, image.data[5]]).toEqual([12, 'Uint16Array', 105])
      await expect(decoder.decode(new Uint8Array(100))).rejects.toBeInstanceOf(DecodeError)
    } finally {
      decoder.dispose()
    }
  }, 30_000)
})

const RAWS = process.env.RAWS
const have = (name: string) => RAWS !== undefined && existsSync(join(RAWS, name))
const file = (name: string) => new Uint8Array(readFileSync(join(RAWS!, name)))

describe('camera files', () => {
  it.skipIf(!have('r5-crop.CR3'))('Canon R5 CR3: LibRaw samples, D65 matrix, Canon mid grey, small preview', async () => {
    const bytes = file('r5-crop.CR3')
    const image = await decode(bytes)
    expect(image).toMatchObject({ width: 5087, height: 3391, layout: 'bayer', cfa: [0, 1, 1, 2], orientation: 1, warnings: [] })
    // 12.8 % · 2^-0.52, referred to NormalWhite 12735 instead of the 16383 LibRaw reports.
    expect(image.midGrey).toBeCloseTo(0.128 * 2 ** -0.52 * ((12735 - 510) / (16383 - 510)), 5)
    expect(image.color.neutral[0]).toBeCloseTo(1024 / 1483, 3)
    expect(image.color.neutral[2]).toBeCloseTo(1024 / 2583, 3)
    expect(readJpeg(image.preview!)).toMatchObject({ width: 1620, height: 1080 })
    await expect(decode(bytes.subarray(0, 3_000_000))).rejects.toMatchObject({ code: 'damaged' })
  }, 30_000)

  it.skipIf(!have('pixel7pro.dng'))('Pixel 7 Pro: our DNG reader, default crop, gain maps, upside down', async () => {
    const image = await decode(file('pixel7pro.dng'))
    expect(image).toMatchObject({ width: 3866, height: 2908, layout: 'bayer', cfa: [2, 1, 1, 0], orientation: 3 })
    expect(image.gainMaps).toHaveLength(4)
    expect(image.midGrey).toBeCloseTo(0.128 * 2 ** -0.58, 6)
  }, 30_000)
})
