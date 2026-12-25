/**
 * Run an expensive job for the newest input only: at most one at a time, and when it finishes, once more for whatever
 * arrived in the meantime. Good for test pictures and curves while a control is being dragged.
 */
import { onBeforeUnmount, ref, shallowRef, watch, type WatchSource } from 'vue'

export function useLatest<T>(input: WatchSource<unknown>, job: () => Promise<T>, delayMs = 60) {
  const value = shallowRef<T>()
  const busy = ref(false)
  const error = ref<string>()
  let wanted = 0
  let running = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let alive = true

  async function run() {
    if (running) return
    running = true
    busy.value = true
    let done = 0
    while (alive && done !== wanted) {
      done = wanted
      try {
        const result = await job()
        if (result !== undefined) value.value = result
        error.value = undefined
      } catch (e) {
        error.value = e instanceof Error ? e.message : String(e)
      }
    }
    running = false
    busy.value = false
  }
  const request = () => {
    wanted++
    clearTimeout(timer)
    timer = setTimeout(run, delayMs)
  }
  watch(input, request, { immediate: true })
  onBeforeUnmount(() => {
    alive = false
    clearTimeout(timer)
  })
  return { value, busy, error, refresh: request }
}
