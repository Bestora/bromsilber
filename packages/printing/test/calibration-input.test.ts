/** Broken and nonsensical input must end in an explanation, not in a crash or a silently useless result. */
import { describe, expect, it } from 'vitest'
import type { Vec3 } from '../../engine/src/types/common.ts'
import { applyCalibration } from '../src/calibration/apply.ts'
import type { ChartCapture } from '../src/calibration/capture.ts'
import { createChart, renderChartPage } from '../src/calibration/chart.ts'
import { ChartError, detectChart } from '../src/calibration/detect.ts'
import { fitPrinter } from '../src/calibration/fit.ts'
import type { Sample } from '../src/calibration/model.ts'
import { encodeTable } from '../src/calibration/table.ts'
import { photograph, type Shot } from './calibration-sim.ts'

const media = { printWidthMm: 50, printHeightMm: 76, pxWidth: 616, pxHeight: 937, dpi: 313 }
const chart = createChart(media)
const straight: Shot = { width: 600, height: 840, corners: [[60, 50], [540, 60], [535, 790], [65, 795]], blur: 0.6, noise: 0.004 }
const info = { printer: 'p', medium: 'm', method: 'camera' as const }

describe('chart options', () => {
  it('refuses sizes that give no usable chart', () => {
    for (const options of [{ patchMm: 30 }, { patchMm: NaN }, { patchMm: -1 }, { marginMm: -20 }, { marginMm: NaN }]) {
      expect(() => createChart(media, options), JSON.stringify(options)).toThrow(/calibration chart/)
    }
    expect(() => createChart({ ...media, printWidthMm: NaN })).toThrow(/not valid/)
    expect(() => createChart({ ...media, pxWidth: 0 })).toThrow(/not valid/)
    expect(() => renderChartPage(chart, 1)).toThrow(/no page 2/)
  })
})

describe('broken pictures', () => {
  it('reports truncated and greyscale data as such', () => {
    const capture = (length: number): ChartCapture => ({ width: 80, height: 60, channels: 3, data: new Uint8Array(length), transfer: 'srgb' })
    for (const length of [1000, 80 * 60]) expect(() => detectChart(capture(length), chart)).toThrow(/incomplete or not RGB/)
    expect(() => detectChart({ ...capture(0), width: 0, height: 0 }, chart)).toThrow(ChartError)
  })

  it('names a page that the chosen chart does not have', () => {
    const second = photograph(createChart(media, { pages: 2 }), straight, 1)
    expect(() => detectChart(second, chart)).toThrow(/shows page 2/)
  })

  it('refuses a grey card area that is empty, outside, black or clipped', () => {
    const picture = photograph(chart, straight)
    const data = (picture.data as Float32Array).slice()
    for (let y = 0; y < 20; y++) data.fill(0, y * 600 * 3, (y * 600 + 20) * 3)
    for (let y = 20; y < 40; y++) data.fill(1, y * 600 * 3, (y * 600 + 20) * 3)
    const card = (x: number, y: number, width: number) => () => detectChart({ ...picture, data }, chart, { greyCard: { x, y, width, height: width } })
    expect(card(5, 100, 0)).toThrow(/inside the picture/)
    expect(card(590, 100, 20)).toThrow(/inside the picture/)
    expect(card(0, 0, 20)).toThrow(/black/)
    expect(card(0, 20, 20)).toThrow(/clipped/)
  })

  it('warns about a little clipping and leaves it out of the lighting', () => {
    const picture = photograph(chart, straight)
    const clean = detectChart(picture, chart)
    const patches = chart.pages[0].patches
    const white = patches.findIndex(p => p.role === 'white')
    const { x, y, size } = patches[white]
    const data = (picture.data as Float32Array).slice()
    // Clip the red channel of one white patch, placed through the homography of the clean reading.
    const h = clean.homography
    const at = (u: number, v: number) => {
      const w = h[6] * u + h[7] * v + h[8]
      return [Math.round((h[0] * u + h[1] * v + h[2]) / w), Math.round((h[3] * u + h[4] * v + h[5]) / w)]
    }
    const [x0, y0] = at(x, y), [x1, y1] = at(x + size, y + size)
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) data[(py * 600 + px) * 3] = 1
    }
    const reading = detectChart({ ...picture, data }, chart)
    expect(reading.warnings.join()).toMatch(/clipped/)
    // Without the exclusion the clipped patch would pull the red of the lighting surface, and with it every patch, far off.
    reading.xyz.forEach((v, i) => expect(Math.abs(v[0] - clean.xyz[i][0]), `patch ${i}`).toBeLessThan(i === white ? 1 : 0.03))
  })
})

describe('broken measurements and tables', () => {
  const levels = [0, 1 / 3, 2 / 3, 1]
  const samples: Sample[] = levels.flatMap(r => levels.flatMap(g => levels.map(b => ({ rgb: [r, g, b] as Vec3, xyz: [r / 2, g / 2, b / 2] as Vec3 }))))

  it('refuses samples that would give a useless table', () => {
    const spoiled = (xyz: Vec3, rgb = samples[5].rgb) => samples.map((s, i) => (i === 5 ? { rgb, xyz } : s))
    expect(() => fitPrinter(spoiled([NaN, 0.1, 0.1]), info)).toThrow(/out of range/)
    expect(() => fitPrinter(spoiled([0.1, 0.1, 0.1], [128, 0, 0]), info)).toThrow(/out of range/)
    expect(() => fitPrinter(samples.slice(0, 26), info)).toThrow(/at least 28/)
  })

  it('refuses damaged tables and images and survives NaN pixels', () => {
    const image = { width: 1, height: 1, channels: 3 as const, data: new Float32Array([NaN, Infinity, -1]), colorSpace: 'srgb' as const }
    const identity = [0, 1].flatMap(r => [0, 1].flatMap(g => [0, 1].flatMap(b => [r, g, b])))
    const table = { size: 2, data: encodeTable(Uint16Array.from(identity, v => v * 65535)) }
    expect([...applyCalibration(image, { table }).data]).toEqual([0, 1, 0])
    expect(() => applyCalibration({ ...image, width: 2 }, { table })).toThrow(/does not match/)
    for (const bad of [{ size: 1, data: 'AAAAAAAA' }, { size: 2, data: '!!!' }]) expect(() => applyCalibration(image, { table: bad })).toThrow(/damaged/)
  })
})
