// Any picture a photographer hands in → SourceImage. RAW files of all makers go through LibRaw; DNG is read by our own
// reader, which knows the colour tags, lens shading maps and JPEG XL; finished pictures are only linearised.
import { sourceColorFromMatrices, sourceColorFromSpace, standInForSrgbMatrices, type CameraProfile } from '@bromsilber/engine/color/camera'
import { D65_XY, SPACES } from '@bromsilber/engine/color/spaces'
import { diag3, mul3 } from '@bromsilber/engine/math/linalg'
import type { Mat3, Vec3, Vec4 } from '@bromsilber/engine/types/common'
import type { GainMap, SourceColor, SourceImage } from '@bromsilber/engine/types/image'
import { decodePicture, type ImageDecoder } from './bitmap.ts'
import { decodeDngSamples, readDng, type DngInfo, type DngRect, type Illuminant, type JxlDecoder } from './dng/index.ts'
import { alignedCrop } from './dng/read.ts'
import { numbers } from './dng/tiff.ts'
import { DecodeError } from './errors.ts'
import { openLibRaw, type RawFile } from './libraw.ts'
import { cr3Metadata, embeddedPreview, orientJpeg } from './preview.ts'
import { isCutOff, sniff, tryTiff, type FileType } from './sniff.ts'

export interface DecodedImage extends SourceImage {
  /** The camera's own JPEG, tagged to display upright. */
  preview?: Uint8Array<ArrayBuffer>
  /** Things that may make the picture differ from what the person expects. */
  warnings: string[]
}

export interface DecodeOptions {
  /** Replaces the built in libjxl for JPEG XL compressed DNGs. */
  jxl?: JxlDecoder
  /** Decodes JPEG, PNG, WebP, AVIF where `createImageBitmap` is missing (Node). */
  decodeImage?: ImageDecoder
}

export type FileInput = Uint8Array | ArrayBuffer | Blob

/** No photo comes near 2 GiB; such a file is a video or a disk image, and reading it would only end the tab. */
const MOST_BYTES = 2 ** 31

export async function readBytes(file: FileInput): Promise<Uint8Array> {
  if (file instanceof Uint8Array) return file
  if (file instanceof ArrayBuffer) return new Uint8Array(file)
  // Not `memory`: closing other programs or exporting smaller would not help.
  if (file.size >= MOST_BYTES) throw new DecodeError('unsupported-format', 'the file is larger than 2 GB')
  try {
    return new Uint8Array(await file.arrayBuffer())
  } catch (cause) {
    // A card that was pulled out, a cloud file that is not there, a file changed after it was chosen.
    const message = cause instanceof Error ? cause.message : String(cause)
    throw new DecodeError(cause instanceof RangeError ? 'memory' : 'damaged', `the file could not be read: ${message}`, { cause })
  }
}

/** ISO 12232 (saturation based speed): an 18 % card under metered exposure reaches 12.8 % of saturation. */
const ISO_MID_GREY = 0.128
const JPEG_XL = 52546
const CFA = 32803

/**
 * Canon (docs/research/camera-colour.md, sections 5 to 7): `baseline` is the exposure shift Adobe applies, `linearWhite`
 * the level that shift refers to. LibRaw reports the converter's full scale as white, which is higher.
 */
const CANON: Record<string, { baseline: number; linearWhite?: number }> = {
  'EOS R5': { baseline: 0.52, linearWhite: 12735 },
  'EOS R5m2': { baseline: 0.52, linearWhite: 13535 },
  'EOS R5 Mark II': { baseline: 0.52, linearWhite: 13535 },
  'EOS R6': { baseline: 0.37 },
  'EOS R6m2': { baseline: 0.27 },
  'EOS R6 Mark II': { baseline: 0.27 },
}

/** Highlight Tone Priority underexposes the sensor by a stop: MakerNote LightingOpt, fourth value. */
function highlightTonePriority(bytes: Uint8Array): boolean {
  const block = cr3Metadata(bytes, 'CMT3')
  const tiff = block && tryTiff(block)
  const setting = tiff && numbers(tiff, tiff.ifds[0], 0x4018, 16)?.[3]
  return setting === 1 || setting === 2
}

function midGreyOfRaw(raw: RawFile, bytes: Uint8Array, type: FileType): number {
  if (raw.exif.make !== 'Canon') return ISO_MID_GREY
  // Highlight Tone Priority is a setting of every Canon, not only of the models with a known shift.
  const htp = type === 'cr3' && highlightTonePriority(bytes) ? 1 : 0
  const canon = CANON[raw.exif.model ?? '']
  if (!canon) return ISO_MID_GREY * 2 ** -htp
  const [black, white] = [raw.black[0], raw.white[0]]
  const scale = raw.layout === 'bayer' && canon.linearWhite && canon.linearWhite < white ? (canon.linearWhite - black) / (white - black) : 1
  return ISO_MID_GREY * 2 ** -(canon.baseline + htp) * scale
}

/** Mid grey of a DNG. No camera shifts by more than a few stops; anything beyond is a broken tag. */
function midGreyOfDng(baselineExposure: number): number {
  return ISO_MID_GREY * 2 ** -Math.min(8, Math.max(-8, baselineExposure || 0))
}

/** The colour model knows the standard EXIF light sources; a custom one is replaced by the closest in temperature. */
function illuminantCode({ code, cct }: Illuminant): number {
  if (code !== 255) return code
  const standard: [number, number][] = [[17, 2850], [23, 5000], [20, 5500], [21, 6500], [22, 7500]]
  return standard.reduce((best, next) => (Math.abs(next[1] - cct) < Math.abs(best[1] - cct) ? next : best))[0]
}

/** Camera RGB taken as sRGB after white balance: for monochrome files and cameras without a matrix. */
function assumedColor(neutral: Vec3): SourceColor {
  const balance = diag3(neutral.map((v) => 1 / v))
  return { toXyz: mul3(SPACES.srgb.toXyz, balance), whiteXy: D65_XY, neutral }
}

const NO_PROFILE = 'There is no colour profile for this camera yet; colours are approximate'
const BROKEN_PROFILE = 'The colour profile in this file is broken; colours are approximate'
const PLACEHOLDER_PROFILE = 'The matrices in this file are only those of sRGB, not of its sensor; colours are those of a similar phone sensor and approximate'

/**
 * The colour model rejects matrices and whites that make no sense (all zero, singular). The samples are still good, so
 * such a file opens with assumed colours instead of failing.
 */
function colorOrAssumed(profile: CameraProfile, warnings: string[]): SourceColor {
  try {
    const color = sourceColorFromMatrices(profile)
    if ([...color.toXyz, ...color.neutral, ...color.whiteXy].every(Number.isFinite)) return color
  } catch {
    // Said below.
  }
  warnings.push(BROKEN_PROFILE)
  return assumedColor(usableNeutral(profile.asShotNeutral))
}

/** A white with the largest component 1, or grey if there is none to speak of. */
function usableNeutral(neutral: Vec3 | undefined): Vec3 {
  if (!neutral?.every((v) => v > 0 && Number.isFinite(v))) return [1, 1, 1]
  const top = Math.max(...neutral)
  return neutral.map((v) => v / top) as Vec3
}

function dngColor({ color, photometric }: DngInfo, warnings: string[]): SourceColor {
  if (!color.colorMatrix1) {
    warnings.push(NO_PROFILE)
    return assumedColor(usableNeutral(color.asShotNeutral))
  }
  const profile: CameraProfile = {
    colorMatrix1: color.colorMatrix1,
    illuminant1: color.illuminant1 ? illuminantCode(color.illuminant1) : 21,
    colorMatrix2: color.colorMatrix2,
    illuminant2: color.illuminant2 && illuminantCode(color.illuminant2),
    calibration1: color.cameraCalibration1,
    calibration2: color.cameraCalibration2,
    forwardMatrix1: color.forwardMatrix1,
    forwardMatrix2: color.forwardMatrix2,
    analogBalance: color.analogBalance,
    asShotNeutral: color.asShotNeutral,
    // Without either tag daylight is the only reasonable guess.
    asShotWhiteXy: color.asShotWhiteXy ?? (color.asShotNeutral ? undefined : D65_XY),
  }
  // Only a colour filter array proves that sRGB matrices are not meant: demosaiced samples could be in sRGB.
  const standIn = photometric === CFA ? standInForSrgbMatrices(profile) : undefined
  if (standIn) warnings.push(PLACEHOLDER_PROFILE)
  return colorOrAssumed(standIn ?? profile, warnings)
}

/** LibRaw's matrix for D65 with the multipliers as shot. */
function rawColor(raw: RawFile, warnings: string[]): SourceColor {
  const [r, g, b, g2] = raw.cameraMul ?? [0, 0, 0, 0]
  const green = g2 > 0 ? (g + g2) / 2 : g
  const neutral: Vec3 | undefined = r > 0 && green > 0 && b > 0 ? [green / r, 1, green / b] : undefined
  let color: SourceColor
  if (raw.camXyz) {
    color = colorOrAssumed({ colorMatrix1: raw.camXyz, illuminant1: 21, asShotNeutral: neutral, asShotWhiteXy: neutral ? undefined : D65_XY }, warnings)
  } else {
    warnings.push(NO_PROFILE)
    color = assumedColor(usableNeutral(neutral))
  }
  if (!raw.whiteBalanceApplied) return color
  // The camera already divided the data by its white: undo that inside the matrix.
  return { toXyz: mul3(color.toXyz, diag3(color.neutral)) as Mat3, whiteXy: color.whiteXy, neutral: [1, 1, 1] }
}

/**
 * Cuts the image to a rectangle (see `alignedCrop`) and moves the gain maps, whose positions are relative to the image,
 * with it. The samples move inside their own array, so that a 50 megapixel picture does not exist twice: the image
 * handed in is used up.
 */
export function cropImage(image: DecodedImage, rect: DngRect): DecodedImage {
  const bayer = image.layout === 'bayer'
  const { x, y, width, height } = alignedCrop(rect, image.width, image.height, bayer)
  if (width <= 0 || height <= 0 || (width === image.width && height === image.height)) return image
  const channels = bayer ? 1 : 3
  const length = width * height * channels
  // Every row moves towards the start, so none is overwritten before it has been moved.
  for (let row = 0; row < height; row++) {
    const from = ((y + row) * image.width + x) * channels
    image.data.copyWithin(row * width * channels, from, from + width * channels)
  }
  // A narrow border stays behind as slack; a large cut (a 1:1 or crop setting) is worth the copy that frees it.
  const data = length >= image.data.length * 0.875 ? image.data.subarray(0, length) : image.data.slice(0, length)
  const gainMaps = image.gainMaps?.map((map): GainMap => ({
    ...map,
    originX: (map.originX * image.width - x) / width,
    originY: (map.originY * image.height - y) / height,
    spacingX: (map.spacingX * image.width) / width,
    spacingY: (map.spacingY * image.height) / height,
  }))
  return { ...image, width, height, data, gainMaps }
}

/**
 * A new LibRaw for every file. WebAssembly memory only grows (170 MB after a 45 megapixel CR3) and is only given back
 * with the whole instance, which the developing that follows needs more than we need the 0.1 s a new one costs.
 */
async function readWithLibRaw(bytes: Uint8Array, type: FileType): Promise<RawFile> {
  try {
    return (await openLibRaw()).read(bytes)
  } catch (cause) {
    throw librawError(cause instanceof Error ? cause.message : String(cause), bytes, type, cause)
  }
}

/** Refused allocations of every kind, and LibRaw's own size limit. */
const MEMORY = /memory|allocation failed|Invalid (typed )?array(buffer)? length|too big/i

function librawError(message: string, bytes: Uint8Array, type: FileType, cause: unknown): DecodeError {
  const options = { cause }
  if (MEMORY.test(message)) return new DecodeError('memory', message, options)
  if (isCutOff(bytes, type) || /truncated|unexpected end|data error|crashed|input\/output|outside the sensor/i.test(message)) return new DecodeError('damaged', message, options)
  if (/unsupported|not raw|four filter colours/i.test(message)) return new DecodeError(type === 'unknown' ? 'unsupported-format' : 'unsupported-camera', message, options)
  if (!/^LibRaw:/.test(message)) return new DecodeError('worker', message, options)
  return new DecodeError('damaged', message, options)
}

/** Both decoders end here: refuses what the engine cannot work with and cuts to the camera's own crop. */
function finish(image: DecodedImage, crop: DngRect | undefined, bytes: Uint8Array, type: FileType): DecodedImage {
  if (!(image.width >= 2 && image.height >= 2)) throw new DecodeError('damaged', `impossible size ${image.width} × ${image.height}`)
  if (!image.black.every((black, i) => image.white[i] > black)) throw new DecodeError('damaged', 'the white level is not above the black level')
  if (isCutOff(bytes, type)) image.warnings.push('The file is incomplete; parts of it are missing')
  // A crop to less than one 2×2 cell comes from a broken tag.
  return crop && crop.width >= 2 && crop.height >= 2 ? cropImage(image, crop) : image
}

/** `dng`: our reading of the same file, whose tags are better than LibRaw's. */
async function decodeRaw(bytes: Uint8Array, type: FileType, dng?: DngInfo): Promise<DecodedImage> {
  const raw = await readWithLibRaw(bytes, type)
  const warnings: string[] = dng ? [...dng.warnings] : []
  if (raw.dataWarning) warnings.push('The file contains irregular data; parts of the picture may be wrong')
  // Shading maps are tied to the ActiveArea and to CFA positions or channels: they only fit data of that very shape,
  // not for example an X-Trans file that LibRaw has demosaiced.
  const fits = dng && dng.width === raw.width && dng.height === raw.height
  const gainMaps = fits && dng.layout === raw.layout ? dng.gainMaps : []
  if (dng?.gainMaps.length && !gainMaps.length) warnings.push('The lens shading correction of this file could not be applied')
  const image: DecodedImage = {
    width: raw.width,
    height: raw.height,
    layout: raw.layout,
    data: raw.data,
    cfa: raw.cfa,
    black: raw.black,
    white: raw.white,
    gainMaps: gainMaps.length ? gainMaps : undefined,
    color: dng ? dngColor(dng, warnings) : rawColor(raw, warnings),
    midGrey: dng || raw.dng ? midGreyOfDng(dng?.baselineExposure ?? raw.dng?.baselineExposure ?? 0) : midGreyOfRaw(raw, bytes, type),
    orientation: raw.orientation,
    exif: raw.exif,
    preview: embeddedPreview(bytes, type) ?? (raw.preview && orientJpeg(raw.preview, raw.orientation)),
    warnings,
  }
  const crop = fits ? dng.defaultCrop : raw.crop && { x: raw.crop.left, y: raw.crop.top, width: raw.crop.width, height: raw.crop.height }
  return finish(image, crop, bytes, type)
}

async function decodeDng(bytes: Uint8Array, options: DecodeOptions): Promise<DecodedImage> {
  const info = readDng(bytes)
  // Unusual colour filter arrays (X-Trans and the like) need LibRaw's demosaicing.
  if (!info || info.layout === 'other') return decodeRaw(bytes, 'dng', info)

  let samples
  try {
    samples = await decodeDngSamples(bytes, info, { jxl: options.jxl })
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    // LibRaw would only try the same allocation again.
    if (MEMORY.test(message)) throw new DecodeError('memory', message, { cause })
    // Missing data is missing for LibRaw too, and it would blame the camera.
    if (isCutOff(bytes, 'dng') || /tile or strip/.test(message)) throw new DecodeError('damaged', message, { cause })
    // LibRaw cannot read JPEG XL.
    if (info.compression === JPEG_XL) {
      const missing = /resolve|Cannot find|dynamically imported|fetch/i.test(message)
      throw new DecodeError(missing ? 'unsupported-format' : 'damaged', missing ? `the JPEG XL decoder is not available: ${message}` : message, { cause })
    }
    // Lossy JPEG and other variants our reader leaves out.
    return decodeRaw(bytes, 'dng', info)
  }

  let data = samples.data
  if (info.layout === 'mono') {
    data = data instanceof Float32Array ? new Float32Array(data.length * 3) : new Uint16Array(data.length * 3)
    for (let i = 0; i < samples.data.length; i++) data.fill(samples.data[i], 3 * i, 3 * i + 3)
  }
  const warnings = [...info.warnings]
  // The replicated grey of a monochrome file takes the file's map on all three channels.
  const gainMaps = info.layout === 'mono' ? info.gainMaps.map((map) => ({ ...map, planes: [0, 1, 2] })) : info.gainMaps
  const image: DecodedImage = {
    width: samples.width,
    height: samples.height,
    layout: info.layout === 'bayer' ? 'bayer' : 'rgb',
    data,
    cfa: info.cfa,
    black: [...info.black] as Vec4,
    white: [...info.white] as Vec4,
    gainMaps: gainMaps.length ? gainMaps : undefined,
    color: info.layout === 'mono' ? sourceColorFromSpace('srgb') : dngColor(info, warnings),
    midGrey: midGreyOfDng(info.baselineExposure),
    orientation: info.orientation,
    exif: info.exif,
    preview: embeddedPreview(bytes, 'dng'),
    warnings,
  }
  return finish(image, info.defaultCrop, bytes, 'dng')
}

/** Decodes a picture or camera file. Rejects with a `DecodeError` whose message can be shown to the person. */
export async function decode(file: FileInput, options: DecodeOptions = {}): Promise<DecodedImage> {
  const bytes = await readBytes(file)
  if (bytes.length < 16) throw new DecodeError('damaged', 'the file is empty or nearly so')
  const type = sniff(bytes)
  try {
    switch (type) {
      case 'dng':
        return await decodeDng(bytes, options)
      case 'cr3':
      case 'raw':
      case 'unknown':
        return await decodeRaw(bytes, type)
      case 'tiff':
        try {
          return await decodePicture(bytes, type, options.decodeImage)
        } catch (error) {
          if (!(error instanceof DecodeError) || error.code !== 'unsupported-format') throw error
          // Some old camera formats look like any TIFF.
          return await decodeRaw(bytes, type).catch(() => Promise.reject(error))
        }
      default:
        return await decodePicture(bytes, type, options.decodeImage)
    }
  } catch (error) {
    if (error instanceof DecodeError) throw error
    const message = error instanceof Error ? error.message : String(error)
    // Out of bounds reads and allocation failures from damaged or huge files.
    throw new DecodeError(MEMORY.test(message) ? 'memory' : 'damaged', message, { cause: error })
  }
}

/** The camera's embedded JPEG without decoding anything, for thumbnails. Undefined if the file has none. */
export async function preview(file: FileInput): Promise<Blob | undefined> {
  const jpeg = embeddedPreview(await readBytes(file))
  return jpeg && new Blob([jpeg], { type: 'image/jpeg' })
}
