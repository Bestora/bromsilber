// Offering to install. Chrome and Edge tell us when they can; on iPhone and iPad we can only explain the way.
import { computed, ref, shallowRef } from 'vue'
import { features, type Features } from './features.ts'

interface InstallPrompt extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export type InstallWay = 'prompt' | 'ios' | 'none'

export function installWay({ canPrompt, installed, system }: { canPrompt: boolean; installed: boolean; system: Features['system'] }): InstallWay {
  if (installed) return 'none'
  if (canPrompt) return 'prompt'
  return system === 'ios' ? 'ios' : 'none'
}

const SNOOZE_KEY = 'bromsilber.install-later'
const SNOOZE_MS = 30 * 24 * 3600 * 1000

export const snoozedAt = (stored: string | null, now: number) => stored !== null && now - Number(stored) < SNOOZE_MS

const read = () => {
  try { return localStorage.getItem(SNOOZE_KEY) } catch { return null }
}

const deferred = shallowRef<InstallPrompt>()
const installedNow = ref(false)
const snoozed = ref(snoozedAt(read(), Date.now()))

// The browser may fire this before any component exists, so listen as soon as the module loads.
globalThis.window?.addEventListener('beforeinstallprompt', event => {
  event.preventDefault()
  deferred.value = event as InstallPrompt
})
globalThis.window?.addEventListener('appinstalled', () => {
  installedNow.value = true
  deferred.value = undefined
})

export function useInstall() {
  const way = computed<InstallWay>(() => {
    const device = features()
    return installWay({ canPrompt: Boolean(deferred.value), installed: installedNow.value || device.installed, system: device.system })
  })
  return {
    /** 'prompt': `install()` opens the browser's dialog. 'ios': explain Share, Add to Home Screen. */
    way,
    /** True after "Not now"; do not bring it up unasked for a month. A menu entry may still offer it. */
    snoozed,
    async install(): Promise<boolean> {
      const event = deferred.value
      if (!event) return false
      deferred.value = undefined
      await event.prompt()
      const accepted = (await event.userChoice).outcome === 'accepted'
      if (!accepted) this.snooze()
      return accepted
    },
    snooze() {
      snoozed.value = true
      try { localStorage.setItem(SNOOZE_KEY, String(Date.now())) } catch { /* private window */ }
    },
  }
}
