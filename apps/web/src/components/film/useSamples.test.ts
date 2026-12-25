import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { sampleNegative, sampleReversal } from '@bromsilber/engine/testing/sample-films'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { useSamples } from './useSamples.ts'

const sample = vi.hoisted(() => vi.fn())
vi.mock('../../engine/client.ts', () => ({ engine: { sample } }))

const picture = () => ({ width: 3, height: 2, close: vi.fn() })

function start(films: FilmStock[]) {
  const wanted = ref({ films, key: 'a' })
  const scope = effectScope()
  const samples = scope.run(() => useSamples(() => ({ ...wanted.value, scene: 'current', width: 3, height: 2 })))!
  return { wanted, samples, scope }
}
const change = async (run: ReturnType<typeof start>, films: FilmStock[], key: string) => {
  run.wanted.value = { films, key }
  await nextTick()
  await vi.runAllTimersAsync()
}

describe('test pictures', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    sample.mockReset()
    sample.mockImplementation(async () => picture())
  })
  afterEach(() => vi.useRealTimers())

  it('closes pictures it replaces, drops and leaves behind', async () => {
    const run = start([sampleNegative, sampleReversal])
    await vi.runAllTimersAsync()
    const first = run.samples.get(sampleNegative.id) as ReturnType<typeof picture>
    const other = run.samples.get(sampleReversal.id) as ReturnType<typeof picture>
    expect(first.close).not.toHaveBeenCalled()

    await change(run, [sampleNegative], 'b')
    expect(other.close).toHaveBeenCalledTimes(1)
    expect(first.close).toHaveBeenCalledTimes(1)
    const second = run.samples.get(sampleNegative.id) as ReturnType<typeof picture>
    expect(second).not.toBe(first)

    run.scope.stop()
    expect(second.close).toHaveBeenCalledTimes(1)
    expect(run.samples.size).toBe(0)
  })

  /** Away and back again before anything was rendered for the other key. */
  const awayAndBack = async (run: ReturnType<typeof start>) => {
    run.wanted.value = { films: [sampleNegative], key: 'away' }
    await nextTick()
    await change(run, [sampleNegative], 'a')
  }

  it('asks again for a set that stayed incomplete', async () => {
    sample.mockImplementation(async () => undefined)
    const run = start([sampleNegative])
    await vi.runAllTimersAsync()
    expect(run.samples.size).toBe(0)

    sample.mockImplementation(async () => picture())
    await awayAndBack(run)
    expect(run.samples.size).toBe(1)
    run.scope.stop()
  })

  it('does not render a complete set twice', async () => {
    const run = start([sampleNegative])
    await vi.runAllTimersAsync()
    await awayAndBack(run)
    expect(sample).toHaveBeenCalledTimes(1)
    run.scope.stop()
  })
})
