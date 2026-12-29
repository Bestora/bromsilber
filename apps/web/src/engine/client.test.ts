import { sampleNegative } from '@bromsilber/engine/testing/sample-films'
import { describe, expect, it, vi } from 'vitest'
import { defaultRecipe } from '../stores/recipe.ts'
import { createEngine, FIRST_PICTURE_MS, surplus, type WorkerLike } from './client.ts'
import { EngineError } from './errors.ts'
import { serve, type Handlers, type Port } from './rpc.ts'

/** A worker in the same process: messages cross on the next tick, as data copies. */
function worker(handlers: Handlers) {
  const pair = (): [Port, Port] => {
    const a: Port = { onmessage: null, postMessage: m => queueMicrotask(() => b.onmessage?.({ data: structuredClone(m) })) }
    const b: Port = { onmessage: null, postMessage: m => queueMicrotask(() => a.onmessage?.({ data: structuredClone(m) })) }
    return [a, b]
  }
  const [page, inside] = pair()
  const server = serve(inside, handlers)
  const like = Object.assign(page, { terminate: vi.fn(), onerror: null }) as WorkerLike
  return { like, server }
}

const preview = { maxWidth: 2000, maxHeight: 1000 }
const stats = { milliseconds: 1, crystals: 1, mode: 'statistical' as const }

function setup(overrides: Handlers = {}) {
  const calls: [string, unknown[]][] = []
  const handlers: Handlers = {}
  for (const name of ['hello', 'load', 'unload', 'configure', 'preview', 'sample', 'curves', 'develop', 'inspect'])
    handlers[name] = (context, ...args) => {
      calls.push([name, args])
      return overrides[name]?.(context, ...args) ?? { bitmap: name, stats }
    }
  const workers: ReturnType<typeof worker>[] = []
  const engine = createEngine(
    () => {
      workers.push(worker(handlers))
      return workers.at(-1)!.like
    },
    async bitmap => bitmap,
  )
  return { engine, calls, workers, names: () => calls.map(c => c[0]) }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 5))

describe('engine client', () => {
  it('starts no worker until one is needed', () => {
    const { engine, workers } = setup()
    engine.unload()
    expect(workers).toHaveLength(0)
  })

  it('drops previews that a newer one replaces before they start', async () => {
    const { engine, names } = setup()
    const results = await Promise.all([engine.preview(preview), engine.preview(preview), engine.preview(preview)])
    expect(results.map(r => Boolean(r))).toEqual([true, false, true])
    expect(names()).toEqual(['preview', 'preview'])
  })

  it('renders small while a control is dragged', async () => {
    const { engine, calls } = setup()
    const rendered = vi.fn()
    engine.onRendered(rendered)
    engine.setDisplay({ colorSpace: 'display-p3', dragMaxSide: 500 })
    engine.setDragging(true)
    await engine.preview(preview)
    expect(calls[0][1][0]).toMatchObject({ maxWidth: 500, maxHeight: 250, colorSpace: 'display-p3' })
    expect(rendered).toHaveBeenCalledWith({ stats, draft: true })
  })

  it('gives nothing when no photo is open and a readable error otherwise', async () => {
    let code: 'noPhoto' | 'memory' = 'noPhoto'
    const { engine } = setup({ preview: () => { throw new EngineError(code) } })
    const problems = vi.fn()
    engine.onError(problems)
    expect(await engine.preview(preview)).toBeUndefined()
    code = 'memory'
    await expect(engine.preview(preview)).rejects.toMatchObject({ code: 'memory', message: expect.stringMatching(/graphics memory/) })
    expect(problems).toHaveBeenLastCalledWith(expect.stringMatching(/graphics memory/))
  })

  it('brings a new worker up with the photo and settings after the processor was lost', async () => {
    const { engine, workers, names } = setup()
    const restored = vi.fn()
    engine.onRestored(restored)
    await engine.load('p', new Blob(['x']))
    engine.configure({ film: sampleNegative, recipe: defaultRecipe(sampleNegative) })
    await settle()
    workers[0].server.emit('lost', 'gone')
    await settle()
    expect(workers).toHaveLength(2)
    expect(workers[0].like.terminate).toHaveBeenCalled()
    // The film goes first: it decides how the photo is metered.
    expect(names()).toEqual(['load', 'configure', 'configure', 'load'])
    expect(restored).toHaveBeenCalledOnce()
  })

  it('finishes a load that the loss interrupted', async () => {
    let loads = 0
    const size = { width: 1, height: 1, suggestedEv: 0, exif: {} }
    const { engine, workers, names } = setup({ load: () => (loads++ ? size : new Promise(() => {})) })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const loading = engine.load('p', new Blob(['x']))
    await settle()
    workers[0].server.emit('lost', 'gone')
    expect(await loading).toEqual(size)
    expect(names()).toEqual(['load', 'load'])
  })

  it('gives up when the processor keeps failing', async () => {
    const { engine, workers } = setup()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const problems = vi.fn()
    engine.onError(problems)
    await engine.load('p', new Blob(['x']))
    for (let i = 0; i < 4; i++) {
      workers.at(-1)!.server.emit('lost', 'gone')
      await settle()
    }
    expect(workers).toHaveLength(4)
    expect(problems).toHaveBeenLastCalledWith(expect.stringMatching(/keeps stopping/))
    await expect(engine.histogram()).rejects.toThrow(/keeps stopping/)
  })

  it('aborts a development', async () => {
    let signal!: AbortSignal
    const { engine } = setup({ develop: context => new Promise(() => (signal = context.signal)) })
    const abort = new AbortController()
    const running = engine.develop({ format: 'jpeg', bits: 8, colorSpace: 'srgb' }, () => {}, abort.signal)
    await settle()
    abort.abort()
    await expect(running).rejects.toMatchObject({ name: 'AbortError' })
    await settle()
    expect(signal.aborted).toBe(true)
  })

  it('keeps many small test pictures, but only a few large ones', () => {
    const many = (count: number, width: number, height: number) => Array.from({ length: count }, () => ({ width, height }))
    expect(surplus(many(80, 320, 213))).toBe(0)
    expect(surplus(many(83, 320, 213))).toBe(3)
    // 17 pictures of 1024 × 683 are 12 million pixels, 48 MB.
    expect(surplus(many(20, 1024, 683))).toBe(3)
    expect(surplus(many(1, 9000, 9000))).toBe(0)
    expect(surplus([])).toBe(0)
  })

  it('renders a test picture once per film and settings', async () => {
    const { engine, names } = setup({ sample: () => 'bitmap' })
    const options = { scene: 'chart' as const, width: 300, height: 200 }
    await engine.sample(sampleNegative, options)
    await engine.sample(sampleNegative, options)
    await engine.sample(sampleNegative, { ...options, recipe: { exposure: { ev: 1 } } })
    await engine.sample({ ...sampleNegative, iso: 800 }, options)
    expect(names()).toEqual(['sample', 'sample', 'sample'])
  })

  it('lets the picture on screen go first and renders test pictures one at a time', async () => {
    let finish = () => {}
    let running = 0, most = 0
    const { engine, names } = setup({
      preview: () => new Promise(resolve => (finish = () => resolve({ bitmap: 'preview', stats }))),
      sample: async () => { most = Math.max(most, ++running); await settle(); running--; return 'bitmap' },
    })
    const options = { scene: 'chart' as const, width: 300, height: 200 }
    const picture = engine.preview(preview)
    const variants = [0, 1, 2].map(ev => engine.sample(sampleNegative, { ...options, recipe: { exposure: { ev } } }))
    await settle()
    expect(names()).toEqual(['preview'])
    finish()
    await Promise.all([picture, ...variants])
    expect(names()).toEqual(['preview', 'sample', 'sample', 'sample'])
    expect(most).toBe(1)
  })

  // On a slow graphics processor six test pictures ahead of it keep the opened photo away for minutes.
  it('starts no test picture between opening a photo and showing it', async () => {
    const { engine, names } = setup({ load: () => ({}), sample: () => 'bitmap' })
    await engine.load('a', new Blob())
    const sample = engine.sample(sampleNegative, { scene: 'current', width: 320, height: 213 })
    await settle()
    expect(names()).toEqual(['load'])
    await engine.preview(preview)
    await sample
    expect(names()).toEqual(['load', 'preview', 'sample'])
  })

  it('makes the test pictures all the same when no picture of the photo is asked for', async () => {
    vi.useFakeTimers()
    const { engine, names } = setup({ load: () => ({}), sample: () => 'bitmap' })
    await engine.load('a', new Blob())
    const sample = engine.sample(sampleNegative, { scene: 'current', width: 320, height: 213 })
    await vi.advanceTimersByTimeAsync(FIRST_PICTURE_MS)
    await sample
    expect(names()).toEqual(['load', 'sample'])
    vi.useRealTimers()
  })

  it('renders every variant asked for at once, and the same one only once', async () => {
    const { engine, names } = setup({ sample: () => 'bitmap' })
    const options = { scene: 'chart' as const, width: 300, height: 200 }
    const results = await Promise.all([0, 1, 2, 2].map(ev => engine.sample(sampleNegative, { ...options, recipe: { exposure: { ev } } })))
    expect(results).toEqual(['bitmap', 'bitmap', 'bitmap', 'bitmap'])
    expect(names()).toEqual(['sample', 'sample', 'sample'])
  })

  it('looks at a new file again when the processor was lost meanwhile', async () => {
    let looks = 0
    const { engine, workers } = setup({ inspect: () => (looks++ ? { width: 4 } : new Promise(() => {})) })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await engine.load('p', new Blob(['x']))
    const inspecting = engine.inspect(new Blob(['y']), 'b.cr3')
    await settle()
    workers[0].server.emit('lost', 'gone')
    expect(await inspecting).toEqual({ width: 4 })
  })

  it('starts another worker when one never came up', async () => {
    let first = true
    const { engine, workers } = setup({ hello: () => (first ? new Promise(() => {}) : { adapter: 'ok' }) })
    const ready = engine.ready
    await settle()
    first = false
    workers[0].like.onerror!({ message: 'script not found' })
    await expect(ready).rejects.toThrow(/script not found/)
    expect(await engine.ready).toEqual({ adapter: 'ok' })
    expect(workers).toHaveLength(2)
  })
})
