/** Keeps the address bar and the browser history in step with `view` and `station`, without a router. */
import { onBeforeUnmount, watch } from 'vue'
import type { Station, ViewName } from '../../contracts.ts'
import { formatHash, historyMode, parseHash, type Route } from './route.ts'

export function useHashRoute(store: { view: ViewName; station: Station }) {
  /** Set while stepping back: the entry we land on gets this address, which may name another station than before. */
  let returning: Route | undefined

  function read() {
    if (returning) {
      history.replaceState(history.state, '', formatHash(returning))
      returning = undefined
      return
    }
    const route = parseHash(location.hash, store.station)
    if (!route) return
    store.view = route.view
    store.station = route.station
  }

  read()
  watch(
    () => [store.view, store.station] as const,
    ([view, station]) => {
      const to = { view, station }
      const from = parseHash(location.hash, station)
      const mode = historyMode(from, to, history.state?.cameFrom)
      if (mode === 'push') history.pushState({ cameFrom: from!.view }, '', formatHash(to))
      else if (mode === 'back') {
        returning = to
        history.back()
      } else if (mode === 'replace') history.replaceState(history.state, '', formatHash(to))
    },
    { immediate: true },
  )

  window.addEventListener('popstate', read)
  window.addEventListener('hashchange', read)
  onBeforeUnmount(() => {
    window.removeEventListener('popstate', read)
    window.removeEventListener('hashchange', read)
  })
}
