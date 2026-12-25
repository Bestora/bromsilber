/** Choices for "Save file": which formats, depths and colour spaces go together, and what the file will be like. */
import { exportName } from '@bromsilber/engine/export/names'
import type { OutputSpace } from '@bromsilber/engine/types/image'
import type { ExportOptions } from '../../contracts.ts'

export type FileFormat = ExportOptions['format']
export type Depth = ExportOptions['bits']

export interface FileSetup {
  format: FileFormat
  bits: Depth
  colorSpace: OutputSpace
  /** JPEG only, 0..1. */
  quality: number
  /** Longest side in pixels; 0 = full size. */
  maxSide: number
  grain: 'crystals' | 'fast'
  dpi: number
}

export const defaultFileSetup = (): FileSetup => ({ format: 'jpeg', bits: 8, colorSpace: 'srgb', quality: 0.92, maxSide: 0, grain: 'crystals', dpi: 300 })

export const DEPTHS: Record<FileFormat, Depth[]> = { jpeg: [8], png: [8, 16], tiff: [16, 32] }

/** Linear and XYZ need floating point, or their shadows fall apart. */
export function spacesFor(bits: Depth): OutputSpace[] {
  if (bits === 32) return ['linear-rec2020', 'xyz-d50', 'srgb', 'display-p3', 'adobe-rgb', 'prophoto', 'rec2020']
  if (bits === 16) return ['prophoto', 'rec2020', 'adobe-rgb', 'display-p3', 'srgb']
  return ['srgb', 'display-p3', 'adobe-rgb']
}

/** Keeps the three choices consistent after one of them changed. */
export function normalise(setup: FileSetup): FileSetup {
  const depths = DEPTHS[setup.format]
  const bits = depths.includes(setup.bits) ? setup.bits : depths[0]!
  const spaces = spacesFor(bits)
  const colorSpace = spaces.includes(setup.colorSpace) ? setup.colorSpace : bits === 8 ? 'srgb' : spaces[0]!
  return { ...setup, bits, colorSpace }
}

export function exportOptions(setup: FileSetup): ExportOptions {
  const { format, bits, colorSpace, quality, maxSide, dpi, grain } = normalise(setup)
  return {
    format,
    bits,
    colorSpace,
    dpi,
    ...(format === 'jpeg' ? { quality } : {}),
    ...(maxSide > 0 ? { maxSide } : {}),
    ...(grain === 'fast' ? { grain } : {}),
  }
}

export interface Size {
  width: number
  height: number
}

/** Size of the saved picture: the photo, never enlarged. */
export function outputSize(photo: Size, maxSide: number): Size {
  const k = maxSide > 0 ? Math.min(1, maxSide / Math.max(photo.width, photo.height)) : 1
  return { width: Math.round(photo.width * k), height: Math.round(photo.height * k) }
}

/** Rough size of the file in bytes. JPEG and PNG depend on grain and subject, so these are ballpark numbers. */
export function estimateBytes(size: Size, setup: FileSetup): number {
  const pixels = size.width * size.height
  const { format, bits, quality } = normalise(setup)
  // Film grain compresses badly: bytes per pixel measured on grainy pictures.
  if (format === 'jpeg') return pixels * (0.18 + 1.4 * Math.max(0, quality - 0.6) ** 1.6 * 2)
  const raw = pixels * 3 * (bits / 8)
  return format === 'png' ? raw * (bits === 8 ? 0.7 : 0.85) : raw * (bits === 8 ? 0.75 : bits === 16 ? 0.85 : 1)
}

export function fileName(source: string, film: string, pushStops: number, format: FileFormat): string {
  return exportName(source, film, pushStops, format === 'jpeg' ? 'jpg' : format === 'tiff' ? 'tif' : 'png')
}
