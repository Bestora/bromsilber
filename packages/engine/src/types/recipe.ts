import type { Points, Vec4 } from './common.ts'

/** Everything the user decides for one photo (`recipe/1`). Plain JSON, saved next to the photo. */
export interface Recipe {
  schema: 'recipe/1'
  filmId: string
  frame: FrameSettings
  exposure: ExposureSettings
  development: DevelopmentSettings
  output: ScanSettings | PrintSettings | DirectSettings
  /** Number of the frame on the roll: decides where every crystal lies. */
  seed: number
}

export interface FrameSettings {
  format: FilmFormat
  /** Crop in the upright image, 0..1. Default is the whole image. */
  crop?: { x: number; y: number; width: number; height: number }
  /** Extra rotation in quarter turns, clockwise. */
  turns?: 0 | 1 | 2 | 3
}

/** Long side × short side of the image on the film decides how big the grain is in the picture. */
export type FilmFormat = '35mm' | 'half-frame' | 'super-35' | 'super-16' | 'super-8' | '645' | '6x6' | '6x7' | '6x9' | '4x5' | '8x10' | '110' | 'instax-mini' | 'polaroid' | 'pack-film'

export interface ExposureSettings {
  /** Exposure compensation in stops relative to normal metering at the film's box speed. */
  ev: number
  /** `film`: keep the colour of the scene light. `corrected`: filter it to the film's balance. */
  white: 'film' | 'corrected'
  /** Fine tuning in `corrected` mode: mired shift (positive = warmer) and green–magenta tint. */
  warmth?: number
  tint?: number
  /** Id of a filter on the lens (data/spectra/filters.json). */
  filterId?: string
  /** Exposure time on film in seconds; default from EXIF. Matters for reciprocity failure. */
  shutterS?: number
  /** Light falloff towards the corners in stops, 0 = none. */
  vignetteStops?: number
  /** Finished pictures only: how much brighter than white the light sources were, in stops. Default: the estimate of `FilmSession.load`. */
  lamps?: number
}

export interface DevelopmentSettings {
  /** Push (positive) or pull (negative) in stops; translated into development time. */
  pushStops: number
  /** Difference to the standard temperature in °C. */
  celsiusOffset: number
  agitation: 'continuous' | 'normal' | 'reduced' | 'stand'
  /** Black and white: id of the developer. */
  developerId?: string
  /** Share of the silver left in colour film, 0 = normal, 1 = bleach skipped. */
  bleachBypass?: number
}

export interface ScanSettings {
  mode: 'scan'
  scannerId: string
  inversion: 'profiled' | 'basic'
  /** Brightness in stops. */
  brightness: number
  /** 1 = normal contrast. */
  contrast: number
  /** Colour balance per channel in stops (red, green, blue). */
  balance: [number, number, number]
  /** Output black and white points, 0..1 of the density range. */
  black: number
  white: number
  saturation?: number
}

export interface PrintSettings {
  mode: 'print'
  paperId: string
  /** Print exposure relative to the neutral mid grey print, in stops (positive = darker print). */
  exposure: number
  /** Dichroic filters in CC units on top of the neutral filter pack (cyan, magenta, yellow). */
  filters: [number, number, number]
  /** Variable-contrast paper: grade 0..5 (00 = -1). */
  grade?: number
  /** Dodging and burning: soft circles or gradients in the upright image, in stops. */
  local?: LocalExposure[]
  /** Pre-flash of the paper as a share of the exposure to the first visible tone, 0..1. */
  preflash?: number
}

export interface LocalExposure {
  shape: 'circle' | 'gradient'
  x: number
  y: number
  /** circle: radius. gradient: length. Relative to the image's long side. */
  size: number
  angle?: number
  feather: number
  /** Positive = burn (darker), negative = dodge (lighter). */
  stops: number
}

/** Look at the film itself. */
export interface DirectSettings {
  mode: 'direct'
  /** `lightbox`: as it looks on a light table. `projection`: slide projector. */
  view: 'lightbox' | 'projection'
  brightness: number
}

/** Developer for black-and-white film: how it differs from the film's reference developer. */
export interface Developer {
  schema: 'developer/1'
  id: string
  name: string
  description: string
  /** Relative development rate. */
  activity: number
  /** Threshold change in photons: negative = more speed. */
  thresholdShift: number
  /** Silver solvent: grains get finer, 0 = none, 1 = strong. */
  solvent: number
  /** Multiplies the exhaustion of the film's process: dilute developers compensate. */
  exhaustion: number
  /** Multiplies the inhibition (edge effects). */
  acutance: number
  fog: number
  /** Image stain of pyro developers: spectral density per unit of silver density. */
  stain?: Points
  /** Standard time in minutes by film id, if published. */
  times?: Record<string, number>
}

/** Picture area. Polaroid: integral film (SX-70, 600) and peel-apart pack film (3¼ × 4¼ inch). */
export const FORMAT_MM: Record<FilmFormat, [number, number]> = {
  '35mm': [36, 24], 'half-frame': [24, 18], 'super-35': [24.89, 18.66], 'super-16': [12.52, 7.41], 'super-8': [5.79, 4.01],
  '645': [56, 41.5], '6x6': [56, 56], '6x7': [69.5, 56], '6x9': [84, 56], '4x5': [120, 95], '8x10': [245, 194], '110': [17, 13], 'instax-mini': [62, 46],
  polaroid: [79, 79], 'pack-film': [95, 73],
}

/** The size a film is mainly sold in (`Packaging.format`). A file from elsewhere may name one that does not exist. */
export function mainFormat(film: { packaging?: { format?: FilmFormat } }): FilmFormat {
  const format = film.packaging?.format
  return format && format in FORMAT_MM ? format : '35mm'
}

export type LaneValues = Vec4
