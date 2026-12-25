<!--
  The frame of every graph: the SVG (decorative for screen readers), on top of it a read-out cursor for pointer and
  arrow keys, and the drag handles as real focusable sliders.
-->
<script setup lang="ts">
import { ref } from 'vue'
import type { PlotHandle } from './types.ts'

const props = defineProps<{
  width: number
  height: number
  /** Plot region in px that reacts to the pointer, and the value under the keyboard cursor. Omit for no read-out. */
  cursor?: { x: number; y: number; width: number; height: number; label: string; min: number; max: number; now: number; valueText: string }
  handles?: PlotHandle[]
}>()

const emit = defineEmits<{
  /** Pointer at x px; null when it leaves. */
  point: [x: number | null]
  /** Arrow keys on the cursor: −1 or 1, `big` with Shift or Page keys. */
  step: [direction: number, big: boolean]
  grab: [id: string]
  drag: [id: string, x: number, y: number]
  release: [id: string]
  nudge: [id: string, dx: number, dy: number]
}>()

const root = ref<HTMLElement | null>(null)
let active: { id: string; dx: number; dy: number; pointer: number } | undefined

const local = (e: PointerEvent): [number, number] => {
  const box = root.value!.getBoundingClientRect()
  return [e.clientX - box.left, e.clientY - box.top]
}

function onCursorPointer(e: PointerEvent) {
  emit('point', local(e)[0])
}
function onCursorLeave(e: PointerEvent) {
  // A finger leaves no hover behind: keep the last value readable after lifting it.
  if (e.pointerType === 'mouse') emit('point', null)
}
function onCursorKey(e: KeyboardEvent) {
  const direction = { ArrowRight: 1, ArrowUp: 1, PageUp: 1, ArrowLeft: -1, ArrowDown: -1, PageDown: -1 }[e.key]
  if (e.key === 'Escape') return emit('point', null)
  // Far outside the plot: every graph clamps the value to its axis.
  if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); return emit('point', e.key === 'Home' ? -1e6 : 1e6) }
  if (!direction) return
  e.preventDefault()
  emit('step', direction, e.shiftKey || e.key.startsWith('Page'))
}

function onDown(e: PointerEvent) {
  // A second finger must not take over a running drag.
  if (active || e.button !== 0 || !props.handles?.length) return
  e.preventDefault()
  const [x, y] = local(e)
  // Touch areas of close handles overlap: take the one nearest to the finger, not the one on top.
  const nearest = props.handles.reduce((a, b) => (Math.hypot(b.x - x, b.y - y) < Math.hypot(a.x - x, a.y - y) ? b : a))
  active = { id: nearest.id, dx: nearest.x - x, dy: nearest.y - y, pointer: e.pointerId }
  const target = e.currentTarget as HTMLElement
  target.setPointerCapture(e.pointerId)
  ;(root.value?.querySelector(`[data-handle="${nearest.id}"]`) as HTMLElement | null)?.focus({ preventScroll: true })
  emit('grab', nearest.id)
}
function onMove(e: PointerEvent) {
  if (!active || e.pointerId !== active.pointer) return
  const [x, y] = local(e)
  emit('drag', active.id, x + active.dx, y + active.dy)
}
function onUp(e: PointerEvent) {
  if (!active || e.pointerId !== active.pointer) return
  emit('release', active.id)
  active = undefined
}
function onHandleKey(e: KeyboardEvent, handle: PlotHandle) {
  const along = (n: number): [number, number] => (handle.axis === 'x' ? [n, 0] : [0, n])
  // Page keys take ten steps, Home and End go to the limit (the graph clamps).
  const move: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1],
    PageUp: along(10), PageDown: along(-10), Home: along(-1000), End: along(1000),
  }
  const step = move[e.key]
  if (!step) return
  e.preventDefault()
  const factor = e.shiftKey ? 5 : 1
  emit('nudge', handle.id, step[0] * factor, step[1] * factor)
}
</script>

<template>
  <div ref="root" class="surface" :style="{ height: `${height}px` }">
    <svg :width="width" :height="height" :viewBox="`0 0 ${width} ${height}`" aria-hidden="true" focusable="false">
      <slot />
    </svg>
    <div
      v-if="cursor"
      class="cursor"
      role="slider"
      tabindex="0"
      :aria-label="cursor.label"
      :aria-valuemin="cursor.min"
      :aria-valuemax="cursor.max"
      :aria-valuenow="cursor.now"
      :aria-valuetext="cursor.valueText"
      :style="{ left: `${cursor.x}px`, top: `${cursor.y}px`, width: `${cursor.width}px`, height: `${cursor.height}px` }"
      @pointermove="onCursorPointer"
      @pointerdown="onCursorPointer"
      @pointerleave="onCursorLeave"
      @pointercancel="emit('point', null)"
      @keydown="onCursorKey"
      @blur="emit('point', null)"
    />
    <div
      v-for="h in handles"
      :key="h.id"
      class="handle"
      role="slider"
      tabindex="0"
      :data-handle="h.id"
      :aria-label="h.label"
      :aria-valuemin="h.min"
      :aria-valuemax="h.max"
      :aria-valuenow="h.now"
      :aria-valuetext="h.valueText"
      :aria-orientation="h.axis === 'x' ? 'horizontal' : 'vertical'"
      :class="`axis-${h.axis}`"
      :style="{ left: `${h.x}px`, top: `${h.y}px` }"
      @pointerdown="onDown"
      @pointermove="onMove"
      @pointerup="onUp"
      @pointercancel="onUp"
      @keydown="onHandleKey($event, h)"
    ><span /></div>
  </div>
</template>

<style scoped>
.surface { position: relative; width: 100%; overflow: hidden; }
svg { display: block; overflow: visible; }
.cursor { position: absolute; cursor: crosshair; touch-action: pan-y; border-radius: var(--radius); }
/* The ring lies inside: the surface clips what reaches over its edges. */
.cursor:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; box-shadow: inset 0 0 0 4px var(--focus-ring); }
.handle { position: absolute; width: 44px; height: 44px; margin: -22px 0 0 -22px; display: grid; place-items: center; touch-action: none; cursor: grab; }
.handle:focus-visible { outline: none; box-shadow: none; }
.handle:active { cursor: grabbing; }
.handle.axis-x { cursor: ew-resize; }
.handle.axis-y { cursor: ns-resize; }
.handle span { width: 20px; height: 20px; border-radius: 50%; }
.handle:focus-visible span { outline: 2px solid var(--focus); box-shadow: 0 0 0 4px var(--focus-ring); }
</style>
