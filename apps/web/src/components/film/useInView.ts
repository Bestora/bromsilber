/** Which of the elements with `data-in-view` lie in the scrolled window, and which are about to. */
import { onBeforeUnmount, shallowRef, type Ref } from 'vue'

export function useInView(root: Ref<HTMLElement | undefined>) {
  /** Ids on screen. */
  const seen = shallowRef<ReadonlySet<string>>(new Set())
  /** The same, and those up to a screen further down. */
  const near = shallowRef<ReadonlySet<string>>(new Set())
  let observers: IntersectionObserver[] = []
  let watched = new Set<Element>()

  function observer(found: Ref<ReadonlySet<string>>, scroller: Element | null, rootMargin: string) {
    return new IntersectionObserver(entries => {
      const next = new Set(found.value)
      for (const { target, isIntersecting } of entries) {
        const id = (target as HTMLElement).dataset.inView!
        if (isIntersecting) next.add(id)
        else next.delete(id)
      }
      found.value = next
    }, { root: scroller, rootMargin })
  }

  function start(scroller: Element | null) {
    stop()
    if (typeof IntersectionObserver === 'undefined') return
    observers = [observer(seen, scroller, '0px'), observer(near, scroller, '30% 0px 100%')]
    update()
  }

  /** After elements have come or gone. */
  function update() {
    if (!observers.length) return
    const there = new Set(root.value?.querySelectorAll('[data-in-view]'))
    for (const element of there) if (!watched.has(element)) for (const each of observers) each.observe(element)
    for (const element of watched) if (!there.has(element)) for (const each of observers) each.unobserve(element)
    const ids = new Set([...there].map(element => (element as HTMLElement).dataset.inView!))
    for (const found of [seen, near]) if ([...found.value].some(id => !ids.has(id))) found.value = new Set([...found.value].filter(id => ids.has(id)))
    watched = there
  }

  function stop() {
    for (const each of observers) each.disconnect()
    observers = []
    watched = new Set()
    seen.value = near.value = new Set()
  }
  onBeforeUnmount(stop)

  return { seen, near, start, update, stop }
}
