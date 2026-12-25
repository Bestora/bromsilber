<script setup lang="ts">
/**
 * One picture on the table: the button that opens it, the mark that selects it, and what is happening to it. It fills the place it
 * is given; strips and prints decide the size.
 */
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Photo } from '../../contracts.ts'
import { formatPercent } from '../../i18n.ts'
import UiIcon from '../ui/UiIcon.vue'

const props = defineProps<{
  photo: Photo
  /** "12" or "12/2". */
  name: string
  /** The film it is on, for those who cannot see the edge print. */
  film: string
  width: number
  height: number
  selected: boolean
  /** Something is selected or selection mode is on: the marks stay visible. */
  marking: boolean
  /** This frame is the one the Tab key reaches. */
  tabbable: boolean
  /** On film a picture taken upright lies on its side. */
  turn?: boolean
  /** Say "not developed" on the picture; prints say it below. */
  tag?: boolean
}>()

const emit = defineEmits<{
  activate: [event: MouseEvent]
  toggle: [event: MouseEvent | undefined]
  focus: []
  /** Show what the decoder had to say about this file. */
  notes: []
}>()

const { t } = useI18n()

/** A file that cannot be read or is gone is another matter than a development that went wrong. */
const trouble = computed(() => ({ missing: 'roll.status.missing', development: 'roll.status.failed', file: 'roll.status.error' })[props.photo.problem ?? 'file'])
const noted = computed(() => props.photo.status !== 'error' && Boolean(props.photo.warnings?.length))

const spoken = computed(() => {
  const parts = [t('roll.frame.name', { frame: props.name, file: props.photo.fileName }), props.film]
  if (props.photo.status === 'error') parts.push(t(trouble.value))
  else if (props.photo.status === 'decoding') parts.push(t('roll.status.decoding'))
  else if (props.photo.status === 'queued') parts.push(t('roll.status.queued'))
  else if (props.photo.status === 'developing') parts.push(t('roll.status.developing', { percent: formatPercent(props.photo.progress ?? 0) }))
  else if (!props.photo.developed) parts.push(t('roll.status.new'))
  if (noted.value) parts.push(...props.photo.warnings!.map(warning => t(`state.warning.${warning}`)))
  return parts.join(', ')
})

/* A long press marks the frame, as in every gallery on a phone. */
let timer: ReturnType<typeof setTimeout> | undefined
let held = false
let from = { x: 0, y: 0 }
function press(event: PointerEvent) {
  held = false
  if (event.pointerType === 'mouse') return
  from = { x: event.clientX, y: event.clientY }
  clearTimeout(timer)
  timer = setTimeout(() => {
    held = true
    navigator.vibrate?.(10)
    emit('toggle', undefined)
  }, 450)
}
const release = () => clearTimeout(timer)
onBeforeUnmount(release)

/* The mark hands the keyboard to the frame, or Delete and the arrows would go nowhere after a click on it. */
const opener = ref<HTMLButtonElement>()
function toggle(event: MouseEvent) {
  opener.value?.focus({ preventScroll: true })
  emit('toggle', event)
}
function move(event: PointerEvent) {
  if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > 10) release()
}
function click(event: MouseEvent) {
  release()
  if (held) held = false
  else emit('activate', event)
}
function menu(event: Event) {
  // The long press belongs to us, not to the browser's image menu.
  if (held || matchMedia('(pointer: coarse)').matches) event.preventDefault()
}
</script>

<template>
  <div
    class="frame"
    :class="{ selected, marking, failed: photo.status === 'error' }"
    :style="{ width: `${width}px`, height: `${height}px`, '--w': `${width}px`, '--h-frame': `${height}px` }"
    role="gridcell"
    :aria-selected="selected"
  >
    <button
      ref="opener"
      type="button"
      class="open"
      :data-frame="photo.id"
      :tabindex="tabbable ? 0 : -1"
      :aria-label="spoken"
      @click="click"
      @focus="emit('focus')"
      @pointerdown="press"
      @pointermove="move"
      @pointerup="release"
      @pointercancel="release"
      @contextmenu="menu"
    >
      <img v-if="photo.thumbnailUrl" :class="{ turned: turn }" :src="photo.thumbnailUrl" alt="" loading="lazy" decoding="async" draggable="false" />
      <span v-if="photo.status === 'error'" class="note trouble">
        <UiIcon name="warning" />
        <span v-if="width > 76">{{ t(trouble) }}</span>
      </span>
      <span v-else-if="!photo.thumbnailUrl && photo.status === 'decoding'" class="note">{{ t('roll.status.decoding') }}</span>
      <span v-if="photo.status === 'queued'" class="tag">{{ t('roll.status.queued') }}</span>
      <span v-else-if="photo.status === 'developing'" class="tag">{{ formatPercent(photo.progress ?? 0) }}</span>
      <span v-else-if="tag && !photo.developed && photo.status === 'new'" class="tag">{{ t('roll.status.new') }}</span>
      <span v-if="photo.status === 'developing' || photo.status === 'decoding'" class="bar" :class="{ unknown: photo.progress === undefined }" aria-hidden="true">
        <span :style="photo.progress === undefined ? undefined : { transform: `scaleX(${photo.progress})` }" />
      </span>
    </button>
    <button v-if="noted && width > 76" type="button" class="notes" :tabindex="tabbable ? 0 : -1" :aria-label="t('roll.frame.notes', { frame: name })" :title="t('roll.frame.notes', { frame: name })" @click="emit('notes')">
      <span><UiIcon name="info" /></span>
    </button>
    <!-- Reached by pointer; keys use Space on the frame itself. -->
    <button type="button" class="mark" role="checkbox" tabindex="-1" :aria-checked="selected" :aria-label="t('roll.frame.select', { frame: name })" @click="toggle">
      <span class="perf"><UiIcon v-if="selected" name="check" /></span>
    </button>
  </div>
</template>

<style scoped>
.frame {
  position: relative;
  /* Perforation shape: a quarter of the height, but never so round that it cuts the picture. */
  --ring-radius: min(calc(var(--h-frame) * 0.25), 18px);
}
.open {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  background: var(--window, var(--strip));
  overflow: hidden;
  -webkit-touch-callout: none;
  user-select: none;
}
.open:focus-visible {
  outline: none;
  box-shadow: none;
}
img {
  width: 100%;
  height: 100%;
  max-width: none;
  object-fit: contain;
  pointer-events: none;
}
img.turned {
  position: absolute;
  left: 50%;
  top: 50%;
  width: var(--h-frame);
  height: var(--w);
  transform: translate(-50%, -50%) rotate(-90deg);
}
/* The mark around a selected or focused frame, a little outside the picture. */
.frame::after {
  content: '';
  position: absolute;
  inset: var(--ring-inset, -6px);
  border-radius: var(--ring-radius);
  pointer-events: none;
}
.selected::after {
  border: 3px solid var(--ring);
}
.frame:has(.open:focus-visible)::after {
  border: 2px dashed var(--ring);
}
.frame.selected:has(.open:focus-visible)::after {
  border: 3px solid var(--ring);
  outline: 2px dashed var(--ring);
  outline-offset: 2px;
}

.mark {
  position: absolute;
  top: 0;
  left: 0;
  display: grid;
  place-items: center;
  width: 44px;
  height: min(44px, 100%);
  padding: 0;
  border: 0;
  background: transparent;
  opacity: 0;
  pointer-events: none;
}
.perf {
  --h: 20px;
  display: grid;
  place-items: center;
  width: 28px;
  height: var(--h);
  border: 1.5px solid var(--paper);
  border-radius: var(--radius-perf);
  background: color-mix(in srgb, var(--strip) 55%, transparent);
  color: var(--strip);
}
.perf .icon {
  width: 16px;
  height: 16px;
  stroke-width: 2.5;
}
.selected .perf {
  background: var(--paper);
}
.marking .mark,
.selected .mark {
  opacity: 1;
  pointer-events: auto;
}
@media (hover: hover) and (pointer: fine) {
  .frame:hover .mark,
  .frame:focus-within .mark {
    opacity: 1;
    pointer-events: auto;
  }
}

/* The decoder had something to say: a small sign in the corner, as large to the finger as any button. */
.notes {
  position: absolute;
  left: 0;
  bottom: 0;
  display: grid;
  place-items: end start;
  width: 44px;
  height: min(44px, 100%);
  padding: 3px;
  border: 0;
  background: transparent;
}
.notes span {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--strip);
  color: var(--paper);
}
.notes .icon {
  --icon-size: 16px;
}

.note {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--s1);
  padding: var(--s1);
  color: var(--paper);
  font-size: var(--text-12);
  line-height: 1.2;
  text-align: center;
  overflow-wrap: anywhere;
  hyphens: auto;
}
.trouble {
  background: color-mix(in srgb, var(--strip) 82%, transparent);
}
.tag {
  position: absolute;
  right: 3px;
  bottom: 3px;
  max-width: calc(100% - 6px);
  overflow: hidden;
  padding: 0 var(--s1);
  border-radius: var(--radius);
  background: var(--strip);
  color: var(--paper);
  font-size: var(--text-12);
  font-stretch: var(--condensed);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 4px;
  background: var(--groove);
  overflow: hidden;
}
.bar span {
  display: block;
  height: 100%;
  background: var(--paper);
  transform-origin: left;
  transition: transform var(--dur) linear;
}
.bar.unknown span {
  width: 30%;
  animation: advance 1.2s var(--ease) infinite;
}
@keyframes advance {
  from { transform: translateX(-100%); }
  to { transform: translateX(340%); }
}
@media (prefers-reduced-motion: reduce) {
  .bar.unknown span {
    width: 100%;
    opacity: 0.5;
  }
}
</style>
