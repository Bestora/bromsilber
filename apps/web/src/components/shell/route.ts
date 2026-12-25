import type { Station, ViewName } from '../../contracts.ts'

export const STATIONS: readonly Station[] = ['film', 'expose', 'develop', 'print', 'paper']

export interface Route {
  view: ViewName
  station: Station
}

export function isStation(value: unknown): value is Station {
  return STATIONS.includes(value as Station)
}

/** `#/roll`, `#/darkroom/expose`, `#/lab`. Returns undefined for anything else, so a foreign hash changes nothing. */
export function parseHash(hash: string, fallbackStation: Station = 'film'): Route | undefined {
  const [view, station] = hash.replace(/^#\/?/, '').split('/')
  if (view === 'roll' || view === 'lab') return { view, station: fallbackStation }
  if (view === 'darkroom') return { view, station: isStation(station) ? station : fallbackStation }
  return undefined
}

export function formatHash(route: Route): string {
  return route.view === 'darkroom' ? `#/darkroom/${route.station}` : `#/${route.view}`
}

/**
 * A new view is a new history entry, so Back leads from the darkroom to the roll; going to the view one came from
 * (`cameFrom`) steps back instead, so "‹ Roll" and Back do the same. Moving between stations only rewrites the
 * address: Back should not walk through every station.
 */
export function historyMode(from: Route | undefined, to: Route, cameFrom?: ViewName): 'push' | 'back' | 'replace' | 'none' {
  if (from && formatHash(from) === formatHash(to)) return 'none'
  if (!from || from.view === to.view) return 'replace'
  return cameFrom === to.view ? 'back' : 'push'
}
