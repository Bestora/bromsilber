/** The pixel work of the print station. Pure apart from the colour engine handed in, so it runs in the worker and in tests. */
import { composePage } from '@bromsilber/printing/compose'
import type { PageLayout } from '@bromsilber/printing/layout'
import { builtInProfiles, type Cms, type IccProfile, type Intent } from '@bromsilber/printing/icc'
import { gamutMask, softProof } from '@bromsilber/printing/softproof'
import { applyCalibration } from '@bromsilber/printing/calibration/apply'
import { D50, deltaE2000, mulVec, SRGB_TO_XYZ, srgbDecode, srgbEncode, XYZ_TO_SRGB, xyzToLab } from '@bromsilber/printing/calibration/color'
import { rendering } from '@bromsilber/printing/calibration/gamut'
import { fitForward, type Sample } from '@bromsilber/printing/calibration/model'
import type { PrinterCalibration } from '@bromsilber/printing/calibration/fit'
import type { OutputImage } from '@bromsilber/engine/types/image'

export type Conversion =
  /** The printer's own colour processing: sRGB goes out. */
  | { kind: 'printer' }
  | { kind: 'profile'; id: string; bytes: Uint8Array; intent: Extract<Intent, 'relative' | 'perceptual'> }
  | { kind: 'calibration'; id: string; calibration: PrinterCalibration; proof: CalibrationProof }

export interface ProofSettings {
  softProof: boolean
  gamut: boolean
  paperSim: boolean
}

export interface Proofed {
  image: OutputImage
  /** Share of the picture pixels the printer cannot reach, 0..1; undefined when there is nothing to judge by. */
  outOfGamut?: number
}

/** Profiles are opened once; the key is the id under which they are stored. */
const opened = new WeakMap<Cms, Map<string, IccProfile>>()

export function openProfile(cms: Cms, key: string, bytes: Uint8Array): IccProfile {
  let cache = opened.get(cms)
  if (!cache) opened.set(cms, (cache = new Map()))
  let profile = cache.get(key)
  if (!profile) cache.set(key, (profile = cms.readProfile(bytes)))
  return profile
}

function printerProfile(cms: Cms, id: string, bytes: Uint8Array): IccProfile {
  const profile = openProfile(cms, `printer:${id}`, bytes)
  if (profile.colorSpace !== 'RGB' || !profile.canOutput) {
    throw new Error('profile-not-rgb')
  }
  return profile
}

const spaceProfile = (cms: Cms, space: OutputImage['colorSpace']): IccProfile => {
  const name = space === 'display-p3' || space === 'adobe-rgb' ? space : 'srgb'
  return openProfile(cms, `space:${name}`, builtInProfiles[name])
}

/* ------------------------------------------------------------------ preview */

/** Resolution at which the longer side of the printed file has about `longPx` pixels. */
export function previewDpi(layout: PageLayout, longPx: number): number {
  const { printWidthMm, printHeightMm, dpi } = layout.medium
  return Math.min(dpi, (longPx / Math.max(printWidthMm, printHeightMm)) * 25.4)
}

export function composePreview(layout: PageLayout, pictures: readonly OutputImage[], longPx: number): OutputImage {
  return composePage(layout, pictures, { dpi: previewDpi(layout, longPx), channels: 4 })
}

/* ------------------------------------------------------------------ calibration proof */

const LUT = 17

export interface CalibrationProof {
  /** LUT³ entries of R, G, B (0..1) and 1 where the colour is out of the printer's reach; red slowest. */
  table: Float32Array
}

/** Smaller differences are not seen; without this, the grain of white paper counts as out of reach. */
const VISIBLE = 2

/** What a corrected print of every screen colour should look like, according to the model of the printer. */
export function calibrationProof(samples: Sample[]): CalibrationProof {
  // Takes a few seconds, so it is computed once when the calibration is made and stored with it.
  // A middle smoothness: the proof is a picture to look at, not the correction itself.
  const { target, blackY } = rendering(fitForward(samples, 0.05))
  const table = new Float32Array(LUT ** 3 * 4)
  // The model speaks XYZ under D50 relative to paper white; bring that to sRGB by scaling to the D65 white.
  const white = mulVec(SRGB_TO_XYZ, [srgbDecode(1), srgbDecode(1), srgbDecode(1)])
  for (let r = 0, o = 0; r < LUT; r++) {
    for (let g = 0; g < LUT; g++) {
      for (let b = 0; b < LUT; b++, o += 4) {
        const screen = [r / (LUT - 1), g / (LUT - 1), b / (LUT - 1)] as const
        const { xyz, compressed } = target([...screen])
        // The screen colour as it would be if the printer could make everything: only the black is lifted to the paper's.
        const wanted = mulVec(SRGB_TO_XYZ, [srgbDecode(screen[0]), srgbDecode(screen[1]), srgbDecode(screen[2])])
        const lifted = wanted.map((v, i) => v * (1 - blackY) + blackY * D50[i]!) as typeof wanted
        const rgb = mulVec(XYZ_TO_SRGB, [xyz[0] * (white[0] / D50[0]), xyz[1], xyz[2] * (white[2] / D50[2])])
        for (let c = 0; c < 3; c++) table[o + c] = srgbEncode(Math.min(1, Math.max(0, rgb[c]!)))
        table[o + 3] = compressed && deltaE2000(xyzToLab(lifted), xyzToLab(xyz)) > VISIBLE ? 1 : 0
      }
    }
  }
  return { table }
}

/** Trilinear look-up of the four table values for one colour given as 0..255. No allocations: it runs for every pixel. */
function lookUp(table: Float32Array, r: number, g: number, b: number, out: Float32Array): void {
  const x = (r / 255) * (LUT - 1), y = (g / 255) * (LUT - 1), z = (b / 255) * (LUT - 1)
  const i = x >= LUT - 1 ? LUT - 2 : x | 0, j = y >= LUT - 1 ? LUT - 2 : y | 0, k = z >= LUT - 1 ? LUT - 2 : z | 0
  const u = x - i, v = y - j, w = z - k
  const base = ((i * LUT + j) * LUT + k) * 4
  const di = LUT * LUT * 4, dj = LUT * 4
  for (let c = 0; c < 4; c++) {
    const o = base + c
    const low = (table[o]! * (1 - w) + table[o + 4]! * w) * (1 - v) + (table[o + dj]! * (1 - w) + table[o + dj + 4]! * w) * v
    const high = (table[o + di]! * (1 - w) + table[o + di + 4]! * w) * (1 - v) + (table[o + di + dj]! * (1 - w) + table[o + di + dj + 4]! * w) * v
    out[c] = low * (1 - u) + high * u
  }
}

/* ------------------------------------------------------------------ proof */

/** Black and white diagonal bands read on any picture and need no accent colour. */
export function stripe(data: Uint8ClampedArray | Uint8Array, width: number, marked: (pixel: number) => boolean, period = 8): void {
  for (let p = 0; p < data.length / 4; p++) {
    if (!marked(p)) continue
    const x = p % width
    const v = (x + (p - x) / width) % period < period / 2 ? 0 : 255
    data[p * 4] = data[p * 4 + 1] = data[p * 4 + 2] = v
  }
}

/**
 * The composed preview as the print will look, with unreachable colours striped.
 * `pictures` are the sources, so that the share counts picture pixels and not margins.
 */
export function proof(
  cms: Cms, page: OutputImage, pictures: readonly OutputImage[], conversion: Conversion, settings: ProofSettings,
): Proofed {
  const source = page.data as Uint8ClampedArray
  if (conversion.kind === 'printer' || (!settings.softProof && !settings.gamut)) return { image: page }
  const data = source.slice()
  const out: Proofed = { image: { ...page, data } }

  if (conversion.kind === 'profile') {
    const printer = printerProfile(cms, conversion.id, conversion.bytes)
    const image = spaceProfile(cms, page.colorSpace)
    if (settings.softProof) {
      const transform = softProof(cms, { image, printer, display: image, intent: conversion.intent, simulatePaper: settings.paperSim })
      data.set(transform.apply(source, { alpha: true }) as Uint8ClampedArray)
      transform.close()
    }
    if (settings.gamut) {
      const { deltaE, threshold } = gamutMask(cms, source, { image, printer, alpha: true })
      stripe(data, page.width, (p) => deltaE[p]! > threshold)
      let above = 0, count = 0
      for (const picture of pictures) {
        const found = gamutMask(cms, picture.data, { image: spaceProfile(cms, picture.colorSpace), printer, alpha: picture.channels === 4 })
        above += found.outOfGamut * found.deltaE.length
        count += found.deltaE.length
      }
      out.outOfGamut = count ? above / count : 0
    }
    return out
  }

  const calibrated = conversion.proof
  const value = new Float32Array(4)
  if (settings.gamut) {
    let above = 0, count = 0
    for (const picture of pictures) {
      const scale = picture.data instanceof Uint16Array ? 255 / 65535 : 1
      // A share needs no more than a quarter of a million samples.
      const step = Math.max(1, Math.floor(picture.data.length / picture.channels / 250_000))
      for (let i = 0; i < picture.data.length; i += picture.channels * step, count++) {
        lookUp(calibrated.table, picture.data[i]! * scale, picture.data[i + 1]! * scale, picture.data[i + 2]! * scale, value)
        if (value[3]! > 0.5) above++
      }
    }
    out.outOfGamut = count ? above / count : 0
  }
  const marked = settings.gamut ? new Uint8Array(data.length / 4) : undefined
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    lookUp(calibrated.table, source[i]!, source[i + 1]!, source[i + 2]!, value)
    if (settings.softProof) for (let c = 0; c < 3; c++) data[i + c] = value[c]! * 255
    if (marked && value[3]! > 0.5) marked[p] = 1
  }
  if (marked) stripe(data, page.width, (p) => marked[p] === 1)
  return out
}

/* ------------------------------------------------------------------ the file that goes to the printer */

export interface PrintPage {
  /** 8 bit RGB in the values the printer is to receive. */
  image: OutputImage
  /** Profile that describes those values. */
  icc: Uint8Array
}

const to8 = (data: Uint16Array): Uint8ClampedArray => {
  const out = new Uint8ClampedArray(data.length)
  for (let i = 0; i < data.length; i++) out[i] = (data[i]! + 128) / 257
  return out
}

export function renderPrintPage(cms: Cms, layout: PageLayout, pictures: readonly OutputImage[], conversion: Conversion, dpi?: number): PrintPage {
  const page = composePage(layout, pictures, { dpi, bitDepth: 16, channels: 3, sharpen: true })
  const from = spaceProfile(cms, page.colorSpace)

  if (conversion.kind === 'profile') {
    const to = printerProfile(cms, conversion.id, conversion.bytes)
    const transform = cms.transform({ from, to, intent: conversion.intent, blackPointCompensation: true })
    const data = transform.apply(page.data as Uint16Array, { bits: 8 }) as Uint8ClampedArray
    transform.close()
    return { image: { ...page, data }, icc: conversion.bytes }
  }

  const srgb = spaceProfile(cms, 'srgb')
  let data = page.data as Uint16Array
  if (page.colorSpace !== 'srgb') {
    const transform = cms.transform({ from, to: srgb, intent: 'relative', blackPointCompensation: true })
    data = transform.apply(data) as Uint16Array
    transform.close()
  }
  let image: OutputImage = { ...page, data, colorSpace: 'srgb' }
  if (conversion.kind === 'calibration') image = applyCalibration(image, conversion.calibration)
  return { image: { ...image, data: to8(image.data as Uint16Array) }, icc: builtInProfiles.srgb }
}
