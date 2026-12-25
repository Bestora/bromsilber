import { effectScope } from 'vue'
import { describe, expect, it } from 'vitest'
import type { RenderStats } from '@bromsilber/engine/contracts'
import { fitView, maxZoom, type Frame, type Stage, type View } from './geometry.ts'
import type { ViewerEngine } from './types.ts'
import { useLayers, type RenderInput } from './useLayers.ts'

const frame: Frame = { width: 6000, height: 4000, umPerPixel: 6 }
const stage: Stage = { width: 900, height: 600, dpr: 2 }
const stats: RenderStats = { milliseconds: 1, crystals: 1000, mode: 'statistical' }

/** An engine that notes what it is asked for. `share` below 1 delivers smaller pictures than asked for. */
function setup(share = 1) {
  const calls: string[] = []
  const open = new Set<object>()
  const microViews: Parameters<ViewerEngine['microscope']>[0][] = []
  const bitmap = (width: number, height: number) => {
    const made = { width, height, close: () => void open.delete(made) }
    open.add(made)
    return made as unknown as ImageBitmap
  }
  const engine: ViewerEngine = {
    async preview({ rect, maxWidth, maxHeight }) {
      calls.push(rect && rect.width < 1 ? 'detail' : 'base')
      return { bitmap: bitmap(Math.round(maxWidth * share), Math.round(maxHeight * share)), stats }
    },
    async microscope(view) {
      calls.push('micro')
      microViews.push(view)
      return { bitmap: bitmap(view.outputWidth, view.outputHeight), stats }
    },
    async original(width, height) {
      calls.push('original')
      return bitmap(width, height)
    },
    async histogram() {
      calls.push('histogram')
      return { bins: [1], clippedLow: 0, clippedHigh: 0 }
    },
  }
  const input: RenderInput = {
    engine, frame, stage, view: fitView(frame, stage), mode: 'final', micro: { show: 'crystals', lanes: [true, true, true, true], seed: 7 }, crystalUm: 0.7,
    settling: false, compare: false, histogram: false,
  }
  const scope = effectScope()
  const layers = scope.run(() => useLayers(() => input, () => {}))!
  /** Ask, and wait until the engine has nothing left to do. */
  const plan = async (view?: View) => {
    if (view) input.view = view
    layers.plan()
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  return { calls, open, microViews, input, layers, plan, scope }
}

describe('what the viewer asks the engine for', () => {
  it('renders the whole frame once and then only the visible part', async () => {
    const { calls, plan } = setup()
    await plan()
    await plan()
    expect(calls).toEqual(['base'])
    await plan({ zoom: 1, cx: 3000, cy: 2000 })
    expect(calls).toEqual(['base', 'detail'])
  })

  it('renders the whole frame again before reading a histogram after a close-up', async () => {
    const { calls, input, plan } = setup()
    await plan()
    await plan({ zoom: 1, cx: 3000, cy: 2000 })
    input.histogram = true
    await plan()
    // The engine counts the tones of its last preview: a histogram right after the close-up would describe the close-up.
    expect(calls).toEqual(['base', 'detail', 'base', 'histogram'])
  })

  it('asks once more for a picture that came back small, and no more', async () => {
    const { calls, plan } = setup(0.5)
    for (let i = 0; i < 4; i++) await plan()
    expect(calls).toEqual(['base', 'base'])
  })

  it('places the microscope on the film in µm from the top left of the frame', async () => {
    const { microViews, plan } = setup()
    await plan({ zoom: maxZoom(frame, stage), cx: 1500, cy: 1000 })
    expect(microViews).toHaveLength(1)
    expect(microViews[0].centerXUm).toBeCloseTo(9000, 3)
    expect(microViews[0].centerYUm).toBeCloseTo(6000, 3)
    expect(microViews[0].seed).toBe(7)
  })

  it('draws no crystals while a slider is still moving', async () => {
    const { calls, input, plan } = setup()
    input.settling = true
    await plan({ zoom: maxZoom(frame, stage), cx: 1500, cy: 1000 })
    expect(calls).not.toContain('micro')
  })

  it('lets go of every bitmap', async () => {
    const { open, plan, input, scope } = setup()
    input.compare = true
    await plan()
    await plan({ zoom: maxZoom(frame, stage), cx: 1500, cy: 1000 })
    expect(open.size).toBeGreaterThan(2)
    scope.stop()
    expect(open.size).toBe(0)
  })
})

describe('bitmaps', () => {
  it('are closed as soon as a newer picture takes their place', async () => {
    const { open, layers, plan } = setup()
    for (let i = 0; i < 5; i++) {
      layers.contentChanged()
      await plan({ zoom: 1, cx: 3000, cy: 2000 })
      await plan({ zoom: maxZoom(frame, stage), cx: 1500, cy: 1000 })
    }
    // The base picture, the close-up and the crystals: one of each.
    expect(open.size).toBe(3)
  })
})
