/** The round of developments against the real roll store, with an engine that hands back a fixed file. */
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'
import type { AppEngine } from '../../engine/types.ts'
import { useRoll } from '../../stores/roll.ts'
import { provideServices } from '../../stores/services.ts'
import { memoryStorage } from '../../stores/storage.ts'

const engine = {
  ready: Promise.resolve({ adapter: 'stub' }),
  inspect: vi.fn(async () => ({ width: 4000, height: 3000, exif: {} })),
  developPhoto: vi.fn(async () => ({ blob: new Blob(['result']), thumbnail: new Blob(['small']), width: 1, height: 1, suggestedEv: 0, exif: {} })),
  setDisplay: vi.fn(),
  unload: vi.fn(),
  onRendered: () => () => {},
  onBusy: () => () => {},
  onError: () => () => {},
  onRestored: () => () => {},
}
const jpeg = { format: 'jpeg' as const, bits: 8 as const, colorSpace: 'srgb' as const }

describe('a round of developments', () => {
  it('collects the files for sharing, also when the roll store was created first', async () => {
    const saveFile = vi.fn()
    provideServices({ storage: memoryStorage(), engine: engine as unknown as AppEngine, saveFile })
    setActivePinia(createPinia())
    const roll = useRoll()
    const ids = await roll.add([new File(['raw'], 'a.cr3'), new File(['raw'], 'b.cr3')])
    const { useDeveloping } = await import('./developing.ts')
    const developing = useDeveloping()

    developing.start(ids, jpeg, { kind: 'share' })
    expect(developing.total).toBe(2)
    await vi.waitFor(() => expect(developing.done).toBe(2))
    await vi.waitFor(() => expect(developing.outbox.map(w => w.name)).toEqual(['a Kodak Portra 400.jpg', 'b Kodak Portra 400.jpg']))
    await vi.waitFor(() => expect(developing.ready).toHaveLength(2))
    expect(developing.running).toBe(false)
    // For sharing means for sharing only: nothing is downloaded on the side.
    expect(saveFile).not.toHaveBeenCalled()
    expect(developing.speed).toBeGreaterThanOrEqual(0)

    // Two taps on the button open one share sheet, and only then are the files reported as shared.
    expect(developing.where).toBe('toShare')
    let finish = () => {}
    const sheet = vi.fn(() => new Promise<void>(resolve => (finish = resolve)))
    vi.stubGlobal('navigator', { canShare: () => true, share: sheet })
    const first = developing.share()
    await developing.share()
    expect(sheet).toHaveBeenCalledTimes(1)
    expect(developing.outbox).toHaveLength(2)
    finish()
    await first
    expect(developing.outbox).toEqual([])
    expect(developing.where).toBe('shared')
    vi.unstubAllGlobals()

    developing.dismiss()
    expect(developing.total).toBe(0)
  })
})

describe('cancelling', () => {
  it('takes pictures out of the round as if they had never been in it', async () => {
    provideServices({ storage: memoryStorage(), engine: engine as unknown as AppEngine })
    setActivePinia(createPinia())
    const roll = useRoll()
    const ids = await roll.add([new File(['raw'], 'a.cr3'), new File(['raw'], 'b.cr3')])
    const { useDeveloping } = await import('./developing.ts')
    const developing = useDeveloping()
    roll.pauseQueue()
    developing.start(ids, jpeg, { kind: 'download' })
    await vi.waitFor(() => expect(roll.photos.map(p => p.status)).toEqual(['queued', 'queued']))
    developing.cancel([ids[0]])
    expect([developing.total, developing.remaining]).toEqual([1, [ids[1]]])
    developing.cancel(developing.remaining)
    await vi.waitFor(() => expect(roll.photos.map(p => p.status)).toEqual(['new', 'new']))
    expect([developing.total, developing.running, roll.queuePaused]).toEqual([0, false, false])
  })
})

describe('where the files went', () => {
  it('claims only what has happened', async () => {
    const { whereabouts } = await import('./developing.ts')
    const round = { kind: 'download' as const, waiting: 0, shared: 0, written: 0, folderFailed: false, downloaded: false }
    expect(whereabouts(round)).toBe('inDownloads')
    expect(whereabouts({ ...round, kind: 'share' })).toBe('saving')
    expect(whereabouts({ ...round, kind: 'share', waiting: 2, shared: 10 })).toBe('toShare')
    expect(whereabouts({ ...round, kind: 'share', shared: 12 })).toBe('shared')
    expect(whereabouts({ ...round, kind: 'share', shared: 10, downloaded: true })).toBe('inDownloads')
    expect(whereabouts({ ...round, kind: 'folder' })).toBe('saving')
    expect(whereabouts({ ...round, kind: 'folder', written: 3 })).toBe('inFolder')
    expect(whereabouts({ ...round, kind: 'folder', written: 3, folderFailed: true })).toBe('folderFailed')
  })
})
