/** What the stores talk to outside themselves. Tests and the playground replace parts before the first store is used. */
import { engine } from '../engine/client.ts'
import type { AppEngine } from '../engine/types.ts'
import { browserStorage, type AppStorage } from './storage.ts'

export interface Services {
  engine: AppEngine
  storage: AppStorage
  /** Hand a finished file to the person. `photoId`: the picture of the roll it was developed from. */
  saveFile(blob: Blob, fileName: string, photoId?: string): void
}

/** A download: the one way of saving that every browser has. */
function download(blob: Blob, fileName: string): void {
  if (typeof document === 'undefined') return
  const url = URL.createObjectURL(blob)
  const link = Object.assign(document.createElement('a'), { href: url, download: fileName })
  link.click()
  // The browser reads the file after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export const services: Services = { engine, storage: browserStorage(), saveFile: download }

export function provideServices(replacements: Partial<Services>): void {
  Object.assign(services, replacements)
}

/** localStorage that may be missing or refuse (private windows). */
export const local = {
  get(key: string): string | undefined {
    try {
      return globalThis.localStorage?.getItem(key) ?? undefined
    } catch {
      return undefined
    }
  },
  set(key: string, value: string | undefined): void {
    try {
      if (value === undefined) globalThis.localStorage?.removeItem(key)
      else globalThis.localStorage?.setItem(key, value)
    } catch {
      // Without storage the setting lasts for this visit.
    }
  },
}

export function parse<T>(text: string | undefined, fallback: T): T {
  try {
    return text === undefined ? fallback : (JSON.parse(text) as T)
  } catch {
    return fallback
  }
}
