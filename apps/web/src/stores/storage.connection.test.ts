import { afterEach, describe, expect, it, vi } from 'vitest'
import { browserStorage } from './storage.ts'

/** A database whose connection the browser can close under our feet, as iOS does with a page in the background. */
const server = vi.hoisted(() => ({ data: new Map<string, unknown>(), opened: 0, drop: () => {} }))
vi.mock('idb', () => ({
  openDB: async () => {
    server.opened++
    let closed = false
    server.drop = () => (closed = true)
    const alive = () => {
      if (closed) throw new DOMException('Connection to Indexed Database server lost', 'UnknownError')
    }
    return {
      put: async (table: string, value: unknown, key: string) => (alive(), void server.data.set(`${table}/${key}`, value)),
      get: async (table: string, key: string) => (alive(), server.data.get(`${table}/${key}`)),
    }
  },
}))

afterEach(() => vi.unstubAllGlobals())

describe('a database connection that was lost', () => {
  it('is opened again, so that later changes are still saved', async () => {
    vi.stubGlobal('indexedDB', {})
    const storage = browserStorage()
    await storage.put('photos', 'a', 1)
    server.drop()
    await storage.put('photos', 'b', 2)
    expect(await storage.get('photos', 'b')).toBe(2)
    expect(server.opened).toBe(2)
  })
})
