// Keeps the screen on while pictures develop: a phone that goes to sleep stops the GPU half way.
import { readonly, shallowRef } from 'vue'

interface Sentinel {
  release(): Promise<void>
}
export interface WakeHost {
  request?: () => Promise<Sentinel>
  visible: () => boolean
  /** The browser drops the lock whenever the page is hidden; ask again when it returns. */
  onVisible: (listener: () => void) => void
  /** Told when the first one needs the screen and when the last one lets go. */
  busy?: (busy: boolean) => void
}

export function wakeKeeper(host: WakeHost) {
  let holders = 0
  let sentinel: Promise<Sentinel | undefined> | undefined

  const acquire = () => {
    if (!holders || !host.request || !host.visible()) return
    // Refused on low battery; developing goes on without it.
    sentinel = host.request().catch(() => undefined)
  }
  const release = () => {
    void sentinel?.then(lock => lock?.release().catch(() => {}))
    sentinel = undefined
  }
  host.onVisible(acquire)

  return {
    /** Returns the function that lets go again. Nested calls are counted. */
    keepAwake(): () => void {
      if (holders++ === 0) {
        host.busy?.(true)
        acquire()
      }
      let held = true
      return () => {
        if (!held) return
        held = false
        if (--holders === 0) {
          host.busy?.(false)
          release()
        }
      }
    },
  }
}

let keeper: ReturnType<typeof wakeKeeper> | undefined
const working = shallowRef(false)
/** True while something long is being computed (queue, export, print): a reload now would throw it away. */
export const busyWorking = readonly(working)

export function keepAwake(): () => void {
  keeper ??= wakeKeeper({
    request: 'wakeLock' in (globalThis.navigator ?? {}) ? () => navigator.wakeLock.request('screen') : undefined,
    visible: () => globalThis.document?.visibilityState === 'visible',
    busy: busy => (working.value = busy),
    onVisible: listener => globalThis.document?.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') listener() }),
  })
  return keeper.keepAwake()
}

export async function whileAwake<T>(work: () => Promise<T>): Promise<T> {
  const release = keepAwake()
  try {
    return await work()
  } finally {
    release()
  }
}
