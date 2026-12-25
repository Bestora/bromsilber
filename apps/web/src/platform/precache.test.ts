import { describe, expect, it } from 'vitest'
import { answerFor, fillCache, precacheKeys, staleKeys } from './precache.ts'

const SCOPE = 'https://example.org/bromsilber/'
const keys = precacheKeys([
  { url: 'index.html', revision: 'abc' },
  { url: 'assets/app-1234.js', revision: null },
  { url: 'assets/libraw-9f.wasm', revision: null },
], SCOPE)
const answer = (url: string, mode = 'cors') => answerFor({ url, mode }, keys, SCOPE)

describe('offline copy', () => {
  it('answers files of this version, whatever the query', () => {
    expect(answer(`${SCOPE}assets/app-1234.js?v=1`)).toBe(`${SCOPE}assets/app-1234.js`)
    expect(answer(`${SCOPE}index.html`)).toBe(`${SCOPE}index.html?__revision=abc`)
    expect(answer(`${SCOPE}assets/other.js`)).toBeUndefined()
  })

  it('opens the app for page loads inside its folder only', () => {
    expect(answer(`${SCOPE}?share-target=ok`, 'navigate')).toBe(`${SCOPE}index.html?__revision=abc`)
    expect(answer(`${SCOPE}anything#/lab`, 'navigate')).toBe(`${SCOPE}index.html?__revision=abc`)
    expect(answer('https://example.org/elsewhere', 'navigate')).toBeUndefined()
  })

  it('drops what belongs to no file any more', () => {
    expect(staleKeys([`${SCOPE}index.html?__revision=old`, `${SCOPE}assets/app-1234.js`], keys)).toEqual([`${SCOPE}index.html?__revision=old`])
  })

  it('downloads only what is missing and fails as a whole', async () => {
    const stored = new Map<string, Response>([[`${SCOPE}assets/app-1234.js`, new Response('old')]])
    const cache = { match: async (k: RequestInfo | URL) => stored.get(String(k)), put: async (k: RequestInfo | URL, r: Response) => void stored.set(String(k), r) }
    const loaded: string[] = []
    await fillCache(cache, keys, async address => (loaded.push(address), new Response('new')))
    expect(loaded.sort()).toEqual([`${SCOPE}assets/libraw-9f.wasm`, `${SCOPE}index.html`])
    stored.clear()
    await expect(fillCache(cache, keys, async () => new Response('', { status: 404 }))).rejects.toThrow(/HTTP 404/)
  })
})
