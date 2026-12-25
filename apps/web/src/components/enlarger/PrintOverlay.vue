<script setup lang="ts">
/**
 * Outlines of the dodged and burned areas on the picture. Put it into the viewer's overlay slot: it fills that box, which
 * shows `rect` of the frame (the whole frame by default), and draws nothing while there is nothing to move.
 *
 * Solid line: half the effect. Dashed: where it is full and where it ends. Drag the label to move, the square to resize or
 * turn; with a keyboard the same two take the arrow keys.
 */
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { LocalExposure, PrintSettings } from '@bromsilber/engine/types/recipe'
import { dragHandle, fadeDirection, handleAt, move, resize, withStops, type Point } from './areas.ts'
import { dodgeBurn } from './dodgeBurnState.ts'
import { stopsText } from './timing.ts'
import { useElementSize } from './useElementSize.ts'
import { useStation } from './useStation.ts'

const props = withDefaults(defineProps<{ rect?: { x: number; y: number; width: number; height: number } }>(), { rect: () => ({ x: 0, y: 0, width: 1, height: 1 }) })
const { t } = useI18n()
const station = useStation()

const root = ref<HTMLElement>()
const box = useElementSize(root)
/** The whole frame in CSS px of this box. */
const picture = computed(() => ({ width: box.value.width / props.rect.width, height: box.value.height / props.rect.height }))
const origin = computed(() => ({ x: -props.rect.x * picture.value.width, y: -props.rect.y * picture.value.height }))

const areas = computed<LocalExposure[]>(() => {
  const output = station.darkroom.recipe?.output
  return station.darkroom.station === 'print' && output?.mode === 'print' ? (output as PrintSettings).local ?? [] : []
})
const visible = computed(() => dodgeBurn.outlines && areas.value.length > 0)

const centre = (a: LocalExposure): Point => ({ x: a.x * picture.value.width, y: a.y * picture.value.height })
const radius = (a: LocalExposure) => a.size * Math.max(picture.value.width, picture.value.height)
const onStage = (p: Point) => ({ left: `${p.x + origin.value.x}px`, top: `${p.y + origin.value.y}px` })

/** The label sits on top of the circle, not on the face one is judging, and stays inside the box. */
function labelAt(a: LocalExposure) {
  const c = centre(a)
  const top = a.shape === 'circle' ? c.y - radius(a) : c.y
  const inside = (v: number, size: number) => Math.min(size - 22, Math.max(22, v))
  return { left: `${inside(c.x + origin.value.x, box.value.width)}px`, top: `${inside(top + origin.value.y, box.value.height)}px` }
}

/** Three lines across a gradient: full effect, half, none. */
function fadeLines(a: LocalExposure) {
  const c = centre(a)
  const d = fadeDirection(a.angle)
  const reach = picture.value.width + picture.value.height
  return [-0.5, 0, 0.5].map(at => {
    const x = c.x + d.x * radius(a) * at
    const y = c.y + d.y * radius(a) * at
    return { x1: x - d.y * reach, y1: y + d.x * reach, x2: x + d.y * reach, y2: y - d.x * reach, half: at === 0 }
  })
}

const change = (index: number, area: LocalExposure, commit: boolean) =>
  station.darkroom.change({ output: { local: areas.value.map((a, i) => (i === index ? area : a)) } as never }, { commit, label: t('print-station.local.title') })

/* pointer */
let drag: { id: number; index: number; part: 'centre' | 'handle'; offset: Point; corner: Point; area: LocalExposure; moved: boolean } | undefined

/** Where the frame begins on the screen. Read once when a drag starts: reading it on every move would force a layout each time. */
function frameCorner(): Point {
  const bounds = root.value!.getBoundingClientRect()
  return { x: bounds.left + origin.value.x, y: bounds.top + origin.value.y }
}
function down(event: PointerEvent, index: number, part: 'centre' | 'handle') {
  if (event.button !== 0) return
  event.preventDefault()
  event.stopPropagation()
  dodgeBurn.selected = index
  const area = areas.value[index]
  const at = part === 'centre' ? centre(area) : handleAt(area, picture.value)
  const corner = frameCorner()
  drag = { id: event.pointerId, index, part, offset: { x: at.x - (event.clientX - corner.x), y: at.y - (event.clientY - corner.y) }, corner, area, moved: false }
  ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
}
function dragged(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.id) return
  event.stopPropagation()
  const to = { x: event.clientX - drag.corner.x + drag.offset.x, y: event.clientY - drag.corner.y + drag.offset.y }
  drag.area = drag.part === 'centre' ? move(drag.area, to.x / picture.value.width, to.y / picture.value.height) : dragHandle(drag.area, picture.value, to)
  drag.moved = true
  change(drag.index, drag.area, false)
}
function up(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.id) return
  event.stopPropagation()
  if (drag.moved) change(drag.index, drag.area, true)
  drag = undefined
}

/* keys: arrows move or resize, Page up/down changes the stops, Delete removes */
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

function key(event: KeyboardEvent, index: number, part: 'centre' | 'handle') {
  const area = areas.value[index]
  const arrow = ARROWS[event.key]
  const by = event.shiftKey ? 0.05 : 0.01
  let next: LocalExposure | undefined
  if (arrow && part === 'centre') next = move(area, area.x + arrow[0] * by, area.y + arrow[1] * by)
  else if (arrow && area.shape === 'gradient' && arrow[0]) next = { ...area, angle: ((area.angle ?? 0) + arrow[0] * by * 100 + 360) % 360 }
  else if (arrow) next = resize(area, area.size + (arrow[0] - arrow[1]) * by)
  else if (event.key === 'PageUp' || event.key === 'PageDown') next = withStops(area, area.stops + (event.key === 'PageUp' ? 1 : -1) / 6)
  else if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    event.stopPropagation()
    station.darkroom.change({ output: { local: areas.value.filter((_, i) => i !== index) } as never }, { label: t('print-station.local.remove') })
    dodgeBurn.selected = -1
    void nextTick(() => {
      const labels = root.value?.querySelectorAll<HTMLElement>('.move')
      labels?.[Math.min(index, labels.length - 1)]?.focus()
    })
    return
  }
  if (!next) return
  event.preventDefault()
  event.stopPropagation()
  change(index, next, true)
}
</script>

<template>
  <div ref="root" class="overlay">
    <template v-if="visible && box.width">
      <svg :width="box.width" :height="box.height" aria-hidden="true">
        <g :transform="`translate(${origin.x} ${origin.y})`">
          <g v-for="(area, i) in areas" :key="i" class="area" :class="{ selected: dodgeBurn.selected === i }">
            <template v-if="area.shape === 'circle'">
              <template v-for="pass in ['casing', 'mark']" :key="pass">
                <circle :class="pass" :cx="centre(area).x" :cy="centre(area).y" :r="radius(area)" />
                <template v-if="dodgeBurn.selected === i && area.feather > 0">
                  <circle :class="[pass, 'edge']" :cx="centre(area).x" :cy="centre(area).y" :r="radius(area) * (1 - area.feather)" />
                  <circle :class="[pass, 'edge']" :cx="centre(area).x" :cy="centre(area).y" :r="radius(area) * (1 + area.feather)" />
                </template>
              </template>
            </template>
            <template v-else>
              <template v-for="pass in ['casing', 'mark']" :key="pass">
                <template v-for="(line, l) in fadeLines(area)" :key="l">
                  <line v-if="line.half || dodgeBurn.selected === i" :class="[pass, { edge: !line.half }]" :x1="line.x1" :y1="line.y1" :x2="line.x2" :y2="line.y2" />
                </template>
              </template>
            </template>
          </g>
        </g>
      </svg>
      <template v-for="(area, i) in areas" :key="i">
        <button
          type="button" class="move" :class="{ selected: dodgeBurn.selected === i }" :style="labelAt(area)"
          :aria-label="t(area.stops < 0 ? 'print-station.local.moveDodge' : 'print-station.local.moveBurn', { number: i + 1, stops: stopsText(area.stops) })"
          @pointerdown="down($event, i, 'centre')" @pointermove="dragged" @pointerup="up" @pointercancel="up"
          @keydown="key($event, i, 'centre')" @focus="dodgeBurn.selected = i" @click.stop @dblclick.stop
        >
          <span>{{ stopsText(area.stops) }}</span>
        </button>
        <button
          v-if="dodgeBurn.selected === i" type="button" class="handle" :style="onStage(handleAt(area, picture))"
          :aria-label="t(area.shape === 'circle' ? 'print-station.local.resize' : 'print-station.local.turn', { number: i + 1 })"
          @pointerdown="down($event, i, 'handle')" @pointermove="dragged" @pointerup="up" @pointercancel="up"
          @keydown="key($event, i, 'handle')" @click.stop @dblclick.stop
        >
          <span />
        </button>
      </template>
    </template>
  </div>
</template>

<style scoped>
/* Marks on a photograph: light line with a dark casing, readable on any picture in both themes. */
.overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
svg {
  display: block;
  max-width: none;
  fill: none;
}
.casing {
  stroke: var(--scrim);
  stroke-width: 3.5;
}
.mark {
  stroke: var(--paper);
  stroke-width: 1.5;
}
.edge {
  stroke-dasharray: 5 5;
}
.move,
.handle {
  position: absolute;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  margin: -22px 0 0 -22px;
  padding: 0;
  border: 0;
  background: transparent;
  pointer-events: auto;
  touch-action: none;
}
.move {
  cursor: move;
}
.move span {
  --h: 24px;
  min-width: 36px;
  padding: 0 6px;
  border-radius: var(--radius-perf);
  background: var(--panel-raised);
  font-size: var(--text-12);
  font-stretch: var(--condensed);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: var(--h);
  white-space: nowrap;
}
.move.selected span {
  background: var(--ink);
  color: var(--ink-inverse);
}
.handle {
  cursor: nwse-resize;
}
.handle span {
  width: 14px;
  height: 14px;
  border: 2px solid var(--scrim);
  border-radius: var(--radius);
  background: var(--paper);
}
</style>
