import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { sampleNegative } from '@bromsilber/engine/testing/sample-films'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { KEEP, useContactSheet, type SheetJob } from './useContactSheet.ts'

const sample = vi.hoisted(() => vi.fn())
vi.mock('../../engine/client.ts', () => ({ engine: { sample } }))

const films: FilmStock[] = Array.from({ length: 200 }, (_, i) => ({ ...sampleNegative, id: `f${i}` }))
const from = (first: number, count: number) => films.slice(first, first + count)
const picture = () => ({ width: 3, height: 2, close: vi.fn() })
const asked = () => sample.mock.calls.map(([film]) => (film as FilmStock).id)

function open(first: Pick<SheetJob, 'films' | 'key'>) {
  const job = ref(first)
  const scope = effectScope()
  const samples = scope.run(() => useContactSheet(() => ({ ...job.value, scene: 'current', width: 3, height: 2, recipe: film => ({ filmId: film.id }) }) as SheetJob))!
  return { job, samples, close: () => scope.stop() }
}
const settle = async () => { for (let i = 0; i < 400; i++) await Promise.resolve(); await nextTick() }

describe('a photo on two hundred films', () => {
  beforeEach(() => {
    sample.mockReset()
    sample.mockImplementation(async () => picture())
  })
  afterEach(() => vi.useRealTimers())

  it('develops only what can be seen, in the order asked for, each with its own settings', async () => {
    const sheet = open({ films: [films[7]!, films[3]!, films[4]!], key: 'a' })
    await settle()
    expect(asked()).toEqual(['f7', 'f3', 'f4'])
    expect(sample.mock.calls[0]![1]).toMatchObject({ scene: 'current', width: 3, height: 2, recipe: { filmId: 'f7' } })
    expect([...sheet.samples.keys()]).toEqual(['f7', 'f3', 'f4'])
  })

  it('turns to what is on screen now when somebody scrolls on, and does nothing twice', async () => {
    const waiting: (() => void)[] = []
    sample.mockImplementation(() => new Promise(resolve => waiting.push(() => resolve(picture()))))
    const sheet = open({ films: from(0, 5), key: 'a' })
    await settle()
    expect(asked()).toEqual(['f0'])
    sheet.job.value = { films: from(3, 5), key: 'a' }
    await settle()
    while (waiting.length) { waiting.shift()!(); await settle() }
    // The one on its way is finished; f1 and f2 have left the screen before their turn.
    expect(asked()).toEqual(['f0', 'f3', 'f4', 'f5', 'f6', 'f7'])
    sheet.job.value = { films: from(0, 4), key: 'a' }
    await settle()
    while (waiting.length) { waiting.shift()!(); await settle() }
    expect(asked().slice(6)).toEqual(['f1', 'f2'])
  })

  it('gives back the pictures seen longest ago, never one on screen', async () => {
    const sheet = open({ films: from(0, 20), key: 'a' })
    await settle()
    const early = sheet.samples.get('f0') as unknown as ReturnType<typeof picture>
    for (const first of [20, 40, 60]) { sheet.job.value = { films: from(first, 20), key: 'a' }; await settle() }
    expect(sheet.samples.size).toBe(KEEP)
    expect(early.close).toHaveBeenCalledTimes(1)
    for (const film of from(60, 20)) expect(sheet.samples.has(film.id)).toBe(true)
    // More on screen than are kept: a large monitor.
    sheet.job.value = { films: from(100, KEEP + 10), key: 'a' }
    await settle()
    expect(sheet.samples.size).toBe(KEEP + 10)
  })

  it('starts again when the photo changes, and closes a picture that comes too late', async () => {
    const waiting: ((value: unknown) => void)[] = []
    sample.mockImplementationOnce(() => new Promise(resolve => waiting.push(resolve)))
    const sheet = open({ films: from(0, 2), key: 'a' })
    await settle()
    sheet.job.value = { films: from(0, 2), key: 'b' }
    await settle()
    const late = picture()
    waiting[0]!(late)
    await settle()
    expect(late.close).toHaveBeenCalledTimes(1)
    expect(asked()).toEqual(['f0', 'f0', 'f1'])
    expect(sheet.samples.size).toBe(2)
  })

  it('rests while nobody looks, and while there is no photo', async () => {
    const sheet = open({ films: from(0, 3), key: undefined })
    await settle()
    expect(sample).not.toHaveBeenCalled()
    sample.mockResolvedValue(undefined)
    sheet.job.value = { films: from(0, 3), key: 'a' }
    await settle()
    expect(sample).toHaveBeenCalledTimes(1)
    sample.mockImplementation(async () => picture())
    sheet.job.value = { films: from(0, 3), key: 'b' }
    await settle()
    expect(sheet.samples.size).toBe(3)
    const all = [...sheet.samples.values()] as unknown as ReturnType<typeof picture>[]
    sheet.job.value = { films: [], key: undefined }
    await settle()
    expect(sheet.samples.size).toBe(0)
    for (const one of all) expect(one.close).toHaveBeenCalledTimes(1)
  })

  it('marks a film that cannot be shown and goes on with the next', async () => {
    sample.mockRejectedValueOnce(new Error('no'))
    const sheet = open({ films: from(0, 2), key: 'a' })
    await settle()
    expect(sheet.samples.get('f0')).toBe('failed')
    expect(sheet.samples.has('f1')).toBe(true)
    sheet.close()
    expect(sheet.samples.size).toBe(0)
  })
})
