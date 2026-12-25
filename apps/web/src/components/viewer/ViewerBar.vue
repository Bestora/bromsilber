<script setup lang="ts">
/** The line below the picture: measure on the film at the left, what to look at on the right. */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { PreviewView } from '@bromsilber/engine/contracts'
import UiButton from '../ui/UiButton.vue'
import UiIcon from '../ui/UiIcon.vue'
import { formatZoom } from './geometry.ts'
import ScaleBar from './ScaleBar.vue'
import ViewerMenu, { type MenuItem } from './ViewerMenu.vue'

const props = defineProps<{
  disabled: boolean
  /** Little room: the split view and the histogram move into the View menu. */
  narrow: boolean
  zoomText: string
  scale?: { um: number; px: number }
  mode: PreviewView
  split: boolean
  histogram: boolean
  holding: boolean
  canGrain: boolean
  hint?: string
}>()
const emit = defineEmits<{
  zoom: [to: 'fit' | 'actual' | 'four' | 'grain' | 'tour']
  mode: [mode: PreviewView]
  split: []
  histogram: []
  hold: [on: boolean]
}>()
const { t, locale } = useI18n()

const MODES: PreviewView[] = ['final', 'exposure', 'halation', 'bath', 'negative']

const zoomItems = computed<MenuItem[]>(() => [
  { id: 'fit', label: t('viewer.zoom.fit'), key: '0' },
  { id: 'actual', label: formatZoom(1, locale.value), key: 'Z' },
  { id: 'four', label: formatZoom(4, locale.value) },
  ...(props.canGrain
    ? [
        { id: 'grain', label: t('viewer.zoom.grain'), key: 'G' },
        { id: 'tour', label: t('viewer.tour.menu'), separated: true },
      ]
    : []),
])

const viewItems = computed<MenuItem[]>(() => [
  ...MODES.map(mode => ({ id: mode, label: t(`viewer.view.${mode}`), role: 'menuitemradio' as const, checked: mode === props.mode })),
  ...(props.narrow
    ? [
        { id: 'split', label: t('viewer.compare.split'), role: 'menuitemcheckbox' as const, checked: props.split, key: 'S', separated: true },
        { id: 'histogram', label: t('viewer.histogram.button'), role: 'menuitemcheckbox' as const, checked: props.histogram, key: 'H' },
      ]
    : []),
])

function view(id: string) {
  if (id === 'split') emit('split')
  else if (id === 'histogram') emit('histogram')
  else emit('mode', id as PreviewView)
}

/* Hold to compare: pointer and keyboard. */
function press(e: PointerEvent) {
  if (e.button !== 0) return
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  emit('hold', true)
}
function keyHold(e: KeyboardEvent, on: boolean) {
  if (e.key !== ' ' && e.key !== 'Enter') return
  e.preventDefault()
  e.stopPropagation()
  if (!e.repeat) emit('hold', on)
}
</script>

<template>
  <div class="bar">
    <div class="measure">
      <ScaleBar v-if="scale" :um="scale.um" :px="scale.px" />
    </div>

    <!-- Without a picture there is nothing to zoom or compare; the line keeps its height. -->
    <div class="tools" :class="{ unused: disabled }">
      <ViewerMenu :items="zoomItems" :label="t('viewer.zoom.button', { zoom: zoomText })" :inert="disabled" @select="$emit('zoom', $event as 'fit')">
        <span class="zoom">{{ zoomText }}</span>
      </ViewerMenu>
      <span class="compare">
        <span v-if="hint" class="hint" role="status">{{ hint }}</span>
        <UiButton
          kind="quiet" class="hold" :disabled="disabled" :title="t('viewer.compare.hold')" :aria-pressed="holding"
          @pointerdown="press" @pointerup="$emit('hold', false)" @pointercancel="$emit('hold', false)" @lostpointercapture="$emit('hold', false)"
          @keydown="keyHold($event, true)" @keyup="keyHold($event, false)" @blur="$emit('hold', false)" @contextmenu.prevent
        >{{ t('viewer.compare.button') }}</UiButton>
      </span>
      <UiButton v-if="!narrow" kind="quiet" icon="compare" :disabled="disabled" :aria-pressed="split" :title="`${t('viewer.compare.split')} (S)`" @click="$emit('split')">
        {{ t('viewer.compare.splitShort') }}
      </UiButton>
      <ViewerMenu :items="viewItems" :label="t('viewer.view.button')" :pressed="mode !== 'final'" :inert="disabled" @select="view">
        {{ t('viewer.view.button') }}
      </ViewerMenu>
      <UiButton v-if="!narrow" kind="quiet" :disabled="disabled" :aria-pressed="histogram" :title="`${t('viewer.histogram.button')} (H)`" @click="$emit('histogram')">
        {{ t('viewer.histogram.button') }}
      </UiButton>
    </div>
  </div>
</template>

<style scoped>
.bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0 var(--s2);
  padding: var(--s1) var(--s1) var(--s1) var(--s3);
  color: var(--ink);
  user-select: none;
  -webkit-user-select: none;
}
.measure {
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--s3);
  min-height: var(--target);
}
.unused {
  visibility: hidden;
}
.tools {
  display: flex;
  align-items: center;
  margin-left: auto;
}
/* One voice for the whole line, and words that are never broken. */
.tools :deep(.button) {
  padding-inline: var(--s2);
  font-stretch: var(--condensed);
  white-space: nowrap;
}
.tools [inert] {
  opacity: 0.4;
}
.zoom {
  display: inline-block;
  /* "400 %" and "1.4 mm wide" take the same room, so that the buttons beside it stay put. */
  min-width: 9ch;
  text-align: right;
}
.compare {
  position: relative;
}
.hint {
  position: absolute;
  right: 0;
  bottom: calc(100% + var(--s2));
  width: max-content;
  max-width: 220px;
  padding: var(--s2) var(--s3);
  border-radius: var(--radius);
  /* A passing note, not another panel: it may lie over one. */
  background: var(--toast);
  color: var(--toast-ink);
  box-shadow: 0 0 0 1px var(--overlay-line);
  font-size: var(--text-12);
}
.hold {
  touch-action: none;
  -webkit-touch-callout: none;
}
/* Too narrow for one line: always two, so that the picture does not jump when a number gets longer. */
@container viewer (max-width: 359px) {
  .bar {
    flex-wrap: wrap;
  }
  .tools {
    flex-basis: 100%;
    justify-content: flex-end;
  }
}
.tools :deep(button.button[aria-pressed='true']) {
  background: var(--ink);
  color: var(--ink-inverse);
}
</style>
