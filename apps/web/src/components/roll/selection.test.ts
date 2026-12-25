import { describe, expect, it } from 'vitest'
import { frameNames, prune, range, toggle } from './selection.ts'

const order = ['a', 'b', 'c', 'd', 'e']

describe('selection', () => {
  it('toggles', () => {
    expect([...toggle(new Set(['a']), 'b')]).toEqual(['a', 'b'])
    expect([...toggle(new Set(['a']), 'a')]).toEqual([])
  })
  it('marks a range in either direction and keeps what was there', () => {
    expect([...range(order, 'd', 'b', new Set(['a']))].sort()).toEqual(['a', 'b', 'c', 'd'])
    expect([...range(order, undefined, 'c', new Set())]).toEqual(['c'])
  })
  it('forgets deleted photos', () => {
    const selected = new Set(['a', 'x'])
    expect([...prune(selected, order)]).toEqual(['a'])
    const same = new Set(['a'])
    expect(prune(same, order)).toBe(same)
  })
  it('numbers second developments of a frame', () => {
    expect([...frameNames([{ id: 'a', frame: 1 }, { id: 'b', frame: 1 }, { id: 'c', frame: 2 }]).values()]).toEqual(['1', '1/2', '2'])
  })
})
