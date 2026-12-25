// A print-ready PDF: the page is the paper, the picture sits on it at an exact size, and its colour space is
// stated by an embedded ICC profile. Nothing is resampled or re-encoded on the way, so what the printer driver
// receives are the numbers the caller computed.

import { concatTransformationMatrix, drawObject, Duplex, PDFDocument, popGraphicsState, PrintScaling, pushGraphicsState } from 'pdf-lib'
import type { PDFContext, PDFRef } from 'pdf-lib'
import type { PaperSize } from './printers.ts'

/**
 * 8 bit pixels (stored lossless) or a finished JPEG (encode it with quality 95 or better). The JPEG is not
 * re-encoded: it is turned as its Exif orientation says, and whatever follows its end marker is left out.
 */
export type PdfImage =
  | { width: number; height: number; channels: 3 | 4; data: Uint8Array | Uint8ClampedArray | Uint16Array | Float32Array }
  | { jpeg: Uint8Array }

/** Rectangle on the page in mm, from the top left corner. */
export interface PdfArea {
  xMm: number
  yMm: number
  widthMm: number
  heightMm: number
}

/** The page is the paper, so a `Medium` can be spread into it. */
export interface PdfPage extends PaperSize {
  image: PdfImage
  /**
   * ICC profile of the space the pixels are in (RGB or grey). `null` writes untagged device values, for
   * calibration charts that must reach a driver with colour management switched off.
   */
  icc: Uint8Array | null
  /** Where the picture lies. Default: the printed size, centred. May reach beyond the page (bleed). */
  area?: PdfArea
}

export interface PdfInfo {
  title?: string
  author?: string
  subject?: string
  /** Creation date; default now. */
  date?: Date
}

const POINTS_PER_MM = 72 / 25.4
/** Largest difference between horizontal and vertical resolution that rounding to whole pixels can explain. */
const MAX_STRETCH = 0.02

export async function makePdf(pages: PdfPage[], info: PdfInfo = {}): Promise<Uint8Array> {
  if (pages.length === 0) throw new Error('A PDF needs at least one page.')
  const doc = await PDFDocument.create({ updateMetadata: false })
  describe(doc, info)

  // Pages usually share one profile; store it once.
  const profiles = new Map<Uint8Array, PDFRef>()
  for (const page of pages) {
    const { widthMm, heightMm, icc } = page
    const area = page.area ?? centred(page)
    checkSizes(widthMm, heightMm, area.widthMm, area.heightMm)
    if (!Number.isFinite(area.xMm) || !Number.isFinite(area.yMm)) throw new Error('The picture position must be given in millimetres.')

    const image = await encode(page.image)
    // A quarter turn swaps the sides of the picture as it is seen.
    const seen = image.orientation > 4 ? { width: image.height, height: image.width } : image
    checkStretch(seen, area)

    let colorSpace: string | (string | PDFRef)[] = image.components === 1 ? 'DeviceGray' : 'DeviceRGB'
    if (icc) {
      const components = profileComponents(icc)
      if (components !== image.components) throw new Error(`The ICC profile has ${components} channels, the picture ${image.components}.`)
      let ref = profiles.get(icc)
      if (!ref) profiles.set(icc, (ref = embedProfile(doc.context, icc, components)))
      colorSpace = ['ICCBased', ref]
    }

    const xObject = doc.context.register(doc.context.stream(image.bytes, {
      Type: 'XObject',
      Subtype: 'Image',
      Width: image.width,
      Height: image.height,
      ColorSpace: colorSpace,
      BitsPerComponent: 8,
      Filter: image.filter,
      // A viewer must not smooth the pixels: grain is what the picture is made of.
      Interpolate: false,
    }))

    const sheet = doc.addPage([widthMm * POINTS_PER_MM, heightMm * POINTS_PER_MM])
    const name = sheet.node.newXObject('Picture', xObject)
    const w = area.widthMm * POINTS_PER_MM
    const h = area.heightMm * POINTS_PER_MM
    const [a, b, c, d, e, f] = ORIENTATIONS[image.orientation - 1]!
    sheet.pushOperators(
      pushGraphicsState(),
      // PDF counts from the bottom left corner.
      concatTransformationMatrix(a * w, b * h, c * w, d * h,
        area.xMm * POINTS_PER_MM + e * w, (heightMm - area.yMm - area.heightMm) * POINTS_PER_MM + f * h),
      drawObject(name),
      popGraphicsState(),
    )
  }
  return doc.save()
}

function centred({ widthMm, heightMm, printWidthMm = widthMm, printHeightMm = heightMm }: PdfPage): PdfArea {
  return { xMm: (widthMm - printWidthMm) / 2, yMm: (heightMm - printHeightMm) / 2, widthMm: printWidthMm, heightMm: printHeightMm }
}

function describe(doc: PDFDocument, info: PdfInfo): void {
  const date = info.date ?? new Date()
  doc.setTitle(info.title ?? 'bromsilber print', { showInWindowTitleBar: true })
  if (info.author) doc.setAuthor(info.author)
  if (info.subject) doc.setSubject(info.subject)
  doc.setCreator('bromsilber')
  doc.setProducer('bromsilber (pdf-lib)')
  doc.setCreationDate(date)
  doc.setModificationDate(date)

  // "Fit to page" in the print dialog would undo the exact size; readers that honour this preselect 100 %.
  const preferences = doc.catalog.getOrCreateViewerPreferences()
  preferences.setPrintScaling(PrintScaling.None)
  preferences.setPickTrayByPDFSize(true)
  preferences.setDuplex(Duplex.Simplex)
}

interface Encoded {
  width: number
  height: number
  components: number
  /** Exif orientation 1..8 of the stored pixels. */
  orientation: number
  bytes: Uint8Array
  filter: 'FlateDecode' | 'DCTDecode'
}

/** For Exif orientations 1..8: the matrix that brings the stored picture upright within the unit square (y up). */
const ORIENTATIONS: readonly (readonly [number, number, number, number, number, number])[] = [
  [1, 0, 0, 1, 0, 0], [-1, 0, 0, 1, 1, 0], [-1, 0, 0, -1, 1, 1], [1, 0, 0, -1, 0, 1],
  [0, -1, -1, 0, 1, 1], [0, -1, 1, 0, 0, 1], [0, 1, 1, 0, 0, 0], [0, 1, -1, 0, 1, 0],
]

async function encode(image: PdfImage): Promise<Encoded> {
  if ('jpeg' in image) return { ...readJpeg(image.jpeg), filter: 'DCTDecode' }

  const { width, height, channels, data } = image
  // An empty crop would otherwise pass every later check and give a broken file.
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error(`A picture needs a whole number of pixels on each side, not ${width} × ${height}.`)
  }
  if (channels !== 3 && channels !== 4) throw new Error(`PDF pages take RGB or RGBA pixels, not ${channels} channels.`)
  if (data instanceof Uint16Array || data instanceof Float32Array) throw new Error('PDF pages take 8 bit pixels; convert the picture first.')
  if (data.length !== width * height * channels) throw new Error(`Expected ${width * height * channels} samples for ${width} × ${height}, got ${data.length}.`)
  const rgb = channels === 3 ? data : flattenOnWhite(data)
  return { width, height, components: 3, orientation: 1, bytes: await deflate(rgb), filter: 'FlateDecode' }
}

/** Transparent parts stay unprinted, that is, white paper. */
function flattenOnWhite(rgba: Uint8Array | Uint8ClampedArray): Uint8Array {
  const rgb = new Uint8Array((rgba.length / 4) * 3)
  for (let i = 0, o = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3]! / 255
    for (let c = 0; c < 3; c++) rgb[o++] = Math.round(rgba[i + c]! * alpha + 255 * (1 - alpha))
  }
  return rgb
}

/** zlib stream as FlateDecode wants it, compressed natively (a large print is around 100 MB of pixels). */
async function deflate(bytes: Uint8Array | Uint8ClampedArray): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/**
 * Walks through the JPEG up to its end marker. A file cut short would print with a grey lower part, and a
 * phone's motion photo would carry its video into the PDF, so both have to be noticed here.
 */
function readJpeg(jpeg: Uint8Array): { width: number; height: number; components: number; orientation: number; bytes: Uint8Array } {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('Not a JPEG file.')
  const u16 = (at: number) => (jpeg[at]! << 8) | jpeg[at + 1]!
  let frame: { width: number; height: number; components: number } | undefined
  let orientation = 1
  let at = 2
  while (at + 1 < jpeg.length && jpeg[at] === 0xff) {
    const marker = jpeg[at + 1]!
    if (marker === 0xff) {
      at++ // fill byte
      continue
    }
    if (marker === 0xd9) {
      if (!frame) break
      return { ...frame, orientation, bytes: jpeg.subarray(0, at + 2) }
    }
    if (at + 3 >= jpeg.length) break
    const next = at + 2 + u16(at + 2)
    // SOF0..SOF15, without DHT (c4), JPG (c8) and DAC (cc), which share the range.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (marker > 0xc2 || jpeg[at + 4] !== 8) throw new Error('Only baseline and progressive 8 bit JPEG can go into a PDF.')
      if (at + 9 >= jpeg.length) break
      const components = jpeg[at + 9]!
      if (components !== 1 && components !== 3) throw new Error(`JPEG with ${components} channels; only RGB and grey are supported.`)
      frame = { height: u16(at + 5), width: u16(at + 7), components }
      if (!frame.width || !frame.height) throw new Error('This JPEG does not state its size in the frame header.')
    }
    if (marker === 0xe1) orientation = exifOrientation(jpeg.subarray(at + 4, next)) ?? orientation
    at = marker === 0xda ? afterScan(jpeg, next) : next
  }
  if (!frame) throw new Error('This JPEG has no readable frame header.')
  throw new Error('This JPEG is cut short; its end is missing.')
}

/** Position of the marker that follows the compressed data of a scan. */
function afterScan(jpeg: Uint8Array, from: number): number {
  for (let at = jpeg.indexOf(0xff, from); at >= 0; at = jpeg.indexOf(0xff, at + 1)) {
    const next = jpeg[at + 1]
    // ff 00 is a data byte, ff d0..d7 restart the coder, ff ff is padding.
    if (next !== undefined && next !== 0 && next !== 0xff && (next < 0xd0 || next > 0xd7)) return at
  }
  return jpeg.length
}

/** The orientation tag of an Exif segment, if it has a valid one. */
function exifOrientation(segment: Uint8Array): number | undefined {
  if (segment.length < 14 || String.fromCharCode(...segment.subarray(0, 4)) !== 'Exif') return undefined
  // A TIFF header follows "Exif\0\0".
  const tiff = new DataView(segment.buffer, segment.byteOffset + 6, segment.length - 6)
  const little = tiff.getUint16(0) === 0x4949
  const directory = tiff.getUint32(4, little)
  if (directory + 2 > tiff.byteLength) return undefined
  const count = tiff.getUint16(directory, little)
  for (let at = directory + 2; at < directory + 2 + 12 * count && at + 12 <= tiff.byteLength; at += 12) {
    if (tiff.getUint16(at, little) !== 0x0112) continue
    const value = tiff.getUint16(at + 8, little)
    return value >= 1 && value <= 8 ? value : undefined
  }
  return undefined
}

/** Channel count from the data colour space in the ICC header (bytes 16..19; "acsp" at 36 marks a profile). */
function profileComponents(icc: Uint8Array): number {
  const tag = (at: number) => String.fromCharCode(...icc.subarray(at, at + 4))
  if (icc.length < 128 || tag(36) !== 'acsp') throw new Error('Not an ICC profile.')
  // The header states the length of the profile; less than that means a download or copy broke off.
  if (new DataView(icc.buffer, icc.byteOffset).getUint32(0) > icc.length) throw new Error('This ICC profile is cut short.')
  if (tag(16) === 'RGB ') return 3
  if (tag(16) === 'GRAY') return 1
  throw new Error(`Unsupported ICC colour space "${tag(16).trim()}"; only RGB and grey profiles work here.`)
}

function embedProfile(context: PDFContext, icc: Uint8Array, components: number): PDFRef {
  // Alternate is what a reader uses if it cannot interpret the profile.
  return context.register(context.flateStream(icc, { N: components, Alternate: components === 1 ? 'DeviceGray' : 'DeviceRGB' }))
}

function checkSizes(...mm: number[]): void {
  if (!mm.every((v) => Number.isFinite(v) && v > 0)) throw new Error('Page and picture sizes must be positive numbers of millimetres.')
}

function checkStretch(image: { width: number; height: number }, area: PdfArea): void {
  const x = image.width / area.widthMm
  const y = image.height / area.heightMm
  if (Math.abs(x / y - 1) > MAX_STRETCH) {
    throw new Error(`A ${image.width} × ${image.height} picture would be distorted on ${area.widthMm} × ${area.heightMm} mm; crop or rotate it first.`)
  }
}
