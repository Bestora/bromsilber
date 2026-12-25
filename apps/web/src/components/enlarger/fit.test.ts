import { describe, expect, it } from 'vitest'
import { fitInside, pictureAspect, renderSize } from './fit.ts'

describe('test sheet sizes', () => {
  it('follows crop and quarter turns', () => {
    const photo = { width: 6000, height: 4000 }
    expect(pictureAspect(photo, { format: '35mm' })).toBe(1.5)
    expect(pictureAspect(photo, { format: '35mm', turns: 1 })).toBeCloseTo(2 / 3)
    expect(pictureAspect(photo, { format: '6x6', crop: { x: 0, y: 0, width: 2 / 3, height: 1 } })).toBe(1)
    expect(pictureAspect(undefined, { format: '35mm' })).toBe(1.5)
  })
  it('fits into the box from both sides', () => {
    expect(fitInside({ width: 900, height: 400 }, 1.5)).toEqual({ width: 600, height: 400 })
    expect(fitInside({ width: 300, height: 400 }, 1.5)).toEqual({ width: 300, height: 200 })
    expect(fitInside({ width: -5, height: 10 }, 1.5)).toEqual({ width: 0, height: 0 })
  })
  it('asks for device pixels in steps and never more than the limit', () => {
    expect(renderSize({ width: 600, height: 400 }, 1)).toEqual({ width: 640, height: 427 })
    expect(renderSize({ width: 601, height: 401 }, 1).width).toBe(640)
    expect(renderSize({ width: 900, height: 600 }, 2).width).toBe(1024)
  })
})
