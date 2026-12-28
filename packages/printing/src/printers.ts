/**
 * Printer database (`printer/1`, facts in data/printers) plus papers and printers the user describes
 * themselves. All lengths are millimetres, all media are listed as they come out of the printer.
 */
import cp1500 from '../../../data/printers/canon-selphy-cp1500.json' with { type: 'json' }
import et8550 from '../../../data/printers/epson-et-8550.json' with { type: 'json' }
import mijia2 from '../../../data/printers/xiaomi-mijia-instant-photo-printer-2.json' with { type: 'json' }
import instant1s from '../../../data/printers/xiaomi-instant-photo-printer-1s.json' with { type: 'json' }
import mijia1 from '../../../data/printers/xiaomi-mijia-photo-printer.json' with { type: 'json' }
import portable1s from '../../../data/printers/xiaomi-portable-photo-printer-1s.json' with { type: 'json' }
import portablePro from '../../../data/printers/xiaomi-portable-photo-printer-pro.json' with { type: 'json' }
import portable from '../../../data/printers/xiaomi-portable-photo-printer.json' with { type: 'json' }
import type { Os } from './guides.ts'

export type Surface = 'glossy' | 'luster' | 'matte' | 'fine-art'
export type Technology = 'dye-sublimation' | 'inkjet' | 'zink'

export interface Sides {
  left: number
  right: number
  top: number
  bottom: number
}

export interface Medium {
  id: string
  name: string
  /** The sheet of paper. */
  widthMm: number
  heightMm: number
  /** The area the file covers. Smaller than the sheet for bordered media and sheets with tear-off ends. */
  printWidthMm: number
  printHeightMm: number
  /** White above the printed area where it differs from the white below; default: centred on the sheet. */
  printTopMm?: number
  /** Native resolution and the file size in pixels that belongs to it. */
  dpi: number
  pxWidth: number
  pxHeight: number
  borderless: boolean
  /** Borderless printing enlarges the file beyond the paper by this much on each side. */
  overscanMm: Sides
  surface: Surface
}

/** The paper and the printed area on it (default: the whole sheet). A `Medium` is one; PDF export and browser printing need no more. */
export type PaperSize = Pick<Medium, 'widthMm' | 'heightMm'> & Partial<Pick<Medium, 'printWidthMm' | 'printHeightMm' | 'printTopMm'>>

/** Top left corner of the printed area on the sheet, mm: centred, unless the paper feed needs more room at one end. */
export function printOrigin({ widthMm, heightMm, printWidthMm = widthMm, printHeightMm = heightMm, printTopMm }: PaperSize): { xMm: number; yMm: number } {
  return { xMm: (widthMm - printWidthMm) / 2, yMm: printTopMm ?? (heightMm - printHeightMm) / 2 }
}

export interface Printer {
  schema: 'printer/1'
  id: string
  name: string
  technology: Technology
  inks: string[]
  media: Medium[]
  colour: { inputSpace: string; iccProfiles: { name: string; url: string; medium: string }[]; notes: string }
  howToPrint: Partial<Record<Os, string>>
  disableEnhancements: string
  sources: { title: string; url: string }[]
  /** Which of the facts above are estimates. The user interface should say so. */
  unverified: string[]
}

/** Home printers first (postcard, then large format), then the small Xiaomi models. */
export const PRINTERS: readonly Printer[] = [
  cp1500, et8550, portable1s, portable, portablePro, instant1s, mijia2, mijia1,
] as unknown as Printer[] // JSON imports widen literal types; the test checks the files against the interface

export function printer(id: string): Printer {
  const found = PRINTERS.find((p) => p.id === id)
  if (!found) throw new Error(`unknown printer "${id}"`)
  return found
}

export function medium(printerId: string, mediumId: string): Medium {
  const found = printer(printerId).media.find((m) => m.id === mediumId)
  if (!found) throw new Error(`printer "${printerId}" has no medium "${mediumId}"`)
  return found
}

/** Resolutions worth offering: Epson inkjets accept twice their normal raster in the highest quality mode. */
export function resolutions(technology: Technology, paper: Medium): number[] {
  return technology === 'inkjet' ? [paper.dpi, 2 * paper.dpi] : [paper.dpi]
}

export interface MediumSpec {
  widthMm: number
  heightMm: number
  id?: string
  name?: string
  dpi?: number
  /** Unprintable margin on every side; 0 means the printer reaches the edge. */
  marginMm?: number
  /** Only for borderless printing, measured with a test print. */
  overscanMm?: Partial<Sides>
  surface?: Surface
}

/** A paper that is not in the database, e.g. for a lab order or another printer. */
export function customMedium(spec: MediumSpec): Medium {
  const { widthMm, heightMm, dpi = 300, marginMm = 0, surface = 'glossy' } = spec
  const overscanMm = { left: 0, right: 0, top: 0, bottom: 0, ...spec.overscanMm }
  const printWidthMm = widthMm - 2 * marginMm
  const printHeightMm = heightMm - 2 * marginMm
  const pxWidth = Math.round((printWidthMm / 25.4) * dpi)
  const pxHeight = Math.round((printHeightMm / 25.4) * dpi)
  // These numbers come from input fields: anything odd must stop here, not as NaN geometry later.
  const sane = [widthMm, heightMm, dpi, marginMm, ...Object.values(overscanMm)].every((v) => Number.isFinite(v) && v >= 0)
  if (!sane || !(pxWidth >= 1 && pxHeight >= 1)) throw new Error('paper size, margin and resolution must leave something to print on')
  return {
    id: spec.id ?? `custom-${widthMm}x${heightMm}`,
    name: spec.name ?? `Custom ${widthMm} x ${heightMm} mm`,
    widthMm,
    heightMm,
    printWidthMm,
    printHeightMm,
    dpi,
    pxWidth,
    pxHeight,
    borderless: marginMm === 0,
    overscanMm,
    surface,
  }
}

export function customPrinter(name: string, media: Medium[], technology: Technology = 'inkjet'): Printer {
  return {
    schema: 'printer/1',
    id: 'custom',
    name,
    technology,
    inks: [],
    media,
    colour: { inputSpace: 'sRGB', iccProfiles: [], notes: 'Described by the user.' },
    howToPrint: {},
    disableEnhancements: 'Switch off every automatic photo enhancement and print at 100 %.',
    sources: [],
    unverified: [],
  }
}
