import { describe, expect, it } from 'vitest'
import { filmStrip, layoutPage, textUnits, type PageLayout, type Rect } from '../src/layout.ts'
import { customMedium, customPrinter, medium, PRINTERS, printer, resolutions } from '../src/printers.ts'

const landscape = { width: 3000, height: 2000 }
const portrait = { width: 2000, height: 3000 }
const all = PRINTERS.flatMap((p) => p.media.map((m) => ({ id: `${p.id}/${m.id}`, printer: p, m })))
const inside = (r: Rect, width: number, height: number) =>
  r.x >= -1e-6 && r.y >= -1e-6 && r.x + r.width <= width + 1e-6 && r.y + r.height <= height + 1e-6
const overlap = (a: Rect, b: Rect) =>
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1e-6 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1e-6

describe('printer database', () => {
  it('lists the owned printers first and finds entries by id', () => {
    expect(PRINTERS.slice(0, 2).map((p) => p.id)).toEqual(['canon-selphy-cp1500', 'epson-et-8550'])
    expect(new Set(PRINTERS.map((p) => p.id)).size).toBe(PRINTERS.length)
    expect(printer('epson-et-8550').technology).toBe('inkjet')
    expect(() => printer('nope')).toThrow(/unknown printer/)
    expect(() => medium('epson-et-8550', 'nope')).toThrow(/no medium/)
  })

  it.each(all)('$id has consistent sizes in mm and pixels', ({ m }) => {
    expect(['glossy', 'luster', 'matte', 'fine-art']).toContain(m.surface)
    expect(m.printWidthMm).toBeGreaterThan(0)
    expect(m.printWidthMm).toBeLessThanOrEqual(m.widthMm)
    expect(m.printHeightMm).toBeLessThanOrEqual(m.heightMm)
    expect(Math.abs(m.pxWidth - (m.printWidthMm / 25.4) * m.dpi)).toBeLessThanOrEqual(2)
    expect(Math.abs(m.pxHeight - (m.printHeightMm / 25.4) * m.dpi)).toBeLessThanOrEqual(2)
    for (const v of Object.values(m.overscanMm)) expect(v).toBeGreaterThanOrEqual(0)
  })

  it('offers twice the resolution on inkjets only', () => {
    expect(resolutions('inkjet', medium('epson-et-8550', 'a4-glossy'))).toEqual([360, 720])
    expect(resolutions('dye-sublimation', medium('canon-selphy-cp1500', 'postcard'))).toEqual([300])
  })

  it('accepts custom paper and printers', () => {
    const paper = customMedium({ widthMm: 120, heightMm: 120, dpi: 254, marginMm: 5 })
    expect([paper.pxWidth, paper.pxHeight, paper.borderless]).toEqual([1100, 1100, false])
    expect(customPrinter('Lab', [paper]).media[0]).toBe(paper)
    expect(() => customMedium({ widthMm: 10, heightMm: 10, marginMm: 5 })).toThrow()
  })
})

describe('single print', () => {
  it.each(all)('$id: bordered, filled and fitted layouts stay on the sheet', ({ m }) => {
    const sheet = m.borderless ? [m.printWidthMm, m.printHeightMm] : [m.widthMm, m.heightMm]
    for (const picture of [landscape, portrait]) {
      for (const fit of ['fit', 'fill'] as const) {
        const page = layoutPage({ medium: m, pictures: [picture], fit, border: { style: 'white', mm: 3 } })
        expect([page.widthMm, page.heightMm].sort()).toEqual([...sheet].sort())
        const { window, lost } = page.pictures[0]!
        expect(inside(window, page.widthMm, page.heightMm)).toBe(true)
        // At least the requested border everywhere.
        expect(Math.min(window.x, window.y, page.widthMm - window.x - window.width, page.heightMm - window.y - window.height)).toBeGreaterThan(3 - 1e-6)
        if (fit === 'fit') expect(lost).toBeLessThan(0.01)
        if (sheet[0] !== sheet[1]) expect(page.orientation).toBe(picture === portrait ? 'portrait' : 'landscape')
      }
    }
  })

  it('gives an exactly equal border when the picture fills the rest', () => {
    const page = layoutPage({ medium: medium('canon-selphy-cp1500', 'postcard'), pictures: [landscape], fit: 'fill', border: { style: 'white', mm: 6 } })
    const { window, cut, lost } = page.pictures[0]!
    expect([window.x, window.y, page.widthMm - window.width - window.x, page.heightMm - window.height - window.y]).toEqual([6, 6, 6, 6].map((v) => expect.closeTo(v, 9)))
    // 136 × 88 mm window for a 3:2 picture: the sides are cut.
    expect(cut.left).toBeCloseTo(0, 6)
    expect(cut.top).toBeCloseTo(cut.bottom, 6)
    expect(lost).toBeCloseTo(1 - (136 / 88) ** -1 * 1.5, 3)
    expect(page.warnings.join()).toMatch(/cut off/)
  })

  it('keeps the wide bottom border and the optical centre of a passe-partout', () => {
    const m = medium('epson-et-8550', 'a4-matte')
    const margins = (page: PageLayout) => {
      const w = page.pictures[0]!.window
      return { left: w.x, top: w.y, right: page.widthMm - w.x - w.width, bottom: page.heightMm - w.y - w.height }
    }
    const instant = margins(layoutPage({ medium: m, pictures: [{ width: 1000, height: 1000 }], border: { style: 'wide-bottom', mm: 8 } }))
    expect(instant.top).toBeCloseTo(8, 6)
    expect(instant.left).toBeCloseTo(instant.right, 6)
    expect(instant.bottom).toBeGreaterThan(3 * 8)
    const mount = margins(layoutPage({ medium: m, pictures: [portrait], border: { style: 'passepartout' } }))
    expect(mount.left).toBeCloseTo(mount.right, 6)
    expect(mount.top).toBeGreaterThan(20)
    expect(mount.bottom).toBeGreaterThan(mount.top)
  })

  it('pre-shrinks for borderless printers so the paper shows what was laid out', () => {
    for (const { m } of all.filter((e) => e.m.borderless)) {
      const page = layoutPage({ medium: m, pictures: [portrait], orientation: 'portrait' })
      // The printer's side of the model: the file grows about the centre of paper plus overscan until it covers both.
      const o = m.overscanMm
      const w = m.printWidthMm + o.left + o.right
      const h = m.printHeightMm + o.top + o.bottom
      expect(page.file.width).toBeGreaterThanOrEqual(w - 1e-6)
      expect(page.file.height).toBeGreaterThanOrEqual(h - 1e-6)
      expect(page.file.x + page.file.width / 2).toBeCloseTo((m.printWidthMm + o.right - o.left) / 2, 6)
      expect(page.file.width / page.file.height).toBeCloseTo(m.printWidthMm / m.printHeightMm, 6)
      expect(page.trimmedMm.left).toBeGreaterThanOrEqual(o.left - 1e-6)
    }
    const off = layoutPage({ medium: medium('epson-et-8550', 'a4-glossy'), pictures: [portrait], overscan: 'none' })
    expect(off.trimmedMm).toEqual({ left: 0, right: 0, top: 0, bottom: 0 })
  })

  it('keeps to the hardware margin of bordered paper', () => {
    const page = layoutPage({ medium: medium('epson-et-8550', 'a4-fine-art-thick'), pictures: [portrait], fit: 'fill' })
    expect(page.pictures[0]!.window).toEqual({ x: 3, y: 3, width: 204, height: 274 })
  })

  it('prints a 35 mm frame with rebate and perforation', () => {
    const m = medium('epson-et-8550', '13x18-glossy')
    const page = layoutPage({ medium: m, pictures: [landscape], film: { format: '35mm', name: 'BROMSILBER 400', firstNumber: 12, sprockets: true } })
    const rects = page.elements.filter((e) => e.type === 'rect')
    const holes = rects.filter((e) => e.radiusMm)
    expect(holes.length).toBe(18) // nine perforations on each side of 41 mm of film
    const film = rects[0]!.rect
    expect(film.width / film.height).toBeCloseTo(41 / 35, 6)
    expect(page.pictures[0]!.window.width / film.width).toBeCloseTo(36 / 41, 6)
    expect(page.elements.filter((e) => e.type === 'text').map((e) => e.text)).toEqual(['12', '> 12A', 'BROMSILBER 400'])
    for (const r of rects) expect(inside(r.rect, page.widthMm, page.heightMm)).toBe(true)
    // A portrait picture holds the film upright.
    const upright = layoutPage({ medium: m, pictures: [portrait], film: { format: '35mm' } })
    expect(upright.pictures[0]!.turn).toBe(0)
    expect(upright.pictures[0]!.window.height).toBeGreaterThan(upright.pictures[0]!.window.width)
  })
})

describe('grid', () => {
  it('places small prints without overlap, with crop marks outside', () => {
    const page = layoutPage({ layout: 'grid', medium: medium('epson-et-8550', 'a4-glossy'), pictures: [landscape], cell: { widthMm: 54, heightMm: 86 } })
    expect(page.pictures.length).toBe(10) // five by two on the sheet held sideways
    const windows = page.pictures.map((p) => p.window)
    for (const [i, a] of windows.entries()) {
      expect(inside(a, page.widthMm, page.heightMm)).toBe(true)
      for (const b of windows.slice(i + 1)) expect(overlap(a, b)).toBe(false)
    }
    const marks = page.elements.filter((e) => e.type === 'rect')
    expect(marks.length).toBe(28) // ten upright and four level cut lines, a mark at both ends
    for (const mark of marks) for (const w of windows) expect(overlap(mark.rect, w)).toBe(false)
  })

  it('turns pictures to their cell and continues on the next page', () => {
    const pictures = Array.from({ length: 7 }, () => landscape)
    const page = layoutPage({ layout: 'grid', medium: medium('canon-selphy-cp1500', 'postcard'), pictures, cell: { widthMm: 40, heightMm: 60 }, fit: 'fill' })
    expect(page.pictures.length).toBe(4)
    expect(page.next).toBe(4)
    for (const p of page.pictures) expect(p.turn).toBe(p.window.height > p.window.width ? 90 : 0)
    expect(() => layoutPage({ layout: 'grid', medium: medium('canon-selphy-cp1500', 'card'), pictures, cell: { widthMm: 90, heightMm: 130 } })).toThrow(/does not fit/)
  })
})

describe('warnings', () => {
  it('names a single picture and sums up many', () => {
    const m = medium('canon-selphy-cp1500', 'postcard')
    const small = { width: 300, height: 200 }
    expect(layoutPage({ medium: m, pictures: [small] }).warnings).toEqual([expect.stringMatching(/^picture 1: only \d+ pixels per inch/)])
    const sheet = layoutPage({ layout: 'grid', medium: medium('epson-et-8550', 'a4-glossy'), pictures: [small, small, small], cell: { widthMm: 100, heightMm: 90 }, fit: 'fill', repeat: false })
    expect(sheet.warnings).toEqual(['no room for crop marks without losing a print', expect.stringMatching(/^3 pictures are cut off/), expect.stringMatching(/^3 pictures have too few pixels/)])
  })
})

describe('contact sheet', () => {
  const roll = Array.from({ length: 36 }, (_, i) => (i % 5 === 4 ? portrait : landscape))
  const contact = (m: ReturnType<typeof medium>, extra: object = {}) =>
    layoutPage({ layout: 'contact', medium: m, pictures: roll, film: { format: '35mm', name: 'BROMSILBER 400' }, ...extra })

  it.each([['a4-glossy'], ['a3plus-matte'], ['20x25-glossy']])('%s holds a whole roll as six strips of six', (id) => {
    const page = contact(medium('epson-et-8550', id))
    expect(page.pictures.length).toBe(36)
    expect(page.next).toBeUndefined()
    expect(new Set(page.pictures.map((p) => Math.round(p.window.y))).size).toBe(6)
    for (const p of page.pictures) expect(inside(p.window, page.widthMm, page.heightMm)).toBe(true)
    const scale = page.pictures[0]!.window.width / 36
    expect(scale).toBeLessThanOrEqual(1 + 1e-9)
    expect(scale).toBeGreaterThan(0.85)
    // Sideways pictures lie on the film as they were shot.
    expect(page.pictures[4]!.turn).toBe(90)
    expect(page.pictures[4]!.lost).toBeLessThan(0.001)
  })

  it('is true to size on small paper, as many frames as fit', () => {
    const page = contact(medium('canon-selphy-cp1500', 'postcard'))
    expect(page.pictures[0]!.window.width).toBeCloseTo(36, 6)
    expect(page.pictures.length).toBe(6)
    expect(page.next).toBe(6)
    const index = contact(medium('canon-selphy-cp1500', 'postcard'), { scale: 'roll' })
    expect(index.pictures.length).toBe(36)
    expect(index.warnings.join()).toMatch(/reduced/)
  })

  it.each(['half-frame', '645', '6x6', '6x7', '6x9', '4x5', '8x10', '110'] as const)('works for %s', (format) => {
    const strip = filmStrip(format)
    const page = layoutPage({ layout: 'contact', medium: medium('epson-et-8550', 'a4-matte'), pictures: roll, film: { format } })
    expect(page.pictures.length).toBeGreaterThanOrEqual(Math.min(strip.roll, 36))
    for (const p of page.pictures) expect(inside(p.window, page.widthMm, page.heightMm)).toBe(true)
  })
})

describe('odd input and edge cases', () => {
  const m = medium('canon-selphy-cp1500', 'postcard')
  const single = (extra: object) => () => layoutPage({ medium: m, pictures: [landscape], ...extra })

  it('refuses numbers that would give empty pages or endless loops', () => {
    expect(single({ pictures: [{ width: 0, height: 0 }] })).toThrow(/no size/)
    expect(single({ border: { style: 'white', mm: NaN } })).toThrow(/border/)
    expect(single({ border: { style: 'passepartout', ratio: -0.1 } })).toThrow(/border/)
    expect(single({ edge: { style: 'keyline', mm: -1 } })).toThrow(/line/)
    expect(single({ layout: 'grid', cell: { widthMm: 0, heightMm: 0 }, gapMm: 0 })).toThrow(/need a size/)
    expect(single({ layout: 'grid', cell: { widthMm: 40, heightMm: 40 }, gapMm: -39 })).toThrow(/gap/)
    expect(single({ layout: 'contact', film: { format: '35mm' }, marginMm: 100 })).toThrow(/no room/)
    for (const bad of [{ widthMm: Infinity, heightMm: 100 }, { widthMm: 100, heightMm: 100, marginMm: -5 }, { widthMm: 0.01, heightMm: 0.01 }]) {
      expect(() => customMedium(bad)).toThrow(/paper size/)
    }
  })

  it('does not lay a square picture on its side', () => {
    const page = layoutPage({ layout: 'contact', medium: medium('epson-et-8550', 'a4-glossy'), pictures: [{ width: 100, height: 100 }], film: { format: 'half-frame' } })
    expect(page.pictures[0]!.turn).toBe(0)
  })

  it('shrinks long film names and titles to their room', () => {
    const name = 'My very long experimental emulsion, batch 17, pushed two stops'
    const sheet = medium('epson-et-8550', 'a4-glossy')
    const frame = layoutPage({ medium: sheet, pictures: [landscape], film: { format: '35mm', name } })
    const printed = frame.elements.find((e) => e.type === 'text' && e.text === name)
    if (printed?.type !== 'text') throw new Error('no edge print')
    expect((textUnits(name) * printed.heightMm) / 6).toBeLessThanOrEqual(frame.pictures[0]!.window.width + 1e-6)
    const contact = layoutPage({ layout: 'contact', medium: m, pictures: [landscape], film: { format: '35mm' }, title: name + name })
    const title = contact.elements.find((e) => e.type === 'text' && e.align === 'left')
    if (title?.type !== 'text') throw new Error('no title')
    expect(title.x + (textUnits(title.text) * title.heightMm) / 6).toBeLessThanOrEqual(contact.widthMm)
    expect(textUnits('Ä')).toBe(textUnits('A'))
  })

  it('keeps crop marks where a bordered paper can be printed', () => {
    const sheet = medium('epson-et-8550', 'a4-fine-art-thick')
    for (const widthMm of [60, 99.5, 100]) {
      const page = layoutPage({ layout: 'grid', medium: sheet, pictures: [landscape], cell: { widthMm, heightMm: 90 }, orientation: 'portrait' })
      const marks = page.elements.filter((e) => e.type === 'rect')
      if (!marks.length) expect(page.warnings.join()).toMatch(/no room for crop marks/)
      for (const { rect } of marks) {
        expect(Math.min(rect.x - 3, rect.y - 11.5, 207 - rect.x - rect.width, 285.5 - rect.y - rect.height)).toBeGreaterThanOrEqual(-1e-6)
      }
    }
  })

  it('starts copies and frame numbers at `first`', () => {
    const pictures = [landscape, { width: 1000, height: 1000 }]
    const copies = layoutPage({ layout: 'grid', medium: m, pictures, first: 1, repeat: true, cell: { widthMm: 40, heightMm: 40 } })
    expect(copies.pictures[0]!.picture).toBe(1)
    const frame = layoutPage({ medium: m, pictures, first: 1, film: { format: '35mm', firstNumber: 20 } })
    expect(frame.elements.find((e) => e.type === 'text')).toMatchObject({ text: '21' })
  })

  it('says what borderless printing cuts when the layout does not keep clear of it', () => {
    expect(layoutPage({ medium: m, pictures: [landscape], overscan: 'none' }).warnings[0]).toMatch(/cuts up to 5\.3 mm/)
    expect(layoutPage({ medium: m, pictures: [landscape] }).warnings.join()).not.toMatch(/borderless/)
  })
})

describe('paper that needs more room at one end', () => {
  // ET-8550 back slot: 3 mm at the leading edge and the sides, 20 mm at the trailing edge (Epson's printable area).
  it.each(['a4-fine-art-thick', 'a3plus-fine-art-thick'])('%s keeps the trailing 20 mm blank', (id) => {
    const m = medium('epson-et-8550', id)
    for (const orientation of ['portrait', 'landscape'] as const) {
      const layout = layoutPage({ medium: m, pictures: [portrait], orientation, fit: 'fill', border: { style: 'none' } })
      const { x, y, width, height } = layout.file
      // Turned for landscape, the sheet's bottom is at the right of what one looks at.
      const [top, bottom, left] = orientation === 'portrait' ? [y, m.heightMm - y - height, x] : [x, m.heightMm - x - width, layout.heightMm - y - height]
      expect([top, bottom, left].map((v) => Math.round(v * 10) / 10)).toEqual([3, 20, 3])
    }
  })
})
