/** Quick setup: the few choices that get a picture out of the common pocket and postcard printers. */
import { PRINTERS, type Printer } from '@bromsilber/printing/printers'
import type { PrintSetup } from './options.ts'

export type Family = 'selphy' | 'pocket' | 'six'

/** A piece of paper, drawn to scale. Millimetres. */
export interface Sheet {
  widthMm: number
  heightMm: number
  /** `card`: the calibration card that comes with ZINK paper; `square`: a sticker with a square picture on top. */
  kind?: 'card' | 'square'
  /** Length of the strip that tears off at each end. */
  tearMm?: number
}

export interface Model {
  id: string
  family: Family
  sheets: Sheet[]
  /** Comes with an ink ribbon beside the paper. */
  ribbon: boolean
}

const small: Sheet = { widthMm: 50, heightMm: 76 }
const postcard: Sheet = { widthMm: 100, heightMm: 148 }

export const SELPHY: Model = { id: 'canon-selphy-cp1500', family: 'selphy', sheets: [postcard], ribbon: true }

/** The Xiaomi models with what one can see of them; sizes and paper as in data/printers. */
export const XIAOMI: Model[] = [
  { id: 'xiaomi-portable-photo-printer', family: 'pocket', sheets: [small, { ...small, kind: 'card' }], ribbon: false },
  { id: 'xiaomi-portable-photo-printer-1s', family: 'pocket', sheets: [small, { ...small, kind: 'card' }], ribbon: false },
  { id: 'xiaomi-portable-photo-printer-pro', family: 'pocket', sheets: [small], ribbon: true },
  { id: 'xiaomi-instant-photo-printer-1s', family: 'six', sheets: [postcard, { widthMm: 86, heightMm: 102, kind: 'square' }], ribbon: true },
  { id: 'xiaomi-mijia-instant-photo-printer-2', family: 'six', sheets: [{ widthMm: 100, heightMm: 180, tearMm: 16 }], ribbon: true },
  { id: 'xiaomi-mijia-photo-printer', family: 'six', sheets: [postcard], ribbon: true },
]

export const familyOf = (printerId: string): Family | undefined =>
  printerId === SELPHY.id ? 'selphy' : XIAOMI.find((m) => m.id === printerId)?.family

const printerOf = (id: string): Printer => PRINTERS.find((p) => p.id === id)!

export const shortName = (id: string): string => printerOf(id).name.replace(/\s*\(.*\)$/, '').replace(/ \/ .*$/, '')

/** The model number on the printer's label and box, where the maker's is known. */
export const modelNumber = (id: string): string | undefined => /[A-Z]{4,}\d{2}HT/.exec(printerOf(id).name)?.[0]

/**
 * The whole picture on the whole sheet, colours left to the printer, as a JPEG: what a print from a phone wants.
 * Orientation, trimming and everything about other printers stay as they were.
 */
export function quickSetup(setup: PrintSetup, printerId: string): Partial<PrintSetup> {
  return {
    printerId,
    media: { ...setup.media, [printerId]: printerOf(printerId).media[0]!.id },
    layout: 'single',
    border: 'none',
    fit: 'fill',
    line: 'none',
    colour: 'printer',
    printFormat: 'jpeg',
  }
}
