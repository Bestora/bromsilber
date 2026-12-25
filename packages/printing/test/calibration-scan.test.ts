import { describe, expect, it } from 'vitest'
import { createChart, detectChart, fitPrinter, samplesFromReading } from '../src/calibration/index.ts'
import selphy from '../../../data/printers/canon-selphy-cp1500.json' with { type: 'json' }
import { compare, scan } from './calibration-sim.ts'

const media = selphy.media[0]
const chart = createChart(media)

describe('printer calibration from a flatbed scan', () => {
  it('still helps although the scanner is not colorimetric', () => {
    const reading = detectChart(scan(chart, 180, 2.5), chart)
    const calibration = fitPrinter(samplesFromReading(chart, reading), { printer: 'canon-selphy-cp1500', medium: media.id, method: 'scanner' })
    const result = compare(calibration)
    console.log('scanner: ΔE2000 to screen, printable colours', result.inBefore.toFixed(2), '→', result.inAfter.toFixed(2),
      '; all colours', result.allBefore.toFixed(2), '→', result.allAfter.toFixed(2))
    expect(result.inAfter).toBeLessThan(result.inBefore / 2)
  })
})
