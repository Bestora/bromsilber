/** Turning the chart reader's and the fit's results into what the wizard shows. */
import type { Chart } from '@bromsilber/printing/calibration/chart'
import type { ChartReading } from '@bromsilber/printing/calibration/detect'
import { adaptToD50, mulVec, srgbEncode, XYZ_TO_SRGB, D50, SRGB_TO_XYZ } from '@bromsilber/printing/calibration/color'
import { project } from '@bromsilber/printing/calibration/geometry'

export interface PatchMark {
  /** Outline of the area that was read, in preview pixels. */
  points: string
  /** What was sent to the printer, and what came back from it (sRGB). */
  sent: string
  read: string
}

const white = mulVec(SRGB_TO_XYZ, [1, 1, 1])

/** XYZ relative to the paper white (D50) → a screen colour. */
export function screenColour(xyz: [number, number, number]): string {
  const adapted = adaptToD50(xyz, D50)
  const linear = mulVec(XYZ_TO_SRGB, [adapted[0] * (white[0] / D50[0]), adapted[1], adapted[2] * (white[2] / D50[2])])
  const [r, g, b] = linear.map((v) => Math.round(255 * srgbEncode(Math.min(1, Math.max(0, v)))))
  return `rgb(${r} ${g} ${b})`
}

export function patchMarks(chart: Chart, reading: ChartReading, scale: number): PatchMark[] {
  return chart.pages[reading.page]!.patches.map((patch, i) => {
    const corner = (dx: number, dy: number) => {
      const p = project(reading.homography, patch.x + patch.size * dx, patch.y + patch.size * dy)
      return `${(p.x * scale).toFixed(1)},${(p.y * scale).toFixed(1)}`
    }
    return {
      points: [corner(0.22, 0.22), corner(0.78, 0.22), corner(0.78, 0.78), corner(0.22, 0.78)].join(' '),
      sent: `rgb(${patch.rgb.join(' ')})`,
      read: screenColour(reading.xyz[i]!),
    }
  })
}

/** The library reports in English; the known sentences get a key so that they can be translated. */
const WARNINGS: [RegExp, string][] = [
  [/^One corner marker/, 'marker'],
  [/slightly bent/, 'bent'],
  [/picture is dark/, 'dark'],
  [/light on the page is patchy/, 'patchy'],
  [/One side of the page/, 'falloff'],
  [/picture is noisy/, 'noisy'],
  [/^Few patches/, 'few'],
  [/measurements are inconsistent/, 'inconsistent'],
  [/printed black is very light/, 'lightBlack'],
  [/grey ramp is not monotone/, 'ramp'],
  [/page are clipped/, 'clippedParts'],
  [/black patches are pure black/, 'crushed'],
  [/not expected to improve/, 'noGain'],
]

export const warningKey = (text: string): string | undefined => WARNINGS.find(([pattern]) => pattern.test(text))?.[1]
