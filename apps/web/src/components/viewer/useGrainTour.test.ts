// @vitest-environment happy-dom
import { effectScope, shallowRef } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fitZoom, grainZoom, microReveal, microThreshold, type Frame } from './geometry.ts'
import { useGrainTour } from './useGrainTour.ts'
import type { Viewport } from './useViewport.ts'

const frame: Frame = { width: 6000, height: 4000, umPerPixel: 6 }
const stage = { width: 900, height: 600, dpr: 1 }

/** A viewport whose flights take the time asked for and can be interrupted. */
function fakeViewport() {
  const zooms: number[] = []
  let settle: ((arrived: boolean) => void) | undefined
  const stop = () => {
    settle?.(false)
    settle = undefined
    return false
  }
  const viewport = {
    stage: shallowRef(stage),
    zoomTo(zoom: number, _at: unknown, ms: number) {
      stop()
      zooms.push(zoom)
      return new Promise<boolean>(resolve => {
        settle = resolve
        setTimeout(() => resolve(true), ms)
      })
    },
    stop,
  } as unknown as Viewport
  return { viewport, zooms }
}

function setup(reduced = false) {
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
  const { viewport, zooms } = fakeViewport()
  let prepared = 0
  const scope = effectScope()
  const tour = scope.run(() => useGrainTour({ viewport, frame: () => frame, crystalUm: () => 0.7, medianUm: () => 0.7, rendering: () => false, prepare: () => prepared++ }))!
  return { tour, zooms, scope, prepared: () => prepared }
}

describe('the guided zoom', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('flies from the whole frame to a crystal and stays there', async () => {
    const { tour, zooms, prepared } = setup()
    expect(tour.offered.value).toBe(true)
    void tour.start()
    expect(tour.step.value).toBe(0)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(tour.step.value).toBe(2)
    expect(zooms).toEqual([fitZoom(frame, stage), microThreshold(frame, stage, 0.7) * 0.75, grainZoom(frame, stage, 0.7)])
    // At the second stop the microscope is still closed.
    expect(microReveal(zooms[1], microThreshold(frame, stage, 0.7))).toBe(0)
    expect(prepared()).toBe(1)
  })

  it('is offered only once', async () => {
    const first = setup()
    void first.tour.start()
    expect(first.tour.offered.value).toBe(false)
    expect(setup().tour.offered.value).toBe(false)
  })

  it('is not offered to someone who has found the crystals by hand', () => {
    setup().tour.retire()
    expect(setup().tour.offered.value).toBe(false)
  })

  it('ends when the person takes over on the way', async () => {
    const { tour, zooms } = setup()
    void tour.start()
    await vi.advanceTimersByTimeAsync(1000)
    tour.interrupt()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(tour.step.value).toBeUndefined()
    expect(zooms).toHaveLength(1)
  })

  it('keeps the last caption while the person looks around, but not if the last flight is cut short', async () => {
    const arrived = setup()
    void arrived.tour.start()
    await vi.advanceTimersByTimeAsync(20_000)
    arrived.tour.interrupt()
    expect(arrived.tour.step.value).toBe(2)

    const cut = setup()
    void cut.tour.start()
    while (cut.tour.step.value !== 2) await vi.advanceTimersByTimeAsync(100)
    cut.tour.interrupt()
    expect(cut.tour.step.value).toBeUndefined()
  })

  it('leaves the reader to step through with reduced motion', async () => {
    const { tour } = setup(true)
    void tour.start()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(tour.step.value).toBe(0)
    tour.next()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(tour.step.value).toBe(1)
  })
})
