import { afterEach, describe, expect, it, vi } from 'vitest'
import { browserStorage } from './storage.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('storage', () => {
  it('keeps the roll for this visit when the browser refuses to open a database', async () => {
    vi.stubGlobal('indexedDB', {
      open() {
        throw new DOMException('not allowed here', 'SecurityError')
      },
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const storage = browserStorage()
    await storage.put('photos', 'a', { id: 'a' })
    await storage.putBlob('file:a', new Blob(['raw']))
    expect(await storage.all('photos')).toEqual([{ id: 'a' }])
    expect(await (await storage.getBlob('file:a'))?.text()).toBe('raw')
    expect(warn).toHaveBeenCalledOnce()
  })
})
