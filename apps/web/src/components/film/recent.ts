/** The films loaded last on this device, newest first. Not part of the stores, so it keeps its own key. */
import { ref } from 'vue'

const KEY = 'bromsilber.recentFilms'
export const RECENT_MAX = 6

export const addRecent = (list: string[], id: string): string[] => [id, ...list.filter(other => other !== id)].slice(0, RECENT_MAX)

function restore(): string[] {
  try {
    const list: unknown = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list.filter(id => typeof id === 'string').slice(0, RECENT_MAX) : []
  } catch {
    return []
  }
}

export const recentFilms = ref<string[]>(restore())

export function remember(id: string | undefined): void {
  if (!id || recentFilms.value[0] === id) return
  recentFilms.value = addRecent(recentFilms.value, id)
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(recentFilms.value))
  } catch {
    // Without storage the list lasts for this visit.
  }
}
