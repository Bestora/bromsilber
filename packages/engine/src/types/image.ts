import type { Mat3, Vec3, Xy } from './common.ts'

/** Decoded camera file, before any processing. Produced by @bromsilber/raw. */
export interface SourceImage {
  /** Visible size in sensor orientation (before `orientation` is applied). */
  width: number
  height: number
  layout: 'bayer' | 'rgb'
  /** bayer: width·height samples. rgb: width·height·3 samples, interleaved. */
  data: Uint16Array | Float32Array
  /** bayer only. Colour of the 2×2 pattern, row by row: 0 red, 1 green, 2 blue. */
  cfa?: [number, number, number, number]
  /** Black level per CFA position (bayer) or per channel (rgb, fourth value unused), in units of `data`. */
  black: [number, number, number, number]
  /** Saturation level in units of `data`, same indexing as `black`. */
  white: [number, number, number, number]
  /**
   * Highlights have been restored already, e.g. in a shrunk copy the engine made of a camera file: values at or above `white`
   * are light, not clipping, and are taken as they are.
   */
  highlightsRestored?: boolean
  /**
   * A finished picture (JPEG, HEIC, PNG …) with linear RGB samples: a camera or a person has already decided how bright everything looks,
   * and light sources are plain white, however much brighter they were (source/lamps.ts).
   */
  finished?: boolean
  /**
   * Finished pictures with a gain map (Ultra HDR, ISO 21496-1) only: the brightest value the file can hold, as a factor of
   * `white`. `white` is still the white of the picture; samples above it are light that the file has recorded.
   */
  headroom?: number
  /** With `headroom`: the estimate of the light sources (source/lamps.ts) made from the picture before the map was applied. */
  lampsAsShown?: number
  /** Lens shading correction from the file. Multiply after subtracting black. */
  gainMaps?: GainMap[]
  color: SourceColor
  /** Normalised value (0..1 between black and white) of an 18 % grey card under metered exposure. 0.128 by ISO 12232. */
  midGrey: number
  /** EXIF orientation 1..8. The engine applies it: users always see the upright image. */
  orientation: number
  exif: SourceExif
}

export interface SourceColor {
  /** Camera RGB (linear, black/white normalised, NOT white balanced) → XYZ as seen in the scene, not adapted. Row-major. */
  toXyz: Mat3
  /** Chromaticity of the light in the scene, estimated by the camera. */
  whiteXy: Xy
  /** Camera RGB of that white, largest component 1. */
  neutral: Vec3
}

/** DNG GainMap: gain sampled on a regular grid over the image, bilinear in between. */
export interface GainMap {
  /** CFA positions (0..3) or RGB channels this map applies to. */
  planes: number[]
  columns: number
  rows: number
  /** Position of the first sample and distance between samples, relative to the image size (0..1). */
  originX: number
  originY: number
  spacingX: number
  spacingY: number
  gains: Float32Array
}

export interface SourceExif {
  make?: string
  model?: string
  lens?: string
  iso?: number
  shutterS?: number
  aperture?: number
  focalLengthMm?: number
  takenAt?: string
}

/** 8 or 16 bit RGB(A) pixels ready for a file or a canvas. */
export interface OutputImage {
  width: number
  height: number
  channels: 3 | 4
  data: Uint8ClampedArray | Uint16Array | Float32Array
  colorSpace: OutputSpace
}

export type OutputSpace = 'srgb' | 'display-p3' | 'adobe-rgb' | 'prophoto' | 'rec2020' | 'linear-rec2020' | 'xyz-d50'
