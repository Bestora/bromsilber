import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { lifetimeMs, useToasts } from './useToasts.ts'

const { toasts, show, dismiss, hold, release } = useToasts()
const texts = () => toasts.value.map(toast => toast.text)

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  for (const toast of [...toasts.value]) dismiss(toast.id)
  vi.useRealTimers()
})

describe('toasts', () => {
  it('leave after the time it takes to read them', () => {
    show({ text: 'Recipe copied.' })
    vi.advanceTimersByTime(lifetimeMs({ text: 'Recipe copied.' }) - 1)
    expect(texts()).toEqual(['Recipe copied.'])
    vi.advanceTimersByTime(1)
    expect(texts()).toEqual([])
  })
  it('stay longer when there is something to press, but not for ever', () => {
    const action = { label: 'Undo', run: () => {} }
    expect(lifetimeMs({ text: 'Deleted.', action })).toBeGreaterThan(lifetimeMs({ text: 'Deleted.' }))
    expect(lifetimeMs({ text: 'x'.repeat(1000), action })).toBe(15_000)
  })
  it('wait while they are pointed at', () => {
    const id = show({ text: 'Saved.' })
    hold(id)
    vi.advanceTimersByTime(60_000)
    expect(texts()).toEqual(['Saved.'])
    release(id)
    vi.advanceTimersByTime(15_000)
    expect(texts()).toEqual([])
  })
  it('do not stack the same words and keep three at most', () => {
    for (const text of ['one', 'two', 'one', 'three', 'four']) show({ text })
    expect(texts()).toEqual(['one', 'three', 'four'])
  })
})
