/** Where the picture sits on the stage: size of the stage, zoom and position, and everything that moves it by itself. */
import { onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { clampView, fitView, isFit, panBy, zoomAt, type Frame, type Point, type Stage, type View } from './geometry.ts'

const JUMP_MS = 200
/** A flung picture loses all but 1/e of its speed in this time. */
const GLIDE_MS = 325
/** Below this speed (CSS px per ms) a glide is over. */
const REST_SPEED = 0.02

export const easeOut = (t: number) => 1 - (1 - t) ** 3
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export function useViewport(el: Ref<HTMLElement | undefined>, frame: () => Frame | undefined) {
  const stage = shallowRef<Stage>({ width: 0, height: 0, dpr: 1 })
  const view = shallowRef<View>({ zoom: 1, cx: 0, cy: 0 })
  /** Stays fitted when the window or the crop changes. */
  const fitted = ref(true)
  let request = 0
  /** Settles the promise of the running animation: true if it got to its end. */
  let running: ((arrived: boolean) => void) | undefined

  const ready = () => {
    const f = frame()
    return f && stage.value.width > 1 && stage.value.height > 1 ? f : undefined
  }

  function set(next: View) {
    const f = ready()
    if (!f) return
    view.value = next
    fitted.value = isFit(next, f, stage.value)
  }

  function settle() {
    const f = ready()
    if (f) view.value = fitted.value ? fitView(f, stage.value) : clampView(view.value, f, stage.value)
  }

  function end(arrived: boolean) {
    cancelAnimationFrame(request)
    const done = running
    running = undefined
    done?.(arrived)
  }

  /** Ends any movement. True if something was moving. */
  function stop(): boolean {
    const moving = running !== undefined
    end(false)
    return moving
  }

  /** Calls `step` once per frame until it returns false. */
  function animate(step: (now: number) => boolean): Promise<boolean> {
    end(false)
    return new Promise(resolve => {
      running = resolve
      const tick = (now: number) => {
        if (step(now)) request = requestAnimationFrame(tick)
        else end(true)
      }
      request = requestAnimationFrame(tick)
    })
  }

  function pan(dx: number, dy: number) {
    stop()
    const f = ready()
    if (f) set(panBy(view.value, f, stage.value, dx, dy))
  }

  function zoomBy(factor: number, at?: Point) {
    stop()
    const f = ready()
    if (f) set(zoomAt(view.value, f, stage.value, factor, at ?? { x: stage.value.width / 2, y: stage.value.height / 2 }))
  }

  /**
   * Go to a zoom, keeping `at` (default: the middle) in place. The zoom changes by equal factors in equal times. Resolves to false
   * when something else moved the picture on the way. With reduced motion it is there at once.
   */
  function zoomTo(zoom: number, at?: Point, ms = JUMP_MS, ease = easeOut): Promise<boolean> {
    stop()
    const f = ready()
    if (!f) return Promise.resolve(false)
    const from = view.value
    const anchor = at ?? { x: stage.value.width / 2, y: stage.value.height / 2 }
    const ratio = zoom / from.zoom
    if (reducedMotion()) {
      set(zoomAt(from, f, stage.value, ratio, anchor))
      return Promise.resolve(true)
    }
    const start = performance.now()
    return animate(now => {
      const t = Math.min(1, Math.max(0, (now - start) / ms))
      set(zoomAt(from, f, stage.value, ratio ** ease(t), anchor))
      return t < 1
    })
  }

  /** The picture goes on after a finger let go of it at (vx, vy) CSS px per ms. Not with reduced motion. */
  function glide(vx: number, vy: number) {
    if (!ready() || reducedMotion()) return
    let last = performance.now()
    void animate(now => {
      const f = ready()
      if (!f) return false
      const ms = Math.min(40, Math.max(0, now - last))
      last = now
      const before = view.value
      set(panBy(before, f, stage.value, vx * ms, vy * ms))
      const keep = Math.exp(-ms / GLIDE_MS)
      vx *= keep
      vy *= keep
      // At the edge of the frame there is nowhere left to go.
      const stuck = ms > 0 && view.value.cx === before.cx && view.value.cy === before.cy
      return !stuck && Math.hypot(vx, vy) > REST_SPEED
    })
  }

  function fit() {
    const f = ready()
    if (f) void zoomTo(fitView(f, stage.value).zoom)
  }

  function reset() {
    stop()
    fitted.value = true
    settle()
  }

  function measure() {
    const node = el.value
    if (!node) return
    const next = { width: node.clientWidth, height: node.clientHeight, dpr: window.devicePixelRatio || 1 }
    const now = stage.value
    if (next.width === now.width && next.height === now.height && next.dpr === now.dpr) return
    stage.value = next
    settle()
  }

  const observer = new ResizeObserver(measure)
  watch(el, (node, old) => {
    if (old) observer.unobserve(old)
    if (node) {
      observer.observe(node)
      measure()
    }
  })
  window.addEventListener('resize', measure)
  watch(() => [frame()?.width, frame()?.height, frame()?.umPerPixel], settle)

  onScopeDispose(() => {
    stop()
    observer.disconnect()
    window.removeEventListener('resize', measure)
  })

  return { stage, view, fitted, pan, zoomBy, zoomTo, glide, stop, fit, reset }
}

export type Viewport = ReturnType<typeof useViewport>
