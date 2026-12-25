// Registers the service worker and tells the app when a new version waits. Nothing reloads on its own: a
// reload in the middle of developing would throw the work away.
import { readonly, ref } from 'vue'
import { desktopBridge } from './desktop.ts'

const needRefresh = ref(false)
const offlineReady = ref(false)
let waiting: ServiceWorkerRegistration | undefined
let reloadPage = () => location.reload()

export interface WorkerHost {
  container: ServiceWorkerContainer
  base: string
  reload?: () => void
}

export async function registerServiceWorker(host?: WorkerHost): Promise<void> {
  // The desktop shell already has every file on disk; in development there is no worker.
  if (!host && (!import.meta.env.PROD || desktopBridge() || !('serviceWorker' in navigator))) return
  const { container, base, reload } = host ?? { container: navigator.serviceWorker, base: import.meta.env.BASE_URL, reload: undefined }
  if (reload) reloadPage = reload

  const registration = await container.register(`${base}sw.js`, { scope: base, updateViaCache: 'none' })
  waiting = registration
  const watch = (worker: ServiceWorker | null) => worker?.addEventListener('statechange', () => {
    if (worker.state !== 'installed') return
    // With a worker already in charge this is an update; without one it is the first offline copy.
    if (container.controller) needRefresh.value = true
    else offlineReady.value = true
  })
  if (registration.waiting && container.controller) needRefresh.value = true
  watch(registration.installing)
  registration.addEventListener('updatefound', () => watch(registration.installing))

  // Installed apps stay open for days; look now and then.
  const check = () => void registration.update().catch(() => {})
  setInterval(check, 3600 * 1000)
  globalThis.document?.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check() })
}

export function useUpdate() {
  return {
    needRefresh: readonly(needRefresh),
    offlineReady: readonly(offlineReady),
    later: () => { needRefresh.value = false },
    /** Lets the new version take over and reloads once it has. */
    apply() {
      const worker = waiting?.waiting
      if (!worker) return reloadPage()
      worker.addEventListener('statechange', () => { if (worker.state === 'activated') reloadPage() })
      worker.postMessage({ type: 'SKIP_WAITING' })
    },
  }
}
