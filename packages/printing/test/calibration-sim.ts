/** A pretend printer, camera and scanner, so that the whole calibration loop can run without paper. */
import type { Mat3, Vec3 } from '../../engine/src/types/common.ts'
import { applyCalibration } from '../src/calibration/apply.ts'
import type { ChartCapture } from '../src/calibration/capture.ts'
import { type Chart, renderChartPage } from '../src/calibration/chart.ts'
import { adaptToD50, deltaE2000, mulVec, SRGB_TO_XYZ, srgbEncode, srgbToXyz, xyzToLab, D50 } from '../src/calibration/color.ts'
import type { PrinterCalibration } from '../src/calibration/fit.ts'
import { inverter } from '../src/calibration/gamut.ts'
import { type Homography, homography, project } from '../src/calibration/geometry.ts'
import { modelLab, toModelSpace } from '../src/calibration/model.ts'

/** Absolute linear sRGB-like reflectance of the paper sent `rgb`: three impure dyes, dot gain, a magenta cast, surface reflection. */
export function reflectance(r: number, g: number, b: number): Vec3 {
  const amount = (v: number, gamma: number, strength: number) => strength * (1 - v) ** gamma
  const inks: [number, Vec3][] = [
    [amount(r, 0.8, 0.98), [0.03, 0.62, 0.85]],
    [amount(g, 0.72, 1), [0.85, 0.05, 0.58]],
    [amount(b, 0.95, 0.92), [0.97, 0.9, 0.04]],
  ]
  const paper: Vec3 = [0.87, 0.88, 0.83]
  // The exponent deepens the layered dyes, which gives a paper black of about L* 12.
  return paper.map((p, k) => 0.005 + 0.995 * p * inks.reduce((v, [a, t]) => v * (1 - a * (1 - t[k])), 1) ** 1.5) as Vec3
}

const PAPER_XYZ = mulVec(SRGB_TO_XYZ, reflectance(1, 1, 1))

/** Ground truth of a print: XYZ D50 relative to the bare paper. */
export const printed = (rgb: Vec3): Vec3 => adaptToD50(mulVec(SRGB_TO_XYZ, reflectance(...rgb)), PAPER_XYZ)

/** How far a print is from the screen colour, with the screen black lifted to the paper black as every print must. */
function screenError(screen: Vec3, sent: Vec3): number {
  const black = printed([0, 0, 0])[1]
  const wanted = srgbToXyz(screen).map((v, i) => v * (1 - black) + black * D50[i]) as Vec3
  return deltaE2000(xyzToLab(printed(sent)), xyzToLab(wanted))
}

/** True if the pretend printer can make the screen colour at all. */
function reachableColours(): (screen: Vec3) => boolean {
  const invert = inverter((r, g, b) => toModelSpace(printed([r, g, b])))
  const black = printed([0, 0, 0])[1]
  return screen => {
    const xyz = srgbToXyz(screen).map((v, i) => v * (1 - black) + black * D50[i]) as Vec3
    return invert(modelLab(toModelSpace(xyz))).error < 0.5
  }
}

function random(seed: number): () => number {
  let s = seed >>> 0
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32
}

const gaussian = (next: () => number) => Math.sqrt(-2 * Math.log(next() + 1e-12)) * Math.cos(2 * Math.PI * next())

export interface Shot {
  width: number
  height: number
  /** Where the four page corners (TL, TR, BR, BL) land, in picture pixels. */
  corners: [number, number][]
  /** Linear light on the paper at a position given as fractions of the picture. */
  light?: (u: number, v: number) => number
  blur?: number
  noise?: number
  seed?: number
  /** Extra reflected light (glare spot) at picture fractions. */
  glare?: (u: number, v: number) => number
}

function blur(data: Float32Array, width: number, height: number, sigma: number): void {
  const radius = Math.ceil(3 * sigma)
  const kernel = Array.from({ length: 2 * radius + 1 }, (_, i) => Math.exp(-((i - radius) ** 2) / (2 * sigma * sigma)))
  const total = kernel.reduce((a, b) => a + b, 0)
  const line = new Float32Array(Math.max(width, height))
  for (const [length, lines, step, stride] of [[width, height, 3, 3 * width], [height, width, 3 * width, 3]]) {
    for (let l = 0; l < lines; l++) {
      for (let c = 0; c < 3; c++) {
        const base = l * stride + c
        for (let i = 0; i < length; i++) line[i] = data[base + i * step]
        for (let i = 0; i < length; i++) {
          let s = 0
          for (let k = -radius; k <= radius; k++) s += kernel[k + radius] * line[Math.min(length - 1, Math.max(0, i + k))]
          data[base + i * step] = s / total
        }
      }
    }
  }
}

/** Linear sRGB of the scene: the printed page lying in perspective on a textured desk. */
function scene(chart: Chart, page: number, shot: Shot, print: (rgb: Vec3) => Vec3): Float32Array {
  const image = renderChartPage(chart, page)
  const cache = new Map<number, Vec3>()
  const paperAt = (i: number): Vec3 => {
    const key = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2]
    let v = cache.get(key)
    if (!v) cache.set(key, (v = print([image.data[i] / 255, image.data[i + 1] / 255, image.data[i + 2] / 255])))
    return v
  }
  const toPage: Homography = homography(
    shot.corners.map(([x, y]) => ({ x, y })),
    [{ x: 0, y: 0 }, { x: image.width, y: 0 }, { x: image.width, y: image.height }, { x: 0, y: image.height }],
  )
  const next = random(shot.seed ?? 1)
  const out = new Float32Array(shot.width * shot.height * 3)
  for (let y = 0; y < shot.height; y++) {
    for (let x = 0; x < shot.width; x++) {
      const desk = 0.12 + 0.05 * Math.sin(x / 37) * Math.sin(y / 11) + 0.04 * next()
      const sum: Vec3 = [0, 0, 0]
      for (const [dx, dy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const p = project(toPage, x + dx, y + dy)
        const inside = p.x >= 0 && p.y >= 0 && p.x < image.width && p.y < image.height
        const v = inside ? paperAt((Math.floor(p.y) * image.width + Math.floor(p.x)) * 3) : [desk * 1.2, desk, desk * 0.8]
        for (let c = 0; c < 3; c++) sum[c] += v[c] / 4
      }
      const light = shot.light?.(x / shot.width, y / shot.height) ?? 1
      const glare = shot.glare?.(x / shot.width, y / shot.height) ?? 0
      for (let c = 0; c < 3; c++) out[(y * shot.width + x) * 3 + c] = sum[c] * light + glare
    }
  }
  if (shot.blur) blur(out, shot.width, shot.height, shot.blur)
  return out
}

/** A camera matrix is only an approximation of the eye: this is what the profile gets wrong (white stays white). */
const PROFILE_ERROR: Mat3 = [1.03, -0.02, -0.01, 0.01, 0.97, 0.02, 0, 0.03, 0.97]

/** Camera colour filters that overlap, as real ones do. */
const CAMERA: Mat3 = [0.52, 0.36, 0.06, 0.12, 0.78, 0.16, 0.03, 0.18, 0.7]

function inverse(m: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
  return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d]
    .map(v => v / det) as Mat3
}

const multiply = (a: Mat3, b: Mat3): Mat3 =>
  [0, 1, 2].flatMap(r => [0, 1, 2].map(c => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c])) as Mat3

export function photograph(chart: Chart, shot: Shot, page = 0, print = (rgb: Vec3) => reflectance(...rgb)): ChartCapture {
  const data = scene(chart, page, shot, print)
  const next = random((shot.seed ?? 1) + 17)
  const noise = shot.noise ?? 0.004
  for (let i = 0; i < data.length; i += 3) {
    const rgb = mulVec(CAMERA, [data[i], data[i + 1], data[i + 2]])
    for (let c = 0; c < 3; c++) {
      const sigma = noise * Math.sqrt(0.05 + Math.max(0, rgb[c]))
      data[i + c] = Math.min(1, Math.max(0, 0.85 * rgb[c] + sigma * gaussian(next)))
    }
  }
  return { width: shot.width, height: shot.height, channels: 3, data, transfer: 'linear', toXyz: multiply(SRGB_TO_XYZ, multiply(PROFILE_ERROR, inverse(CAMERA))) }
}

/** A flatbed: flat page, slightly crooked, 8 bit sRGB, and channels that are not quite sRGB although the file says so. */
export function scan(chart: Chart, dpi: number, degrees: number, page = 0): ChartCapture {
  const s = dpi / 25.4, a = (degrees * Math.PI) / 180
  const width = Math.round((chart.printWidthMm + 16) * s), height = Math.round((chart.printHeightMm + 16) * s)
  const corners = [[0, 0], [chart.printWidthMm, 0], [chart.printWidthMm, chart.printHeightMm], [0, chart.printHeightMm]].map(([x, y]) => {
    const dx = (x - chart.printWidthMm / 2) * s, dy = (y - chart.printHeightMm / 2) * s
    return [width / 2 + dx * Math.cos(a) - dy * Math.sin(a), height / 2 + dx * Math.sin(a) + dy * Math.cos(a)] as [number, number]
  })
  const linear = scene(chart, page, { width, height, corners, blur: 0.8 }, rgb => reflectance(...rgb))
  const next = random(5)
  const skew: Mat3 = [0.95, 0.05, 0, 0.02, 0.96, 0.02, 0, 0.06, 0.94]
  const data = new Uint8Array(width * height * 3)
  for (let i = 0; i < data.length; i += 3) {
    const rgb = mulVec(skew, [linear[i], linear[i + 1], linear[i + 2]])
    for (let c = 0; c < 3; c++) data[i + c] = Math.round(255 * Math.min(1, Math.max(0, srgbEncode(rgb[c]) + 0.006 * gaussian(next))))
  }
  return { width, height, channels: 3, data, transfer: 'srgb' }
}

/** Mean ΔE2000 to the screen colour over a grid, uncorrected and corrected. */
export function compare(calibration: PrinterCalibration) {
  const levels = [0, 40, 85, 128, 170, 215, 255]
  const colours = levels.flatMap(r => levels.flatMap(g => levels.map(b => [r, g, b] as Vec3)))
  const image = { width: colours.length, height: 1, channels: 3 as const, data: new Uint8ClampedArray(colours.flat()), colorSpace: 'srgb' as const }
  const corrected = applyCalibration(image, calibration).data
  const reachable = reachableColours()
  const sum = { inBefore: 0, inAfter: 0, allBefore: 0, allAfter: 0, inside: 0 }
  colours.forEach((c, i) => {
    const screen = c.map(v => v / 255) as Vec3
    const before = screenError(screen, screen)
    const after = screenError(screen, [corrected[3 * i] / 255, corrected[3 * i + 1] / 255, corrected[3 * i + 2] / 255])
    sum.allBefore += before / colours.length
    sum.allAfter += after / colours.length
    if (reachable(screen)) { sum.inside++; sum.inBefore += before; sum.inAfter += after }
  })
  return { ...sum, inBefore: sum.inBefore / sum.inside, inAfter: sum.inAfter / sum.inside, share: sum.inside / colours.length }
}
