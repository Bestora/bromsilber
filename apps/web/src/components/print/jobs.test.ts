import { describe, expect, it } from 'vitest'
import { createChart, renderChartPage } from '@bromsilber/printing/calibration/chart'
import { createJobs } from './jobs.ts'

describe('reading a chart', () => {
  const media = { printWidthMm: 100, printHeightMm: 148, pxWidth: 591, pxHeight: 874, dpi: 150 }

  it.each([[2, 1, 0], [2, 1, 1], [1, 2, 0]])('finds the chart of %i pages although %i is chosen (page %i)', async (printed, chosen, page) => {
    const image = renderChartPage(createChart(media, { pages: printed }), page)
    const jobs = createJobs({
      // As a scanner would see it: the paper below clipping.
      decode: async () => ({ ...image, data: image.data.map((v) => 8 + 0.9 * v) as Uint8ClampedArray, transfer: 'srgb' }),
      encodeJpeg: () => Promise.reject(new Error('not needed')),
    })
    const found = await jobs.detect({ file: new Blob(), fileName: 'scan.png', media, pages: chosen })
    expect([found.chart.pages.length, found.reading.page]).toEqual([printed, page])
  })
})
