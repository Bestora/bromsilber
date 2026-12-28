// Damaged and hostile files: every one must end quickly, without huge allocations, in a result or a DecodeError.
import { deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { iccProfile } from '@bromsilber/engine/color/icc'
import { browserDecoder, readTiff, type ImageDecoder } from '../src/bitmap.ts'
import { decode, preview } from '../src/decode.ts'
import { inflate } from '../src/dng/inflate.ts'
import { decodeLosslessJpeg } from '../src/dng/ljpeg.ts'
import { readPng } from '../src/dng/png.ts'
import { parseIcc } from '../src/profile.ts'
import { buildTiff, encodeLosslessJpeg, LONG, SHORT, UNDEFINED } from './dng-writer.ts'

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))
const le32 = (v: number) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24]
const decodeImage: ImageDecoder = async () => ({ width: 2, height: 2, channels: 3, data: new Uint8Array(12) })

describe('WebP', () => {
  // These lengths used to wrap around in the padding arithmetic and send the chunk walk backwards or nowhere.
  it.each([0xfffffff7, 0xffffffff, 0x7fffffff, 0xfffffff0])('ends on a chunk of length %i', async (length) => {
    const bytes = Uint8Array.from([...ascii('RIFF'), ...le32(100), ...ascii('WEBPJUNK'), ...le32(length), 0, 0, 0, 0])
    const image = await decode(bytes, { decodeImage })
    expect(image.width).toBe(2)
  })
})

/** Bytes asked for by the largest typed array made while `run` runs. */
async function largest(run: () => Promise<unknown>): Promise<number> {
  const real = { Uint8Array: globalThis.Uint8Array, Uint16Array: globalThis.Uint16Array }
  let most = 0
  for (const [name, type] of Object.entries(real)) {
    Object.assign(globalThis, {
      [name]: new Proxy(type, {
        construct(target, args, self) {
          if (typeof args[0] === 'number') most = Math.max(most, args[0] * target.BYTES_PER_ELEMENT)
          return Reflect.construct(target, args, self)
        },
      }),
    })
  }
  try {
    await run()
  } finally {
    Object.assign(globalThis, real)
  }
  return most
}

describe('sizes that only a header claims', () => {
  it('gets no memory for a huge PNG of a few bytes', async () => {
    const be32 = (v: number) => le32(v).reverse()
    const chunk = (name: string, body: number[]) => [...be32(body.length), ...ascii(name), ...body, 0, 0, 0, 0]
    const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [...be32(16000), ...be32(16000), 16, 2, 0, 0, 0]), ...chunk('IDAT', [120, 156, 3, 0, 0, 0, 0, 1])])
    const most = await largest(() => expect(readPng(png)).rejects.toThrow('impossible PNG size'))
    expect(most).toBeLessThan(1e6)
  })

  it.each([1, 5, 8, 32773])('gets no memory for a huge TIFF with compression %i and no data behind it', async (compression) => {
    const tiff = buildTiff({
      tags: [[256, LONG, [8000]], [257, LONG, [8000]], [258, SHORT, [16, 16, 16]], [259, SHORT, [compression]], [262, SHORT, [2]], [277, SHORT, [3]], [278, LONG, [8000]]],
      chunks: [new Uint8Array(16)],
    })
    const most = await largest(() => expect(readTiff(tiff)).rejects.toThrow('truncated'))
    expect(most).toBeLessThan(1e6)
  })
})

describe('broken colour profiles', () => {
  const good = () => new Uint8Array(iccProfile('display-p3'))
  const tag = (icc: Uint8Array, name: string) => {
    const view = new DataView(icc.buffer)
    for (let i = 0; i < view.getUint32(128); i++) {
      if (String.fromCharCode(...icc.subarray(132 + 12 * i, 136 + 12 * i)) === name) return view.getUint32(136 + 12 * i)
    }
    throw new Error(name)
  }

  it('refuses a matrix of zeros instead of making NaN colours', () => {
    const icc = good()
    expect(parseIcc(icc)).toBeDefined()
    for (const name of ['rXYZ', 'gXYZ', 'bXYZ']) icc.fill(0, tag(icc, name) + 8, tag(icc, name) + 20)
    expect(parseIcc(icc)).toBeUndefined()
  })

  it('does not build a curve table longer than the tag', () => {
    const icc = good()
    const at = tag(icc, 'rTRC')
    icc.set(ascii('curv'), at)
    new DataView(icc.buffer).setUint32(at + 8, 0x10000000)
    expect(parseIcc(icc)).toBeUndefined()
  })
})

describe('the search for an embedded JPEG', () => {
  // Thousands of JPEG starts: each one must not search or walk the rest of the file again.
  const repeated = (unit: number[], tail: number[] = []) => {
    const bytes = new Uint8Array(1 << 21)
    bytes.set(ascii('IIU\0'))
    for (let at = 16; at + unit.length + 2 < bytes.length; at += unit.length) bytes.set(unit, at)
    bytes.set(tail, bytes.length - tail.length)
    return bytes
  }
  const frame = (sof: number) => [0xff, 0xd8, 0xff, sof, 0, 8, 8, 0, 1, 0, 1, 1, 0xff, 0xda, 0, 2]

  it.each([
    ['scans that never end', repeated(frame(0xc0))],
    ['lossless scans before one far end', repeated(frame(0xc3), [0xff, 0xd9])],
    ['headers that chain into each other', repeated([0xff, 0xd8, 0xff, 0xfe, 0, 4])],
  ])('is quick with %s', async (_, bytes) => {
    const start = performance.now()
    expect(await preview(bytes)).toBeUndefined()
    expect(performance.now() - start).toBeLessThan(5000)
  })
})

describe('files that cannot be read into memory', () => {
  const blob = (size: number, arrayBuffer: () => Promise<ArrayBuffer>) => Object.defineProperties(new Blob(), { size: { value: size }, arrayBuffer: { value: arrayBuffer } })

  it('turns down 5 GB politely, without reading it', async () => {
    let read = false
    const file = blob(5 * 2 ** 30, async () => ((read = true), new ArrayBuffer(0)))
    // Not `memory`: the app would advise closing tabs and exporting smaller, which helps with nothing here.
    await expect(decode(file)).rejects.toMatchObject({ name: 'DecodeError', code: 'unsupported-format' })
    expect(read).toBe(false)
  })

  it('says so when the file cannot be read any more', async () => {
    const file = blob(100, () => Promise.reject(new DOMException('gone', 'NotReadableError')))
    await expect(decode(file)).rejects.toMatchObject({ name: 'DecodeError', detail: 'the file could not be read: gone' })
  })
})

describe('the browser decoder', () => {
  const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...new Array<number>(24).fill(0)])

  it.each([
    ['gets no canvas', 100, 100],
    ['meets a picture beyond any camera', 60000, 60000],
  ])('reports missing memory when it %s', async (_, width, height) => {
    let closed = false
    Object.assign(globalThis, {
      createImageBitmap: async () => ({ width, height, close: () => (closed = true) }),
      OffscreenCanvas: class {
        getContext = () => null
      },
    })
    try {
      await expect(decode(png)).rejects.toMatchObject({ code: 'memory' })
      expect(closed).toBe(true)
    } finally {
      Reflect.deleteProperty(globalThis, 'createImageBitmap')
      Reflect.deleteProperty(globalThis, 'OffscreenCanvas')
    }
  })
})

describe('what the browser decoder hands out', () => {
  // A stand-in for a browser without wide gamut canvases (Firefox): the wish for display-p3 is ignored.
  const browser = (colorSpace: string | undefined, seen: Blob[] = []) => {
    Object.assign(globalThis, {
      createImageBitmap: async (blob: Blob) => (seen.push(blob), { width: 2, height: 2, close: () => {} }),
      OffscreenCanvas: class {
        getContext = () => ({ clearRect: () => {}, drawImage: () => {}, getImageData: () => ({ data: new Uint8ClampedArray(16).fill(128), colorSpace }) })
      },
    })
  }
  const done = () => {
    Reflect.deleteProperty(globalThis, 'createImageBitmap')
    Reflect.deleteProperty(globalThis, 'OffscreenCanvas')
  }

  it.each([
    [undefined, 'srgb'],
    ['srgb', 'srgb'],
    ['display-p3', 'display-p3'],
  ])('is labelled with the space the canvas really had (%s)', async (had, expected) => {
    browser(had)
    try {
      const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9, ...new Array<number>(16).fill(0)])
      const pixels = await browserDecoder(jpeg, 'jpeg', { convert: true })
      expect(pixels.colorSpace).toBe(expected)
    } finally {
      done()
    }
  })
})

describe('a profile that is applied here', () => {
  // WebKit may convert although it was asked not to; a file without a profile gives it nothing to convert.
  const p3 = [...new Uint8Array(iccProfile('display-p3'))]
  const decoderThatKeeps = (seen: number[][]): ImageDecoder => async (bytes) => (seen.push([...bytes]), { width: 2, height: 2, channels: 3, data: new Uint8Array(12) })

  it('is taken out of a JPEG before the browser sees it', async () => {
    const segment = (marker: number, body: number[]) => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body]
    const exif = segment(0xe1, [...ascii('Exif\0\0'), 1, 2, 3, 4])
    const rest = [0xff, 0xda, 0, 2, 9, 9, 0xff, 0xd9]
    const icc = segment(0xe2, [...ascii('ICC_PROFILE\0'), 1, 1, ...p3])
    const seen: number[][] = []
    const image = await decode(Uint8Array.from([0xff, 0xd8, ...exif, ...icc, ...rest]), { decodeImage: decoderThatKeeps(seen) })
    expect(seen[0]).toEqual([0xff, 0xd8, ...exif, ...rest])
    // Still read as Display P3.
    expect(image.color.toXyz[0]).toBeCloseTo(0.4866, 3)
  })

  it('is taken out of an 8 bit PNG as well', async () => {
    const be32 = (v: number) => le32(v).reverse()
    const chunk = (name: string, body: number[]) => [...be32(body.length), ...ascii(name), ...body, 0, 0, 0, 0]
    const head = [137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [...be32(2), ...be32(2), 8, 2, 0, 0, 0])]
    const data = [...chunk('IDAT', [1, 2, 3]), ...chunk('IEND', [])]
    const profile = chunk('iCCP', [...ascii('p3\0'), 0, ...deflateSync(Uint8Array.from(p3))])
    const seen: number[][] = []
    const image = await decode(Uint8Array.from([...head, ...profile, ...data]), { decodeImage: decoderThatKeeps(seen) })
    expect(seen[0]).toEqual([...head, ...data])
    expect(image.color.toXyz[0]).toBeCloseTo(0.4866, 3)
  })
})

describe('grey pictures', () => {
  /** A grey display profile with a plain gamma, as scanning programs embed it. */
  const grayProfile = (gamma: number) => {
    const icc = new Uint8Array(160)
    const view = new DataView(icc.buffer)
    view.setUint32(0, icc.length)
    icc.set(ascii('mntrGRAYXYZ '), 12)
    view.setUint32(128, 1)
    icc.set(ascii('kTRC'), 132)
    view.setUint32(136, 144)
    view.setUint32(140, 14)
    icc.set(ascii('curv'), 144)
    view.setUint32(152, 1)
    view.setUint16(156, gamma * 256)
    return icc
  }

  it('linearises a 16 bit grey TIFF with the curve of its profile', async () => {
    const tiff = buildTiff({
      tags: [[256, LONG, [16]], [257, LONG, [16]], [258, SHORT, [16]], [259, SHORT, [1]], [262, SHORT, [1]], [277, SHORT, [1]], [278, LONG, [16]], [34675, UNDEFINED, grayProfile(1.8)]],
      chunks: [new Uint8Array(Uint16Array.from({ length: 256 }, () => 32768).buffer)],
    })
    const image = await decode(tiff)
    expect(image.warnings).toEqual([])
    const expected = Math.round(0.5000076 ** (460 / 256) * 65535)
    for (let c = 0; c < 3; c++) expect(Math.abs(image.data[c] - expected)).toBeLessThan(3)
  })
})

describe('compressed data too short for what its header says', () => {
  it('is refused before memory is taken, for deflate', async () => {
    const most = await largest(() => expect(inflate(new Uint8Array(100), 2 ** 28)).rejects.toThrow('truncated'))
    expect(most).toBeLessThan(1e6)
  })

  it('is refused before memory is taken, for lossless JPEG', async () => {
    const jpeg = encodeLosslessJpeg(new Uint16Array(16), { width: 4, height: 4, components: 1, precision: 12 })
    const frame = jpeg.findIndex((b, i) => b === 0xff && jpeg[i + 1] === 0xc3)
    jpeg.set([0x40, 0, 0x40, 0], frame + 5)
    const most = await largest(async () => expect(() => decodeLosslessJpeg(jpeg)).toThrow('truncated'))
    expect(most).toBeLessThan(1e6)
  })
})

describe('grey JPEG', () => {
  it('leaves the conversion of its grey profile to the browser', async () => {
    const icc = new Uint8Array(132)
    icc.set(ascii('GRAYXYZ '), 16)
    const app2 = [0xff, 0xe2, 0, 2 + 14 + icc.length, ...ascii('ICC_PROFILE\0'), 1, 1, ...icc]
    const jpeg = Uint8Array.from([0xff, 0xd8, ...app2, 0xff, 0xd9])
    let asked: boolean | undefined
    await decode(jpeg, {
      decodeImage: async (_, __, { convert }) => ((asked = convert), { width: 2, height: 2, channels: 3, data: new Uint8Array(12), colorSpace: 'display-p3' }),
    })
    expect(asked).toBe(true)
  })
})
