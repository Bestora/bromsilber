/** Short messages at the bottom of the screen. `<UiToast />` must be mounted once, in the app shell. */
import { readonly, ref } from 'vue'

export interface ToastOptions {
  text: string
  action?: { label: string; run: () => void }
}
export interface Toast extends ToastOptions {
  id: number
}

const toasts = ref<Toast[]>([])
const timers = new Map<number, ReturnType<typeof setTimeout>>()
let next = 0

function dismiss(id: number) {
  clearTimeout(timers.get(id))
  timers.delete(id)
  toasts.value = toasts.value.filter(toast => toast.id !== id)
}

/** Time to read: longer texts and messages with something to press stay longer. */
export const lifetimeMs = (toast: ToastOptions): number => Math.min(15_000, 3000 + toast.text.length * 60 + (toast.action ? 4000 : 0))

function hold(id: number) {
  clearTimeout(timers.get(id))
  timers.delete(id)
}

function release(id: number) {
  const toast = toasts.value.find(entry => entry.id === id)
  if (!toast) return
  hold(id)
  timers.set(id, setTimeout(() => dismiss(id), lifetimeMs(toast)))
}

function show(options: ToastOptions): number {
  const id = ++next
  /* The same words again replace the old message instead of stacking up. */
  for (const old of toasts.value.filter(toast => toast.text === options.text)) dismiss(old.id)
  toasts.value = [...toasts.value, { ...options, id }]
  while (toasts.value.length > 3) dismiss(toasts.value[0].id)
  release(id)
  return id
}

export function useToasts() {
  return { toasts: readonly(toasts), show, dismiss, hold, release }
}
