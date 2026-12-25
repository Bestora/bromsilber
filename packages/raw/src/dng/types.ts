import type { Mat3, Vec3, Vec4, Xy } from '../../../engine/src/types/common.ts'
import type { GainMap, SourceExif } from '../../../engine/src/types/image.ts'

/** What the main image holds. `other`: a colour filter array that is not a 2×2 RGB Bayer pattern, or unusual planes. */
export type DngLayout = 'bayer' | 'rgb' | 'mono' | 'other'

export interface DngRect {
  x: number
  y: number
  width: number
  height: number
}

/** Metadata of the main raw image of a DNG. Levels, patterns and gain maps are relative to the ActiveArea. */
export interface DngInfo {
  dngVersion: number[]
  /** Size of the ActiveArea, in sensor orientation. This is what `decodeDngSamples` returns. */
  width: number
  height: number
  /** Size of the stored image, including masked pixels. */
  rawWidth: number
  rawHeight: number
  /** The ActiveArea inside the stored image. */
  activeArea: DngRect
  /** DefaultCropOrigin/Size, relative to the ActiveArea. */
  defaultCrop: DngRect
  /** Horizontal and vertical scale that makes pixels square. */
  defaultScale: [number, number]

  layout: DngLayout
  samplesPerPixel: number
  bitsPerSample: number
  /** 1 unsigned integer, 3 floating point. */
  sampleFormat: number
  compression: number
  /** 32803 colour filter array, 34892 LinearRaw. */
  photometric: number
  /** Repeat pattern of the colour filter array, row by row: 0 red, 1 green, 2 blue, 3.. other colours. */
  cfaPattern?: { rows: number; columns: number; colors: number[] }
  /** `cfaPattern` in the form of `SourceImage.cfa`, only for layout `bayer`. */
  cfa?: Vec4

  /** BlackLevel repeat pattern (rows × columns × samplesPerPixel values) and the per row and column corrections. */
  blackLevel: { rows: number; columns: number; values: number[]; deltaH?: number[]; deltaV?: number[] }
  /** One per sample. */
  whiteLevel: number[]
  linearizationTable?: Uint16Array
  /**
   * Levels as `SourceImage` wants them: per CFA position (bayer) or per channel (rgb, mono). Where the file's black level
   * varies more finely than that, `decodeDngSamples` removes the difference from the samples.
   */
  black: Vec4
  white: Vec4

  color: DngColor
  /** Exposure compensation in stops that a raw converter should apply by default. */
  baselineExposure: number
  /** Noise of this camera relative to the DNG reference camera. */
  baselineNoise: number
  /** Per colour plane: variance = scale·signal + offset, signal normalised to 0..1. */
  noiseProfile?: { scale: number; offset: number }[]

  /** EXIF orientation 1..8. */
  orientation: number
  exif: SourceExif
  /** From OpcodeList2, relative to the ActiveArea. Maps that change nothing are omitted. */
  gainMaps: GainMap[]
  /** From OpcodeList3. Reported only: lens distortion is not corrected. */
  warpRectilinear: WarpRectilinear[]
  /** The largest embedded JPEG: `bytes.subarray(offset, offset + length)`. */
  preview?: { offset: number; length: number; width: number; height: number }

  storage: DngStorage
  /** Things in the file that this reader does not apply. */
  warnings: string[]
}

export interface DngColor {
  /** XYZ → camera, for the two calibration illuminants. Row-major. */
  colorMatrix1?: Mat3
  colorMatrix2?: Mat3
  /** White balanced camera → XYZ D50. */
  forwardMatrix1?: Mat3
  forwardMatrix2?: Mat3
  /** Per unit correction; already dropped if its signature does not match the profile's. */
  cameraCalibration1?: Mat3
  cameraCalibration2?: Mat3
  analogBalance: Vec3
  illuminant1?: Illuminant
  illuminant2?: Illuminant
  /** A file carries one of the two. */
  asShotNeutral?: Vec3
  asShotWhiteXy?: Xy
}

export interface Illuminant {
  /** EXIF LightSource code; 255 = described by IlluminantData. */
  code: number
  xy: Xy
  /** Correlated colour temperature in kelvin, as the DNG SDK uses it to interpolate between the matrices. */
  cct: number
}

export interface WarpRectilinear {
  /** Per plane: kr0, kr1, kr2, kr3, kt0, kt1. */
  coefficients: number[][]
  /** Optical centre relative to the image size. */
  center: Xy
}

/** Where the compressed samples are and how they are arranged. */
export interface DngStorage {
  littleEndian: boolean
  /** Size of a tile, or of a strip (width = rawWidth). */
  chunkWidth: number
  chunkHeight: number
  tiled: boolean
  offsets: number[]
  byteCounts: number[]
  predictor: number
  planarConfiguration: number
  /** DNG 1.7: the stored image holds this many row and column fields one after the other. */
  rowInterleave: number
  columnInterleave: number
}
