import { describe, expect, it } from 'vitest'
import { layoutPage, type PictureSize } from '@bromsilber/printing/layout'
import { PRINTERS } from '@bromsilber/printing/printers'
import { cellsFor, customOf, defaultSetup, layoutOptions, mediumOf, OTHER, paperName, restoreSetup, type PrintSetup } from './options.ts'
import { photoSize } from './pictures.ts'

const film = { name: 'Portra 400', format: '35mm', firstNumber: 1 } as const
const photo: PictureSize[] = [{ width: 6000, height: 4000 }]
const roll: PictureSize[] = Array.from({ length: 36 }, () => ({ width: 480, height: 320 }))

describe('remembered settings', () => {
  it('keeps what fits and drops what does not', () => {
    const setup = restoreSetup({ printerId: 'epson-et-8550', borderMm: 'wide', layout: 'grid', custom: { widthMm: 90 }, unknown: 1 })
    expect(setup.printerId).toBe('epson-et-8550')
    expect(setup.borderMm).toBe(5)
    expect(setup.layout).toBe('grid')
    expect(setup.custom).toMatchObject({ widthMm: 90, heightMm: 180 })
    expect(setup).not.toHaveProperty('unknown')
  })

  it('falls back to the first paper and printer when they are gone', () => {
    const setup = { ...defaultSetup(), printerId: 'nope', media: { 'canon-selphy-cp1500': 'gone' } }
    expect(mediumOf(setup).id).toBe('postcard')
    expect(restoreSetup({ printerId: 'nope' }).printerId).toBe('canon-selphy-cp1500')
    expect(restoreSetup({ printerId: OTHER }).printerId).toBe(OTHER)
  })

  it('drops words that are not one of the choices', () => {
    const setup = restoreSetup({ layout: 'mosaic', printFormat: 'bmp', intent: 'saturation', border: 'film' })
    expect(setup).toMatchObject({ layout: 'single', printFormat: 'jpeg', intent: 'relative', border: 'film' })
  })

  it('never lets custom paper numbers break the preview', () => {
    const paper = customOf({ widthMm: Number.NaN, heightMm: -4, marginMm: 900, dpi: 0 })
    expect(paper.printWidthMm).toBeGreaterThan(0)
    expect(paper.printHeightMm).toBeGreaterThan(0)
    expect(paper.dpi).toBe(100)
  })
})

describe('layout for every printer and paper', () => {
  const variants: Partial<PrintSetup>[] = [
    {},
    { border: 'none', fit: 'fill' },
    { border: 'wide-bottom', line: 'carrier' },
    { border: 'passepartout', line: 'keyline' },
    { border: 'film' },
    { layout: 'contact' },
    { layout: 'contact', contactScale: 'actual' },
  ]
  for (const printer of [...PRINTERS.map((p) => p.id), OTHER]) {
    it(printer, () => {
      const media = printer === OTHER ? [undefined] : PRINTERS.find((p) => p.id === printer)!.media.map((m) => m.id)
      for (const id of media) {
        const base = { ...defaultSetup(), printerId: printer, media: id ? { [printer]: id } : {} }
        const paper = mediumOf(base)
        for (const variant of variants) {
          const setup = { ...base, ...variant }
          const pictures = setup.layout === 'contact' ? roll : photo
          const layout = layoutPage(layoutOptions(setup, paper, pictures, film))
          expect(layout.pictures.length).toBeGreaterThan(0)
        }
        for (const cell of cellsFor(paper)) {
          const layout = layoutPage(layoutOptions({ ...base, layout: 'grid', cellId: cell.id }, paper, photo, film))
          expect(layout.pictures.length, `${printer} ${id} ${cell.id}`).toBeGreaterThanOrEqual(2)
        }
      }
    })
  }
})

describe('names and sizes', () => {
  it('names papers as they are sold', () => {
    const selphy = PRINTERS.find((p) => p.id === 'canon-selphy-cp1500')!
    expect(paperName(selphy.media[0]!)).toMatchObject({ size: '100 × 148 mm', borderless: true })
    const epson = PRINTERS.find((p) => p.id === 'epson-et-8550')!
    expect(paperName(epson.media.find((m) => m.id === 'a3plus-fine-art-thick')!)).toMatchObject({ size: 'A3+', extra: 'thick' })
  })

  it('takes the shape from the preview and the pixels from the photo', () => {
    expect(photoSize({ width: 1000, height: 1400 }, { width: 6000, height: 4000 })).toEqual({ width: 4286, height: 6000 })
    expect(photoSize({ width: 1500, height: 1000 }, {})).toEqual({ width: 1500, height: 1000 })
  })
})
