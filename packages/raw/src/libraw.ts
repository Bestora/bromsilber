// LibRaw in WebAssembly: camera file bytes in, sensor samples and metadata out. No processing beyond what the
// layout needs, so that the engine can do the demosaicing and colour science itself.
import type { Mat3, Vec3 } from '@bromsilber/engine/types/common'
import type { SourceExif } from '@bromsilber/engine/types/image'
import createModule from '../wasm/libraw.mjs'

export interface RawFile {
  /** Visible size in sensor orientation (before `orientation` is applied). */
  width: number
  height: number
  layout: 'bayer' | 'rgb'
  /**
   * bayer: width·height samples exactly as the file stores them (after its linearisation curve), black not subtracted.
   * rgb (X-Trans, Foveon, linear and monochrome files): width·height·3 samples, demosaiced linear camera RGB with
   * black subtracted and white scaled to 65535; not white balanced.
   */
  data: Uint16Array<ArrayBuffer>
  /** bayer only. Colour of the top left 2×2 pattern, row by row: 0 red, 1 green, 2 blue. */
  cfa?: [number, number, number, number]
  /** Per CFA position (bayer) or channel (rgb, fourth value unused), in units of `data`. May be fractional. */
  black: [number, number, number, number]
  white: [number, number, number, number]
  /**
   * White balance multipliers as shot, in LibRaw's order R, G, B, G2. G2 is 0 if the camera stores only one.
   * Absent if LibRaw found none, e.g. in DNG files that record the white as AsShotWhiteXY.
   */
  cameraMul?: [number, number, number, number]
  /** XYZ (D65) → camera RGB from LibRaw's camera table. Usually absent for DNG files, which carry \`dng\`. */
  camXyz?: Mat3
  /** DNG files only, as stored in the file. */
  dng?: DngColor
  /** True if `data` already has the white balance baked in (some reduced size raw formats). */
  whiteBalanceApplied: boolean
  /** EXIF orientation 1..8, not applied to `data`. */
  orientation: number
  /** The area the camera itself would output, inside the visible area, if the file names a smaller one. */
  crop?: { left: number; top: number; width: number; height: number }
  exif: SourceExif
  /** Largest embedded JPEG preview. */
  preview?: Uint8Array<ArrayBuffer>
  /**
   * LibRaw met irregular data but delivered an image: a corrupt or truncated file, or something harmless such as the
   * values above the declared bit depth in some Samsung DNGs. Worth a hint to the user, not a reason to reject.
   */
  dataWarning: boolean
}

export interface DngColor {
  version: string
  /** Up to two calibration illuminants. */
  calibrations: {
    /** EXIF LightSource code, e.g. 17 = standard light A, 21 = D65. */
    illuminant: number
    /** XYZ → camera. */
    colorMatrix?: Mat3
    /** White balanced camera → XYZ D50. */
    forwardMatrix?: Mat3
    cameraCalibration?: Mat3
  }[]
  analogBalance?: Vec3
  asShotNeutral?: Vec3
  /** In stops. */
  baselineExposure?: number
}

export interface LibRaw {
  /** Decodes one file. Throws an Error if LibRaw cannot read it. */
  read(bytes: Uint8Array): RawFile
}

/**
 * Loads the decoder. Its WebAssembly memory grows to what the largest file needed (170 MB for 45 megapixels) and is
 * only returned when the object is garbage collected, so drop it when it is no longer needed.
 */
export async function openLibRaw(): Promise<LibRaw> {
  const wasm = await createModule()
  let crashed = false
  return {
    read(bytes) {
      if (crashed) throw new Error('LibRaw crashed on an earlier file, open a new instance')
      const pointer = wasm._malloc(bytes.length) >>> 0
      if (!pointer) throw new Error('LibRaw: not enough memory for the file')
      let result
      try {
        wasm.HEAPU8.set(bytes, pointer)
        result = wasm.decode(pointer, bytes.length)
      } catch (cause) {
        // A trap skips all cleanup, so this memory and stack must not be used again.
        crashed = true
        throw new Error('LibRaw crashed while decoding', { cause })
      }
      wasm._free(pointer)
      if ('error' in result) throw new Error(`LibRaw: ${result.error}`)
      return result
    },
  }
}
