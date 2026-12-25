<script setup lang="ts">
/**
 * The most used control. While a gesture runs (drag, held arrow key) it emits `preview`; when the gesture ends it emits
 * `update:modelValue` once: one undo step. Without a `@preview` listener `update:modelValue` follows the drag live.
 *
 * Mouse: click to jump, drag; Shift while dragging is ten times finer; double click resets.
 * Finger: drag anywhere on the track (the value moves with the finger, it does not jump), tap beside the marker for one step.
 * Keys: arrows (Shift ×10), Page up/down, Home, End, Delete resets. The number can be typed.
 *
 * Nothing in the head of the slider may move while it is dragged: the reset button keeps its place when there is nothing
 * to reset, and the number field is as wide as the widest number of the range. Otherwise a long name would wrap and push
 * the track away from under the finger.
 */
import { computed, getCurrentInstance, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatFixed, formatNumber } from '../../i18n.ts'
import UiHelp from './UiHelp.vue'
import UiIcon from './UiIcon.vue'
import { clamp, decimalsOf, fieldScale, filled, keyValue, parseNumber, ratio, snap } from './slider.ts'

const props = defineProps<{
  modelValue: number
  label: string
  min: number
  max: number
  step: number
  /** Written after the number: "stops", "°C", "µm". */
  unit?: string
  /** Value the reset button and double click return to. */
  default?: number
  /** Own way to write the number, e.g. formatStops. */
  format?: (value: number) => string
  /** Ticks under the groove, optionally with a word. */
  marks?: (number | { value: number; label?: string })[]
  /** One or two sentences that explain the word. */
  help?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: number]; preview: [value: number] }>()

const { t } = useI18n()
const id = useId()
const instance = getCurrentInstance()
const track = ref<HTMLElement>()
const field = ref<HTMLInputElement>()
const helpOpen = ref(false)
/** Value of the running gesture; the prop may lag behind while previewing. */
const draft = ref<number>()
const typed = ref<string>()

const value = computed(() => draft.value ?? props.modelValue)
/* A fixed number of decimals keeps the number from jumping while it is dragged. */
const write = (v: number) => (props.format ? props.format(v) : formatFixed(v, decimalsOf(props.step), props.min < 0 && props.max > 0))
const shown = computed(() => typed.value ?? write(value.value))
const unitGap = computed(() => (props.unit === '%' || props.unit === '°' ? '' : ' '))
const spoken = computed(() => (props.unit ? `${write(value.value)}${unitGap.value}${props.unit}` : write(value.value)))
const changed = computed(() => props.default !== undefined && Math.abs(value.value - props.default) > 1e-9)
const bar = computed(() => filled(value.value, props.min, props.max))
const at = computed(() => ratio(value.value, props.min, props.max))
const bipolar = computed(() => props.min < 0 && props.max > 0)
const widest = computed(() => {
  const { min, max, step } = props
  return Math.max(2, shown.value.length, ...[min, max, min + step, max - step].map(v => write(snap(v, min, max, step)).length))
})
const ticks = computed(() => {
  const list = (props.marks ?? []).map(mark => (typeof mark === 'number' ? { value: mark, label: undefined as string | undefined } : mark))
  if (bipolar.value && !list.some(mark => mark.value === 0)) list.push({ value: 0, label: undefined })
  return list.map(mark => ({ ...mark, at: ratio(mark.value, props.min, props.max), zero: bipolar.value && mark.value === 0 }))
})
const worded = computed(() => ticks.value.filter(mark => mark.label))

/* one gesture: move() … finish() */
function move(next: number) {
  if (next === value.value) return
  draft.value = next
  emit('preview', next)
  if (!instance?.vnode.props?.onPreview) emit('update:modelValue', next)
}
function finish() {
  const next = draft.value
  if (next === undefined) return
  draft.value = undefined
  if (instance?.vnode.props?.onPreview) emit('update:modelValue', next)
}
function set(next: number) {
  draft.value = undefined
  if (next !== props.modelValue) emit('update:modelValue', next)
}
function reset() {
  if (props.default !== undefined) set(props.default)
}

/* pointer */
interface Drag { id: number; x: number; y: number; at: number; from: number; fine: boolean; touch: boolean; moved: boolean }
let drag: Drag | undefined
const dragging = ref(false)

/* Measured once when the finger lands: reading the layout on every move would force it between two renders. */
let span = { left: 0, width: 1 }
function measure() {
  const box = track.value!.querySelector('.rail')!.getBoundingClientRect()
  span = { left: box.left, width: box.width || 1 }
}
const valueAt = (x: number) => snap(props.min + ((x - span.left) / span.width) * (props.max - props.min), props.min, props.max, props.step)
const thumbX = () => span.left + at.value * span.width

/** A double tap is two steps, only a double click resets. */
let mouse = false
function doubleClick() {
  if (mouse) reset()
}
function down(event: PointerEvent) {
  if (event.button !== 0 || drag) return
  mouse = event.pointerType === 'mouse'
  const touch = event.pointerType !== 'mouse'
  measure()
  const onThumb = Math.abs(event.clientX - thumbX()) <= 10
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp, from: value.value, fine: event.shiftKey, touch, moved: false }
  track.value!.setPointerCapture(event.pointerId)
  if (touch) return
  event.preventDefault()
  track.value!.focus({ preventScroll: true, focusVisible: false } as FocusOptions)
  dragging.value = true
  if (!onThumb && !event.shiftKey) {
    move(valueAt(event.clientX))
    drag.from = value.value
  }
}
function moveTo(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.id) return
  if (drag.touch && !drag.moved && Math.abs(event.clientX - drag.x) < 6) return
  if (event.shiftKey !== drag.fine) drag = { ...drag, fine: event.shiftKey, x: event.clientX, from: value.value }
  if (drag.touch && !drag.moved) drag.x = event.clientX // the dead zone does not count
  drag.moved = true
  dragging.value = true
  const travel = ((event.clientX - drag.x) / span.width) * (props.max - props.min) * (drag.fine ? 0.1 : 1)
  move(snap(clamp(drag.from + travel, props.min, props.max), props.min, props.max, props.step))
}
function up(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.id) return
  // a tap is short and stays put; anything else was a scroll or a resting thumb
  const tap = drag.touch && !drag.moved && event.type === 'pointerup' && event.timeStamp - drag.at < 500 && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8
  drag = undefined
  dragging.value = false
  if (tap) {
    const offset = event.clientX - thumbX()
    if (Math.abs(offset) > 12) set(snap(value.value + Math.sign(offset) * props.step, props.min, props.max, props.step))
    return
  }
  finish()
}

/* keys */
function key(event: KeyboardEvent) {
  if ((event.key === 'Delete' || event.key === 'Backspace') && props.default !== undefined) {
    event.preventDefault()
    return reset()
  }
  if (event.altKey || event.ctrlKey || event.metaKey) return
  const next = keyValue(event.key, event.shiftKey, value.value, props.min, props.max, props.step)
  if (next === undefined) return
  event.preventDefault()
  move(next)
}
/* only the key that moved the value ends the gesture, not a Shift let go in between */
function keyUp(event: KeyboardEvent) {
  if (keyValue(event.key, false, value.value, props.min, props.max, props.step) !== undefined) finish()
}

/* typing, on the scale the readout shows: percent for a value written as "92%" */
const scale = computed(() => fieldScale(write, props.min, props.max))
const editable = (v: number) => formatNumber(v * scale.value, decimalsOf(props.step * scale.value))
const read = (text: string) => {
  const parsed = parseNumber(text)
  return parsed === undefined ? undefined : parsed / scale.value
}
function focusField() {
  typed.value = editable(value.value)
  requestAnimationFrame(() => field.value?.select())
}
function commitField() {
  if (typed.value === undefined) return
  const parsed = typed.value === editable(value.value) ? undefined : read(typed.value)
  typed.value = undefined
  if (parsed !== undefined) set(snap(parsed, props.min, props.max, props.step))
}
function fieldKey(event: KeyboardEvent) {
  if (event.key === 'Enter') field.value?.blur()
  else if (event.key === 'Escape') {
    // only the typing is undone; a sheet or dialog around the slider stays open
    event.preventDefault()
    event.stopPropagation()
    typed.value = undefined
    field.value?.blur()
  } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault()
    const next = keyValue(event.key, event.shiftKey, read(typed.value ?? '') ?? value.value, props.min, props.max, props.step)!
    set(next)
    typed.value = editable(next)
  }
}
</script>

<template>
  <div class="slider" :class="{ dragging }">
    <div class="head">
      <span :id="`${id}-label`" class="name" @click="track?.focus()">{{ label }}</span>
      <UiHelp v-if="help" v-model="helpOpen" :about="label" :controls="`${id}-help`" />
      <span class="gap" />
      <button v-if="props.default !== undefined" type="button" class="reset" :class="{ idle: !changed }" :aria-label="t('kit.reset', { name: label })" :title="t('kit.reset', { name: label })" @click="reset">
        <UiIcon name="reset" />
      </button>
      <label class="readout">
        <input
          ref="field"
          class="value"
          type="text"
          :inputmode="min < 0 ? 'text' : 'decimal'"
          enterkeyhint="done"
          autocomplete="off"
          spellcheck="false"
          :aria-label="unit ? `${label} (${unit})` : label"
          :style="{ width: `${widest + 1}ch` }"
          :value="shown"
          @focus="focusField"
          @input="typed = ($event.target as HTMLInputElement).value"
          @blur="commitField"
          @keydown="fieldKey"
        />
        <span v-if="unit" class="unit" :class="{ tight: !unitGap }">{{ unit }}</span>
      </label>
    </div>
    <p v-if="help" v-show="helpOpen" :id="`${id}-help`" class="explain">{{ help }}</p>
    <div
      ref="track"
      class="track"
      role="slider"
      tabindex="0"
      :aria-labelledby="`${id}-label`"
      :aria-describedby="help ? `${id}-help` : undefined"
      :aria-valuemin="min"
      :aria-valuemax="max"
      :aria-valuenow="value"
      :aria-valuetext="spoken"
      @pointerdown="down"
      @pointermove="moveTo"
      @pointerup="up"
      @pointercancel="up"
      @lostpointercapture="up"
      @dblclick="doubleClick"
      @keydown="key"
      @keyup="keyUp"
      @blur="finish"
    >
      <div class="rail">
        <div class="groove" />
        <!-- at the ends the fill runs into the rounded end of the groove, which is 5 px longer than the scale -->
        <div class="bar" :style="{ left: bar.from > 0 ? `${bar.from * 100}%` : '-5px', right: bar.to < 1 ? `${(1 - bar.to) * 100}%` : '-5px' }" />
        <i v-for="mark in ticks" :key="mark.value" :class="mark.zero ? 'zero' : 'tick'" :style="{ left: `${mark.at * 100}%` }" />
        <div class="thumb" :style="{ left: `${at * 100}%` }" />
      </div>
    </div>
    <div v-if="worded.length" class="words" aria-hidden="true">
      <span v-for="mark in worded" :key="mark.value" :style="{ left: `${mark.at * 100}%`, transform: `translateX(${-mark.at * 100}%)` }">{{ mark.label }}</span>
    </div>
  </div>
</template>

<style scoped>
.slider {
  --head: max(28px, calc(var(--target) - 12px));
  min-width: 0;
}
.head {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: var(--s1);
  min-height: var(--head);
}
.name {
  min-width: 0;
  font-stretch: var(--condensed);
  font-weight: 500;
  line-height: 1.2;
  overflow-wrap: anywhere;
  hyphens: auto;
  cursor: default;
}
.gap {
  flex: 1;
}
.reset {
  --icon-size: 14px;
  position: relative;
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: transparent;
}
.reset::after {
  content: '';
  position: absolute;
  inset: -8px;
}
.reset.idle {
  visibility: hidden;
}
@media (hover: hover) {
  .reset:hover {
    background: color-mix(in srgb, var(--ink) 12%, transparent);
  }
  .value:hover:not(:focus) {
    background: color-mix(in srgb, var(--panel-raised) 60%, transparent);
  }
}
.readout {
  display: flex;
  align-items: baseline;
  flex: none;
  font-stretch: var(--condensed);
  font-variant-numeric: tabular-nums;
  cursor: text;
}
.value {
  min-width: max(3ch, calc(var(--target) - 2 * var(--s1)));
  max-width: 12ch;
  /* 44 px for a finger without making the row taller */
  height: var(--target);
  margin-block: calc((var(--head) - var(--target)) / 2);
  padding: 0 var(--s1);
  border: 0;
  border-radius: var(--radius);
  background: transparent;
  font-size: var(--text-16);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  text-align: right;
  box-sizing: content-box;
}
.value:focus {
  background: var(--panel-raised);
}
/* the ring stays inside the field, so that it does not cover the unit next to it */
.value:focus-visible {
  outline-offset: -2px;
  box-shadow: none;
}
.unit {
  margin-left: var(--s1);
  color: var(--ink-soft);
  font-weight: 500;
}
.unit.tight {
  margin-left: 0;
}
.explain {
  margin: 0 0 var(--s1);
  color: var(--ink-soft);
  font-size: var(--text-12);
}

.track {
  position: relative;
  height: max(28px, var(--target));
  /* vertical swipes scroll the panel, horizontal ones turn the value */
  touch-action: pan-y;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  border-radius: var(--radius);
}
/* the focus ring goes round the marker: round the whole track it would cross the words under the scale */
.track:focus-visible {
  outline: none;
  box-shadow: none;
}
.track:focus-visible .thumb {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
  box-shadow: 0 0 0 2px var(--focus-ring);
}
.rail {
  position: absolute;
  inset: 0 5px;
}
.groove,
.bar {
  position: absolute;
  top: calc(50% - 2px);
  height: 4px;
}
.groove {
  left: -5px;
  right: -5px;
  border-radius: 1px;
  background: var(--groove);
}
.bar {
  background: var(--ink);
}
.tick {
  position: absolute;
  top: calc(50% + 4px);
  width: 1px;
  height: 4px;
  margin-left: -0.5px;
  background: var(--groove);
}
/* Zero is an index mark under the scale, as on a lens barrel: a second upright bar would read as a second handle. */
.zero {
  position: absolute;
  top: calc(50% + 6px);
  width: 10px;
  height: 7px;
  margin-left: -5px;
  background: var(--ink);
  clip-path: polygon(50% 0, 100% 100%, 0 100%);
}
/* An upright index marker, like the pointer on an enlarger's scale. It ends above the zero mark. */
.thumb {
  position: absolute;
  top: calc(50% - 14px);
  width: 10px;
  height: 20px;
  margin-left: -5px;
  border-radius: var(--radius);
  background: var(--ink);
}
.thumb::after {
  content: '';
  position: absolute;
  inset: 4px 4px;
  background: var(--ink-inverse);
}
.slider.dragging .thumb {
  transform: scaleY(1.2);
  transform-origin: bottom;
}
.slider.dragging .track {
  cursor: ew-resize;
}
.words {
  position: relative;
  height: 1.4em;
  margin-top: calc(var(--s1) * -1);
  color: var(--ink-soft);
  font-size: var(--text-12);
  font-stretch: var(--condensed);
}
.words span {
  position: absolute;
  white-space: nowrap;
}
@media (forced-colors: active) {
  .bar,
  .thumb,
  .zero {
    background: CanvasText;
  }
  .groove,
  .tick {
    background: GrayText;
  }
}
</style>
