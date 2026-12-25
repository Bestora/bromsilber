/** Mouse, trackpad, touch and keyboard turned into "pan", "zoom here" and a few commands. */
import type { Point } from './geometry.ts'

export interface WheelLike {
  deltaX: number
  deltaY: number
  deltaMode: number
  ctrlKey: boolean
  metaKey: boolean
  /** Chrome and Safari: multiples of 120 for the notches of a mouse wheel. */
  wheelDeltaY?: number
}

export type WheelIntent = { kind: 'zoom'; factor: number } | { kind: 'pan'; dx: number; dy: number }

/** Zoom factor of one notch of a mouse wheel, as an exponent of e. */
const NOTCH = 0.22

/**
 * A mouse wheel zooms, two fingers on a trackpad pan, a pinch (reported as ctrl + wheel) zooms. Browsers do not say which device
 * sent an event, so it is read from the numbers: a wheel scrolls in lines, or its `wheelDeltaY` counts notches of 120; a
 * trackpad scrolls in pixels and reports `wheelDeltaY` as minus three times `deltaY`. `previous` keeps the decision for the
 * rest of one movement.
 */
export function wheelIntent(e: WheelLike, previous?: WheelIntent['kind']): WheelIntent {
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
  const dx = e.deltaX * unit
  const dy = e.deltaY * unit
  if (e.ctrlKey || e.metaKey) return { kind: 'zoom', factor: Math.exp(-Math.max(-30, Math.min(30, dy)) * 0.012) }
  const legacy = e.wheelDeltaY
  const counted = legacy === undefined ? Math.abs(dy) >= 50 : legacy % 120 === 0 && legacy !== -3 * e.deltaY
  const wheel = e.deltaMode !== 0 || (dx === 0 && dy !== 0 && counted)
  if (previous ? previous === 'zoom' : wheel) {
    // macOS reports a few pixels per notch, so the count of notches matters, not the distance.
    const notches = e.deltaMode !== 0 ? 1 : Math.min(2, legacy ? Math.abs(legacy) / 120 : Math.abs(dy) / 100)
    return { kind: 'zoom', factor: Math.exp(-Math.sign(dy) * NOTCH * notches) }
  }
  return { kind: 'pan', dx: -dx, dy: -dy }
}

export interface GestureTarget {
  pan(dx: number, dy: number): void
  zoom(factor: number, at: Point): void
  /** Double click or double tap. */
  toggle(at: Point): void
  /** A single finger or mouse button is dragging. */
  dragging(on: boolean): void
  /** The person touched the picture or turned the wheel: stop what moves by itself. True if something was moving. */
  touch(): boolean
  /** A finger let go while moving at (vx, vy) CSS px per ms. */
  release(vx: number, vy: number): void
}

const DOUBLE_TAP_MS = 320
const DOUBLE_TAP_PX = 28
const TAP_SLOP_PX = 6
/** A fling is measured over the last this many ms; a finger that rested longer than REST_MS before lifting flings nothing. */
const FLING_MS = 100
const REST_MS = 60
/** CSS px per ms. */
const MIN_FLING = 0.3
const MAX_FLING = 4

export interface Sample extends Point { time: number }

/** Speed of a finger when it lifts at `time`, from where it was lately. */
export function flingVelocity(path: readonly Sample[], time: number): { vx: number; vy: number } | undefined {
  const last = path.at(-1)
  if (!last || time - last.time > REST_MS) return undefined
  const first = path.find(p => last.time - p.time <= FLING_MS)!
  const ms = last.time - first.time
  if (ms < 8) return undefined
  const vx = (last.x - first.x) / ms
  const vy = (last.y - first.y) / ms
  const speed = Math.hypot(vx, vy)
  if (speed < MIN_FLING) return undefined
  const k = Math.min(1, MAX_FLING / speed)
  return { vx: vx * k, vy: vy * k }
}

/**
 * Attaches the listeners to `el` and returns a function that removes them. Elements with `data-viewer-own` handle their own input
 * (tool overlays, the split handle, menus).
 */
export function attachGestures(el: HTMLElement, target: GestureTarget): () => void {
  const pointers = new Map<number, Point>()
  let moved = 0
  let lastTap: { at: Point; time: number } | undefined
  let wheel: { kind: WheelIntent['kind']; time: number } | undefined
  let pinching = false
  let pinchedByGesture = 1
  let path: Sample[] = []

  // Measured once per movement: asking for it on every move would force a layout while the picture is being dragged.
  let box: DOMRect | undefined
  const local = (e: { clientX: number; clientY: number }): Point => {
    box ??= el.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }
  const own = (e: Event) => e.target instanceof Element && e.target.closest('[data-viewer-own]') !== null
  const two = () => {
    const [a, b] = [...pointers.values()]
    return { mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }
  }

  const down = (e: PointerEvent) => {
    if (own(e) || (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1)) return
    el.setPointerCapture?.(e.pointerId)
    const wasMoving = target.touch()
    if (pointers.size === 0) box = undefined
    pointers.set(e.pointerId, local(e))
    if (pointers.size === 1) {
      // A finger that only stops a glide is not the first half of a double tap.
      moved = wasMoving ? Infinity : 0
      pinching = false
      path = [{ ...local(e), time: e.timeStamp }]
      target.dragging(true)
    } else pinching = true
  }
  const move = (e: PointerEvent) => {
    const from = pointers.get(e.pointerId)
    if (!from) return
    const to = local(e)
    if (pointers.size === 1) {
      moved += Math.hypot(to.x - from.x, to.y - from.y)
      pointers.set(e.pointerId, to)
      path = [...path.filter(p => e.timeStamp - p.time <= FLING_MS), { ...to, time: e.timeStamp }]
      target.pan(to.x - from.x, to.y - from.y)
    } else if (pointers.size === 2) {
      const a = two()
      pointers.set(e.pointerId, to)
      const b = two()
      target.pan(b.mid.x - a.mid.x, b.mid.y - a.mid.y)
      target.zoom(b.distance / a.distance, b.mid)
    }
  }
  const up = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return
    if (pointers.size > 0) return
    target.dragging(false)
    // Only fingers and pens fling; a mouse stops where it is let go.
    const fling = e.type === 'pointerup' && e.pointerType !== 'mouse' && !pinching && moved > TAP_SLOP_PX && flingVelocity(path, e.timeStamp)
    if (fling) target.release(fling.vx, fling.vy)
    if (e.type !== 'pointerup' || pinching || moved > TAP_SLOP_PX) return void (lastTap = undefined)
    const at = local(e)
    const time = e.timeStamp
    if (lastTap && time - lastTap.time < DOUBLE_TAP_MS && Math.hypot(at.x - lastTap.at.x, at.y - lastTap.at.y) < DOUBLE_TAP_PX) {
      lastTap = undefined
      target.toggle(at)
    } else lastTap = { at, time }
  }
  const onWheel = (e: WheelEvent) => {
    if (own(e) && !e.ctrlKey) return
    e.preventDefault()
    target.touch()
    const previous = wheel && e.timeStamp - wheel.time < 250 ? wheel.kind : undefined
    if (!previous) box = undefined
    const intent = wheelIntent(e as WheelEvent & { wheelDeltaY?: number }, previous)
    wheel = { kind: intent.kind, time: e.timeStamp }
    if (intent.kind === 'pan') target.pan(intent.dx, intent.dy)
    else target.zoom(intent.factor, local(e))
  }
  // Safari reports trackpad pinches as gesture events.
  type Gesture = Event & { scale: number; clientX: number; clientY: number }
  const gestureStart = (e: Event) => {
    e.preventDefault()
    pinchedByGesture = 1
    box = undefined
  }
  const gestureChange = (e: Event) => {
    e.preventDefault()
    const g = e as Gesture
    if (pointers.size === 0) target.zoom(g.scale / pinchedByGesture, local(g))
    pinchedByGesture = g.scale
  }

  el.addEventListener('pointerdown', down)
  el.addEventListener('pointermove', move)
  el.addEventListener('pointerup', up)
  el.addEventListener('pointercancel', up)
  el.addEventListener('wheel', onWheel, { passive: false })
  el.addEventListener('gesturestart', gestureStart)
  el.addEventListener('gesturechange', gestureChange)
  return () => {
    el.removeEventListener('pointerdown', down)
    el.removeEventListener('pointermove', move)
    el.removeEventListener('pointerup', up)
    el.removeEventListener('pointercancel', up)
    el.removeEventListener('wheel', onWheel)
    el.removeEventListener('gesturestart', gestureStart)
    el.removeEventListener('gesturechange', gestureChange)
  }
}
