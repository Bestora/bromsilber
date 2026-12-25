import { describe, expect, it } from 'vitest'
import { dragHandle, fadeDirection, handleAt, move, newArea, weight, withStops } from './areas.ts'

const picture = { width: 600, height: 400 }

describe('dodging and burning areas', () => {
  const circle = { ...newArea('circle', 0.5), x: 0.5, y: 0.5, size: 0.2, feather: 0.5 }
  const gradient = { ...newArea('gradient', 0.5), x: 0.5, y: 0.5, size: 0.4, angle: 0 }

  it('is full inside a circle, half on its outline and gone outside', () => {
    expect(weight(circle, picture, 300, 200)).toBe(1)
    expect(weight(circle, picture, 420, 200)).toBeCloseTo(0.5)
    expect(weight(circle, picture, 481, 200)).toBe(0)
  })
  it('fades a level gradient from the top downwards', () => {
    expect(weight(gradient, picture, 10, 0)).toBe(1)
    expect(weight(gradient, picture, 10, 200)).toBeCloseTo(0.5)
    expect(weight(gradient, picture, 10, 400)).toBe(0)
  })
  it('turns clockwise', () => {
    const left = fadeDirection(90)
    expect(left.x).toBeCloseTo(-1)
    expect(left.y).toBeCloseTo(0)
  })
  it('drags the handle back to the same geometry', () => {
    for (const area of [circle, { ...gradient, angle: 137 }]) {
      const again = dragHandle(area, picture, handleAt(area, picture))
      expect(again.size).toBeCloseTo(area.size)
      expect(again.angle).toBe(area.angle)
    }
  })
  it('catches level and upright gradients', () => {
    expect(dragHandle(gradient, picture, { x: 303, y: 320 }).angle).toBe(0)
    expect(dragHandle(gradient, picture, { x: 180, y: 198 }).angle).toBe(90)
  })
  it('does not stack new areas on top of each other', () => {
    for (const shape of ['circle', 'gradient'] as const) {
      const places = [0, 1, 2, 3].map(n => newArea(shape, 0.5, n)).map(a => [a.x, a.y] as const)
      for (const [i, a] of places.entries())
        for (const b of places.slice(i + 1)) expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(0.07)
    }
  })
  it('keeps position and stops in range', () => {
    expect(move(circle, -1, 2)).toMatchObject({ x: 0, y: 1 })
    expect(withStops(circle, 9).stops).toBe(3)
  })
})
