/** The files are decoded by independent software (tifffile, Pillow and a PNG unfilter in Python) and compared sample by sample. */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { ExportImage } from '../src/export/bytes.ts'
import { readExif, writeExif, type ExifData, type ExportMeta } from '../src/export/exif.ts'
import { readJpegExif, writeJpeg } from '../src/export/jpeg.ts'
import { exportName } from '../src/export/names.ts'
import { writePng } from '../src/export/png.ts'
import { writeTiff } from '../src/export/tiff.ts'
import { hash, unit } from '../src/math/rng.ts'

const PY = process.env.PY ?? 'python3'
const havePython = spawnSync(PY, ['-c', 'import numpy, tifffile, PIL']).status === 0

const READER = String.raw`
import io, json, struct, sys, zlib
import numpy as np, tifffile
from PIL import Image, ImageCms
from PIL.TiffImagePlugin import IFDRational as Ratio

def exif_of(im):
    e = im.getexif()
    return {str(k): v for k, v in list(e.items()) + list(e.get_ifd(0x8769).items()) if k != 0x8769}

def pillow(path, out):
    Image.open(path).verify()
    im = Image.open(path)
    im.load()
    np.asarray(im).tofile(path + out)
    return {'mode': im.mode, 'size': im.size, 'dpi': [float(v) for v in im.info.get('dpi', (0, 0))],
            'icc': im.info.get('icc_profile', b'').hex(), 'exif': exif_of(im), 'text': getattr(im, 'text', {})}

def png16(path):
    with open(path, 'rb') as f:
        data = f.read()
    at, idat, chunks = 8, b'', []
    while at < len(data):
        n, kind = struct.unpack('>I4s', data[at:at + 8])
        body = data[at + 8:at + 8 + n]
        assert zlib.crc32(kind + body) == struct.unpack('>I', data[at + 8 + n:at + 12 + n])[0], 'CRC'
        chunks.append(kind.decode())
        if kind == b'IHDR': w, h, depth = struct.unpack('>IIB', body[:9])
        if kind == b'IDAT': idat += body
        at += 12 + n
    raw, bpp = zlib.decompress(idat), 3 * depth // 8
    stride = w * bpp
    assert len(raw) == h * (stride + 1)
    prior, rows, filters = bytearray(stride), [], set()
    for y in range(h):
        kind, row = raw[y * (stride + 1)], bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        filters.add(kind)
        for i in range(stride):
            a, b, c = row[i - bpp] if i >= bpp else 0, prior[i], prior[i - bpp] if i >= bpp else 0
            p = a + b - c
            paeth = a if abs(p - a) <= abs(p - b) and abs(p - a) <= abs(p - c) else b if abs(p - b) <= abs(p - c) else c
            row[i] = (row[i] + [0, a, b, (a + b) // 2, paeth][kind]) & 255
        rows.append(bytes(row))
        prior = row
    np.frombuffer(b''.join(rows), '>u2' if depth == 16 else 'u1').astype('<u2' if depth == 16 else 'u1').tofile(path + '.own')
    return {'chunks': chunks, 'filters': sorted(filters)}

mode, path = sys.argv[1], sys.argv[2]
if mode == 'tiff':
    with tifffile.TiffFile(path) as tf:
        page = tf.pages[0]
        a = page.asarray()
        a.tofile(path + '.tifffile')
        tags = {t.name: t.value for t in page.tags}
        out = {'shape': a.shape, 'dtype': str(a.dtype), 'compression': int(page.compression), 'predictor': int(page.predictor),
               'strips': len(page.dataoffsets), 'icc': tags.get('InterColorProfile', b'').hex(), 'unit': int(tags['ResolutionUnit']),
               'resolution': tags['XResolution'], 'make': tags.get('Make'), 'model': tags.get('Model'), 'software': tags['Software'],
               'date': tags.get('DateTime'), 'description': tags.get('ImageDescription'), 'exif': tags['ExifTag']}
    if a.dtype != np.float32:
        out['pillow'] = pillow(path, '.pillow')
elif mode == 'png':
    out = {'pillow': pillow(path, '.pillow'), **png16(path)}
elif mode == 'pillow':
    out = pillow(path, '.pillow')
elif mode == 'make-jpeg':
    # stands in for the browser's encoder; some browsers already embed a profile and Exif data
    y, x = np.mgrid[0:63, 0:97]
    im = Image.fromarray(np.stack([x * 2, y * 4, (x + y) % 256], -1).astype(np.uint8))
    extra = {}
    if sys.argv[3] == 'tagged':
        e = Image.Exif()
        e.endian = sys.argv[4]
        e[271], e[272], e[274] = 'Maker', 'Old model', 6
        e[282], e[283], e[296] = Ratio(72, 1), Ratio(72, 1), 3
        e.get_ifd(0x8769).update({33434: Ratio(1, 250), 33437: Ratio(28, 10), 34855: 400, 36867: '2025:03:04 05:06:07', 42036: 'Old lens', 37386: Ratio(50, 1)})
        extra = {'exif': e, 'icc_profile': ImageCms.ImageCmsProfile(ImageCms.createProfile('LAB')).tobytes()}
    im.save(path, 'JPEG', quality=92, **extra)
    out = {}
elif mode == 'srgb':
    with open(path, 'wb') as f:
        f.write(ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes())
    out = {}
print(json.dumps(out, default=lambda v: float(v) if not isinstance(v, bytes) else v.decode('latin1')))
`

const dir = mkdtempSync(join(tmpdir(), 'bromsilber-export-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** Runs the Python reader; anything it prints to stderr (libtiff and Pillow warnings) fails the test. */
function python(mode: string, file: string, ...args: string[]): any {
  const run = spawnSync(PY, ['-I', '-W', 'error', '-c', READER, mode, file, ...args], { maxBuffer: 1 << 24 })
  expect(run.stderr.toString()).toBe('')
  return JSON.parse(run.stdout.toString())
}

async function save(name: string, blob: Blob): Promise<string> {
  const path = join(dir, name)
  writeFileSync(path, new Uint8Array(await blob.arrayBuffer()))
  return path
}

const bytesOf = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength)

/** Pixels without alpha, as a reader should return them. */
function rgb(image: ExportImage): ExportImage['data'] {
  const out = new (image.data.constructor as Float32ArrayConstructor)(image.width * image.height * 3)
  for (let i = 0; i < image.width * image.height; i++) out.set(image.data.subarray(i * image.channels, i * image.channels + 3), i * 3)
  return out
}

function image(bits: 8 | 16 | 32, width: number, height: number, channels: 3 | 4, value: (i: number, c: number) => number): ExportImage {
  const Samples = bits === 8 ? Uint8ClampedArray : bits === 16 ? Uint16Array : Float32Array
  const data = new Samples(width * height * channels)
  for (let i = 0; i < width * height; i++) for (let c = 0; c < channels; c++) data[i * channels + c] = value(i, c)
  return { width, height, channels, data }
}

/** Deterministic noise covering the full range; floats include negative values and highlights above 1. */
const noise = (bits: 8 | 16 | 32) => (i: number, c: number) => {
  const u = unit(hash(i, c))
  return bits === 32 ? u * 5 - 0.5 : Math.round(u * (2 ** bits - 1))
}

const exif: ExifData = {
  make: 'Canon', model: 'EOS R5', lens: 'RF50mm F1.2 L USM', iso: 400, shutterS: 1 / 250, aperture: 2.8, focalLengthMm: 50,
  takenAt: '2026-12-24T17:05:09+01:00', software: 'bromsilber 0.1.0', description: 'Portra 400, push 1',
}

describe('export names', () => {
  it('joins photo, film and development', () => {
    expect(exportName('IMG_1234.CR3', 'Portra 400', 1, 'tif')).toBe('IMG_1234 Portra 400 push1.tif')
    expect(exportName('/dcim/100/IMG.v2.dng', 'HP5 Plus', -2, 'jpg')).toBe('IMG.v2 HP5 Plus pull2.jpg')
    expect(exportName('a.raw', 'Ektar 100', 0, 'png')).toBe('a Ektar 100.png')
    expect(exportName('a.raw', 'Tri-X', 1 / 3, 'png')).toBe('a Tri-X push0.3.png')
  })
  it('stays valid on every file system', () => {
    expect(exportName('..\\x\\ab:c?.nef', 'A/B "test" <1>', 0, 'tif')).toBe('ab-c- A-B -test- -1-.tif')
    expect(exportName('', 'Gold 200', 0, 'jpg')).toBe('photo Gold 200.jpg')
    expect(exportName('.hidden', 'Gold 200', 0, 'jpg')).toBe('hidden Gold 200.jpg')
    const long = exportName('ü'.repeat(300) + '.cr3', 'Portra 400', 1, 'tif')
    expect(new TextEncoder().encode(long).length).toBeLessThanOrEqual(204)
    expect(long.endsWith('ü Portra 400 push1.tif')).toBe(true)
    const longFilm = exportName('IMG_1.cr3', 'Körnig '.repeat(60), 1, 'tif')
    expect(new TextEncoder().encode(longFilm).length).toBeLessThanOrEqual(204)
    expect(longFilm.startsWith('IMG_1 Körnig')).toBe(true)
    expect(exportName('CON.cr3', '', 0, 'jpg')).toBe('CON_.jpg')
    expect(exportName('nul.v2.dng', 'HP5', 0, 'tif')).toBe('nul_.v2 HP5.tif')
    expect(exportName('console.dng', 'HP5', 0, 'tif')).toBe('console HP5.tif')
  })
})

describe('Exif block', () => {
  it('reads back what it wrote', () => {
    const read = readExif(writeExif({ exif, dpi: 600 }))!
    expect(read).toEqual({ ...exif, aperture: expect.closeTo(2.8, 6), shutterS: expect.closeTo(0.004, 9), orientation: 1 })
  })
  it('handles long exposures, missing values and foreign bytes', () => {
    expect(readExif(writeExif({ exif: { shutterS: 30, takenAt: 'yesterday' } }))).toEqual({ shutterS: 30, software: 'bromsilber', orientation: 1 })
    expect(readExif(writeExif({ exif: { shutterS: 0.6 } }))!.shutterS).toBeCloseTo(0.6, 9)
    expect(readExif(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]))).toBeUndefined()
    const block = writeExif({ exif })
    for (let length = 0; length < block.length; length += 7) expect(() => readExif(block.subarray(0, length))).not.toThrow()
  })
  it('keeps extreme speeds and leaves out impossible values', () => {
    const read = (data: ExifData) => readExif(writeExif({ exif: data }))
    const rest = { software: 'bromsilber', orientation: 1 }
    for (const iso of [3, 6400, 65535, 409600]) expect(read({ iso })).toEqual({ ...rest, iso })
    expect(read({ iso: -5, shutterS: Infinity, aperture: -1, focalLengthMm: NaN, takenAt: '0000:00:00 00:00:00' })).toEqual(rest)
    // camera names padded with NUL end at the first one
    expect(Buffer.from(writeExif({ exif: { make: 'Canon\0\0\0' } })).includes('Canon\0\0')).toBe(false)
  })
  it('survives a damaged block whose entries all claim the same large value', () => {
    // 5000 entries of 60000 characters each: 300 million if every one were kept
    const entries = 5000, values = 8 + 2 + 12 * entries + 4
    const block = new Uint8Array(values + 60000)
    block.set([0x49, 0x49, 42, 0, 8, 0, 0, 0])
    const view = new DataView(block.buffer)
    view.setUint16(8, entries, true)
    for (let i = 0; i < entries; i++) {
      const at = 10 + 12 * i
      view.setUint16(at, 1000 + i, true)
      view.setUint16(at + 2, 2, true) // text
      view.setUint32(at + 4, 60000, true)
      view.setUint32(at + 8, values, true)
    }
    expect(readExif(block)).toEqual({})
  })
})

describe.skipIf(!havePython)('files decoded by other software', () => {
  let srgb: Uint8Array<ArrayBuffer>
  const meta = (): ExportMeta => {
    if (!srgb) {
      python('srgb', join(dir, 'srgb.icc'))
      srgb = new Uint8Array(readFileSync(join(dir, 'srgb.icc')))
    }
    return { icc: srgb, dpi: 360, exif }
  }
  const hex = (b: Uint8Array) => Buffer.from(b).toString('hex')

  function checkExif(tags: Record<string, unknown>) {
    expect(tags).toMatchObject({ 33434: 0.004, 33437: 2.8, 34855: 400, 36867: '2026:12:24 17:05:09', 36881: '+01:00', 37386: 50, 40961: 65535, 42036: exif.lens })
  }

  const cases = [
    { name: 'odd width, RGBA, 8 bit', bits: 8, width: 61, height: 47, channels: 4 },
    { name: 'two strips or blocks, 8 bit', bits: 8, width: 403, height: 300, channels: 3 },
    { name: 'odd width, 16 bit', bits: 16, width: 257, height: 300, channels: 3 },
    { name: 'RGBA, one pixel wide, 16 bit', bits: 16, width: 1, height: 5, channels: 4 },
  ] as const

  const tiffCases = [...cases, { name: 'floats beyond 0..1', bits: 32, width: 101, height: 250, channels: 4 } as const]
  for (const deflate of [false, true])
    // uncompressed files need one example per sample type only
    for (const t of deflate ? tiffCases : [cases[0], cases[2], tiffCases[4]])
      it(`TIFF ${t.name}${deflate ? ', deflate' : ''}`, async () => {
        const source = image(t.bits, t.width, t.height, t.channels, noise(t.bits))
        const path = await save('a.tif', await writeTiff(source, { ...meta(), deflate }))
        const got = python('tiff', path)
        expect(bytesOf(rgb(source)).equals(readFileSync(path + '.tifffile'))).toBe(true)
        expect(got.shape).toEqual([t.height, t.width, 3])
        expect(got.dtype).toBe(t.bits === 32 ? 'float32' : `uint${t.bits}`)
        expect(got.compression).toBe(deflate ? 8 : 1)
        expect(got.predictor).toBe(deflate && t.bits !== 32 ? 2 : 1)
        const rowsPerStrip = Math.floor((1 << 18) / (t.width * 3 * (t.bits / 8)))
        expect(got.strips).toBe(Math.ceil(t.height / rowsPerStrip))
        expect(got.icc).toBe(hex(srgb))
        expect([got.unit, got.resolution]).toEqual([2, [360, 1]])
        expect([got.make, got.model, got.software, got.date, got.description])
          .toEqual(['Canon', 'EOS R5', 'bromsilber 0.1.0', '2026:12:24 17:05:09', exif.description])
        expect(got.exif.ExposureTime).toEqual([1, 250])
        expect(got.exif.LensModel).toBe(exif.lens)
        if (t.bits === 32) return
        // Pillow keeps the upper byte of 16 bit colour.
        const high = Uint8Array.from(rgb(source), v => (t.bits === 16 ? v >> 8 : v))
        expect(bytesOf(high).equals(readFileSync(path + '.pillow'))).toBe(true)
        expect(got.pillow.size).toEqual([t.width, t.height])
        expect(got.pillow.icc).toBe(hex(srgb))
        expect(got.pillow.dpi).toEqual([360, 360])
        checkExif(got.pillow.exif)
      })

  for (const t of cases)
    it(`PNG ${t.name}`, async () => {
      const source = image(t.bits, t.width, t.height, t.channels, noise(t.bits))
      const path = await save('a.png', await writePng(source, { ...meta(), text: { Title: 'Kodak Portra', Comment: 'Körnung – 粒' } }))
      const got = python('png', path)
      expect(bytesOf(rgb(source)).equals(readFileSync(path + '.own'))).toBe(true)
      const high = Uint8Array.from(rgb(source), v => (t.bits === 16 ? v >> 8 : v))
      expect(bytesOf(high).equals(readFileSync(path + '.pillow'))).toBe(true)
      expect(got.pillow.icc).toBe(hex(srgb))
      expect(got.pillow.dpi[0]).toBeCloseTo(360, 1)
      expect(got.pillow.text).toMatchObject({ Software: 'bromsilber 0.1.0', Title: 'Kodak Portra', Comment: 'Körnung – 粒' })
      expect(got.chunks.slice(0, 4)).toEqual(['IHDR', 'iCCP', 'pHYs', 'eXIf'])
      expect(got.chunks.at(-1)).toBe('IEND')
      checkExif(got.pillow.exif)
    })

  it('TIFF and PNG keep a 16 bit gradient with every value and compress smooth images', async () => {
    const source = image(16, 256, 256, 3, (i, c) => (c === 0 ? i : c === 1 ? 65535 - i : (i * 257) & 0xffff))
    const tif = await writeTiff(source, { deflate: true })
    const png = await writePng(source)
    const tifPath = await save('g.tif', tif)
    const pngPath = await save('g.png', png)
    python('tiff', tifPath)
    const got = python('png', pngPath)
    expect(bytesOf(source.data).equals(readFileSync(tifPath + '.tifffile'))).toBe(true)
    expect(bytesOf(source.data).equals(readFileSync(pngPath + '.own'))).toBe(true)
    expect(got.filters.every((f: number) => f === 3 || f === 4)).toBe(true)
    expect(tif.size).toBeLessThan(source.data.byteLength / 20)
    expect(png.size).toBeLessThan(source.data.byteLength / 20)
  })

  it('PNG splits large image data into several IDAT chunks', async () => {
    const source = image(8, 800, 600, 3, noise(8))
    const path = await save('big.png', await writePng(source))
    expect(readFileSync(path).toString('latin1').match(/IDAT/g)!.length).toBeGreaterThan(1)
    python('pillow', path)
    expect(bytesOf(source.data).equals(readFileSync(path + '.pillow'))).toBe(true)
  })

  it('PNG refuses floats and both refuse wrong sizes', async () => {
    await expect(writePng(image(32, 2, 2, 3, () => 0))).rejects.toThrow('TIFF')
    const broken = { ...image(8, 4, 4, 3, () => 0), width: 5 }
    await expect(writePng(broken)).rejects.toThrow('does not match')
    await expect(writeTiff(broken)).rejects.toThrow('does not match')
  })

  /** A profile too large for one segment; only its bytes matter to the JPEG container. */
  const largeProfile = Uint8Array.from({ length: 200_000 }, (_, i) => noise(8)(i, 0))

  async function tag(existing: 'plain' | 'tagged', options: ExportMeta, endian = '<') {
    const input = join(dir, 'in.jpg')
    python('make-jpeg', input, existing, endian)
    const bytes = new Uint8Array(readFileSync(input))
    const before = python('pillow', input)
    const path = await save('out.jpg', writeJpeg(bytes, options))
    const after = python('pillow', path)
    // the picture data is untouched
    expect(readFileSync(path + '.pillow').equals(readFileSync(input + '.pillow'))).toBe(true)
    return { bytes, before, after, output: new Uint8Array(readFileSync(path)) }
  }

  it('JPEG gets profile, Exif and resolution', async () => {
    const { after, output } = await tag('plain', meta())
    expect(after.icc).toBe(hex(srgb))
    expect(after.dpi).toEqual([360, 360])
    expect(after.exif).toMatchObject({ 271: 'Canon', 272: 'EOS R5', 274: 1, 305: 'bromsilber 0.1.0' })
    checkExif(after.exif)
    expect([after.exif['40962'], after.exif['40963']]).toEqual([97, 63])
    expect([...output.subarray(0, 4)]).toEqual([0xff, 0xd8, 0xff, 0xe0])
  })

  it('JPEG splits a large profile into segments', async () => {
    const { after } = await tag('plain', { icc: largeProfile })
    expect(after.icc).toBe(hex(largeProfile))
  })

  it('JPEG replaces the profile and Exif data of the encoder', async () => {
    const { before, after, output } = await tag('tagged', meta())
    expect(before.icc).not.toBe(hex(srgb))
    expect(after.icc).toBe(hex(srgb))
    expect(after.exif['272']).toBe('EOS R5')
    const text = Buffer.from(output).toString('latin1')
    expect(text.match(/Exif\0\0/g)).toHaveLength(1)
    expect(text.match(/ICC_PROFILE\0/g)).toHaveLength(1)
    expect(text).not.toContain('Old model')
  })

  it('JPEG keeps what is not given, but no other resolution than the one asked for', async () => {
    // the encoder's Exif data says 72 per centimetre, in big-endian
    const { before, after } = await tag('tagged', { dpi: 254 }, '>')
    expect(before.exif).toMatchObject({ 282: 72, 296: 3 })
    expect(after.icc).toBe(before.icc)
    expect(after.dpi).toEqual([254, 254])
    expect(after.exif).toEqual({ ...before.exif, 282: 254, 283: 254, 296: 2 })
  })

  for (const endian of ['<', '>'])
    it(`reads the Exif data of a JPEG written by Pillow, byte order ${endian}`, async () => {
      const input = join(dir, 'pil.jpg')
      python('make-jpeg', input, 'tagged', endian)
      expect(readJpegExif(new Uint8Array(readFileSync(input)))).toEqual({
        make: 'Maker', model: 'Old model', orientation: 6, lens: 'Old lens', iso: 400, shutterS: expect.closeTo(0.004, 6),
        aperture: expect.closeTo(2.8, 5), focalLengthMm: 50, takenAt: '2025-03-04T05:06:07',
      })
    })

  it('JPEG reading copes with files without Exif and with damage', async () => {
    const input = join(dir, 'plain.jpg')
    python('make-jpeg', input, 'plain')
    const bytes = new Uint8Array(readFileSync(input))
    expect(readJpegExif(bytes)).toBeUndefined()
    expect(readJpegExif(bytes.subarray(0, 30))).toBeUndefined()
    expect(() => writeJpeg(bytes.subarray(0, 30), {})).toThrow('Damaged')
    expect(() => writeJpeg(new Uint8Array([0x89, 0x50]), {})).toThrow('Not a JPEG')
    // the first part of a file is enough to read its Exif data
    python('make-jpeg', input, 'tagged', '<')
    expect(readJpegExif(new Uint8Array(readFileSync(input)).subarray(0, 600))?.make).toBe('Maker')
  })
})
