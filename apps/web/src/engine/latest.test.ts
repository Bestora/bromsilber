import { describe, expect, it, vi } from 'vitest'
import { latestWins, serial } from './latest.ts'

function deferred() {
  const open: ((v: string) => void)[] = []
  const run = vi.fn((a: string) => new Promise<string>(resolve => open.push(() => resolve(a))))
  return { run, finish: async () => (open.shift()!(''), new Promise(resolve => setTimeout(resolve))) }
}

describe('latest wins', () => {
  it('runs the first, drops what waits and was replaced, runs the newest', async () => {
    const { run, finish } = deferred()
    const busy = vi.fn()
    const call = latestWins(run, busy)
    const results = [call('a'), call('b'), call('c')]
    await finish()
    await finish()
    expect(await Promise.all(results)).toEqual(['a', undefined, 'c'])
    expect(run.mock.calls.map(c => c[0])).toEqual(['a', 'c'])
    expect(busy.mock.calls).toEqual([[true], [false]])
  })

  it('goes on after an error', async () => {
    const call = latestWins(async (a: number) => {
      if (a === 1) throw new Error('no')
      return a
    })
    await expect(call(1)).rejects.toThrow('no')
    expect(await call(2)).toBe(2)
  })

})

describe('serial', () => {
  it('runs one at a time and lets urgent tasks go first', async () => {
    const run = serial()
    const order: string[] = []
    const task = (name: string) => async () => {
      await new Promise(resolve => setTimeout(resolve))
      order.push(name)
    }
    await Promise.all([run(task('a')), run(task('b')), run(task('c'), true), run(task('d'), true)])
    expect(order).toEqual(['a', 'c', 'd', 'b'])
  })
})
