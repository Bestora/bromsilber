import { describe, expect, it, vi } from 'vitest'
import { createQueue, type Job, type QueueState } from './queue.ts'

const job = (id: string): Job => ({ id, options: { format: 'jpeg', bits: 8, colorSpace: 'srgb' } })

function setup(restored?: QueueState) {
  const log: string[] = []
  const open = new Map<string, { done: () => void; fail: (e: Error) => void }>()
  let saved: QueueState | undefined
  const failed = vi.fn()
  const queue = createQueue(
    {
      run: (j, signal) =>
        new Promise<void>((resolve, reject) => {
          log.push(`start ${j.id}`)
          open.set(j.id, { done: resolve, fail: reject })
          signal.addEventListener('abort', () => (log.push(`abort ${j.id}`), reject(new DOMException('Aborted', 'AbortError'))))
        }),
      changed: state => (saved = state),
      failed,
    },
    restored,
  )
  const tick = () => new Promise(resolve => setTimeout(resolve))
  return { queue, log, open, failed, tick, saved: () => saved! }
}

describe('develop queue', () => {
  it('develops one after the other and goes on after a failure', async () => {
    const { queue, log, open, failed, tick } = setup()
    queue.add([job('a'), job('b')])
    await tick()
    expect(log).toEqual(['start a'])
    open.get('a')!.fail(new Error('broken'))
    await tick()
    expect(failed).toHaveBeenCalledOnce()
    expect(log).toEqual(['start a', 'start b'])
    open.get('b')!.done()
    await queue.idle()
    expect(queue.state.jobs).toEqual([])
  })

  it('stops when paused, keeps the job and starts it again', async () => {
    const { queue, log, open, tick, saved } = setup()
    queue.add([job('a')])
    await tick()
    queue.pause()
    await queue.idle()
    expect(saved()).toMatchObject({ paused: true, jobs: [{ id: 'a' }] })
    queue.resume()
    await tick()
    expect(log).toEqual(['start a', 'abort a', 'start a'])
    open.get('a')!.done()
    await queue.idle()
    expect(saved().jobs).toEqual([])
  })

  it('aborts a removed job and replaces a job added again', async () => {
    const { queue, log, tick } = setup()
    queue.add([job('a'), job('b')])
    await tick()
    queue.add([{ id: 'a', options: { format: 'tiff', bits: 16, colorSpace: 'prophoto' } }])
    await tick()
    expect(queue.state.jobs).toHaveLength(2)
    expect(queue.state.jobs[0].options.format).toBe('tiff')
    queue.remove(['a'])
    await tick()
    expect(log).toEqual(['start a', 'abort a', 'start a', 'abort a', 'start b'])
  })

  it('goes on with a saved list after a reload, but waits if it was paused', async () => {
    const running = setup({ jobs: [job('a')], paused: false })
    await running.tick()
    expect(running.log).toEqual(['start a'])
    const paused = setup({ jobs: [job('a')], paused: true })
    await paused.tick()
    expect(paused.log).toEqual([])
  })
})
