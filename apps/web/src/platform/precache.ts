// The bookkeeping of the offline copy, without the service worker around it.

export interface PrecacheEntry {
  url: string
  /** Null when the file name already carries a hash of the content. */
  revision: string | null
}

/** One cache for all versions: unchanged files are not downloaded again after an update. */
export const APP_CACHE = 'bromsilber-app'

/** Address of each file (no query) → the key it is cached under. */
export function precacheKeys(entries: PrecacheEntry[], scope: string): Map<string, string> {
  const keys = new Map<string, string>()
  for (const { url, revision } of entries) {
    const address = new URL(url, scope).href
    keys.set(address, revision ? `${address}?__revision=${encodeURIComponent(revision)}` : address)
  }
  return keys
}

/** Cached keys that belong to no file of this version. */
export function staleKeys(cached: readonly string[], keys: Map<string, string>): string[] {
  const wanted = new Set(keys.values())
  return cached.filter(key => !wanted.has(key))
}

/** The cache key that answers a request, or undefined to let it go to the network. */
export function answerFor(request: { url: string; mode: string }, keys: Map<string, string>, scope: string): string | undefined {
  const url = new URL(request.url)
  url.hash = ''
  url.search = ''
  const direct = keys.get(url.href)
  if (direct) return direct
  // The app is one page: the start address and unknown addresses inside the scope both open it.
  if (request.mode === 'navigate' && url.href.startsWith(scope)) return keys.get(new URL('index.html', scope).href)
  return undefined
}

/** Downloads what is missing, a few files at a time, and fails as a whole so that a half copy never goes live. */
export async function fillCache(
  cache: Pick<Cache, 'match' | 'put'>,
  keys: Map<string, string>,
  load: (address: string) => Promise<Response>,
  parallel = 6,
): Promise<void> {
  const queue = [...keys]
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [address, key] = next
      if (await cache.match(key)) continue
      const response = await load(address)
      if (!response.ok) throw new Error(`Could not store ${address} for offline use (HTTP ${response.status}).`)
      // A redirected response may not answer a page load; store a plain copy.
      await cache.put(key, response.redirected ? new Response(await response.blob(), { headers: response.headers }) : response)
    }
  }
  await Promise.all(Array.from({ length: parallel }, worker))
}
