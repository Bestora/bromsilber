/**
 * From a photo to the file for the printer, through the public interface only: layout → compose → PDF. The PDF is
 * read back and its pixels are looked up where they end up on the paper, after the printer's borderless enlargement,
 * so sizes are checked in millimetres one could measure with a ruler.
 */
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import type { OutputImage } from '@bromsilber/engine/types/image'
import { builtInProfiles, composePage, layoutPage, type LayoutOptions, makePdf, medium, type Medium } from '../src/index.ts'

type Rgb = [number, number, number]
const RED: Rgb = [200, 40, 40]
const GREEN: Rgb = [40, 160, 60]
const BLUE: Rgb = [40, 60, 190]
const YELLOW: Rgb = [230, 200, 40]
const MM_PER_POINT = 25.4 / 72

/** A 3:2 landscape photo in four flat quadrants, so that every turn and mirroring can be told apart. */
function photo(): OutputImage {
  const width = 1800
  const height = 1200
  const data = new Uint8ClampedArray(width * height * 3)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const colour = y < height / 2 ? (x < width / 2 ? RED : GREEN) : x < width / 2 ? BLUE : YELLOW
      data.set(colour, (y * width + x) * 3)
    }
  }
  return { width, height, channels: 3, data, colorSpace: 'srgb' }
}

/** What an independent reader finds on the single page of the file. */
async function readPdf(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  expect(doc.getPageCount()).toBe(1)
  const page = doc.getPage(0)

  const xObjects = page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
  expect(xObjects.keys()).toHaveLength(1)
  const image = xObjects.lookup(xObjects.keys()[0]!) as PDFRawStream
  const entry = (name: string) => Number(String(image.dict.get(PDFName.of(name))))
  const space = image.dict.lookup(PDFName.of('ColorSpace'), PDFArray)
  const profile = space.lookup(1) as PDFRawStream

  const contents = page.node.Contents() as PDFArray
  const operators = Array.from({ length: contents.size() }, (_, i) =>
    Buffer.from(decodePDFRawStream(contents.lookup(i) as PDFRawStream).decode()).toString('latin1')).join('\n')
  const [a, b, c, d, e, f] = /([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) cm/.exec(operators)!.slice(1).map(Number)
  expect([b, c]).toEqual([0, 0])

  const pageMm = [page.getWidth() * MM_PER_POINT, page.getHeight() * MM_PER_POINT] as const
  return {
    pageMm,
    /** Where the picture lies, from the top left corner of the page. */
    areaMm: [e! * MM_PER_POINT, pageMm[1] - (f! + d!) * MM_PER_POINT, a! * MM_PER_POINT, d! * MM_PER_POINT],
    width: entry('Width'),
    height: entry('Height'),
    pixels: Buffer.from(decodePDFRawStream(image).decode()),
    profile: Buffer.from(decodePDFRawStream(profile).decode()),
  }
}

/**
 * The print in the hand. `u`, `v` are millimetres on the print as one looks at it. The printer enlarges a borderless
 * file evenly until it covers the paper plus its overscan; a landscape print lies a quarter turned on the paper.
 */
function printed(pdf: Awaited<ReturnType<typeof readPdf>>, m: Medium, landscape: boolean) {
  const { left, right, top, bottom } = m.overscanMm
  const grow = m.borderless ? Math.max((m.widthMm + left + right) / m.widthMm, (m.printHeightMm + top + bottom) / m.printHeightMm) : 1
  const width = m.widthMm * grow
  const height = m.printHeightMm * grow
  const x0 = (m.widthMm + right - left - width) / 2
  const y0 = (m.printHeightMm + bottom - top - height) / 2
  return (u: number, v: number): Rgb => {
    const [x, y] = landscape ? [m.widthMm - v, u] : [u, v]
    const px = Math.floor(((x - x0) / width) * pdf.width)
    const py = Math.floor(((y - y0) / height) * pdf.height)
    const at = (py * pdf.width + px) * 3
    return [pdf.pixels[at]!, pdf.pixels[at + 1]!, pdf.pixels[at + 2]!]
  }
}

const isWhite = (c: Rgb) => c.every((v) => v > 250)
const near = (got: Rgb, want: Rgb) => got.forEach((v, i) => expect(Math.abs(v - want[i]!)).toBeLessThanOrEqual(1))

/** Stretches `[from, to]` of a line in mm on which `hit` holds, sampled every 0.02 mm. */
function runs(length: number, hit: (at: number) => boolean): [number, number][] {
  const out: [number, number][] = []
  let start: number | undefined
  for (let i = 0; i * 0.02 < length; i++) {
    const at = i * 0.02 + 0.01
    if (hit(at)) start ??= at
    else if (start !== undefined) {
      out.push([start, at])
      start = undefined
    }
  }
  if (start !== undefined) out.push([start, length])
  return out
}

/** Millimetres within what one can see with a ruler (and above the pixel size of every printer here). */
function close(got: number[], want: number[]): void {
  expect(got).toHaveLength(want.length)
  got.forEach((v, i) => expect(Math.abs(v - want[i]!), `${got.map((n) => n.toFixed(2))} against ${want}`).toBeLessThan(0.15))
}

/** Each kind of layout without what `print` fills in. A plain `Omit` of the union would keep only the shared fields. */
type Setup<T = LayoutOptions> = T extends unknown ? Omit<T, 'medium' | 'pictures'> : never

/** The whole chain for one page, with the checks every printer shares. */
async function print(printerId: string, mediumId: string, options: Setup) {
  const m = medium(printerId, mediumId)
  const source = photo()
  const layout = layoutPage({ ...options, medium: m, pictures: [source] })
  const page = composePage(layout, [source])
  expect([page.width, page.height]).toEqual([m.pxWidth, m.pxHeight])

  const pdf = await readPdf(await makePdf([{ ...m, image: page, icc: builtInProfiles.srgb }]))
  close([...pdf.pageMm], [m.widthMm, m.heightMm])
  close(pdf.areaMm, [(m.widthMm - m.printWidthMm) / 2, (m.heightMm - m.printHeightMm) / 2, m.printWidthMm, m.printHeightMm])
  expect([pdf.width, pdf.height]).toEqual([m.pxWidth, m.pxHeight])
  expect(pdf.pixels.equals(Buffer.from(page.data.buffer)), 'the PDF holds the composed pixels unchanged').toBe(true)
  expect(pdf.profile.equals(builtInProfiles.srgb)).toBe(true)
  return { m, layout, pdf }
}

describe('photo to PDF', () => {
  it('SELPHY postcard with a 6 mm white border: the border is 6 mm on the trimmed card', async () => {
    const { m, layout, pdf } = await print('canon-selphy-cp1500', 'postcard', { border: { style: 'white', mm: 6 } })
    expect([layout.orientation, layout.widthMm, layout.heightMm]).toEqual(['landscape', 148, 100])
    const at = printed(pdf, m, true)

    // 3:2 inside 136 × 88 mm: the height limits, so 6 mm above and below and 8 mm at the sides.
    close(runs(148, (u) => !isWhite(at(u, 25))).flat(), [8, 140])
    close(runs(100, (v) => !isWhite(at(37, v))).flat(), [6, 94])
    near(at(41, 28), RED)
    near(at(107, 28), GREEN)
    near(at(41, 72), BLUE)
    near(at(107, 72), YELLOW)
  }, 30_000)

  it('Xiaomi 2 × 3 inch sticker, borderless: colour up to all four edges', async () => {
    const { m, layout, pdf } = await print('xiaomi-portable-photo-printer-1s', 'zink-2x3-sticker', { fit: 'fill' })
    expect([layout.orientation, layout.widthMm, layout.heightMm]).toEqual(['landscape', 76, 50])
    expect(layout.pictures[0]!.lost).toBeLessThan(0.03)
    // Also in the part of the file that the printer throws away: a misfed sheet must not show a white edge.
    for (let i = 0; i < pdf.pixels.length; i += 3) {
      if (isWhite([pdf.pixels[i]!, pdf.pixels[i + 1]!, pdf.pixels[i + 2]!])) throw new Error(`white pixel ${i / 3}`)
    }
    const at = printed(pdf, m, true)
    near(at(0.3, 0.3), RED)
    near(at(75.7, 0.3), GREEN)
    near(at(0.3, 49.7), BLUE)
    near(at(75.7, 49.7), YELLOW)
  }, 30_000)

  it('ET-8550 A4 with four 9 × 13 cm prints: crop marks are 90 and 130 mm apart on paper', async () => {
    const { m, layout, pdf } = await print('epson-et-8550', 'a4-glossy', {
      layout: 'grid', cell: { widthMm: 90, heightMm: 130 }, gapMm: 4, fit: 'fill', repeat: true,
    })
    expect([layout.orientation, layout.pictures.length, layout.warnings.filter((w) => w.includes('crop marks'))]).toEqual(['portrait', 4, []])
    const at = printed(pdf, m, false)

    // The block of 184 × 264 mm is centred: cuts at x = 13, 103, 107, 197 and y = 16.5, 146.5, 150.5, 280.5.
    const middle = ([from, to]: [number, number]) => (from + to) / 2
    const dark = (c: Rgb) => c.every((v) => v < 160)
    close(runs(210, (u) => dark(at(u, 14))).map(middle), [13, 103, 107, 197])
    close(runs(297, (v) => dark(at(10.5, v))).map(middle), [16.5, 146.5, 150.5, 280.5])
    // Each picture reaches 1 mm past its cut lines, so a slightly wrong cut shows no white.
    close(runs(210, (u) => !isWhite(at(u, 80))).flat(), [12, 104, 106, 198])

    // Landscape photo in upright cells: turned a quarter clockwise, the photo's top left is at the top right.
    for (const x of [13, 107]) {
      for (const y of [16.5, 150.5]) {
        near(at(x + 22, y + 32), BLUE)
        near(at(x + 68, y + 32), RED)
        near(at(x + 22, y + 98), YELLOW)
        near(at(x + 68, y + 98), GREEN)
      }
    }
  }, 40_000)
})
