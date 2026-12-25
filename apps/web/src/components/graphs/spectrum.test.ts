import { describe, expect, it } from 'vitest'
import { brushCurve, handleWavelengths, shapeOf, spectrumDomain, transformCurve, wavelengthRgb } from './spectrum.ts'
import { valueAt } from './paths.ts'
import type { XyPoints } from './types.ts'

const bell = (centre: number, width: number, height = 1): XyPoints =>
  Array.from({ length: 36 }, (_, i) => [380 + i * 10, height * Math.exp(-0.5 * ((380 + i * 10 - centre) / width) ** 2)])

describe('colour of a wavelength', () => {
  const hue = (nm: number) => { const c = wavelengthRgb(nm); return c.indexOf(Math.max(...c)) }
  it('runs from blue over green to red', () => {
    expect([hue(450), hue(530), hue(650)]).toEqual([2, 1, 0])
  })
  it('stays in range and visible at the ends', () => {
    for (let nm = 380; nm <= 730; nm += 5) {
      const c = wavelengthRgb(nm)
      expect(c.every(v => v >= 0 && v <= 255)).toBe(true)
      expect(Math.max(...c)).toBeGreaterThan(40)
    }
  })
})

describe('shape of a curve', () => {
  it('finds peak and half maximum', () => {
    const s = shapeOf(bell(550, 40), 'density')
    expect(s.peakNm).toBe(550)
    expect(s.halfLeftNm).toBeGreaterThan(500)
    expect(s.halfRightNm - s.halfLeftNm).toBeCloseTo(2.355 * 40, -1)
  })
  it('takes the end of the data when the curve never falls to half', () => {
    const s = shapeOf([[400, 0], [500, -0.1], [600, 0]], 'log')
    expect([s.halfLeftNm, s.halfRightNm]).toEqual([400, 600])
  })
})

describe('editing the shape', () => {
  it('moves the peak', () => {
    expect(shapeOf(transformCurve(bell(550, 30), { shiftNm: 40 }, 'density'), 'density').peakNm).toBe(590)
  })
  it('widens around the peak and keeps it in place', () => {
    const before = shapeOf(bell(550, 30), 'density')
    const after = shapeOf(transformCurve(bell(550, 30), { widthScale: 1.5 }, 'density'), 'density')
    expect(after.peakNm).toBe(550)
    expect((after.halfRightNm - after.halfLeftNm) / (before.halfRightNm - before.halfLeftNm)).toBeCloseTo(1.5, 1)
  })
  it('scales densities and offsets log curves', () => {
    expect(shapeOf(transformCurve(bell(550, 30), { peak: 2 }, 'density'), 'density').peak).toBeCloseTo(2)
    const log: XyPoints = [[500, -1], [550, 0], [600, -1]]
    const raised = transformCurve(log, { peak: 0.5 }, 'log')
    expect(valueAt(raised, 550)).toBeCloseTo(0.5)
    expect(valueAt(raised, 500)).toBeCloseTo(-0.5)
  })
  it('stays inside 380 to 730 nm and strictly increasing', () => {
    const moved = transformCurve(bell(700, 40), { shiftNm: 80, widthScale: 2 }, 'density')
    expect(moved[0][0]).toBeGreaterThanOrEqual(380)
    expect(moved[moved.length - 1][0]).toBeLessThanOrEqual(730)
    expect(moved.every((p, i) => !i || p[0] > moved[i - 1][0])).toBe(true)
  })
})

describe('dragging points', () => {
  it('moves the curve locally and leaves the rest', () => {
    const out = brushCurve(bell(550, 40), 550, 0.5, 40, [0, 3])
    expect(valueAt(out, 550)).toBeCloseTo(0.5)
    expect(valueAt(out, 590)).toBeCloseTo(valueAt(bell(550, 40), 590))
    expect(valueAt(out, 530)).toBeLessThan(valueAt(bell(550, 40), 530))
  })
  it('adds a point where there was none and respects the limits', () => {
    const out = brushCurve([[400, 0], [700, 0]], 550, 9, 60, [0, 2])
    expect(out).toEqual([[400, 0], [550, 2], [700, 0]])
  })
  it('spaces handles so that fingers can tell them apart', () => {
    const nm = handleWavelengths(bell(550, 40), 260)
    expect((nm[1] - nm[0]) * (260 / 350)).toBeGreaterThanOrEqual(24)
    expect(handleWavelengths([[400, 0], [550, 1], [700, 0]], 260)).toEqual([400, 550, 700])
  })
})

describe('value axis', () => {
  it('shows three decades and a half of sensitivity', () => {
    expect(spectrumDomain([[[400, -6], [500, 0.2]]], 'log')).toEqual([-3, 0.5])
    expect(spectrumDomain([[[400, 0], [500, 1]]], 'density')).toEqual([0, 1.5])
  })
})
