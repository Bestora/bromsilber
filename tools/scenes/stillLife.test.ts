import { describe, expect, it } from 'vitest'
import { traceStillLife } from './stillLife.ts'

describe('traceStillLife', () => {
  it('renders the same picture however many workers share the work', async () => {
    const one = await traceStillLife(24, 16, 4, 1)
    const three = await traceStillLife(24, 16, 4, 3)
    expect(three).toEqual(one)
    expect(one.color.every(v => Number.isFinite(v) && v >= 0)).toBe(true)
    expect(one.color.reduce((a, v) => a + v, 0)).toBeGreaterThan(0)
  })
})
