import { describe, expect, it } from 'vitest'
import type { Vec3 } from '../../engine/src/types/common.ts'
import { applyCalibration, createChart, detectChart, fitPrinter, samplesFromReading } from '../src/calibration/index.ts'
import { deltaE2000, xyzToLab } from '../src/calibration/color.ts'
import { decodeTable } from '../src/calibration/table.ts'
import selphy from '../../../data/printers/canon-selphy-cp1500.json' with { type: 'json' }
import { compare, photograph, printed, type Shot } from './calibration-sim.ts'

const media = selphy.media[0]
const chart = createChart(media)

const shot: Shot = {
  width: 1200,
  height: 1600,
  // Turned by a good ten degrees and seen at a slant.
  corners: [[264, 120], [1064, 264], [960, 1480], [88, 1360]],
  // A lamp from the left plus lens vignetting, and a little veiling reflection on everything.
  light: (u, v) => (1.1 - 0.22 * u - 0.12 * v) / (1 + 0.3 * ((u - 0.5) ** 2 + (v - 0.5) ** 2)) ** 2,
  glare: () => 0.001,
  blur: 0.7,
  noise: 0.006,
}

describe('printer calibration from a camera photo', () => {
  const reading = detectChart(photograph(chart, shot), chart)
  const samples = samplesFromReading(chart, reading)
  const calibration = fitPrinter(samples, { printer: 'canon-selphy-cp1500', medium: media.id, method: 'camera', createdAt: '2026-12-24T12:00:00Z' })

  it('reads the patches through perspective, falloff and noise', () => {
    const errors = chart.pages[0].patches.map((p, i) => deltaE2000(xyzToLab(reading.xyz[i]), xyzToLab(printed(p.rgb.map(v => v / 255) as Vec3))))
    const mean = errors.reduce((s, e) => s + e, 0) / errors.length
    console.log(`reading: mean ΔE2000 ${mean.toFixed(2)}, max ${Math.max(...errors).toFixed(2)}, unevenness ${reading.unevenness.toFixed(2)} %`)
    expect(mean).toBeLessThan(1)
    expect(reading.warnings).toEqual([])
  })

  it('brings the print much closer to the screen', () => {
    const result = compare(calibration)
    console.log('camera: ΔE2000 to screen, printable colours', result.inBefore.toFixed(2), '→', result.inAfter.toFixed(2),
      `(${Math.round(100 * result.share)} % of the grid); all colours`, result.allBefore.toFixed(2), '→', result.allAfter.toFixed(2))
    console.log(JSON.stringify(calibration.quality))
    expect(result.inAfter).toBeLessThan(2)
    expect(result.inAfter).toBeLessThan(result.inBefore / 3)
    expect(result.allAfter).toBeLessThan(result.allBefore)
    expect(calibration.quality.neutralMonotone).toBe(true)
    expect(calibration.quality.crossValidation.mean).toBeLessThan(1.5)
  })

  it('keeps a grey ramp in order and the table free of jumps', () => {
    const table = decodeTable(calibration.table)
    let last = -1
    for (let v = 0; v <= 255; v += 5) {
      const data = new Uint8ClampedArray([v, v, v])
      const sent = applyCalibration({ width: 1, height: 1, channels: 3, data, colorSpace: 'srgb' }, calibration).data
      const lightness = xyzToLab(printed([sent[0] / 255, sent[1] / 255, sent[2] / 255]))[0]
      expect(lightness).toBeGreaterThan(last - 0.3)
      last = lightness
    }
    let jump = 0
    for (const stride of [3 * 33 * 33, 3 * 33, 3]) {
      for (let i = 0; i + stride < table.length; i++) {
        const along = Math.floor(i / stride) % 33
        if (along < 32) jump = Math.max(jump, Math.abs(table[i + stride] - table[i]) / 65535)
      }
    }
    console.log('largest step between neighbouring table nodes', jump.toFixed(3))
    expect(jump).toBeLessThan(0.3)
  })

  it('sends screen white as white and survives JSON', () => {
    const copy = JSON.parse(JSON.stringify(calibration)) as typeof calibration
    const table = decodeTable(copy.table)
    expect(table.length).toBe(33 ** 3 * 3)
    for (const v of table.slice(-3)) expect(v).toBeGreaterThan(65000)
  })
})
