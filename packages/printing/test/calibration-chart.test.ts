import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { type ChartMedia, createChart, renderChartPage } from '../src/calibration/chart.ts'

const folder = new URL('../../../data/printers/', import.meta.url)
const allMedia = readdirSync(folder).flatMap(file => {
  const printer = JSON.parse(readFileSync(new URL(file, folder), 'utf8')) as { id: string; media: (ChartMedia & { id: string })[] }
  return printer.media.map(m => ({ ...m, key: `${printer.id}/${m.id}` }))
})

const chart = createChart({ printWidthMm: 50, printHeightMm: 76, pxWidth: 616, pxHeight: 937, dpi: 313, overscanMm: { left: 1, right: 1, top: 1, bottom: 1 } }, { pages: 2 })

describe('chart layout', () => {
  it('fits every paper of the printer database that is large enough, clear of the overscan', () => {
    let made = 0
    // Many media differ only in surface: one of each geometry is enough.
    const sizes = new Map(allMedia.map(m => [JSON.stringify([m.pxWidth, m.pxHeight, m.overscanMm]), m]))
    for (const media of sizes.values()) {
      if (Math.min(media.printWidthMm, media.printHeightMm) < 49) {
        expect(() => createChart(media), media.key).toThrow(/too small/)
        continue
      }
      const { patches, markers } = createChart(media).pages[0]
      made++
      const cut = media.overscanMm!
      for (const p of [...patches, ...markers]) {
        expect(Math.min(p.x - cut.left, p.y - cut.top), media.key).toBeGreaterThanOrEqual(0.99)
        expect(Math.max(p.x + p.size + cut.right - media.printWidthMm, p.y + p.size + cut.bottom - media.printHeightMm), media.key).toBeLessThanOrEqual(-0.99)
      }
      expect(patches[0].size, media.key).toBeGreaterThan(4.5)
      // Every marker keeps one module of white around it.
      const crowded = markers.filter(m => patches.some(p => {
        const gap = m.size / 6 - 1e-6
        return p.x < m.x + m.size + gap && p.x + p.size > m.x - gap && p.y < m.y + m.size + gap && p.y + p.size > m.y - gap
      }))
      expect(crowded, media.key).toEqual([])
    }
    expect(made).toBeGreaterThan(12)
  })

  it('spreads different colours over the pages and keeps white and black on both', () => {
    const colours = chart.pages.map(p => p.patches.filter(q => q.role !== 'white' && q.role !== 'black').map(q => q.rgb.join()))
    expect(new Set(colours.flat()).size).toBe(colours.flat().length)
    for (const page of chart.pages) {
      expect(page.patches.filter(p => p.role === 'white').length).toBeGreaterThanOrEqual(9)
      expect(page.patches.filter(p => p.role === 'black').length).toBeGreaterThanOrEqual(4)
    }
    const image = renderChartPage(chart, 1)
    expect([image.width, image.height, image.data.length]).toEqual([616, 937, 616 * 937 * 3])
  })
})
