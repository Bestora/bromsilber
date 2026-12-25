import { describe, expect, it } from 'vitest'
import { wheelIntent, type WheelLike } from './gestures.ts'

const wheel = (e: Partial<WheelLike>): WheelLike => ({ deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, metaKey: false, ...e })

describe('wheel', () => {
  it('zooms with the notches of a mouse wheel', () => {
    const intent = wheelIntent(wheel({ deltaY: -100, wheelDeltaY: 120 }))
    expect(intent.kind).toBe('zoom')
    expect(intent.kind === 'zoom' && intent.factor).toBeGreaterThan(1.1)
    expect(wheelIntent(wheel({ deltaY: 3, deltaMode: 1 })).kind).toBe('zoom')
  })

  it('pans with two fingers on a trackpad', () => {
    expect(wheelIntent(wheel({ deltaX: 4, deltaY: -7, wheelDeltaY: 21 }))).toEqual({ kind: 'pan', dx: -4, dy: 7 })
    expect(wheelIntent(wheel({ deltaY: 61, wheelDeltaY: -183 })).kind).toBe('pan')
  })

  it('zooms with a pinch, which browsers send as ctrl and wheel', () => {
    const intent = wheelIntent(wheel({ deltaY: -5, ctrlKey: true }))
    expect(intent.kind === 'zoom' && intent.factor).toBeCloseTo(Math.exp(0.06))
  })

  it('keeps one decision during a movement', () => {
    expect(wheelIntent(wheel({ deltaY: 100, wheelDeltaY: -120 }), 'pan').kind).toBe('pan')
  })
})

describe('telling a wheel from a trackpad', () => {
  const zoomFactor = (e: Partial<WheelLike>) => {
    const intent = wheelIntent(wheel(e))
    return intent.kind === 'zoom' ? intent.factor : undefined
  }

  it('counts notches, not pixels: a notch on macOS scrolls only a few', () => {
    expect(zoomFactor({ deltaY: 4, wheelDeltaY: -120 })).toBeCloseTo(zoomFactor({ deltaY: 100, wheelDeltaY: -120 })!)
    // Windows at 200 % display scaling: half the pixels per notch.
    expect(zoomFactor({ deltaY: 50, wheelDeltaY: -120 })).toBeLessThan(1)
  })

  it('pans for a trackpad that happens to scroll a multiple of 40 px', () => {
    expect(zoomFactor({ deltaY: 80, wheelDeltaY: -240 })).toBeUndefined()
    expect(zoomFactor({ deltaY: 2, wheelDeltaY: -6 })).toBeUndefined()
  })
})
