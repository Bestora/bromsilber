import { describe, expect, it } from 'vitest'
import { aspectOf, framesPerStrip, neighbour, positionOf, printLayout, stripLayout, totalHeight, visibleRows, type StripItem } from './layout.ts'

const frames = (n: number, filmId = 'a'): StripItem[] => Array.from({ length: n }, (_, i) => ({ id: `${filmId}${i}`, filmId, format: '35mm' }))

describe('film strips', () => {
  it('cuts six frames per strip on a wide table and three on a phone', () => {
    expect(framesPerStrip('35mm', 1100, false)).toBe(6)
    expect(framesPerStrip('35mm', 366, true)).toBe(3)
  })
  it('starts a new strip for another film and lays short ones side by side', () => {
    const rows = stripLayout([...frames(8), ...frames(2, 'b')], { width: 1100, coarse: false, space: 16 })
    expect(rows.map(r => r.strips.map(s => [s.filmId, s.frames.length]))).toEqual([[['a', 6]], [['a', 2], ['b', 2]]])
    expect(rows[1].y).toBe(rows[0].height + 16)
    const [short, next] = rows[1].strips
    expect(next.x).toBeCloseTo(short.width + 16)
    expect(rows[1].items.map(i => i.id)).toEqual(['a6', 'a7', 'b0', 'b1'])
    expect(rows[1].items[2].x).toBeCloseTo(next.x + next.frames[0].x)
  })
  it('never leaves the table and keeps 3:2 windows', () => {
    for (const width of [300, 366, 700, 1100, 2400]) {
      const rows = stripLayout(frames(13), { width, coarse: width < 500, space: 12 })
      for (const row of rows) {
        const last = row.strips.at(-1)!
        expect(last.x + last.width).toBeLessThanOrEqual(width + 0.5)
        for (const item of row.items) expect(item.width / item.height).toBeCloseTo(1.5, 1)
      }
    }
  })
  it('knows rolls without perforations', () => {
    const rows = stripLayout([{ id: 'x', filmId: 'a', format: '6x6' }], { width: 1100, coarse: false, space: 16 })
    expect(rows[0].items[0].width).toBeCloseTo(rows[0].items[0].height, 0)
  })
  it('takes another line when the short strip does not fit', () => {
    const rows = stripLayout([...frames(5), ...frames(2, 'b')], { width: 1100, coarse: false, space: 16 })
    expect(rows).toHaveLength(2)
  })
})

describe('prints', () => {
  const items = Array.from({ length: 40 }, (_, i) => ({ id: String(i), aspect: i % 3 === 0 ? 0.75 : 1.5 }))
  it('fills every row but the last to the width', () => {
    const rows = printLayout(items, { width: 1000, target: 180, space: 16, caption: 24 })
    for (const row of rows.slice(0, -1)) {
      const last = row.items.at(-1)!
      expect(last.x + last.width).toBeCloseTo(1000, 0)
      expect(row.picture).toBeGreaterThan(130)
      expect(row.picture).toBeLessThan(250)
    }
    expect(rows.at(-1)!.picture).toBeLessThanOrEqual(180)
    expect(rows.flatMap(r => r.items.map(i => i.id))).toEqual(items.map(i => i.id))
  })
  it('gives one very wide picture its own row inside the table', () => {
    const [row] = printLayout([{ id: 'p', aspect: 2.5 }], { width: 300, target: 180, space: 8, caption: 24 })
    expect(row.items[0].width).toBeLessThanOrEqual(300.01)
  })
})

describe('virtual rows', () => {
  const rows = stripLayout(frames(600), { width: 1100, coarse: false, space: 16 })
  it('finds the rows on screen', () => {
    const [from, to] = visibleRows(rows, 5000, 5800)
    expect(to - from).toBeLessThan(8)
    expect(rows[from].y + rows[from].height).toBeGreaterThanOrEqual(5000)
    expect(rows[to - 1].y).toBeLessThanOrEqual(5800)
    expect(visibleRows(rows, totalHeight(rows) + 10, totalHeight(rows) + 500)).toEqual([rows.length, rows.length])
    expect(visibleRows([], 0, 100)).toEqual([0, 0])
  })
  it('moves like a grid', () => {
    expect(positionOf(rows, 'a7')).toEqual({ row: 1, column: 1 })
    expect(neighbour(rows, 'a7', 'up')).toBe('a1')
    expect(neighbour(rows, 'a6', 'left')).toBe('a5')
    expect(neighbour(rows, 'a0', 'left')).toBe('a0')
    expect(neighbour(rows, 'a0', 'up')).toBe('a0')
    expect(neighbour(rows, 'a0', 'last')).toBe('a599')
  })
})

describe('shape of a thumbnail', () => {
  const recipe = { frame: { format: '35mm' as const } }
  it('is the camera picture until developed, then the film frame', () => {
    expect(aspectOf({ width: 4000, height: 3000, developed: false, recipe })).toBeCloseTo(4 / 3)
    expect(aspectOf({ width: 4000, height: 3000, developed: true, recipe })).toBeCloseTo(1.5)
    expect(aspectOf({ width: 3000, height: 4000, developed: true, recipe })).toBeCloseTo(2 / 3)
    expect(aspectOf({ developed: false, recipe })).toBeCloseTo(1.5)
  })
})
