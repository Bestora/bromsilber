// The service worker: keeps a complete copy of the app (code, WebAssembly, film data, fonts) for offline use and
// receives files shared into the installed app. vite-plugin-pwa builds it and fills in the list of files.
import { answerFor, APP_CACHE, fillCache, precacheKeys, staleKeys, type PrecacheEntry } from './precache.ts'
import { INCOMING_CACHE, receiveShare, SHARE_ACTION } from './share-target.ts'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: PrecacheEntry[] }

const scope = self.registration.scope
const keys = precacheKeys(self.__WB_MANIFEST, scope)
const shareAddress = new URL(SHARE_ACTION, scope).href

self.addEventListener('install', event => {
  event.waitUntil(caches.open(APP_CACHE).then(cache => fillCache(cache, keys, address => fetch(address, { cache: 'reload' }))))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(APP_CACHE)
    const cached = (await cache.keys()).map(request => request.url)
    await Promise.all(staleKeys(cached, keys).map(key => cache.delete(key)))
    await self.clients.claim()
  })())
})

// A new version waits until the person agrees to reload (see update.ts).
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting()
})

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method === 'POST' && request.url.split('?')[0] === shareAddress) {
    event.respondWith(receiveShare(request, () => caches.open(INCOMING_CACHE), scope))
    return
  }
  // HEAD too: the app asks that way whether a file is there (sample scenes), and offline must say yes.
  if (request.method !== 'GET' && request.method !== 'HEAD') return
  const key = answerFor(request, keys, scope)
  if (!key) return
  event.respondWith((async () => {
    const stored = await (await caches.open(APP_CACHE)).match(key)
    if (!stored) return fetch(request)
    return request.method === 'HEAD' ? new Response(null, stored) : stored
  })())
})
