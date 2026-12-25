import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

/** Width of an element in CSS px. Graphs draw in real pixels, so text stays 12 px at any size. */
export function useWidth(element: Ref<HTMLElement | null | undefined>, initial = 320): Ref<number> {
  const width = ref(initial)
  let observer: ResizeObserver | undefined
  onMounted(() => {
    const el = element.value
    if (!el) return
    const take = (w: number) => { if (w > 0) width.value = Math.max(200, Math.round(w)) }
    take(el.clientWidth)
    observer = new ResizeObserver(([entry]) => take(entry.contentRect.width))
    observer.observe(el)
  })
  onBeforeUnmount(() => observer?.disconnect())
  return width
}
