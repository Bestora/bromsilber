import { describe, expect, it } from 'vitest'
import { frameGeometry } from '@bromsilber/engine/source/geometry'
import {
  baseRequest, clampView, covers, detailRequest, fieldRadius, fitView, fitZoom, formatZoom, frameOf, grainZoom, locator, maxZoom, MICRO_OPEN, microReveal, microRequest, microSharp, microThreshold, viewWidthUm, visibleAreaUm2,
  MIN_VIEW_UM, panBy, scaleBar, sharpEnough, toImage, toScreen, visibleBox, zoomAt, type Frame, type Stage, onStage, } from './geometry.ts'

// A 24 MP file on 35 mm film: 36 mm / 6000 px = 6 µm per pixel.
const frame: Frame = { width: 6000, height: 4000, umPerPixel: 6 }
const desktop: Stage = { width: 932, height: 632, dpr: 1 }
const phone: Stage = { width: 390, height: 500, dpr: 3 }

describe('fit and clamp', () => {
  it('fits with a margin, in device pixels', () => {
    expect(fitZoom(frame, desktop)).toBeCloseTo(900 / 6000)
    expect(fitZoom(frame, phone)).toBeCloseTo((390 - 32) * 3 / 6000)
  })

  it('centres a picture smaller than the stage and keeps edges outside otherwise', () => {
    expect(clampView({ zoom: 0.01, cx: 0, cy: 0 }, frame, desktop)).toEqual({ zoom: fitZoom(frame, desktop), cx: 3000, cy: 2000 })
    const v = clampView({ zoom: 1, cx: -100, cy: 99999 }, frame, desktop)
    expect(toScreen(v, desktop, { x: 0, y: 4000 })).toEqual({ x: 0, y: 632 })
  })

  it('allows zooming in until the shorter side shows a few micrometres', () => {
    for (const stage of [desktop, phone]) {
      const z = maxZoom(frame, stage)
      const shortCss = Math.min(stage.width, stage.height)
      expect(shortCss * stage.dpr / z * frame.umPerPixel).toBeCloseTo(MIN_VIEW_UM)
    }
  })
})

describe('zoom to cursor', () => {
  it('keeps the image point under the cursor', () => {
    let view = fitView(frame, desktop)
    const anchor = { x: 300, y: 200 }
    const before = toImage(view, desktop, anchor)
    for (let i = 0; i < 40; i++) view = zoomAt(view, frame, desktop, 1.3, anchor)
    const after = toImage(view, desktop, anchor)
    expect(after.x).toBeCloseTo(before.x, 6)
    expect(after.y).toBeCloseTo(before.y, 6)
    expect(view.zoom).toBeCloseTo(maxZoom(frame, desktop))
  })

  it('returns to the centred picture when zooming all the way out from a corner', () => {
    let view = zoomAt(fitView(frame, desktop), frame, desktop, 20, { x: 20, y: 20 })
    view = zoomAt(view, frame, desktop, 1e-6, { x: 900, y: 600 })
    expect(view).toEqual(fitView(frame, desktop))
  })

  it('pans by screen pixels', () => {
    const view = { zoom: 2, cx: 3000, cy: 2000 }
    const moved = panBy(view, frame, phone, 30, -15)
    expect(toScreen(moved, phone, { x: 3000, y: 2000 })).toEqual({ x: phone.width / 2 + 30, y: phone.height / 2 - 15 })
  })
})

describe('what is asked from the engine', () => {
  it('renders the whole frame at the size of the stage in device pixels', () => {
    const r = baseRequest(frame, phone)
    expect(r.rect).toEqual({ x: 0, y: 0, width: 1, height: 1 })
    expect(r.maxWidth).toBe(1170)
    expect(r.maxHeight).toBe(780)
    expect(baseRequest(frame, phone, 0.5).maxWidth).toBe(585)
  })

  it('needs no detail at fit', () => {
    const base = baseRequest(frame, desktop)
    expect(detailRequest(fitView(frame, desktop), frame, desktop, base.maxWidth)).toBeUndefined()
  })

  it('asks for the visible part, one output pixel per negative pixel at most', () => {
    const base = baseRequest(frame, desktop)
    const view = { zoom: 2, cx: 3000, cy: 2000 }
    const r = detailRequest(view, frame, desktop, base.maxWidth)!
    expect(covers(r.box, visibleBox(view, frame, desktop))).toBe(true)
    expect(r.maxWidth).toBe(r.box.width)
    expect(r.rect.x * frame.width).toBeCloseTo(r.box.x)
    expect(sharpEnough(view, frame, desktop, r.box, r.maxWidth)).toBe(true)
    expect(sharpEnough({ ...view, cx: 3600 }, frame, desktop, r.box, r.maxWidth)).toBe(false)
  })

  it('asks for the device resolution when zoomed out below 100 %', () => {
    const view = { zoom: 0.5, cx: 3000, cy: 2000 }
    const r = detailRequest(view, frame, desktop, baseRequest(frame, desktop).maxWidth)!
    expect(r.maxWidth / r.box.width).toBeCloseTo(0.5, 2)
  })

  it('describes the microscope view in micrometres on the film', () => {
    const view = clampView({ zoom: 100, cx: 1000, cy: 500 }, frame, desktop)
    const r = microRequest(view, frame, desktop, 0)
    // 932 device px at 100 device px per image px are 9.32 image px, not rounded to whole negative pixels.
    expect(r.box.width).toBeCloseTo(9.32)
    expect(r.widthUm).toBeCloseTo(9.32 * 6)
    expect(r.centerXUm).toBeCloseTo(6000, -2)
    expect(r.centerYUm).toBeCloseTo(3000, -2)
    expect(r.outputWidth).toBe(932)
  })

  it('knows how much film is in view, far below the size of a pixel', () => {
    const view = { zoom: 900, cx: 3000, cy: 2000 }
    expect(visibleAreaUm2(view, frame, desktop)).toBeCloseTo((932 / 150) * (632 / 150), 6)
    const r = microRequest(view, frame, desktop, 0)
    expect(r.widthUm).toBeCloseTo(932 / 150, 6)
    expect(microSharp({ ...view, cx: 3000.3 }, frame, desktop, r.box, r.outputWidth)).toBe(false)
  })
})

describe('where the microscope starts', () => {
  const crystalUm = 0.7

  it('waits until a crystal of median size is a few pixels wide', () => {
    for (const stage of [desktop, phone]) {
      const z = microThreshold(frame, stage, crystalUm)
      expect(crystalUm / frame.umPerPixel * z / stage.dpr).toBeCloseTo(2)
      expect(microReveal(z * 0.99, z)).toBe(0)
      expect(microReveal(z * Math.sqrt(MICRO_OPEN), z)).toBeCloseTo(0.5)
      expect(microReveal(z * MICRO_OPEN, z)).toBe(1)
      expect(z * MICRO_OPEN).toBeLessThan(maxZoom(frame, stage))
    }
  })

  it('never starts below 400 %, however coarse the crystals are', () => {
    expect(microThreshold(frame, desktop, 50)).toBe(4)
  })

  it('opens a round field that ends up beyond the corners', () => {
    expect(fieldRadius(0, desktop)).toBe(0)
    expect(fieldRadius(1, desktop)).toBeGreaterThan(Math.hypot(desktop.width, desktop.height) / 2)
  })

  it('goes to where the median crystal is comfortable to see', () => {
    const z = grainZoom(frame, desktop, crystalUm)
    expect(crystalUm / frame.umPerPixel * z / desktop.dpr).toBeCloseTo(28)
    expect(microReveal(z, microThreshold(frame, desktop, crystalUm))).toBe(1)
  })

  it('says how much film is across the view', () => {
    expect(viewWidthUm({ zoom: 100, cx: 3000, cy: 2000 }, frame, desktop)).toBeCloseTo(9.32 * 6)
    // Zoomed out, the frame is narrower than the stage: the film ends where the picture ends.
    expect(viewWidthUm(fitView(frame, desktop), frame, desktop)).toBeCloseTo(36000)
  })
})

describe('portrait frames', () => {
  const settings = { format: '35mm' } as const
  const portrait = frameOf(4000, 6000, settings)

  it('lays the long side of the picture along the long side of the film', () => {
    expect(portrait).toEqual({ width: 4000, height: 6000, umPerPixel: 6 })
    expect(frameOf(6000, 4000, settings).umPerPixel).toBe(6)
  })

  it('fits by height, stays centred across and pans only along it until the frame fills the stage', () => {
    expect(fitZoom(portrait, desktop)).toBeCloseTo(600 / 6000)
    const view = panBy({ zoom: 0.2, cx: 2000, cy: 3000 }, portrait, desktop, 100, 100)
    expect(view.cx).toBe(2000)
    expect(view.cy).toBeLessThan(3000)
  })

  it('keeps the locator upright', () => {
    const l = locator({ zoom: 1, cx: 2000, cy: 3000 }, portrait, phone, 56)
    expect(l.width).toBeCloseTo(56 * 2 / 3)
    expect(l.height).toBeCloseTo(56)
  })
})

describe('scale bar', () => {
  it('matches the frame geometry of the engine for every format', () => {
    for (const format of ['35mm', '6x7', '4x5', 'super-8'] as const) {
      const g = frameGeometry({ width: 6000, height: 4000, orientation: 1 }, { format })
      const f = { width: g.frameWidth, height: g.frameHeight, umPerPixel: g.umPerPixel }
      const view = fitView(f, desktop)
      const bar = scaleBar(view, f, desktop)
      expect(bar.px).toBeLessThanOrEqual(120)
      expect(bar.px).toBeGreaterThan(45)
      // Length on screen → image pixels → µm on the film.
      expect(bar.px / (view.zoom / desktop.dpr) * f.umPerPixel).toBeCloseTo(bar.um, 6)
      expect(String(bar.um / 10 ** Math.floor(Math.log10(bar.um)))).toMatch(/^[125]$/)
    }
  })

  it('writes the zoom as a percentage', () => {
    expect(formatZoom(1, 'en')).toBe('100%')
    expect(formatZoom(0.1497, 'en')).toBe('15%')
    expect(formatZoom(123.4, 'en')).toBe('12,000%')
  })

  it('keeps the locator inside the frame', () => {
    const l = locator({ zoom: 500, cx: 6000, cy: 4000 }, frame, desktop)
    expect(l.box.x + l.box.width).toBeLessThanOrEqual(l.width + 1e-9)
    expect(l.box.width).toBe(3)
  })
})

describe('the picture on the stage', () => {
  const stage = { width: 400, height: 300, dpr: 2 }
  it('keeps only the part of the frame that can be seen', () => {
    expect(onStage({ x: -100, y: 50, width: 300, height: 100 }, stage)).toEqual({ x: 0, y: 50, width: 200, height: 100 })
    expect(onStage({ x: -50, y: -50, width: 900, height: 900 }, stage)).toEqual({ x: 0, y: 0, width: 400, height: 300 })
    expect(onStage({ x: 500, y: 0, width: 10, height: 10 }, stage).width).toBe(0)
  })
})
