import { describe, expect, it, vi } from 'vitest'
import { createRenderQueue, RETRIES } from './renderQueue.ts'

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)))
  return { promise, resolve, reject }
}
const tick = () => new Promise<void>(r => setTimeout(r, 0))
const queue = (extra = {}) => createRenderQueue<'base' | 'detail'>({ order: ['base', 'detail'], delay: async () => {}, ...extra })

describe('render queue', () => {
  it('runs one call at a time and only the newest one of a slot', async () => {
    const q = queue()
    const first = deferred<string>()
    const applied: string[] = []
    const job = (key: string, run: () => Promise<string | undefined>) => ({ key, run, apply: (r: string) => applied.push(r) })
    const middle = vi.fn(async () => 'b')
    q.request('base', job('a', () => first.promise))
    q.request('base', job('b', middle))
    q.request('base', job('c', async () => 'c'))
    expect(q.busy).toBe(true)
    first.resolve('a')
    await tick()
    expect(middle).not.toHaveBeenCalled()
    expect(applied).toEqual(['a', 'c'])
    expect(q.busy).toBe(false)
  })

  it('does not render the same picture twice', async () => {
    const q = queue()
    const run = vi.fn(async () => 1)
    q.request('base', { key: 'k', run, apply: () => {} })
    q.request('base', { key: 'k', run, apply: () => {} })
    await tick()
    q.request('base', { key: 'k', run, apply: () => {} })
    await tick()
    expect(run).toHaveBeenCalledTimes(1)
    q.invalidate()
    q.request('base', { key: 'k', run, apply: () => {} })
    await tick()
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('takes the slot that matters first', async () => {
    const q = queue()
    const gate = deferred<number>()
    const seen: string[] = []
    q.request('base', { key: 'x', run: () => gate.promise, apply: () => {} })
    q.request('base', { key: 'y', run: async () => (seen.push('base'), 1), apply: () => {} })
    q.request('detail', { key: 'z', run: async () => (seen.push('detail'), 1), apply: () => {} })
    q.prioritise(['detail', 'base'])
    gate.resolve(1)
    await tick()
    expect(seen).toEqual(['detail', 'base'])
  })

  it('tries a replaced call again, but not for ever', async () => {
    const q = queue()
    const run = vi.fn(async () => undefined)
    q.request('base', { key: 'k', run, apply: () => {} })
    await tick()
    await tick()
    expect(run).toHaveBeenCalledTimes(RETRIES + 1)
  })

  it('throws away results of the previous photo and reports errors', async () => {
    const onError = vi.fn()
    const q = queue({ onError })
    const gate = deferred<string>()
    const apply = vi.fn()
    const discard = vi.fn()
    q.request('base', { key: 'a', run: () => gate.promise, apply, discard })
    q.reset()
    gate.resolve('old')
    await tick()
    expect(apply).not.toHaveBeenCalled()
    expect(discard).toHaveBeenCalledWith('old')
    q.request('base', { key: 'b', run: async () => Promise.reject(new Error('lost the GPU')), apply })
    await tick()
    expect(onError).toHaveBeenCalledWith(expect.any(Error), 'base')
    expect(q.busy).toBe(false)
  })
})
