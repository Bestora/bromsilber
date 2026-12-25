/** Keeps a native modal <dialog> in step with an `open` prop. */
import { onBeforeUnmount, onMounted, shallowRef, watch, type Ref } from 'vue'

/** Open modal dialogs, the top one last. Everything outside it is inert, so toasts have to move in. */
export const openModals = shallowRef<HTMLDialogElement[]>([])
const forget = (element: HTMLDialogElement) => (openModals.value = openModals.value.filter(other => other !== element))

export function useModal(dialog: Ref<HTMLDialogElement | undefined>, open: () => boolean, close: () => void) {
  function sync() {
    const element = dialog.value
    if (!element) return
    if (open() && !element.open) {
      element.showModal()
      openModals.value = [...openModals.value, element]
    } else if (!open() && element.open) {
      forget(element)
      element.close()
    }
  }
  onMounted(sync)
  watch(open, sync, { flush: 'post' })
  onBeforeUnmount(() => {
    if (!dialog.value) return
    forget(dialog.value)
    dialog.value.close()
  })

  /* A click on the backdrop closes, a drag that merely ends there does not. */
  let pressedOutside = false
  return {
    pointerdown(event: PointerEvent) {
      pressedOutside = event.target === dialog.value
    },
    click(event: MouseEvent) {
      if (pressedOutside && event.target === dialog.value) close()
    },
    /** Esc */
    cancel(event: Event) {
      event.preventDefault()
      close()
    },
    /** Closed by the browser or a <form method="dialog">. */
    closed() {
      if (dialog.value) forget(dialog.value)
      if (open()) close()
    },
  }
}
