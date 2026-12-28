// Files shared into the installed app. The system sends them as a form POST that only the service worker sees; it
// parks them in a cache and redirects to the app, which picks them up. Both halves are here so they cannot drift.

export const SHARE_ACTION = 'share-target'
export const SHARE_FIELD = 'files'
/** Query parameter of the page the service worker redirects to: `ok`, `empty` or `failed`. */
export const SHARE_PARAM = 'share-target'
export const INCOMING_CACHE = 'bromsilber-incoming'

export type ShareOutcome = 'ok' | 'empty' | 'failed'

export type IncomingCache = Pick<Cache, 'put' | 'keys' | 'match' | 'delete'>

/** In the service worker: stores the shared files and answers with a redirect into the app. */
export async function receiveShare(request: Request, openCache: () => Promise<IncomingCache>, scope: string, now = Date.now()): Promise<Response> {
  const into = (outcome: ShareOutcome) => Response.redirect(new URL(`./?${SHARE_PARAM}=${outcome}`, scope).href, 303)
  const stored: string[] = []
  let cache: IncomingCache | undefined
  try {
    const files = (await request.formData()).getAll(SHARE_FIELD).filter((entry): entry is File => typeof entry !== 'string')
    if (!files.length) return into('empty')
    cache = await openCache()
    for (const [index, file] of files.entries()) {
      // The key sorts by arrival, then by position in the share.
      const key = new URL(`./__incoming/${now}-${String(index).padStart(4, '0')}`, scope).href
      await cache.put(key, new Response(file, {
        headers: {
          'content-type': file.type || 'application/octet-stream',
          'x-file-name': encodeURIComponent(file.name),
        },
      }))
      stored.push(key)
    }
    return into('ok')
  } catch {
    // Usually a full disk. Half a share is worse than none.
    await Promise.all(stored.map(key => cache!.delete(key)))
    return into('failed')
  }
}

/**
 * In the app: returns the parked files. They stay parked until `forget` is called, once they are stored: a reload in
 * between (a second share, an update) then finds them again instead of losing them.
 */
export async function takeSharedFiles(cache: IncomingCache): Promise<{ files: File[]; forget: () => Promise<void> }> {
  const requests = [...await cache.keys()].sort((a, b) => a.url.localeCompare(b.url))
  const files: File[] = []
  for (const request of requests) {
    const response = await cache.match(request)
    if (response) {
      const name = decodeURIComponent(response.headers.get('x-file-name') ?? 'shared')
      const type = response.headers.get('content-type') ?? ''
      files.push(new File([await response.blob()], name, { type }))
    }
  }
  return { files, forget: async () => void (await Promise.all(requests.map(request => cache.delete(request)))) }
}
