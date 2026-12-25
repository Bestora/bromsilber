// readInfo against files built here for every layout it knows, and against the decoder for the camera files in $RAWS.
// Also what goes with it: the advice for HEIC photos and giving memory back.
import { existsSync, openAsBlob } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RawDecoder, type WorkerLike } from '../src/client.ts'
import { decode, type DecodedImage } from '../src/decode.ts'
import { HEIC_HELP } from '../src/errors.ts'
import { readInfo } from '../src/info.ts'
import { ASCII_TEXT, buildDng, buildTiff, LONG, pattern, pack, RATIONAL, SHORT, UNDEFINED, type Tag } from './dng-writer.ts'

const info = (bytes: Uint8Array) => readInfo(new Blob([bytes as Uint8Array<ArrayBuffer>]))
const text = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
const join8 = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
const u16 = (...values: number[]) => Uint8Array.from(values.flatMap((v) => [v >> 8, v & 255]))
const u32 = (...values: number[]) => u16(...values.flatMap((v) => [v >>> 16, v & 0xffff]))

const SHOT: Tag[] = [
  [33434, RATIONAL, [0.004]],
  [33437, RATIONAL, [2.8]],
  [34855, SHORT, [400]],
  [36867, ASCII_TEXT, '2024:05:01 12:30:00'],
  [36881, ASCII_TEXT, '+02:00'],
  [37386, RATIONAL, [50]],
  [42036, ASCII_TEXT, 'A 50 mm lens'],
]
const SHOT_EXIF = { iso: 400, shutterS: 0.004, aperture: 2.8, focalLengthMm: 50, lens: 'A 50 mm lens', takenAt: '2024-05-01T12:30:00' }
const camera = (make: string, model: string, orientation = 1): Tag[] => [
  [271, ASCII_TEXT, make],
  [272, ASCII_TEXT, model],
  [274, SHORT, [orientation]],
]

/** A camera TIFF: thumbnail directory first, sensor data in a SubIFD. */
function cameraTiff(make: string, model: string, { exif = SHOT, raw = [] as Tag[], compression = 34713 } = {}): Uint8Array {
  return buildTiff({
    tags: [[254, LONG, [1]], [256, LONG, [160]], [257, LONG, [120]], ...camera(make, model, 8)],
    subIfds: [{ tags: [[254, LONG, [0]], [256, LONG, [604]], [257, LONG, [402]], [259, SHORT, [compression]], [262, SHORT, [32803]], ...raw] }],
    exif: { tags: exif },
  })
}

/** APP1 with a TIFF block, then a frame header: all that is read of a JPEG. */
function jpeg(width: number, height: number, tiff: Uint8Array): Uint8Array {
  return join8(
    u16(0xffd8, 0xffe1, tiff.length + 8), text('Exif\0\0'), tiff,
    u16(0xffc0, 11), Uint8Array.of(8), u16(height, width), Uint8Array.of(1, 1, 0x11, 0),
    u16(0xffda, 8), Uint8Array.of(1, 1, 0, 0, 63, 0), u16(0xffd9),
  )
}

const box = (type: string, ...content: Uint8Array[]) => {
  const body = join8(...content)
  return join8(u32(body.length + 8), text(type), body)
}
const CANON = Uint8Array.from('85c0b687820f11e08111f4ce462b6a48'.match(/../g)!, (h) => parseInt(h, 16))

function cr3(aspect: [number, number] | undefined): Uint8Array {
  const cmt1 = buildTiff({ tags: [[256, SHORT, [6000]], [257, SHORT, [4000]], ...camera('Canon', 'Canon EOS M50', 6)] })
  const cmt2 = buildTiff({ tags: SHOT })
  const cmt3 = buildTiff({ tags: aspect ? [[0x9a, LONG, [1, ...aspect, 1000, 0]]] : [] })
  return join8(box('ftyp', text('crx \0\0\0\x01')), box('moov', box('uuid', CANON, box('CMT1', cmt1), box('CMT2', cmt2), box('CMT3', cmt3))), box('mdat', new Uint8Array(100)))
}

function raf(): Uint8Array {
  const picture = jpeg(320, 240, buildTiff({ tags: camera('FUJIFILM', 'X-T2', 6), exif: { tags: SHOT } }))
  const record = (tag: number, height: number, width: number) => u16(tag, 4, height, width)
  const records = join8(u32(2), record(0x100, 4038, 6048), record(0x111, 4000, 6000))
  const header = new Uint8Array(108)
  header.set(text('FUJIFILMCCD-RAW '))
  header.set(u32(108, picture.length, 108 + picture.length, records.length), 84)
  return join8(header, picture, records)
}

describe('readInfo', () => {
  const dng = (options?: { littleEndian?: boolean; big?: boolean }) =>
    buildDng(
      {
        width: 64,
        height: 48,
        bits: 16,
        chunks: [pack(pattern(64 * 48, 16), 64, 16, options?.littleEndian ?? true)],
        ifd0: camera('samsung', 'A phone', 6),
        exif: SHOT,
        // ActiveArea top, left, bottom, right; the crop inside it starts on an odd column, which Bayer data cannot.
        extra: [[50829, LONG, [2, 4, 46, 60]], [50719, SHORT, [3, 2]], [50720, SHORT, [40, 30]]],
      },
      options,
    )

  it.each([{}, { littleEndian: false }, { big: true }])('says of a DNG what decoding it gives (%o)', async (options) => {
    const file = dng(options)
    const [found, image] = [await info(file), await decode(file)]
    expect(found).toEqual({ type: 'dng', width: 41, height: 30, orientation: 6, exif: { ...SHOT_EXIF, takenAt: '2024-05-01T12:30:00+02:00', make: 'samsung', model: 'A phone' } })
    expect([found!.width, found!.height, found!.orientation, found!.exif]).toEqual([image.width, image.height, image.orientation, image.exif])
  })

  it('takes the size of camera raw files from crop, Exif or sensor data, and names cameras as the decoder does', async () => {
    const exif = { ...SHOT_EXIF, make: 'Nikon', model: 'Z 6' }
    expect(await info(cameraTiff('NIKON CORPORATION', 'NIKON Z 6'))).toEqual({ type: 'raw', width: 604, height: 402, orientation: 8, exif })
    const sized = await info(cameraTiff('SONY', 'ILCE', { exif: [...SHOT, [40962, LONG, [600]], [40963, LONG, [400]]] }))
    expect(sized).toMatchObject({ width: 600, height: 400, exif: { make: 'Sony' } })
    const cropped = await info(cameraTiff('SONY', 'ILCE', { raw: [[50720, LONG, [598, 398]]] }))
    expect(cropped).toMatchObject({ width: 598, height: 398 })
  })

  it('reads the picture area out of Nikon, Olympus and Pentax maker notes', async () => {
    const note = (body: Uint8Array): Tag[] => [...SHOT.filter(([tag]) => tag !== 34855), [37500, UNDEFINED, body]]
    // Nikon: a TIFF file of its own behind ten bytes, with ISOSpeed and CropArea.
    const nikon = join8(text('Nikon\0\x02\x11\0\0'), buildTiff({ tags: [[0x02, SHORT, [0, 640]], [0x45, SHORT, [2, 1, 600, 399]]] }))
    expect(await info(cameraTiff('NIKON CORPORATION', 'NIKON D70', { exif: note(nikon) }))).toMatchObject({ width: 600, height: 399, exif: { iso: 640 } })

    // Pentax, newer layout: name, byte order, then a directory with positions inside the note.
    const entry = (tag: number, type: number, count: number, value: Uint8Array) => join8(u16(tag, type), u32(count), value)
    const pentax = join8(text('PENTAX \0MM'), u16(1), entry(0x39, 3, 2, u16(590, 390)), u32(0))
    expect(await info(cameraTiff('PENTAX', 'PENTAX K-3', { exif: note(pentax) }))).toMatchObject({ width: 590, height: 390, exif: { make: 'Pentax', model: 'K-3' } })

    // Olympus: ImageProcessing is a directory of its own inside the note.
    const main = join8(u16(1), entry(0x2040, 13, 1, u32(12 + 18)), u32(0))
    const processing = join8(u16(2), entry(0x614, 4, 1, u32(580)), entry(0x615, 4, 1, u32(380)), u32(0))
    const olympus = join8(text('OLYMPUS\0MM\0\x03'), main, processing)
    expect(await info(cameraTiff('OLYMPUS CORPORATION', 'E-M1', { exif: note(olympus) }))).toMatchObject({ width: 580, height: 380, exif: { make: 'Olympus' } })
  })

  it('reads the sensor borders and the aspect crop of a Panasonic RW2', async () => {
    const borders: Tag[] = [[2, SHORT, [616]], [3, SHORT, [410]], [4, SHORT, [4]], [5, SHORT, [8]], [6, SHORT, [404]], [7, SHORT, [608]], [0x17, SHORT, [200]]]
    const rw2 = (extra: Tag[]) => {
      const bytes = buildTiff({ tags: [...borders, ...extra, ...camera('Panasonic', 'DC-GH5')] })
      bytes[2] = 0x55
      return bytes
    }
    expect(await info(rw2([]))).toEqual({ type: 'raw', width: 600, height: 400, orientation: 1, exif: { make: 'Panasonic', model: 'DC-GH5', iso: 200 } })
    expect(await info(rw2([[0x2f, SHORT, [4]], [0x30, SHORT, [108]], [0x31, SHORT, [404]], [0x32, SHORT, [508]]]))).toMatchObject({ width: 400, height: 400 })
  })

  it('reads CR3 boxes, with and without an aspect ratio setting', async () => {
    const exif = { ...SHOT_EXIF, make: 'Canon', model: 'EOS M50' }
    expect(await info(cr3(undefined))).toEqual({ type: 'cr3', width: 6000, height: 4000, orientation: 6, exif })
    expect(await info(cr3([4000, 4000]))).toMatchObject({ width: 4000, height: 4000 })
  })

  it('reads JPEG and Fuji RAF', async () => {
    const tiff = buildTiff({ tags: camera('Canon', 'Canon EOS R5', 6), exif: { tags: SHOT } })
    // A finished picture keeps the strings and the time zone of its Exif.
    expect(await info(jpeg(640, 480, tiff))).toEqual({
      type: 'jpeg', width: 640, height: 480, orientation: 6,
      exif: { ...SHOT_EXIF, takenAt: '2024-05-01T12:30:00+02:00', make: 'Canon', model: 'Canon EOS R5' },
    })
    expect(await info(raf())).toEqual({ type: 'raw', width: 6000, height: 4000, orientation: 6, exif: { ...SHOT_EXIF, make: 'Fujifilm', model: 'X-T2' } })
  })

  it('recognises HEIC, and says nothing about what it does not know', async () => {
    const heic = box('ftyp', text('heic\0\0\0\0mif1heic'))
    expect(await info(heic)).toEqual({ type: 'heic', orientation: 1, exif: {} })
    for (const bytes of [new Uint8Array(0), new Uint8Array(5000), text('just some words, not a picture at all'), box('ftyp', text('avif\0\0\0\0'))]) {
      expect(await info(bytes)).toBeUndefined()
    }
  })

  it('only fetches the pieces it needs, wherever in a large file they are', async () => {
    // Sensor data first, directories behind it, as several phones write their DNGs.
    const file = buildDng({ width: 2048, height: 1024, bits: 16, chunks: [new Uint8Array(2048 * 1024 * 2)], ifd0: camera('Google', 'Pixel'), exif: SHOT })
    const blob = new Blob([file as Uint8Array<ArrayBuffer>])
    let fetched = 0
    const counted = { size: blob.size, slice: (from: number, to: number) => ((fetched += Math.min(to, blob.size) - from), blob.slice(from, to)) }
    expect(await readInfo(counted as Blob)).toMatchObject({ width: 2048, height: 1024, exif: { model: 'Pixel', iso: 400 } })
    expect(fetched).toBeLessThan(150_000)
  })

  it('never throws on cut or scrambled files', async () => {
    const files = [dng(), dng({ big: true }), cr3([4000, 4000]), raf(), cameraTiff('NIKON CORPORATION', 'NIKON Z 6'), jpeg(640, 480, buildTiff({ tags: camera('a', 'b') }))]
    let state = 1
    const random = (n: number) => (state = (Math.imul(state, 1103515245) + 12345) >>> 0) % n
    for (const file of files) {
      const head = Math.min(file.length, 2000)
      for (let length = 0; length < head; length += 7) await info(file.subarray(0, length))
      for (let round = 0; round < 300; round++) {
        const broken = file.slice()
        for (let i = 0; i <= round % 12; i++) broken[random(i % 2 ? broken.length : head)] = [0, 1, 0x7f, 0xff][random(4)]
        const found = await info(broken)
        for (const side of [found?.width, found?.height]) expect(side === undefined || (side >= 1 && side <= 65536)).toBe(true)
      }
    }
  })
})

describe('HEIC', () => {
  it('tells the person what to do, in the error and in both languages', async () => {
    const file = join8(box('ftyp', text('heic\0\0\0\0mif1heic')), new Uint8Array(64))
    await expect(decode(file)).rejects.toMatchObject({ code: 'unsupported-format', detail: HEIC_HELP.en })
    // A decoder of the caller's own that gives up ends the same way.
    await expect(decode(file, { decodeImage: () => Promise.reject(new Error('no')) })).rejects.toMatchObject({ detail: HEIC_HELP.en })
    expect(HEIC_HELP.de).toContain('Maximale Kompatibilität')
  })
})

describe('RawDecoder when idle', () => {
  afterEach(() => void vi.useRealTimers())

  it('ends its worker a while after the last file and starts another for the next', async () => {
    vi.useFakeTimers()
    const workers: (WorkerLike & { dead: boolean; id: number })[] = []
    const createWorker = () => {
      const worker = {
        dead: false,
        id: 0,
        onmessage: null as WorkerLike['onmessage'],
        onerror: null as WorkerLike['onerror'],
        postMessage(request: { id: number }) {
          this.id = request.id
        },
        terminate() {
          this.dead = true
        },
      }
      workers.push(worker)
      return worker
    }
    const answer = () => workers.at(-1)!.onmessage!({ data: { id: workers.at(-1)!.id, image: {} as DecodedImage } })
    const decoder = new RawDecoder({ createWorker, idleMs: 1000 })

    const first = decoder.decode(Uint8Array.of(1))
    answer()
    await first
    vi.advanceTimersByTime(900)
    const second = decoder.decode(Uint8Array.of(2))
    // Busy again: the old countdown must not end the worker in the middle of a file.
    vi.advanceTimersByTime(5000)
    expect(workers.map((w) => w.dead)).toEqual([false])
    answer()
    await second
    vi.advanceTimersByTime(1000)
    expect(workers.map((w) => w.dead)).toEqual([true])
    const third = decoder.decode(Uint8Array.of(3))
    answer()
    await third
    expect(workers).toHaveLength(2)
    decoder.dispose()
  })
})

const RAWS = process.env.RAWS

describe('readInfo and the decoder on camera files', () => {
  // LibRaw cuts one row and column of the R5's frame that the camera counts.
  const files: [name: string, extra: number][] = [['r5-crop.CR3', 1], ['pixel7pro.dng', 0], ['s22u-10.dng', 0]]
  for (const [name, extra] of files) {
    const path = RAWS && join(RAWS, name)
    it.skipIf(!path || !existsSync(path))(name, async () => {
      const blob = await openAsBlob(path!)
      const found = (await readInfo(blob))!
      const image = await decode(blob)
      expect([found.width, found.height, found.orientation]).toEqual([image.width + extra, image.height + extra, image.orientation])
      const rounded = (exif: object) => JSON.parse(JSON.stringify(exif, (_, v) => (typeof v === 'number' ? Number(v.toPrecision(6)) : v))) as object
      expect(rounded(found.exif)).toEqual(rounded(image.exif))
    }, 60_000)
  }
})
