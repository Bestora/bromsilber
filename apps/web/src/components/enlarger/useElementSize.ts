/** Content size of an element in CSS pixels, kept current. */
import { onBeforeUnmount, shallowRef, watch, type Ref } from 'vue'

export function useElementSize(element: Ref<Element | undefined>) {
  const size = shallowRef({ width: 0, height: 0 })
  let observer: ResizeObserver | undefined
  watch(element, target => {
    observer?.disconnect()
    if (!target) return
    observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      size.value = { width: Math.floor(width), height: Math.floor(height) }
    })
    observer.observe(target)
  }, { flush: 'post' })
  onBeforeUnmount(() => observer?.disconnect())
  return size
}
