/** From what the person chose to what the layout engine needs. Pure, so it can be tested without a screen. */
import type { LayoutOptions, PictureSize, FilmLook, Border } from '@bromsilber/printing/layout'
import { customMedium, customPrinter, PRINTERS, type Medium, type Printer, type Surface } from '@bromsilber/printing/printers'
import type { FilmFormat } from '@bromsilber/engine/types/recipe'

export type StationMode = 'print' | 'share' | 'file'
export type LayoutKind = 'single' | 'grid' | 'contact'
export type BorderKind = 'none' | 'white' | 'wide-bottom' | 'passepartout' | 'film'
export type LineKind = 'none' | 'keyline' | 'carrier'

export interface CustomPaper {
  widthMm: number
  heightMm: number
  marginMm: number
  dpi: number
}

/** Everything about the print that is remembered between visits. */
export interface PrintSetup {
  mode: StationMode
  printerId: string
  /** Chosen medium per printer, so switching printers and back keeps the paper. */
  media: Record<string, string>
  custom: CustomPaper
  layout: LayoutKind
  border: BorderKind
  borderMm: number
  line: LineKind
  fit: 'fit' | 'fill'
  sprockets: boolean
  orientation: 'auto' | 'portrait' | 'landscape'
  /** Borderless printing cuts the edges off; true keeps the layout inside what survives. */
  allowTrim: boolean
  cellId: string
  cropMarks: boolean
  gridSource: 'current' | 'roll'
  contactScale: 'roll' | 'actual'
  contactTitle: string
  /** `printer`, `profile:<id>` or `calibration:<id>`. */
  colour: string
  intent: 'relative' | 'perceptual'
  softProof: boolean
  gamut: boolean
  paperSim: boolean
  printFormat: 'jpeg' | 'png' | 'tiff'
}

export const defaultSetup = (): PrintSetup => ({
  mode: 'print',
  printerId: 'canon-selphy-cp1500',
  media: {},
  custom: { widthMm: 130, heightMm: 180, marginMm: 0, dpi: 300 },
  layout: 'single',
  border: 'white',
  borderMm: 5,
  line: 'none',
  fit: 'fit',
  sprockets: true,
  orientation: 'auto',
  allowTrim: true,
  cellId: 'wallet',
  cropMarks: true,
  gridSource: 'current',
  contactScale: 'roll',
  contactTitle: '',
  colour: 'printer',
  intent: 'relative',
  softProof: true,
  gamut: false,
  paperSim: false,
  printFormat: 'jpeg',
})

/** The words a choice may take; anything else in storage is an old version or a hand edit. */
const CHOICES: Partial<Record<keyof PrintSetup, readonly string[]>> = {
  mode: ['print', 'share', 'file'],
  layout: ['single', 'grid', 'contact'],
  border: ['none', 'white', 'wide-bottom', 'passepartout', 'film'],
  line: ['none', 'keyline', 'carrier'],
  fit: ['fit', 'fill'],
  orientation: ['auto', 'portrait', 'landscape'],
  gridSource: ['current', 'roll'],
  contactScale: ['roll', 'actual'],
  intent: ['relative', 'perceptual'],
  printFormat: ['jpeg', 'png', 'tiff'],
}

/** Stored settings from an older version or a hand edit must never break the station. */
export function restoreSetup(stored: unknown): PrintSetup {
  const base = defaultSetup()
  if (!stored || typeof stored !== 'object') return base
  const out = base as unknown as Record<string, unknown>
  for (const [key, value] of Object.entries(stored as Record<string, unknown>)) {
    const allowed = CHOICES[key as keyof PrintSetup]
    if (key in out && typeof value === typeof out[key] && value !== null && (!allowed || allowed.includes(value as string))) out[key] = value
  }
  base.custom = { ...defaultSetup().custom, ...base.custom }
  // A printer that has left the list would leave the select empty.
  if (base.printerId !== OTHER && !PRINTERS.some((p) => p.id === base.printerId)) base.printerId = defaultSetup().printerId
  return base
}

export const OTHER = 'other'

export function printerOf(setup: PrintSetup): Printer {
  if (setup.printerId === OTHER) return customPrinter('', [customOf(setup.custom)])
  return PRINTERS.find((p) => p.id === setup.printerId) ?? PRINTERS[0]!
}

/** A custom paper with numbers that make no sense falls back to the margin-free sheet, so the preview stays up. */
export function customOf(custom: CustomPaper): Medium {
  const clamp = (v: number, low: number, high: number, fallback: number) => (Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : fallback)
  const widthMm = clamp(custom.widthMm, 30, 610, 130)
  const heightMm = clamp(custom.heightMm, 30, 1200, 180)
  return customMedium({
    widthMm,
    heightMm,
    marginMm: clamp(custom.marginMm, 0, Math.min(widthMm, heightMm) / 2 - 10, 0),
    dpi: clamp(custom.dpi, 100, 720, 300),
  })
}

export function mediumOf(setup: PrintSetup): Medium {
  const printer = printerOf(setup)
  return printer.media.find((m) => m.id === setup.media[printer.id]) ?? printer.media[0]!
}

/* ------------------------------------------------------------------ paper names */

/** Sizes photographers know by name, by width × height in mm. */
const NAMED: Record<string, string> = {
  '105x148': 'A6', '148x210': 'A5', '210x297': 'A4', '297x420': 'A3', '329x483': 'A3+',
  '101.6x152.4': '10 × 15 cm', '127x178': '13 × 18 cm', '203.2x254': '20 × 25 cm', '279.4x355.6': '28 × 36 cm',
}

export interface PaperName {
  /** "A4", "100 × 148 mm" */
  size: string
  surface: Surface
  borderless: boolean
  /** Word keys under `paper-station.paperKind` for what else sets this medium apart. */
  extra?: 'thick' | 'label' | 'sticker' | 'duo'
}

export function paperName(medium: Medium, number: (v: number) => string = String): PaperName {
  const size = NAMED[`${medium.widthMm}x${medium.heightMm}`] ?? `${number(medium.widthMm)} × ${number(medium.heightMm)} mm`
  const id = medium.id
  const extra = id.includes('thick') ? 'thick' : id.includes('label') ? 'label' : id.includes('sticker') ? 'sticker' : id.includes('duo') ? 'duo' : undefined
  return { size, surface: medium.surface, borderless: medium.borderless, extra }
}

/* ------------------------------------------------------------------ several on a sheet */

export interface Cell {
  id: string
  widthMm: number
  heightMm: number
}

export const CELLS: Cell[] = [
  { id: 'mini', widthMm: 24, heightMm: 36 },
  { id: 'passport', widthMm: 35, heightMm: 45 },
  { id: 'square', widthMm: 45, heightMm: 45 },
  { id: 'wallet', widthMm: 45, heightMm: 68 },
  { id: 'small', widthMm: 60, heightMm: 90 },
  { id: 'card', widthMm: 90, heightMm: 130 },
  { id: 'postcard', widthMm: 100, heightMm: 150 },
  { id: 'large', widthMm: 130, heightMm: 180 },
]

/** Print sizes that fit at least twice on the paper, either way round. */
export function cellsFor(medium: Medium): Cell[] {
  const w = medium.printWidthMm
  const h = medium.printHeightMm
  // 3 mm between prints, as the grid layout leaves.
  const count = (cw: number, ch: number) => Math.floor((w + 3) / (cw + 3)) * Math.floor((h + 3) / (ch + 3))
  return CELLS.filter((c) => Math.max(count(c.widthMm, c.heightMm), count(c.heightMm, c.widthMm)) >= 2)
}

export function cellOf(setup: PrintSetup, medium: Medium): Cell | undefined {
  const cells = cellsFor(medium)
  return cells.find((c) => c.id === setup.cellId) ?? cells[cells.length - 1]
}

/* ------------------------------------------------------------------ layout */

export interface FilmInfo {
  name?: string
  format: FilmFormat
  firstNumber: number
}

export function borderOf(setup: PrintSetup): Border {
  if (setup.border === 'white') return { style: 'white', mm: setup.borderMm }
  if (setup.border === 'wide-bottom') return { style: 'wide-bottom', mm: setup.borderMm }
  if (setup.border === 'passepartout') return { style: 'passepartout' }
  return { style: 'none' }
}

/** `pictures` are the sizes of what will be placed; `first` is the page's first picture. */
export function layoutOptions(setup: PrintSetup, medium: Medium, pictures: PictureSize[], film: FilmInfo, first = 0): LayoutOptions {
  const common = { medium, pictures, first, orientation: setup.orientation, overscan: setup.allowTrim ? 'compensate' : 'none' } as const
  const look: FilmLook = { format: film.format, name: film.name, firstNumber: film.firstNumber, sprockets: setup.sprockets }
  const edge = setup.line === 'none' ? undefined : { style: setup.line }
  if (setup.layout === 'contact') {
    return { ...common, layout: 'contact', film: look, scale: setup.contactScale, title: setup.contactTitle.trim() || undefined }
  }
  const cell = setup.layout === 'grid' ? cellOf(setup, medium) : undefined
  if (cell) {
    // Small prints carry a thinner margin, in proportion to their short side.
    const mm = Math.min(setup.borderMm, 0.06 * Math.min(cell.widthMm, cell.heightMm))
    const border: Border = setup.border === 'none' || setup.border === 'film' ? { style: 'none' } : borderOf({ ...setup, borderMm: mm })
    return { ...common, layout: 'grid', cell, fit: setup.fit, border, edge, cropMarks: setup.cropMarks, repeat: setup.gridSource === 'current' }
  }
  if (setup.border === 'film') return { ...common, layout: 'single', film: look }
  // On tiny labels a 5 mm margin would leave nothing to print.
  const borderMm = Math.min(setup.borderMm, 0.15 * Math.min(medium.printWidthMm, medium.printHeightMm))
  return { ...common, layout: 'single', fit: setup.fit, border: borderOf({ ...setup, borderMm }), edge }
}
