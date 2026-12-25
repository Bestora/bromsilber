import { describe, expect, it } from 'vitest'
import { clipBlit, stackOrder } from './draw.ts'
import type { Layer } from './useLayers.ts'

const layer = (stamp: number, width: number, boxWidth = 100): Layer => ({ bitmap: { width } as ImageBitmap, box: { x: 0, y: 0, width: boxWidth, height: 50 }, stamp, quality: 1 })

describe('drawing', () => {
  it('cuts a hugely magnified bitmap down to what is on the canvas', () => {
    const part = clipBlit({ width: 100, height: 100 }, { x: -50_000, y: -20_000, width: 100_000, height: 100_000 }, { width: 1000, height: 800 })!
    expect(part.to).toEqual({ x: 0, y: 0, width: 1000, height: 800 })
    expect(part.from.x).toBeCloseTo(50)
    expect(part.from.y).toBeCloseTo(20)
    expect(part.from.width).toBeCloseTo(1)
  })

  it('draws nothing that lies outside', () => {
    expect(clipBlit({ width: 10, height: 10 }, { x: 2000, y: 0, width: 100, height: 100 }, { width: 1000, height: 800 })).toBeUndefined()
  })

  it('puts new over old and sharp over coarse', () => {
    const coarse = layer(2, 100)
    const sharp = layer(2, 400)
    const stale = layer(1, 800)
    expect(stackOrder([sharp, undefined, coarse, stale])).toEqual([stale, coarse, sharp])
  })
})
