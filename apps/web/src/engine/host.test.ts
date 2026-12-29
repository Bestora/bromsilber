import type { FilmSession, FilmSetup } from '@bromsilber/engine/contracts'
import { sampleNegative } from '@bromsilber/engine/testing/sample-films'
import type { SourceImage } from '@bromsilber/engine/types/image'
import { describe, expect, it, vi } from 'vitest'
import { defaultRecipe } from '../stores/recipe.ts'
import { bitsFor, createHost, type HostDeps } from './host.ts'
import type { Context } from './rpc.ts'

const source = { width: 30, height: 20, exif: {} } as SourceImage
const image = { width: 3, height: 2, channels: 4 as const, data: new Uint8ClampedArray(24), colorSpace: 'srgb' as const }
const context: Context = { signal: new AbortController().signal, progress: vi.fn(), transfer: vi.fn() }
const setup = (ev = 0): FilmSetup => ({ film: sampleNegative, recipe: defaultRecipe(sampleNegative, { ev }) })

function host() {
  const sessions: ReturnType<typeof session>[] = []
  function session() {
    return {
      load: vi.fn(async () => ({ width: 30, height: 20, suggestedEv: 1.04 })),
      configure: vi.fn(),
      preview: vi.fn(async () => ({ image, stats: {} })),
      develop: vi.fn(async () => ({ image, stats: {} })),
      curves: vi.fn(() => 'curves'),
      dispose: vi.fn(),
    }
  }
  const deps = {
    gpu: async () => ({ gpu: {}, adapter: 'test' }),
    createSession: () => (sessions.push(session()), sessions.at(-1)!) as unknown as FilmSession,
    read: vi.fn(async () => source),
    scene: vi.fn(async () => source),
    shrink: vi.fn(() => source),
    bitmap: async () => 'bitmap',
    jpeg: async () => new Blob(['jpeg']),
    thumbnail: vi.fn(async () => new Blob(['small'])),
    encode: vi.fn(async () => new Blob(['file'])),
  } as unknown as HostDeps
  const handlers = createHost(deps)
  const call = <T = any>(name: string, ...args: unknown[]) => handlers[name](context, ...args) as Promise<T>
  return { call, sessions, deps, handlers }
}

const file = new Blob(['raw'])

describe('engine host', () => {
  it('tells the session only the last of many settings, when a picture is wanted', async () => {
    const { call, sessions } = host()
    await call('load', 'p', file, 'a.cr3')
    for (let ev = 0; ev < 5; ev++) call('configure', setup(ev / 6))
    await call('preview', { maxWidth: 3, maxHeight: 2 })
    await call('preview', { maxWidth: 3, maxHeight: 2 })
    expect(sessions[0].configure).toHaveBeenCalledOnce()
    await call('load', 'q', file, 'b.cr3')
    expect(sessions[0].configure).toHaveBeenCalledTimes(2)
    expect(sessions[0].configure.mock.calls[0][0].recipe.exposure.ev).toBeCloseTo(4 / 6)
  })

  it('has nothing to show before a photo is loaded and after it is closed', async () => {
    const { call } = host()
    await expect(call('preview', {})).rejects.toMatchObject({ code: 'noPhoto' })
    await call('load', 'p', file, '')
    call('configure', setup())
    await call('unload')
    await expect(call('preview', {})).rejects.toMatchObject({ code: 'noPhoto' })
  })

  it('renders test pictures and foreign curves without touching the open photo', async () => {
    const { call, sessions, deps } = host()
    await call('load', 'p', file, '')
    call('configure', setup())
    await call('sample', setup(), { scene: 'chart', width: 3, height: 2 })
    await call('sample', setup(1), { scene: 'chart', width: 3, height: 2 })
    expect(await call('curves', setup())).toBe('curves')
    expect(sessions).toHaveLength(2)
    expect(deps.scene).toHaveBeenCalledOnce()
    expect(sessions[0].configure).not.toHaveBeenCalled()
  })

  it('makes tiles from a small copy of the photo, and goes through the camera file only once', async () => {
    const { call, sessions, deps } = host()
    const tile = { scene: 'current', width: 320, height: 213 }
    const sides = () => vi.mocked(deps.shrink).mock.calls.map(([, side]) => side)
    await call('load', 'p', file, '')
    await call('sample', setup(), tile)
    await call('sample', setup(1), tile)
    expect(sides()).toEqual([1024, 512])
    expect(sessions[1].load).toHaveBeenCalledOnce()

    await call('sample', setup(), { ...tile, width: 1024, height: 683 })
    await call('sample', setup(), { ...tile, width: 213, height: 320 })
    expect(sides()).toEqual([1024, 512, 512])
    expect(sessions[1].load).toHaveBeenCalledTimes(3)

    await call('load', 'q', file, '')
    await call('sample', setup(), tile)
    expect(sides().slice(3)).toEqual([1024, 512])
  })

  it('develops in a session of its own and lets it go', async () => {
    const { call, sessions } = host()
    await call('load', 'p', file, '')
    call('configure', setup())
    await call('develop', { format: 'jpeg', bits: 16, colorSpace: 'srgb', maxSide: 100 })
    expect(sessions[1].develop).toHaveBeenCalledWith(expect.objectContaining({ bits: 8, maxSide: 100 }))
    expect(sessions[1].dispose).toHaveBeenCalled()
  })

  it('meters a photo that was never opened before developing it', async () => {
    const { call, sessions } = host()
    const result = await call('developPhoto', { photoId: 'p', file, setup: setup(), meter: true, options: { format: 'png', bits: 16, colorSpace: 'srgb' } })
    expect(sessions[0].configure.mock.lastCall![0].recipe.exposure.ev).toBe(1)
    expect(result).toMatchObject({ suggestedEv: 1.04, width: 3, height: 2 })
    expect(sessions[0].dispose).toHaveBeenCalled()
  })

  it('knows what each file format holds', () => {
    const options = { colorSpace: 'srgb' as const }
    expect(bitsFor({ ...options, format: 'jpeg', bits: 16 })).toBe(8)
    expect(bitsFor({ ...options, format: 'png', bits: 32 })).toBe(16)
    expect(bitsFor({ ...options, format: 'tiff', bits: 32 })).toBe(32)
  })

  it('decodes only the newest of several frames asked for', async () => {
    const { call, deps } = host()
    const loads = ['a', 'b', 'c'].map(id => call('load', id, file, `${id}.cr3`))
    const results = await Promise.allSettled(loads)
    expect(results.map(r => (r.status === 'fulfilled' ? 'loaded' : (r.reason as Error).name))).toEqual(['AbortError', 'AbortError', 'loaded'])
    expect(deps.read).toHaveBeenCalledOnce()
  })

  it('makes the thumbnail from the picture on screen, and renders one only when there is none', async () => {
    const { call, sessions, deps } = host()
    await call('load', 'p', file, '')
    call('configure', setup())
    await call('preview', { maxWidth: 900, maxHeight: 600 })
    await call('preview', { maxWidth: 900, maxHeight: 600, rect: { x: 0, y: 0, width: 0.1, height: 0.1 } })
    await call('preview', { maxWidth: 900, maxHeight: 600, view: 'negative' })
    await call('thumbnail', 480)
    expect(sessions[0].preview).toHaveBeenCalledTimes(3)
    expect(deps.thumbnail).toHaveBeenLastCalledWith(image, 480)
    // New settings: what is on screen is out of date.
    call('configure', setup(1))
    await call('thumbnail', 480)
    expect(sessions[0].preview).toHaveBeenCalledTimes(4)
  })

  it('shows nothing once the film is taken away', async () => {
    const { call } = host()
    await call('load', 'p', file, '')
    call('configure', setup())
    call('configure', undefined)
    await expect(call('preview', {})).rejects.toMatchObject({ code: 'noPhoto' })
  })

  it('keeps a sample scene at its own exposure instead of metering it', async () => {
    const { call, deps } = host()
    vi.mocked(deps.read).mockResolvedValue({ ...source, fixedExposure: true })
    expect(await call('load', 'p', file, 'sample-night.bin')).toMatchObject({ suggestedEv: 0 })
    expect(await call('developPhoto', { photoId: 'p', file, setup: setup(), meter: true, options: { format: 'png', bits: 8, colorSpace: 'srgb' } })).toMatchObject({ suggestedEv: 0 })
  })

  it('renders a thumbnail in a session of its own and says when an export has to wait for it', async () => {
    const { call, sessions, handlers } = host()
    await call('load', 'p', file, '')
    call('configure', setup())
    const progress = vi.fn()
    const export_ = () => handlers.develop({ ...context, progress }, { format: 'jpeg', bits: 8, colorSpace: 'srgb' }) as Promise<unknown>
    await export_()
    expect(progress).not.toHaveBeenCalled()
    const thumbnail = call<Blob>('renderThumbnail', { file, setup: setup(), maxSide: 480 })
    await Promise.all([thumbnail, export_()])
    expect(progress).toHaveBeenCalledWith(-1)
    expect((await thumbnail).size).toBeGreaterThan(0)
    expect(sessions[2].preview).toHaveBeenCalledWith({ maxWidth: 480, maxHeight: 480, colorSpace: 'srgb' })
    expect(sessions[2].dispose).toHaveBeenCalled()
  })

  it('does not start a development that was given up while it waited', async () => {
    const { sessions, deps, handlers, call } = host()
    await call('load', 'p', file, '')
    call('configure', setup())
    const abort = new AbortController()
    const waiting = handlers.develop({ ...context, signal: abort.signal }, { format: 'jpeg', bits: 8, colorSpace: 'srgb' }) as Promise<unknown>
    abort.abort()
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
    expect(sessions).toHaveLength(1)
    expect(deps.encode).not.toHaveBeenCalled()
  })
})
