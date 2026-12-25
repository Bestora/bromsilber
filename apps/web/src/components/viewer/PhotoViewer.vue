<script setup lang="ts">
/**
 * The photo of the darkroom: from the whole frame down to single crystals. Tools of other stations draw on top through
 * `#overlay="{ toScreen, toImage, scale }"` (see `OverlayApi` in types.ts).
 */
import { computed, ref, watch } from 'vue'
import { useDarkroom } from '../../stores/darkroom.ts'
import { useRoll } from '../../stores/roll.ts'
import { services } from '../../stores/services.ts'
import { useSettings } from '../../stores/settings.ts'
import { frameOf } from './geometry.ts'
import type { OverlayApi } from './types.ts'
import ViewerStage from './ViewerStage.vue'

defineSlots<{ overlay?(api: OverlayApi): unknown }>()

const darkroom = useDarkroom()
const roll = useRoll()
const settings = useSettings()
const engine = services.engine

const photo = computed(() => roll.current)
const geometry = computed(() => {
  const { width, height } = photo.value ?? {}
  const recipe = darkroom.recipe
  return width && height && recipe ? frameOf(width, height, recipe.frame) : undefined
})
const frameKey = computed(() => `${photo.value?.id}:${JSON.stringify([darkroom.recipe?.frame.crop, darkroom.recipe?.frame.turns, geometry.value?.width, geometry.value?.height])}`)

const revision = ref(0)
const bump = () => revision.value++
// The stores hand out a new object for every change; walking through a film's tables to look for one would cost time while dragging.
watch([() => darkroom.recipe, () => darkroom.film, () => darkroom.paper, () => darkroom.scanner, () => darkroom.developer], bump)
watch(() => ['ready', 'queued', 'developing'].includes(photo.value?.status ?? ''), readable => readable && bump())

/** Left and right on the fitted picture: the neighbouring frame. */
function step(by: -1 | 1) {
  const at = roll.photos.findIndex(p => p.id === roll.currentId)
  const next = roll.photos[at + by]
  if (next) void roll.open(next.id)
}

function retry() {
  const id = photo.value?.id
  if (id && photo.value?.status === 'error') void roll.open(id)
  bump()
}
</script>

<template>
  <ViewerStage
    :photo="photo" :geometry="geometry" :frame-key="frameKey" :film="darkroom.film" :seed="darkroom.recipe?.seed ?? 1" :revision="revision" :engine="engine"
    :display-p3="settings.displayP3" :engine-error="darkroom.engineError" @retry="retry" @step="step" @roll="darkroom.view = 'roll'"
  >
    <template v-if="$slots.overlay" #overlay="api"><slot name="overlay" v-bind="api" /></template>
  </ViewerStage>
</template>
