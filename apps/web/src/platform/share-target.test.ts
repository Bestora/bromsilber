import { describe, expect, it } from 'vitest'
import { receiveShare, takeSharedFiles, type IncomingCache } from './share-target.ts'

const SCOPE = 'https://example.org/bromsilber/'

function fakeCache(failAfter = Infinity) {
  const entries = new Map<string, Response>()
  const cache = {
    entries,
    async put(key: string, response: Response) {
      if (entries.size >= failAfter) throw new DOMException('full', 'QuotaExceededError')
      entries.set(String(key), response)
    },
    async keys() { return [...entries.keys()].map(url => ({ url })) },
    async match(request: { url: string } | string) { return entries.get(typeof request === 'string' ? request : request.url)?.clone() },
    async delete(request: { url: string } | string) { return entries.delete(typeof request === 'string' ? request : request.url) },
  }
  return cache as typeof cache & IncomingCache
}

function share(...files: File[]): Request {
  const form = new FormData()
  for (const file of files) form.append('files', file)
  return new Request(`${SCOPE}share-target`, { method: 'POST', body: form })
}

describe('share target', () => {
  it('parks the files and sends the browser into the app; the app gets them back once, in order', async () => {
    const cache = fakeCache()
    const first = new File(['one'], 'Ärger 1.CR3', { type: 'image/x-canon-cr3' })
    const answer = await receiveShare(share(first, new File(['two'], 'b.dng')), async () => cache, SCOPE)
    expect(answer.status).toBe(303)
    expect(answer.headers.get('location')).toBe(`${SCOPE}?share-target=ok`)

    const { files, forget } = await takeSharedFiles(cache)
    expect(files.map(f => f.name)).toEqual(['Ärger 1.CR3', 'b.dng'])
    expect(files[0].type).toBe('image/x-canon-cr3')
    expect(await files[0].text()).toBe('one')
    // A reload before they are stored finds them again.
    expect((await takeSharedFiles(cache)).files).toHaveLength(2)
    await forget()
    expect((await takeSharedFiles(cache)).files).toEqual([])
  })

  it('says so when only a link was shared', async () => {
    const form = new FormData()
    form.append('files', 'https://photos.example/x')
    const answer = await receiveShare(new Request(`${SCOPE}share-target`, { method: 'POST', body: form }), async () => fakeCache(), SCOPE)
    expect(answer.headers.get('location')).toBe(`${SCOPE}?share-target=empty`)
  })

  it('keeps nothing when the storage runs full half way', async () => {
    const cache = fakeCache(1)
    const answer = await receiveShare(share(new File(['1'], 'a.dng'), new File(['2'], 'b.dng')), async () => cache, SCOPE)
    expect(answer.headers.get('location')).toBe(`${SCOPE}?share-target=failed`)
    expect(cache.entries.size).toBe(0)
  })
})
