import { describe, expect, it } from 'vitest'
import { createHistory, gestureKey, LIMIT, record, redo, undo } from './history.ts'

const same = (a: number, b: number) => a === b
const step = (h: ReturnType<typeof createHistory<number>>, from: number, to: number, commit = true, key = 'ev') => record(h, from, to, { key, commit }, same)

describe('undo history', () => {
  it('takes one step per gesture', () => {
    const h = createHistory<number>()
    step(h, 0, 1, false)
    step(h, 1, 2, false)
    step(h, 2, 3, false)
    step(h, 3, 3, true)
    expect(h.past).toHaveLength(1)
    expect(undo(h, 3)).toBe(0)
    expect(redo(h, 0)).toBe(3)
  })

  it('starts a new step when something else changes', () => {
    const h = createHistory<number>()
    step(h, 0, 1, false, 'ev')
    step(h, 1, 2, false, 'push')
    expect(h.past.map(s => s.value)).toEqual([0, 1])
  })

  it('ignores changes that change nothing, also a drag that returns', () => {
    const h = createHistory<number>()
    step(h, 0, 0)
    step(h, 0, 1, false)
    step(h, 1, 0, true)
    expect(h.past).toHaveLength(0)
    expect(undo(h, 0)).toBeUndefined()
  })

  it('forgets redo after a new change and is bounded', () => {
    const h = createHistory<number>()
    step(h, 0, 1)
    undo(h, 1)
    step(h, 0, 5)
    expect(redo(h, 5)).toBeUndefined()
    for (let i = 0; i < LIMIT + 20; i++) step(h, i, i + 1)
    expect(h.past).toHaveLength(LIMIT)
  })

  it('names a gesture after what the patch touches', () => {
    expect(gestureKey({ exposure: { ev: 1 } })).toBe('exposure.ev')
    expect(gestureKey({ output: { filters: [1, 2, 3], exposure: 1 } })).toBe('output.exposure output.filters')
  })
})

describe('undone steps', () => {
  it('can still be redone after a drag that returns to where it began', () => {
    const h = createHistory<number>()
    step(h, 0, 1)
    expect(undo(h, 1)).toBe(0)
    step(h, 0, 2, false)
    step(h, 2, 0, true)
    expect(redo(h, 0)).toBe(1)
  })
})
