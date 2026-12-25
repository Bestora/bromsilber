/** When to ask for new pictures: at once when the content changes, shortly after the view has stopped moving. */
import { onScopeDispose, ref, watch, type WatchSource } from 'vue'

const QUIET_MS = 110
/** A gesture that never stops still gets a new picture this often. */
const MAX_WAIT_MS = 350
/** After a change of the recipe: how long a slider counts as still moving. */
const SETTLE_MS = 260

export function useSchedule(plan: () => void, moving: WatchSource[], changes: { now: WatchSource[]; content: WatchSource; onContent(): void }) {
  const settling = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  let settleTimer: ReturnType<typeof setTimeout> | undefined
  let waitingSince = 0

  function now() {
    clearTimeout(timer)
    waitingSince = 0
    plan()
  }
  function soon() {
    const time = performance.now()
    waitingSince ||= time
    clearTimeout(timer)
    timer = setTimeout(now, time - waitingSince > MAX_WAIT_MS ? 0 : QUIET_MS)
  }

  watch(changes.content, () => {
    changes.onContent()
    settling.value = true
    clearTimeout(settleTimer)
    settleTimer = setTimeout(() => {
      settling.value = false
      now()
    }, SETTLE_MS)
    now()
  })
  watch(moving, soon)
  watch(changes.now, now)
  onScopeDispose(() => {
    clearTimeout(timer)
    clearTimeout(settleTimer)
  })

  return { settling, now, soon }
}
