import { describe, expect, it } from 'vitest'
import type { OutputImage } from '@bromsilber/engine/types/image'
import { composePage, composeStrips, pageSize, sharpening } from '../src/compose.ts'
import { layoutPage } from '../src/layout.ts'
import { customMedium, medium, PRINTERS } from '../src/printers.ts'

type Rgb = [number, number, number]
function picture(width: number, height: number, colour: (x: number, y: number) => Rgb, deep = false): OutputImage {
  const data = deep ? new Uint16Array(width * height * 3) : new Uint8ClampedArray(width * height * 3)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(colour(x, y), (y * width + x) * 3)
  return { width, height, channels: 3, data, colorSpace: 'srgb' }
}
const flat = (width: number, height: number, rgb: Rgb) => picture(width, height, () => rgb)
const at = (image: OutputImage, x: number, y: number) => Array.from(image.data.subarray((y * image.width + x) * image.channels, (y * image.width + x) * image.channels + 3))
/** A page with one pixel per millimetre times `perMm`, no margins: the picture maps 1:1 when its size matches. */
const paper = (widthMm: number, heightMm: number, perMm = 1) => customMedium({ widthMm, heightMm, dpi: 25.4 * perMm })

describe('page size', () => {
  const media = PRINTERS.flatMap((p) => p.media.map((m) => ({ id: `${p.id}/${m.id}`, m })))

  it.each(media)('$id starts a page of its pixel size', ({ m }) => {
    const source = flat(30, 20, [40, 90, 160])
    const layout = layoutPage({ medium: m, pictures: [source], border: { style: 'white', mm: 2 } })
    // Rendering every page whole would take minutes: the first strip shows the width, pageSize the height (whole pages follow below).
    const strip = composeStrips(layout, [source], {}, 4).next().value!
    expect(pageSize(m)).toEqual({ width: m.pxWidth, height: m.pxHeight })
    expect(strip.image.width).toBe(m.pxWidth)
    expect(strip.image.data.length).toBe(m.pxWidth * 4 * 3)
  })

  it('renders a whole postcard and doubles the raster on request', () => {
    const m = medium('canon-selphy-cp1500', 'postcard')
    const source = flat(30, 20, [40, 90, 160])
    const page = composePage(layoutPage({ medium: m, pictures: [source] }), [source])
    expect([page.width, page.height, page.data.length]).toEqual([1181, 1748, 1181 * 1748 * 3])
    expect(pageSize(medium('epson-et-8550', '10x15-glossy'), 720)).toEqual({ width: 2880, height: 4320 })
  })

  it('renders A3+ at 360 ppi strip by strip', () => {
    const m = medium('epson-et-8550', 'a3plus-luster')
    const source = picture(600, 400, (x, y) => [x % 256, y % 256, 128])
    const layout = layoutPage({ medium: m, pictures: [source], border: { style: 'white', mm: 15 } })
    let rows = 0
    let largest = 0
    for (const strip of composeStrips(layout, [source])) {
      rows += strip.image.height
      largest = Math.max(largest, strip.image.data.length)
    }
    expect(rows).toBe(6846)
    expect(largest).toBe(4663 * 256 * 3)
  })
})

describe('resampling', () => {
  it('copies pixels unchanged at 1:1', () => {
    const source = picture(40, 30, (x, y) => [x * 6, y * 8, (x * y) % 256])
    const layout = layoutPage({ medium: paper(40, 30), pictures: [source] })
    expect(layout.orientation).toBe('landscape')
    expect(composePage(layout, [source]).data).toEqual(source.data)
  })

  it('averages in linear light when shrinking', () => {
    const checker = picture(200, 200, (x, y) => (x + y) % 2 ? [255, 255, 255] : [0, 0, 0])
    const page = composePage(layoutPage({ medium: paper(50, 50), pictures: [checker] }), [checker])
    // Half the light is 188 in sRGB, not 128.
    expect(at(page, 25, 25)).toEqual([188, 188, 188])
  })

  it.each(['lanczos', 'mitchell'] as const)('keeps flat areas flat and edges in place when enlarging (%s)', (enlarge) => {
    const half = picture(10, 10, (x) => x < 5 ? [60, 60, 60] : [200, 200, 200])
    const page = composePage(layoutPage({ medium: paper(100, 100), pictures: [half] }), [half], { enlarge })
    expect(at(page, 5, 50)).toEqual([60, 60, 60])
    expect(at(page, 95, 50)).toEqual([200, 200, 200])
    expect(page.data[(50 * 100 + 49) * 3]).toBeLessThan(page.data[(50 * 100 + 50) * 3]!)
  })

  it('writes 16 bit and RGBA and keeps the colour space', () => {
    const source = { ...picture(20, 20, (x) => [x, 1000 + x, 65535], true), colorSpace: 'display-p3' as const }
    const page = composePage(layoutPage({ medium: paper(20, 20), pictures: [source] }), [source], { bitDepth: 16, channels: 4 })
    expect(page.colorSpace).toBe('display-p3')
    for (let x = 0; x < 20; x++) {
      const [r, g, b] = at(page, x, 3) as Rgb
      expect(Math.abs(r - x)).toBeLessThanOrEqual(1)
      expect(Math.abs(g - 1000 - x)).toBeLessThanOrEqual(1)
      expect(b).toBe(65535)
      expect(page.data[(3 * 20 + x) * 4 + 3]).toBe(65535)
    }
  })

  it('gives edge print the same colour in a wide space', () => {
    const source = { ...flat(10, 10, [0, 0, 0]), colorSpace: 'prophoto' as const }
    const layout = layoutPage({ medium: paper(10, 10), pictures: [source] })
    layout.elements = [{ type: 'rect', rect: { x: 0, y: 0, width: 10, height: 10 }, colour: [228, 146, 58] }]
    // sRGB (228, 146, 58) written in ProPhoto is far less saturated as numbers.
    const [r, g, b] = at(composePage(layout, [source]), 5, 5) as Rgb
    expect(r).toBeLessThan(200)
    expect(g).toBeGreaterThan(110)
    expect(b).toBeGreaterThan(50)
  })

  it('refuses mixed or non-RGB colour spaces', () => {
    const a = flat(4, 4, [1, 2, 3])
    const b = { ...a, colorSpace: 'adobe-rgb' as const }
    const layout = layoutPage({ layout: 'grid', medium: paper(100, 100), pictures: [a, b], cell: { widthMm: 30, heightMm: 30 }, repeat: false })
    expect(() => composePage(layout, [a, b])).toThrow(/same colour space/)
    expect(() => composePage(layoutPage({ medium: paper(10, 10), pictures: [a] }), [{ ...a, colorSpace: 'xyz-d50' }])).toThrow(/RGB/)
  })
})

describe('geometry in pixels', () => {
  it('turns the file, not the print, for landscape pages', () => {
    // Red top left, green top right, blue bottom left.
    const source = picture(60, 40, (x, y) => y < 20 ? (x < 30 ? [255, 0, 0] : [0, 255, 0]) : [0, 0, 255])
    const page = composePage(layoutPage({ medium: paper(40, 60), pictures: [source] }), [source])
    expect([page.width, page.height]).toEqual([40, 60])
    // Turned clockwise: the top left of the print is at the top right of the file.
    expect(at(page, 35, 5)).toEqual([255, 0, 0])
    expect(at(page, 35, 55)).toEqual([0, 255, 0])
    expect(at(page, 5, 5)).toEqual([0, 0, 255])
  })

  it('puts an equal border on the paper after the printer has enlarged the file', () => {
    const m = medium('canon-selphy-cp1500', 'postcard')
    const source = flat(1480, 1000, [0, 0, 0])
    const layout = layoutPage({ medium: m, pictures: [source], fit: 'fill', border: { style: 'white', mm: 8 }, orientation: 'portrait' })
    const page = composePage(layout, [source])
    let x0 = 0
    while (at(page, x0, 874)[0] === 255) x0++
    let y0 = 0
    while (at(page, 590, y0)[0] === 255) y0++
    // What the printer does with the file: cover 105.66 × 158.5 mm, centred on the 100 × 148 mm card.
    const o = m.overscanMm
    const mmPerPx = Math.max((100 + o.left + o.right) / page.width, (148 + o.top + o.bottom) / page.height)
    expect(50 + (x0 - page.width / 2) * mmPerPx).toBeCloseTo(8, 0)
    expect(74 + (y0 - page.height / 2) * mmPerPx).toBeCloseTo(8, 0)
  })

  it('bleeds into the overscan so that no white edge can show', () => {
    const source = flat(100, 148, [10, 20, 30])
    const page = composePage(layoutPage({ medium: medium('canon-selphy-cp1500', 'postcard'), pictures: [source], fit: 'fill' }), [source])
    for (const [x, y] of [[0, 0], [1180, 0], [0, 1747], [1180, 1747]] as const) expect(at(page, x, y)).toEqual([10, 20, 30])
  })

  it('draws keyline, filed carrier, crop marks and text', () => {
    const source = flat(300, 200, [128, 128, 128])
    const m = paper(60, 40, 10)
    const line = composePage(layoutPage({ medium: m, pictures: [source], fit: 'fill', border: { style: 'white', mm: 4 }, edge: { style: 'keyline', mm: 0.5 } }), [source])
    expect([at(line, 39, 200), at(line, 42, 200), at(line, 46, 200)].map((p) => p[0])).toEqual([255, 0, 128])
    const carrier = composePage(layoutPage({ medium: m, pictures: [source], fit: 'fill', border: { style: 'white', mm: 4 }, edge: { style: 'carrier', mm: 1 } }), [source])
    // The filed edge wanders: the first black pixel differs from row to row.
    const starts = new Set<number>()
    for (let y = 60; y < 340; y += 7) {
      let x = 0
      while (carrier.data[(y * 600 + x) * 3]! > 127) x++
      starts.add(x)
    }
    expect(starts.size).toBeGreaterThan(2)
    const sheet = layoutPage({ layout: 'contact', medium: m, pictures: [source], film: { format: '35mm', name: 'ÄÖÜ 400' }, title: 'ROLL 1: a-z, 0-9!?' })
    const dark = composePage(sheet, [source])
    expect(dark.data.some((v) => v > 0 && v < 255)).toBe(true)
  })

  it('gives the same page in strips as in one piece, also when sharpening', () => {
    const source = picture(90, 60, (x, y) => [(x * 37 + y * 11) % 256, (x * 5) % 256, (y * 9) % 256])
    const layout = layoutPage({ medium: paper(70, 100, 3), pictures: [source], border: { style: 'white', mm: 4 }, edge: { style: 'carrier' } })
    const whole = composePage(layout, [source], { sharpen: true })
    const parts = [...composeStrips(layout, [source], { sharpen: true }, 7)]
    expect(parts.flatMap((s) => Array.from(s.image.data))).toEqual(Array.from(whole.data))
  })
})

describe('sharpening', () => {
  it('is stronger on matte paper and wider on large prints', () => {
    const glossy = sharpening(medium('epson-et-8550', '10x15-glossy'))
    const matte = sharpening(medium('epson-et-8550', 'a3plus-matte'))
    expect(matte.amount).toBeGreaterThan(glossy.amount)
    expect(matte.sigmaPx).toBeGreaterThan(glossy.sigmaPx)
    expect(glossy.sigmaPx).toBeGreaterThanOrEqual(0.5)
  })

  it('steepens edges of pictures but leaves flat areas and borders alone', () => {
    const source = picture(100, 100, (x) => x < 50 ? [80, 80, 80] : [180, 180, 180])
    const layout = layoutPage({ medium: paper(100, 100), pictures: [source] })
    const page = composePage(layout, [source], { sharpen: { amount: 0.6 } })
    expect(at(page, 49, 50)[0]).toBeLessThan(80)
    expect(at(page, 50, 50)[0]).toBeGreaterThan(180)
    expect(at(page, 49, 50)[0]).toBeGreaterThan(60)
    expect(at(page, 20, 50)).toEqual([80, 80, 80])
    expect(at(page, 0, 0)).toEqual([80, 80, 80])
  })
})

describe('broken input', () => {
  const source = flat(30, 20, [1, 2, 3])
  const layout = layoutPage({ medium: paper(30, 20), pictures: [source] })

  it('says so instead of printing black or nothing', () => {
    expect(() => composePage(layout, [{ ...source, data: new Uint8ClampedArray(100) }])).toThrow(/incomplete/)
    expect(() => composePage(layout, [{ ...source, width: 0, height: 0 }])).toThrow(/incomplete/)
    for (const dpi of [0, -300, NaN]) expect(() => composePage(layout, [source], { dpi })).toThrow(/dpi/)
    expect(() => composeStrips(layout, [source], {}, 0).next()).toThrow(/row/)
    expect(() => composePage(layout, [source], { sharpen: { viewingDistanceMm: NaN } })).toThrow(/sharpening/)
  })
})
