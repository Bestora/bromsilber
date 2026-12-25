<script setup lang="ts" generic="T extends string | number">
/**
 * Discrete steps like an enlarger dial: the chosen value sits in the window, its neighbours beside it.
 *
 * One gesture is one change. While the dial is dragged or an arrow key is held it emits `preview`; `update:modelValue`
 * follows once when the gesture ends, so that turning from −2 to +2 is one undo step.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { nearestIndex } from './slider.ts'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ modelValue: T; label: string; options: { value: T; label: string }[] }>()
const emit = defineEmits<{ 'update:modelValue': [value: T]; preview: [value: T] }>()
const { t } = useI18n()
const id = useId()

/** Value of the running gesture. */
const draft = shallowRef<T>()
const index = computed(() => nearestIndex(props.options.map(option => option.value), draft.value ?? props.modelValue))
const current = computed(() => props.options[index.value])
const dial = ref<HTMLElement>()
const strip = ref<HTMLElement>()
/** Every step gets the same width, an odd number of them fills the window: nothing is ever cut in half. */
const cell = ref(0)
/** No slide on the first placement. */
const settled = ref(false)

function place() {
  const width = dial.value?.clientWidth
  const texts = strip.value?.querySelectorAll<HTMLElement>('.text')
  if (!width || !texts?.length) return
  const widest = Math.max(44, ...[...texts].map(text => text.offsetWidth + 16))
  const fit = Math.max(1, Math.floor(width / widest))
  cell.value = width / (fit % 2 ? fit : fit - 1)
}
watch(() => props.options, () => nextTick(place))
let watcher: ResizeObserver | undefined
onMounted(() => {
  watcher = new ResizeObserver(place)
  watcher.observe(dial.value!)
  place()
  document.fonts?.ready.then(place)
  requestAnimationFrame(() => (settled.value = true))
})
onBeforeUnmount(() => watcher?.disconnect())

function turn(to: number) {
  const option = props.options[Math.min(props.options.length - 1, Math.max(0, to))]
  if (!option || option.value === (draft.value ?? props.modelValue)) return
  draft.value = option.value
  emit('preview', option.value)
}
function finish() {
  const next = draft.value
  if (next === undefined) return
  draft.value = undefined
  if (next !== props.modelValue) emit('update:modelValue', next)
}
function go(to: number) {
  turn(to)
  finish()
}

function key(event: KeyboardEvent) {
  const to: Record<string, number> = {
    ArrowRight: index.value + 1,
    ArrowUp: index.value + 1,
    ArrowLeft: index.value - 1,
    ArrowDown: index.value - 1,
    PageUp: index.value + 3,
    PageDown: index.value - 3,
    Home: 0,
    End: props.options.length - 1,
  }
  if (!(event.key in to) || event.altKey || event.ctrlKey || event.metaKey) return
  event.preventDefault()
  turn(to[event.key])
}

/* dragging the strip: it follows the finger, one cell per step */
let drag: { id: number; x: number; from: number; moved: boolean } | undefined
function down(event: PointerEvent) {
  if (event.button !== 0) return
  drag = { id: event.pointerId, x: event.clientX, from: index.value, moved: false }
}
function move(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.id) return
  const dx = event.clientX - drag.x
  if (!drag.moved) {
    if (Math.abs(dx) < 6) return
    drag.moved = true
    dial.value!.setPointerCapture(event.pointerId)
  }
  turn(drag.from - Math.round(dx / (cell.value || 44)))
}
function up(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.id) return
  const tapped = !drag.moved && event.type === 'pointerup'
  drag = undefined
  if (!tapped) return finish()
  const box = dial.value!.getBoundingClientRect()
  const steps = Math.round((event.clientX - box.left - box.width / 2) / (cell.value || 44))
  if (steps) go(index.value + steps)
}
</script>

<template>
  <div class="stepper">
    <div class="head">
      <span :id="`${id}-label`" class="name" @click="dial?.focus()">{{ label }}</span>
      <span class="now" aria-hidden="true">{{ current?.label }}</span>
    </div>
    <div class="row">
      <button type="button" class="turn" tabindex="-1" :disabled="index <= 0" :aria-label="t('kit.previous', { name: label })" @click="go(index - 1)">
        <UiIcon name="chevron-left" />
      </button>
      <div
        ref="dial"
        class="dial"
        role="slider"
        tabindex="0"
        :aria-labelledby="`${id}-label`"
        aria-valuemin="0"
        :aria-valuemax="options.length - 1"
        :aria-valuenow="index"
        :aria-valuetext="current?.label"
        @keydown="key"
        @keyup="finish"
        @blur="finish"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="up"
      >
        <div ref="strip" class="strip" :class="{ settled }" :style="{ transform: `translateX(${-(index + 0.5) * cell}px)` }" aria-hidden="true">
          <span v-for="(option, i) in options" :key="option.value" class="cell" :class="{ on: i === index }" :style="{ width: `${cell}px` }"><span class="text">{{ option.label }}</span></span>
        </div>
      </div>
      <button type="button" class="turn" tabindex="-1" :disabled="index >= options.length - 1" :aria-label="t('kit.next', { name: label })" @click="go(index + 1)">
        <UiIcon name="chevron-right" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.stepper {
  --head: max(28px, calc(var(--target) - 12px));
  min-width: 0;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2);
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
.now {
  flex: none;
  max-width: 60%;
  padding-right: var(--s1);
  font-size: var(--text-16);
  font-stretch: var(--condensed);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.row {
  display: flex;
  gap: var(--s1);
  --h: var(--target);
}
.turn {
  display: grid;
  place-items: center;
  flex: none;
  width: var(--target);
  height: var(--h);
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: var(--panel-raised);
}
.turn:disabled {
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--groove);
  opacity: 0.45;
}
.dial {
  position: relative;
  flex: 1;
  min-width: 0;
  height: var(--h);
  overflow: hidden;
  border-radius: var(--radius);
  background: var(--groove);
  cursor: ew-resize;
  touch-action: pan-y;
  user-select: none;
  -webkit-user-select: none;
}
.strip {
  position: absolute;
  inset-block: 3px;
  left: 50%;
  display: flex;
  width: max-content;
}
.strip.settled {
  transition: transform var(--dur) var(--ease);
}
.cell {
  display: grid;
  place-items: center;
  flex: none;
  border-radius: calc((var(--h) - 6px) * 0.25);
  color: var(--on-groove);
  font-stretch: var(--condensed);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.cell.on {
  background: var(--mark);
  color: var(--mark-ink);
  font-weight: 800;
}
</style>
