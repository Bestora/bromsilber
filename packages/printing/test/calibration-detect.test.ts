import { describe, expect, it } from 'vitest'
import type { Vec3 } from '../../engine/src/types/common.ts'
import { captureFromSource } from '../src/calibration/capture.ts'
import { createChart, renderChartPage } from '../src/calibration/chart.ts'
import { deltaE2000, xyzToLab } from '../src/calibration/color.ts'
import { ChartError, detectChart } from '../src/calibration/detect.ts'
import { matchCode, markerCode, MAX_PAGES, rotateCode } from '../src/calibration/markers.ts'
import { photograph, printed, type Shot } from './calibration-sim.ts'

const chart = createChart({ printWidthMm: 50, printHeightMm: 76, pxWidth: 616, pxHeight: 937, dpi: 313, overscanMm: { left: 1, right: 1, top: 1, bottom: 1 } }, { pages: 2 })

const straight: Shot = { width: 600, height: 840, corners: [[60, 50], [540, 60], [535, 790], [65, 795]], blur: 0.6, noise: 0.004 }

function problem(shot: Partial<Shot>): string {
  try {
    detectChart(photograph(chart, { ...straight, ...shot }, 1), chart)
  } catch (error) {
    if (error instanceof ChartError) return error.problem
    throw error
  }
  return 'none'
}

describe('marker codes', () => {
  it('are read in every rotation with two wrong modules', () => {
    for (let page = 0; page < MAX_PAGES; page++) {
      for (let corner = 0; corner < 4; corner++) {
        let code = markerCode(page, corner)
        for (let turn = 0; turn < 4; turn++) {
          expect(matchCode(code ^ 0x0401)).toMatchObject({ page, corner, turns: (4 - turn) % 4 })
          code = rotateCode(code)
        }
      }
    }
  })
})

describe('reading a picture', () => {
  it('reads a second page that lies upside down', () => {
    const corners = [...straight.corners.slice(2), ...straight.corners.slice(0, 2)]
    const reading = detectChart(photograph(chart, { ...straight, corners }, 1), chart)
    expect(reading.page).toBe(1)
    const errors = chart.pages[1].patches.map((p, i) => deltaE2000(xyzToLab(reading.xyz[i]), xyzToLab(printed(p.rgb.map(v => v / 255) as Vec3))))
    expect(errors.reduce((s, e) => s + e, 0) / errors.length).toBeLessThan(1.5)
  })

  it('measures the paper against a grey card', () => {
    // The desk beside the page stands in for the card; only the plumbing is checked here.
    const reading = detectChart(photograph(chart, straight), chart, { greyCard: { x: 8, y: 400, width: 36, height: 50 } })
    expect(reading.paperLab![0]).toBeGreaterThan(50)
  })

  it('explains what is wrong', () => {
    expect(problem({})).toBe('none')
    expect(problem({ corners: [[-150, 50], [540, 60], [535, 790], [-145, 795]] })).toMatch(/not-found|cut-off/)
    expect(problem({ blur: 5 })).toMatch(/blurred|not-found/)
    expect(problem({ light: () => 1.5 })).toBe('clipped')
    expect(problem({ glare: (u, v) => 0.5 * Math.exp(-((u - 0.55) ** 2 + (v - 0.45) ** 2) / 0.02) })).toMatch(/glare|clipped/)
    expect(problem({ corners: [[260, 360], [340, 360], [340, 480], [260, 480]] })).toMatch(/too-small|not-found/)
  })

  it('notices a chart other than the printed one', () => {
    const other = createChart({ printWidthMm: 50, printHeightMm: 76, pxWidth: 616, pxHeight: 937, dpi: 313 }, { patchMm: 6 })
    expect(() => detectChart(photograph(chart, straight), other)).toThrow(ChartError)
  })

  it('says so when there is no chart at all', () => {
    const grey = new Uint8Array(400 * 300 * 3).fill(128)
    expect(() => detectChart({ width: 400, height: 300, channels: 3, data: grey, transfer: 'srgb' }, chart)).toThrow(/No calibration chart/)
  })
})

describe('captureFromSource', () => {
  it('bins a Bayer mosaic with black and white levels', () => {
    const data = new Uint16Array([1124, 612, 1124, 612, 612, 356, 612, 356])
    const capture = captureFromSource({
      width: 4, height: 2, layout: 'bayer', data, cfa: [0, 1, 1, 2], black: [100, 100, 100, 100], white: [1124, 1124, 1124, 1124],
      color: { toXyz: [1, 0, 0, 0, 1, 0, 0, 0, 1], whiteXy: [0.33, 0.33], neutral: [1, 1, 1] }, midGrey: 0.128, orientation: 1, exif: {},
    })
    expect([capture.width, capture.height]).toEqual([2, 1])
    expect([...capture.data.slice(0, 3)]).toEqual([1, 0.5, 0.25])
  })
})

it('refuses a page of a two-page chart read as a one-page chart', () => {
  // Same markers, whites and blacks; without a look at the colours this fitted nonsense in silence.
  const media = { printWidthMm: 100, printHeightMm: 148, pxWidth: 591, pxHeight: 874, dpi: 150 }
  const image = renderChartPage(createChart(media, { pages: 2 }), 0)
  const capture = { ...image, data: image.data.map((v) => 8 + 0.9 * v) as Uint8ClampedArray, transfer: 'srgb' as const }
  expect(() => detectChart(capture, createChart(media))).toThrow(/colours are not where/)
  expect(detectChart(capture, createChart(media, { pages: 2 })).page).toBe(0)
})
