import { describe, expect, it } from 'vitest'
import { breaksTheView, describeError, isCancelled } from './errors.ts'

describe('error boundary', () => {
  it('replaces the view only when nothing could be drawn', () => {
    expect(breaksTheView('render function')).toBe(true)
    expect(breaksTheView('https://vuejs.org/error-reference/#runtime-0')).toBe(true)
    expect(breaksTheView('https://vuejs.org/error-reference/#runtime-6')).toBe(false)
    expect(breaksTheView('component event handler')).toBe(false)
  })
  it('knows a cancelled job', () => {
    expect(isCancelled(new DOMException('x', 'AbortError'))).toBe(true)
    expect(isCancelled(new Error('x'))).toBe(false)
  })
  it('keeps the message in the details', () => {
    expect(describeError(new Error('grain lost'))).toContain('grain lost')
    expect(describeError('plain')).toBe('plain')
  })
})
