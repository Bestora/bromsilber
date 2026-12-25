/** What a print will look like and what it cannot show: soft proof, gamut mask and a 3D table for GPU previews. */
import { deltaE2000 } from './calibration/color.ts'
import type { Bits, Cms, ColorTransform, IccProfile, Intent, Pixels } from './icc.ts'

export { deltaE2000 }

export interface SoftProofOptions {
  /** Profile of the picture. */
  image: IccProfile
  printer: IccProfile
  /** Profile of the screen (or of the canvas colour space). */
  display: IccProfile
  /** How the picture is mapped onto the printer. */
  intent?: Intent
  /** Show the paper's tint and its black as they are, instead of adapting the paper white to the screen white. */
  simulatePaper?: boolean
  blackPointCompensation?: boolean
}

/** Transform from picture values to the screen values that imitate the print. Close it when the settings change. */
export function softProof(cms: Cms, options: SoftProofOptions): ColorTransform {
  const { image, printer, display, intent = 'relative', simulatePaper = false, blackPointCompensation = true } = options
  return cms.transform({ from: image, to: display, intent, blackPointCompensation, proof: { profile: printer, paper: simulatePaper } })
}

export interface GamutOptions {
  image: IccProfile
  printer: IccProfile
  /**
   * Printing with black point compensation lifts the shadows into the printer's range; with this on (default) they
   * are compared after that lift, so only colours that are really lost are marked.
   */
  blackPointCompensation?: boolean
  /** ΔE2000 above which a colour counts as out of gamut. The default sits above the table error of common profiles. */
  threshold?: number
  /** The pixels are RGBA (or grey and alpha). */
  alpha?: boolean
}

export interface Gamut {
  /** Per pixel: ΔE2000 between the wanted colour and the closest the printer makes of it. */
  deltaE: Float32Array
  threshold: number
  /** Share of the pixels above the threshold, 0..1. */
  outOfGamut: number
}

/** Grid points per axis of the table that large pictures are looked up in, per channel count of the picture. */
const LATTICE: Record<number, number> = { 1: 1024, 3: 49 }
const EXACT_CHUNK = 1 << 16

/**
 * Which colours of a picture the printer cannot reproduce: each is converted to the printer (relative colorimetric,
 * as far as the device goes) and back, and compared with where it started. Pictures larger than the lattice are
 * interpolated from ΔE sampled on it, which is what makes 45 megapixels take seconds instead of minutes.
 */
export function gamutMask(cms: Cms, pixels: Pixels, options: GamutOptions): Gamut {
  const { image, printer, blackPointCompensation = true, threshold = 2, alpha = false } = options
  const channels = image.channels
  const stride = channels + (alpha ? 1 : 0)
  if (pixels.length % stride !== 0) throw new Error(`${pixels.length} values are not a whole number of ${stride} channel pixels`)
  if (image.colorSpace === 'Lab' || image.colorSpace === 'XYZ') throw new Error('gamutMask needs a picture in a device colour space')
  const count = pixels.length / stride
  const full = pixels instanceof Float32Array ? 1 : pixels instanceof Uint16Array ? 65535 : 255

  // Checked before any transform is made, so that none is left open.
  if (!printer.canOutput) throw new Error(`"${printer.description}" describes a source only and cannot be printed to`)
  const toLab = cms.transform({ from: image, to: cms.lab })
  const toPrinter = cms.transform({ from: cms.lab, to: printer })
  const fromPrinter = cms.transform({ from: printer, to: cms.lab })
  // Black point compensation scales XYZ towards white so that the picture's black lands on the printer's.
  const lift = blackPointCompensation && printer.mediaBlack[1] > image.mediaBlack[1]
    ? (1 - printer.mediaBlack[1]) / (1 - image.mediaBlack[1])
    : 1
  const measure = (device: Float32Array): Float32Array => {
    const wanted = toLab.apply(device) as Float32Array
    if (lift !== 1) compressShadows(wanted, lift)
    const ink = toPrinter.apply(wanted) as Float32Array
    // Little CMS does not clip float values for matrix profiles, but a printer does.
    for (let i = 0; i < ink.length; i++) ink[i] = clamp01(ink[i])
    const printed = fromPrinter.apply(ink) as Float32Array
    const result = new Float32Array(wanted.length / 3)
    for (let i = 0; i < result.length; i++) result[i] = deltaE2000(wanted, printed, i * 3)
    return result
  }

  try {
    const size = LATTICE[channels]
    const deltaE = size !== undefined && count > size ** channels
      ? interpolate(measure(lattice(size, channels)), size, pixels, stride, channels, full)
      : measureEach(measure, pixels, stride, channels, full)
    let above = 0
    for (let i = 0; i < count; i++) if (deltaE[i] > threshold) above++
    return { deltaE, threshold, outOfGamut: count ? above / count : 0 }
  } finally {
    toLab.close()
    toPrinter.close()
    fromPrinter.close()
  }
}

const clamp01 = (v: number) => (v > 1 ? 1 : v > 0 ? v : 0)

/** All combinations of `size` steps in 0..1, the first channel changing fastest. */
function lattice(size: number, channels: number): Float32Array {
  const points = new Float32Array(size ** channels * channels)
  for (let i = 0; i < size ** channels; i++) {
    for (let c = 0, rest = i; c < channels; c++, rest = Math.floor(rest / size)) points[i * channels + c] = (rest % size) / (size - 1)
  }
  return points
}

function measureEach(measure: (device: Float32Array) => Float32Array, pixels: Pixels, stride: number, channels: number, full: number): Float32Array {
  const count = pixels.length / stride
  const result = new Float32Array(count)
  for (let start = 0; start < count; start += EXACT_CHUNK) {
    const n = Math.min(EXACT_CHUNK, count - start)
    const device = new Float32Array(n * channels)
    for (let i = 0; i < n; i++) for (let c = 0; c < channels; c++) device[i * channels + c] = clamp01(pixels[(start + i) * stride + c] / full)
    result.set(measure(device), start)
  }
  return result
}

/** Linear (grey) or tetrahedral (three channels) interpolation of a scalar lattice. */
function interpolate(table: Float32Array, size: number, pixels: Pixels, stride: number, channels: number, full: number): Float32Array {
  const result = new Float32Array(pixels.length / stride)
  const top = size - 1
  const dy = size, dz = size * size
  for (let i = 0, at = 0; i < result.length; i++, at += stride) {
    const x = clamp01(pixels[at] / full) * top
    const x0 = x >= top ? top - 1 : x | 0, fx = x - x0
    if (channels === 1) {
      result[i] = table[x0] + fx * (table[x0 + 1] - table[x0])
      continue
    }
    const y = clamp01(pixels[at + 1] / full) * top, z = clamp01(pixels[at + 2] / full) * top
    const y0 = y >= top ? top - 1 : y | 0, z0 = z >= top ? top - 1 : z | 0
    const fy = y - y0, fz = z - z0
    // Walk from the cell's origin to its far corner along the axes in order of the largest fraction.
    let a: number, b: number, c: number, first: number, second: number
    if (fx >= fy) {
      if (fy >= fz) { a = fx; b = fy; c = fz; first = 1; second = dy }
      else if (fx >= fz) { a = fx; b = fz; c = fy; first = 1; second = dz }
      else { a = fz; b = fx; c = fy; first = dz; second = 1 }
    } else if (fx >= fz) { a = fy; b = fx; c = fz; first = dy; second = 1 }
    else if (fy >= fz) { a = fy; b = fz; c = fx; first = dy; second = dz }
    else { a = fz; b = fy; c = fx; first = dz; second = dy }
    const origin = x0 + y0 * dy + z0 * dz
    result[i] = (1 - a) * table[origin] + (a - b) * table[origin + first] + (b - c) * table[origin + first + second] + c * table[origin + 1 + dy + dz]
  }
  return result
}

const EPSILON = 216 / 24389
const KAPPA = 24389 / 27
const fromCube = (f: number) => (f ** 3 > EPSILON ? f ** 3 : (116 * f - 16) / KAPPA)
const toCube = (r: number) => (r > EPSILON ? Math.cbrt(r) : (KAPPA * r + 16) / 116)

/** XYZ' = white + lift·(XYZ − white), applied to Lab values in place. */
function compressShadows(lab: Float32Array, lift: number): void {
  const map = (f: number) => toCube(1 - lift * (1 - fromCube(f)))
  for (let i = 0; i < lab.length; i += 3) {
    const fy = (lab[i] + 16) / 116
    const x = map(fy + lab[i + 1] / 500), y = map(fy), z = map(fy - lab[i + 2] / 200)
    lab[i] = 116 * y - 16
    lab[i + 1] = 500 * (x - y)
    lab[i + 2] = 200 * (y - z)
  }
}

export interface Lut3d {
  size: number
  bits: Bits
  /** size³ RGBA entries, red changing fastest, then green, then blue: the layout of a 3D texture. Alpha is opaque. */
  data: Uint8ClampedArray | Uint16Array | Float32Array
}

/**
 * Sample a transform from RGB on a cube, for a shader to interpolate. Sampled in float, so without the rounding of
 * the 8 and 16 bit tables. 8 bit suits an rgba8unorm texture, which every WebGPU and WebGL device can filter.
 * Look up with `v * (size - 1) / size + 0.5 / size` to hit the texel centres.
 */
export function toLut3d(transform: ColorTransform, { size = 33, bits = 32 }: { size?: number; bits?: Bits } = {}): Lut3d {
  const { from, to } = transform
  if (from.colorSpace !== 'RGB') throw new Error(`toLut3d needs an RGB input, not ${from.colorSpace}`)
  if (to.colorSpace !== 'RGB' && to.colorSpace !== 'GRAY') throw new Error(`toLut3d makes screen colours, not ${to.colorSpace}`)
  if (!Number.isInteger(size) || size < 2) throw new Error(`A 3D table needs a whole number of at least 2 points per side, not ${size}`)
  const out = transform.apply(lattice(size, 3), { bits: 32 }) as Float32Array
  const count = size ** 3
  const full = bits === 32 ? 1 : 2 ** bits - 1
  const data = bits === 32 ? new Float32Array(count * 4) : bits === 16 ? new Uint16Array(count * 4) : new Uint8ClampedArray(count * 4)
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 3; c++) {
      const v = clamp01(out[to.channels === 1 ? i : i * 3 + c]) * full
      data[i * 4 + c] = bits === 32 ? v : Math.round(v)
    }
    data[i * 4 + 3] = full
  }
  return { size, bits, data }
}
