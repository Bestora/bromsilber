/**
 * Turns chart readings into a printer correction.
 *
 * Accuracy, honestly: without a spectrophotometer the "measurement" is a camera or scanner, which does not see colours exactly like the eye.
 * As a rule of thumb (not yet checked with this code against a spectrophotometer) a RAW photo in good light measures saturated inks a
 * few ΔE2000 off; a flatbed scanner can be worse, and bends tones if any automatic correction is on. The quality numbers returned here describe how well the model predicts the
 * *measurements*; they cannot reveal an error of the measuring device. Greys and tone reproduction benefit the most, strongly
 * saturated colours the least. The scan cannot be linearised from the printed grey ramp, because nobody knows the true values of those
 * greys: the ramp only shows the printer model where its neutral axis runs.
 */
import type { Vec3 } from '@bromsilber/engine/types/common'
import type { Chart } from './chart.ts'
import { D50, deltaE2000, srgbToXyz, xyzToLab } from './color.ts'
import type { ChartReading } from './detect.ts'
import { rendering } from './gamut.ts'
import { fitForward, type Forward, modelLab, type Sample } from './model.ts'
import { encodeTable } from './table.ts'

export interface ErrorStatistics {
  mean: number
  p95: number
  max: number
}

export interface CalibrationQuality {
  /** Different colours measured. */
  patches: number
  /** ΔE2000 between measured patches and the model's prediction for patches it was not fitted to. */
  crossValidation: ErrorStatistics
  /** Model prediction of the mean ΔE2000 to the screen (after black point compensation), for screen colours the printer can make. */
  predictedUncorrected: number
  predictedCorrected: number
  /** Share of a regular grid of sRGB colours the printer can make without compression. */
  gamutShare: number
  /** L* of the paper black relative to the paper white. */
  blackL: number
  /** True if sending lighter greys always prints lighter. */
  neutralMonotone: boolean
  warnings: string[]
}

export interface PrinterCalibration {
  schema: 'printer-calibration/1'
  printer: string
  medium: string
  method: 'camera' | 'scanner'
  createdAt: string
  /** `size`³ RGB triples, red slowest, as little-endian 16 bit in base64. Domain and range: encoded sRGB 0..1. */
  table: { size: number; data: string }
  quality: CalibrationQuality
}

export interface CalibrationInfo {
  printer: string
  medium: string
  method: 'camera' | 'scanner'
  /** ISO 8601; defaults to now. */
  createdAt?: string
}

/** Sent and measured values of one page reading. Readings of several pages are simply concatenated. */
export function samplesFromReading(chart: Chart, reading: ChartReading): Sample[] {
  return chart.pages[reading.page].patches.map((p, i) => ({ rgb: p.rgb.map(v => v / 255) as Vec3, xyz: reading.xyz[i] }))
}

/** Repeated patches become one mean sample; otherwise cross validation would test a white patch with its own twins. */
function merge(samples: Sample[]): Sample[] {
  const groups = new Map<string, Sample[]>()
  for (const s of samples) {
    const key = s.rgb.join()
    groups.set(key, [...(groups.get(key) ?? []), s])
  }
  return [...groups.values()].map(g => ({ rgb: g[0].rgb, xyz: [0, 1, 2].map(k => g.reduce((s, v) => s + v.xyz[k], 0) / g.length) as Vec3 }))
}

function statistics(errors: number[]): ErrorStatistics {
  const sorted = [...errors].sort((a, b) => a - b)
  return {
    mean: errors.reduce((s, e) => s + e, 0) / errors.length,
    p95: sorted[Math.floor(0.95 * (sorted.length - 1))],
    max: sorted[sorted.length - 1],
  }
}

/** Cross validation holds an eighth back and the model itself needs 24 patches. */
const MIN_PATCHES = 28

/** One NaN would silently turn the whole table black, and 0..255 values would give a plausible looking but useless table. */
function check(samples: Sample[]): void {
  const valid = ({ rgb, xyz }: Sample) => rgb.every(v => v >= 0 && v <= 1) && xyz.every(v => v > -0.1 && v < 2)
  if (!samples.every(valid)) throw new Error('printer calibration: a sample is out of range (rgb 0..1, XYZ relative to the paper white)')
}

const FOLDS = 8

/** The corners of the colour cube always stay in training: leaving one out would test extrapolation that never happens in use. */
function crossValidate(samples: Sample[], smoothness: number): number[] {
  const corner = (s: Sample) => s.rgb.every(v => v === 0 || v === 1)
  const errors: number[] = []
  for (let fold = 0; fold < FOLDS; fold++) {
    const held = (s: Sample, i: number) => !corner(s) && i % FOLDS === fold
    const model = fitForward(samples.filter((s, i) => !held(s, i)), smoothness)
    for (const s of samples.filter(held)) errors.push(deltaE2000(modelLab(model(...s.rgb)), xyzToLab(s.xyz)))
  }
  return errors
}

function monotone(forward: Forward): boolean {
  let last = -Infinity
  for (let i = 0; i <= 32; i++) {
    const y = forward(i / 32, i / 32, i / 32)[1]
    if (y < last - 1e-4) return false
    last = y
  }
  return true
}

export function fitPrinter(samples: Sample[], info: CalibrationInfo): PrinterCalibration {
  check(samples)
  const merged = merge(samples)
  if (merged.length < MIN_PATCHES) throw new Error(`printer calibration needs at least ${MIN_PATCHES} different patches`)
  // The smoothness that predicts held-out patches best: noisy readings ask for more of it than clean ones.
  let smoothness = 0, errors: number[] = []
  for (const candidate of [0.01, 0.05, 0.25, 1.25]) {
    const result = crossValidate(merged, candidate)
    if (!errors.length || statistics(result).mean < statistics(errors).mean) { smoothness = candidate; errors = result }
  }
  const forward = fitForward(merged, smoothness)
  const { target, correct, blackY } = rendering(forward)

  const size = 33
  const table = new Uint16Array(size ** 3 * 3)
  for (let r = 0, o = 0; r < size; r++) {
    for (let g = 0; g < size; g++) {
      for (let b = 0; b < size; b++) for (const v of correct([r / (size - 1), g / (size - 1), b / (size - 1)])) table[o++] = Math.round(v * 65535)
    }
  }

  // Expected effect on an even grid of screen colours, judged by the model.
  let inGamut = 0, count = 0, before = 0, after = 0
  for (let r = 0; r <= 6; r++) {
    for (let g = 0; g <= 6; g++) {
      for (let b = 0; b <= 6; b++) {
        const rgb: Vec3 = [r / 6, g / 6, b / 6]
        const wanted = target(rgb)
        count++
        if (wanted.compressed) continue
        inGamut++
        const screen = xyzToLab(srgbToXyz(rgb).map((v, i) => v * (1 - blackY) + blackY * D50[i]) as Vec3)
        before += deltaE2000(modelLab(forward(...rgb)), screen)
        after += deltaE2000(modelLab(forward(...correct(rgb))), screen)
      }
    }
  }

  const quality: CalibrationQuality = {
    patches: merged.length,
    crossValidation: statistics(errors),
    // A printer model that reaches no screen colour at all must not put NaN into the JSON.
    predictedUncorrected: before / Math.max(1, inGamut),
    predictedCorrected: after / Math.max(1, inGamut),
    gamutShare: inGamut / count,
    blackL: modelLab(forward(0, 0, 0))[0],
    neutralMonotone: monotone(forward),
    warnings: [],
  }
  if (merged.length < 150) quality.warnings.push('Few patches: print a second chart page for a more reliable correction.')
  if (quality.crossValidation.mean > 3) quality.warnings.push('The measurements are inconsistent. Retake the picture under even light.')
  if (quality.blackL > 30) quality.warnings.push('The printed black is very light: check media settings, or whether glare was on the page.')
  if (!quality.neutralMonotone) quality.warnings.push('The grey ramp is not monotone; repeat the measurement.')
  if (inGamut === 0 || quality.predictedCorrected > quality.predictedUncorrected + 1) {
    quality.warnings.push('This correction is not expected to improve prints: check that the picture shows this chart from this printer.')
  }
  return {
    schema: 'printer-calibration/1',
    printer: info.printer,
    medium: info.medium,
    method: info.method,
    createdAt: info.createdAt ?? new Date().toISOString(),
    table: { size, data: encodeTable(table) },
    quality,
  }
}
