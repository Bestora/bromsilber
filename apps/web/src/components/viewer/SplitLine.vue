<script setup lang="ts">
/** Left of the line the picture without film, right of it on film. Drag it, or move it with the arrow keys. */
import { useI18n } from 'vue-i18n'
import type { Box } from './geometry.ts'

defineProps<{
  /** The part of the picture that is on screen, CSS px in the stage: the line lives on the picture, not on the grey around it. */
  area: Box
  /** The picture without film has arrived. Until then nothing may claim to show it. */
  loaded: boolean
}>()
/** 0..1 across the visible picture. */
const at = defineModel<number>({ required: true })
const { t } = useI18n()

const clamp = (v: number) => Math.min(1, Math.max(0, v))

function drag(e: PointerEvent) {
  const handle = e.currentTarget as HTMLElement
  if (e.type === 'pointerdown') handle.setPointerCapture(e.pointerId)
  else if (!handle.hasPointerCapture(e.pointerId)) return
  const box = handle.parentElement!.getBoundingClientRect()
  at.value = clamp((e.clientX - box.left) / box.width)
}

function key(e: KeyboardEvent) {
  const step = e.shiftKey ? 0.1 : 0.02
  const to = { ArrowLeft: at.value - step, ArrowDown: at.value - step, ArrowRight: at.value + step, ArrowUp: at.value + step, Home: 0, End: 1 }[e.key]
  if (to === undefined) return
  e.preventDefault()
  e.stopPropagation()
  at.value = clamp(to)
}
</script>

<template>
  <div class="split" data-viewer-own :style="{ left: `${area.x}px`, top: `${area.y}px`, width: `${area.width}px`, height: `${area.height}px` }">
    <div class="labels">
      <span v-if="loaded" class="chip left" :style="{ right: `${(1 - at) * 100}%` }">{{ t('viewer.compare.without') }}</span>
      <span class="chip right" :style="{ left: `${at * 100}%` }">{{ t('viewer.compare.with') }}</span>
    </div>
    <div class="line" :style="{ left: `${at * 100}%` }" />
    <div
      class="handle" role="slider" tabindex="0" :style="{ left: `${at * 100}%` }" :aria-label="t('viewer.compare.handle')" aria-valuemin="0" aria-valuemax="100"
      :aria-valuenow="Math.round(at * 100)" :aria-valuetext="t('viewer.compare.handleValue', { percent: Math.round(at * 100) })"
      @pointerdown="drag" @pointermove="drag" @keydown="key"
    ><i /><i /></div>
  </div>
</template>

<style scoped>
.split {
  position: absolute;
  pointer-events: none;
}
.labels {
  position: absolute;
  inset: 0;
  overflow: hidden;
}
.line {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  margin-left: -1px;
  background: var(--ink);
  box-shadow: 0 0 0 1px var(--paper);
}
.handle {
  --h: 48px;
  position: absolute;
  top: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 44px;
  height: 48px;
  transform: translate(-50%, -50%);
  border-radius: var(--radius-perf);
  background: var(--ink);
  box-shadow: 0 0 0 1px var(--paper);
  cursor: ew-resize;
  pointer-events: auto;
  touch-action: none;
}
.handle i {
  width: 2px;
  height: 16px;
  background: var(--ink-inverse);
}
.chip {
  position: absolute;
  bottom: var(--s2);
  margin-inline: var(--s2);
  padding: var(--s1) var(--s2);
  border-radius: var(--radius);
  background: var(--panel-raised);
  font-size: var(--text-12);
  font-stretch: var(--condensed);
  font-weight: 600;
  white-space: nowrap;
}
</style>
