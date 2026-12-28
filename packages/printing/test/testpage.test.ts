import { describe, expect, it } from 'vitest'
import { PRINTERS, medium } from '../src/printers.ts'
import { renderTestPage, testPageLayout, testRulers, TEST_GREYS, expectedTrim } from '../src/testpage.ts'

const postcard = medium('canon-selphy-cp1500', 'postcard')

describe('test page', () => {
  it('renders for every paper of every printer at its pixel size', () => {
    for (const printer of PRINTERS) {
      for (const paper of printer.media) {
        const layout = testPageLayout(paper, printer.name)
        // Nothing is shrunk or turned: the page is there to show what the printer does to the file.
        expect(layout.file).toEqual({ x: 0, y: 0, width: paper.printWidthMm, height: paper.printHeightMm })
        const image = renderTestPage(paper, printer.name, 60)
        expect(image.data.length).toBe(image.width * image.height * 3)
      }
    }
  })

  const image = renderTestPage(postcard, 'Canon SELPHY CP1500')
  const value = (x: number, y: number) => image.data[(y * image.width + x) * 3]!
  const runs = (line: number[]) => {
    const out: number[] = []
    line.forEach((v, i) => (i && v === line[i - 1] ? out[out.length - 1]!++ : out.push(1)))
    return out
  }

  it('is drawn in the file pixels of the paper', () => {
    expect([image.width, image.height]).toEqual([postcard.pxWidth, postcard.pxHeight])
    // The hairline is on the outermost pixels.
    expect([value(0, 0), value(image.width - 1, image.height - 1), value(1, 900), value(2, 900)]).toEqual([0, 0, 0, 255])
  })

  it('has lines and gaps of exactly one and two pixels', () => {
    const found = { 1: 0, 2: 0 }
    for (let y = 0; y < image.height; y += 4) {
      const line = runs(Array.from({ length: image.width }, (_, x) => value(x, y)))
      for (const thick of [1, 2] as const) {
        let stretch = 0
        for (const run of line) {
          stretch = run === thick ? stretch + 1 : 0
          found[thick] = Math.max(found[thick], stretch)
        }
      }
    }
    expect(found[1]).toBeGreaterThan(50)
    expect(found[2]).toBeGreaterThan(25)
  })

  it('puts trim bar k at k mm from the edge', () => {
    const pxPerMm = image.width / postcard.printWidthMm
    // Down from the top edge, somewhere along the gauge: the first black pixel after the hairline is a bar.
    const bars = new Set<number>()
    for (let x = 250; x < image.width - 250; x++) {
      for (let y = 3; y < Math.round(8.6 * pxPerMm); y++) {
        if (value(x, y) < 128) {
          bars.add(Math.round(y / pxPerMm))
          break
        }
      }
    }
    expect([...bars].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('prints the grey steps with their own numbers', () => {
    const present = new Set<number>()
    for (let i = 0; i < image.data.length; i += 3) if (image.data[i] === image.data[i + 1] && image.data[i] === image.data[i + 2]) present.add(image.data[i]!)
    for (const grey of TEST_GREYS) expect(present.has(grey)).toBe(true)
  })

  it('keeps the grey ramp even on the smallest label', () => {
    const label = medium('canon-selphy-cp1500', 'card-mini-label')
    const greys = testPageLayout(label, 'Canon SELPHY CP1500').elements.filter((e) => e.type === 'rect' && e.colour[0] > 0 && e.colour[0] < 255)
    expect(greys).toHaveLength(TEST_GREYS.length - 2)
  })

  it('says how long its rulers are', () => {
    expect(testRulers(postcard)).toEqual({ across: 60, down: 100 })
    expect(testRulers(medium('xiaomi-portable-photo-printer', 'zink-2x3-sticker'))).toEqual({ across: 30, down: 50 })
    expect(testRulers(medium('canon-selphy-cp1500', 'card-mini-label'))).toEqual({ across: 0, down: 0 })
  })
})

describe('expected trim', () => {
  it('counts in the units of the gauges, which are enlarged with the page', () => {
    // CP1500: 148 + 2 × 5.25 mm over 148 mm enlarges by 1.0709, so the sides lose 3.55 mm of paper, 3.3 on the gauges.
    const { sides, ends } = expectedTrim(medium('canon-selphy-cp1500', 'postcard'))
    expect(sides).toBeCloseTo(3.31, 2)
    expect(ends).toBeCloseTo(4.9, 2)
    expect(expectedTrim(medium('canon-selphy-cp1500', 'postcard-bordered'))).toEqual({ sides: 0, ends: 0 })
  })
})
