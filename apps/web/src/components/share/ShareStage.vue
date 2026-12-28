<script setup lang="ts">
/**
 * The picture area while sharing: the finished picture on the grey card. Where the photo fills the format, a finger or the
 * mouse drags it to choose what is left; the keyboard has the slider beside it.
 */
import { computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { UiProgress } from '../ui/index.ts'
import { usePrintSource } from '../print/source.ts'
import { cropped, dragged } from './layout.ts'
import { developing, failed, picture, settings } from './state.ts'

const { t } = useI18n()
const source = usePrintSource()

const aspect = computed(() => {
  const negative = source.negative?.value
  return negative ? negative.width / negative.height : undefined
})
const movable = computed(() => aspect.value !== undefined && cropped(settings.format, settings.look, aspect.value))

let drag: { id: number; x: number; y: number; shift: number; scale: number } | undefined
/** Where the finger is now; drawn when the picture before is ready, so that a phone does not fall behind. */
let wanted: number | undefined
let drawing = false

function draw() {
  if (drawing || wanted === undefined) return
  const next = wanted
  wanted = undefined
  if (next === (source.photo.value?.shift ?? 0)) return
  drawing = true
  source.describe?.({ shift: next })
}
watch(picture, () => {
  drawing = false
  draw()
})
// What was still to be drawn belongs to the photo that was dragged, not to the next one.
watch(() => source.photo.value?.id, () => {
  drag = wanted = undefined
})

function grab(event: PointerEvent) {
  if (!movable.value || !event.isPrimary || event.button !== 0 || !picture.value) return
  const image = event.currentTarget as HTMLImageElement
  image.setPointerCapture(event.pointerId)
  drawing = false
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, shift: source.photo.value?.shift ?? 0, scale: picture.value.width / image.getBoundingClientRect().width }
}
function move(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.id) return
  const { x, y, shift, scale } = drag
  wanted = dragged(settings.format, aspect.value!, shift, (event.clientX - x) * scale, (event.clientY - y) * scale)
  draw()
}
function release(event: PointerEvent) {
  if (event.pointerId === drag?.id) drag = undefined
}
/** A finger that rests before it drags would open the browser's menu of the picture, which takes the finger away. */
function hold(event: Event) {
  if (drag) event.preventDefault()
}
</script>

<template>
  <div class="stage" data-testid="share-stage">
    <template v-if="picture">
      <img
        :src="picture.url"
        :width="picture.width"
        :height="picture.height"
        :alt="t('share.preview', { width: picture.width, height: picture.height })"
        :class="{ movable }"
        :title="movable ? t('share.drag') : undefined"
        draggable="false"
        @pointerdown="grab"
        @pointermove="move"
        @pointerup="release"
        @pointercancel="release"
        @contextmenu="hold"
      />
      <!-- The old picture stays until the new one is there. On a phone the panel with the buttons may be out of sight. -->
      <UiProgress v-if="developing" class="waiting over" :value="-1" :label="t('share.working')" />
    </template>
    <p v-else-if="!source.photo.value">{{ t('share.noPhoto') }}</p>
    <p v-else-if="failed" role="alert">{{ t('share.failed') }}</p>
    <UiProgress v-else class="waiting" :value="-1" :label="t('share.working')" />
  </div>
</template>

<style scoped>
.stage {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  min-height: 0;
  padding: var(--s4);
  background: var(--card);
}
img {
  width: auto;
  height: auto;
  min-width: 0;
  min-height: 0;
  max-width: 100%;
  max-height: 100%;
}
.movable {
  cursor: grab;
  /* The finger moves the photo, not the page. */
  touch-action: none;
  user-select: none;
  -webkit-touch-callout: none;
}
.movable:active {
  cursor: grabbing;
}
.waiting {
  width: min(260px, 80%);
}
.over {
  position: absolute;
  bottom: var(--s4);
  padding: var(--s2) var(--s3);
  border-radius: var(--radius);
  background: var(--card);
}
</style>
