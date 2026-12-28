import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream } from 'pdf-lib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { iccProfile } from '../../engine/src/color/icc.ts'
import { makePdf, type PdfPage } from '../src/pdf.ts'

// The files are checked by an independent reader, PyMuPDF. PY names a Python that has it (and Pillow).
const python = process.env.PY ?? 'python3'
const hasReader = (() => {
  try {
    execFileSync(python, ['-I', '-c', 'import pymupdf, PIL'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

const INSPECT = `
import sys, io, json, pymupdf
from PIL import Image
folder = sys.argv[2]
read = lambda name: open(folder + '/' + name, 'rb').read()
raw = read('pixels.rgb')

if sys.argv[1] == 'fixtures':
    Image.frombytes('RGB', (600, 900), raw).save(folder + '/photo.jpg', quality=95, progressive=True)
    # Four flat quadrants: every turn and mirroring gives a different picture.
    quadrants = Image.new('RGB', (240, 160))
    for box, colour in zip([(0, 0), (120, 0), (0, 80), (120, 80)], [(200, 30, 30), (30, 160, 30), (30, 30, 200), (220, 220, 220)]):
        quadrants.paste(colour, (*box, box[0] + 120, box[1] + 80))
    for orientation in range(1, 9):
        exif = Image.Exif()
        exif[0x0112] = orientation
        quadrants.save(f'{folder}/turn{orientation}.jpg', quality=95, exif=exif.tobytes(), restart_marker_blocks=4)
    sys.exit()

if sys.argv[1] == 'orientations':
    from PIL import ImageOps
    errors = []
    for orientation, page in enumerate(pymupdf.open(folder + '/out.pdf'), 1):
        want = ImageOps.exif_transpose(Image.open(f'{folder}/turn{orientation}.jpg'))
        shot = page.get_pixmap(dpi=254)
        got = Image.frombytes('RGB', (shot.width, shot.height), shot.samples).resize(want.size, Image.NEAREST)
        # Quadrant centres: clear of the edges, where JPEG and renderer may differ.
        points = [(want.width * x // 4, want.height * y // 4) for x in (1, 3) for y in (1, 3)]
        errors.append(max(abs(a - b) for p in points for a, b in zip(got.getpixel(p), want.getpixel(p))))
    print(json.dumps(errors))
    sys.exit()

doc = pymupdf.open(folder + '/out.pdf')
pt = 25.4 / 72
pages = []
for page in doc:
    info = page.get_image_info(xrefs=True)[0]
    xref = info['xref']
    space = doc.xref_get_key(xref, 'ColorSpace')[1]
    entry = {
        'page': [page.rect.width * pt, page.rect.height * pt],
        'box': [v * pt for v in info['bbox']],
        'pixels': [info['width'], info['height']],
        'dpi': [info['width'] / (info['bbox'][2] - info['bbox'][0]) * 72, info['height'] / (info['bbox'][3] - info['bbox'][1]) * 72],
        'space': space,
        'filter': doc.xref_get_key(xref, 'Filter')[1],
    }
    if 'ICCBased' in space:
        profile = int(space.split()[1])
        entry['icc'] = doc.xref_stream(profile) == read('srgb.icc')
        entry['iccXref'] = profile
    if entry['filter'] == '/DCTDecode':
        entry['same'] = doc.xref_stream_raw(xref) == read('photo.jpg')
    else:
        entry['same'] = doc.xref_stream(xref) == raw and pymupdf.Pixmap(doc, xref).samples == raw
        # Rendered at the print resolution every pixel must land on itself: catches flips, shifts and resampling.
        shot = page.get_pixmap(dpi=300)
        if [shot.width, shot.height] == entry['pixels']:
            entry['renderError'] = max(abs(a - b) for a, b in zip(shot.samples, raw))
    pages.append(entry)

catalog = doc.pdf_catalog()
print(json.dumps({
    'pages': pages,
    'metadata': doc.metadata,
    'printScaling': doc.xref_get_key(catalog, 'ViewerPreferences/PrintScaling')[1],
}))
`

/** 2 × 3 inch at 300 dpi: noise (grain is the worst case) with a red top left corner to show orientation. */
function testPixels(width = 600, height = 900): Uint8Array {
  const rgb = new Uint8Array(width * height * 3)
  let state = 1
  for (let i = 0; i < rgb.length; i++) {
    state = (Math.imul(state, 48271) >>> 0) % 2147483647
    rgb[i] = 40 + (state % 176)
  }
  for (let y = 0; y < 100; y++) for (let x = 0; x < 100; x++) rgb.set([255, 0, 0], (y * width + x) * 3)
  return rgb
}

const paper = { widthMm: 50.8, heightMm: 76.2 }
const image = { width: 600, height: 900, channels: 3 as const, data: testPixels() }

/** Just enough of an ICC header for the writer: size, colour space and signature. */
function fakeProfile(space: string): Uint8Array {
  const icc = new Uint8Array(132)
  icc.set(new TextEncoder().encode(space), 16)
  icc.set(new TextEncoder().encode('acsp'), 36)
  return icc
}

describe.skipIf(!hasReader)('makePdf, read back with PyMuPDF', () => {
  let folder: string
  const inspect = async (pages: PdfPage[]) => {
    writeFileSync(join(folder, 'out.pdf'), await makePdf(pages, { title: 'Test print', author: 'Tester', date: new Date('2026-01-02T03:04:05Z') }))
    return JSON.parse(execFileSync(python, ['-I', '-c', INSPECT, 'inspect', folder]).toString())
  }
  const file = (name: string) => new Uint8Array(readFileSync(join(folder, name)))

  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), 'bromsilber-pdf-'))
    writeFileSync(join(folder, 'pixels.rgb'), image.data)
    writeFileSync(join(folder, 'srgb.icc'), iccProfile('srgb'))
    execFileSync(python, ['-I', '-c', INSPECT, 'fixtures', folder])
  })
  afterAll(() => rmSync(folder, { recursive: true, force: true }))

  it('keeps paper size, resolution, profile and pixels exactly', async () => {
    const icc = file('srgb.icc')
    const result = await inspect([{ ...paper, image, icc }, { ...paper, image, icc }])
    expect(result.pages).toHaveLength(2)
    for (const page of result.pages) {
      expect(page.page[0]).toBeCloseTo(50.8, 4)
      expect(page.page[1]).toBeCloseTo(76.2, 4)
      for (const [i, value] of [0, 0, 50.8, 76.2].entries()) expect(page.box[i]).toBeCloseTo(value, 3)
      expect(page.pixels).toEqual([600, 900])
      expect(page.dpi[0]).toBeCloseTo(300, 2)
      expect(page.dpi[1]).toBeCloseTo(300, 2)
      expect(page.filter).toBe('/FlateDecode')
      expect(page.same).toBe(true)
      expect(page.icc).toBe(true)
      // Colour conversion by the renderer may round by a step or two.
      expect(page.renderError).toBeLessThanOrEqual(2)
    }
    expect(result.pages[0].iccXref).toBe(result.pages[1].iccXref)
    expect(result.printScaling).toBe('/None')
    expect(result.metadata).toMatchObject({ title: 'Test print', author: 'Tester', creator: 'bromsilber', creationDate: "D:20260102030405Z" })
  })

  it('stores a JPEG byte for byte and places it where asked, also beyond the page', async () => {
    const area = { xMm: -2, yMm: -3, widthMm: 104, heightMm: 156 }
    const result = await inspect([{ widthMm: 100, heightMm: 148, image: { jpeg: file('photo.jpg') }, icc: file('srgb.icc'), area }])
    const [page] = result.pages
    for (const [i, value] of [-2, -3, 102, 153].entries()) expect(page.box[i]).toBeCloseTo(value, 3)
    expect(page.page[0]).toBeCloseTo(100, 4)
    expect(page.pixels).toEqual([600, 900])
    expect(page.filter).toBe('/DCTDecode')
    expect(page.same).toBe(true)
  })

  it('turns a JPEG as its Exif orientation says', async () => {
    const pages = [1, 2, 3, 4, 5, 6, 7, 8].map((orientation): PdfPage => {
      // 240 × 160 pixels at 254 dpi, so 10 pixels per millimetre.
      const [widthMm, heightMm] = orientation > 4 ? [16, 24] : [24, 16]
      return { widthMm, heightMm, image: { jpeg: file(`turn${orientation}.jpg`) }, icc: null }
    })
    writeFileSync(join(folder, 'out.pdf'), await makePdf(pages))
    const errors: number[] = JSON.parse(execFileSync(python, ['-I', '-c', INSPECT, 'orientations', folder]).toString())
    expect(errors).toHaveLength(8)
    for (const error of errors) expect(error).toBeLessThanOrEqual(3)
  })

  it('refuses a JPEG that is cut short and leaves out what follows the picture', async () => {
    const jpeg = file('photo.jpg')
    const area = { widthMm: 50.8, heightMm: 76.2, icc: null }
    for (const length of [jpeg.length - 2, jpeg.length >> 1, 700]) {
      await expect(makePdf([{ ...area, image: { jpeg: jpeg.subarray(0, length) } }])).rejects.toThrow(/cut short|frame header/)
    }
    // As a motion photo does: a video behind the picture.
    const motion = new Uint8Array(jpeg.length + 5000).fill(0xd9)
    motion.set(jpeg)
    const [page] = (await inspect([{ ...area, image: { jpeg: motion } }])).pages
    expect(page.same).toBe(true)
  })

  it('centres the printed size of a bordered medium at its true size', async () => {
    const medium = { widthMm: 100, heightMm: 148, printWidthMm: 50.8, printHeightMm: 76.2 }
    const [page] = (await inspect([{ ...medium, image, icc: file('srgb.icc') }])).pages
    for (const [i, value] of [24.6, 35.9, 75.4, 112.1].entries()) expect(page.box[i]).toBeCloseTo(value, 3)
    expect(page.dpi[0]).toBeCloseTo(300, 2)
  })

  it('writes untagged device values when there is no profile', async () => {
    const result = await inspect([{ ...paper, image, icc: null }])
    expect(result.pages[0].space).toBe('/DeviceRGB')
    expect(result.pages[0].same).toBe(true)
  })
})

describe('makePdf', () => {
  const page: PdfPage = { ...paper, image, icc: null }

  it('lays transparency on white paper', async () => {
    const data = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0])
    const bytes = await makePdf([{ widthMm: 2, heightMm: 1, image: { width: 2, height: 1, channels: 4, data }, icc: null }])
    const doc = await PDFDocument.load(bytes)
    const streams = doc.context.enumerateIndirectObjects().map(([, object]) => object).filter((object) => object instanceof PDFRawStream)
    const picture = streams.find((stream) => stream.dict.toString().includes('/Image'))!
    expect([...decodePDFRawStream(picture).decode()]).toEqual([255, 0, 0, 255, 255, 255])
  })

  it('refuses empty and impossible pictures', async () => {
    const raw = (width: number, height: number, channels: number, samples: number) =>
      makePdf([{ ...page, image: { width, height, channels: channels as 3, data: new Uint8Array(samples) } }])
    // A zero-size crop.
    await expect(raw(0, 0, 3, 0)).rejects.toThrow(/whole number of pixels/)
    await expect(raw(2.5, 2, 3, 15)).rejects.toThrow(/whole number of pixels/)
    await expect(raw(2, 3, 1, 6)).rejects.toThrow(/RGB or RGBA/)
    await expect(makePdf([{ ...page, area: { xMm: Number.NaN, yMm: 0, widthMm: 50.8, heightMm: 76.2 } }])).rejects.toThrow(/position/)
    const cut = fakeProfile('RGB ')
    cut.set([0, 0, 4, 0])
    await expect(makePdf([{ ...page, icc: cut }])).rejects.toThrow(/cut short/)
  })

  it('refuses input that would print wrong', async () => {
    const fails = (change: Partial<PdfPage>, message: RegExp) => expect(makePdf([{ ...page, ...change }])).rejects.toThrow(message)
    await expect(makePdf([])).rejects.toThrow(/at least one page/)
    await fails({ widthMm: 0 }, /positive/)
    await fails({ widthMm: 76.2, heightMm: 50.8 }, /distorted/)
    await fails({ image: { ...image, data: new Uint16Array(image.data.length) } }, /8 bit/)
    await fails({ image: { ...image, data: new Uint8Array(3) } }, /samples/)
    await fails({ icc: new Uint8Array(200) }, /Not an ICC/)
    await fails({ icc: fakeProfile('CMYK') }, /CMYK/)
    await fails({ icc: fakeProfile('GRAY') }, /1 channels, the picture 3/)
    await fails({ image: { jpeg: new Uint8Array([1, 2, 3]) } }, /Not a JPEG/)
    await fails({ image: { jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) } }, /frame header/)
    // 12 bit extended JPEG header.
    await fails({ image: { jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xc1, 0, 17, 12, 0, 8, 0, 8, 3, 0, 0]) } }, /8 bit JPEG/)
  })
})

describe('printed area off centre', () => {
  it('starts printTopMm below the top edge', async () => {
    const image = { width: 204, height: 274, channels: 3 as const, data: new Uint8Array(204 * 274 * 3) }
    const bytes = await makePdf([{ widthMm: 210, heightMm: 297, printWidthMm: 204, printHeightMm: 274, printTopMm: 3, image, icc: null }])
    const doc = await PDFDocument.load(bytes)
    const content = doc.getPage(0).node.Contents() as PDFArray
    const stream = content.lookup(0) as PDFRawStream
    const text = new TextDecoder().decode(decodePDFRawStream(stream).decode())
    // PDF counts from the bottom: 297 − 3 − 274 = 20 mm stay blank there.
    const [, , , , , f] = /([\d. -]+) cm/.exec(text)![1]!.split(' ').map(Number)
    expect((f! * 25.4) / 72).toBeCloseTo(20, 2)
  })
})
