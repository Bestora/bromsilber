<script setup lang="ts">
/** A vertical slice of a test picture; `from` and `to` are shares of its width. Blank paper until the picture is there. */
import { onMounted, ref, watch } from 'vue'

const props = withDefaults(defineProps<{ bitmap?: ImageBitmap; from?: number; to?: number }>(), { bitmap: undefined, from: 0, to: 1 })
const canvas = ref<HTMLCanvasElement>()

function draw() {
  const element = canvas.value
  const bitmap = props.bitmap
  if (!element || !bitmap?.width) return
  const left = Math.round(bitmap.width * props.from)
  const width = Math.max(1, Math.round(bitmap.width * props.to) - left)
  element.width = width
  element.height = bitmap.height
  element.getContext('2d')!.drawImage(bitmap, left, 0, width, bitmap.height, 0, 0, width, bitmap.height)
}
onMounted(draw)
watch(() => [props.bitmap, props.from, props.to], draw, { flush: 'post' })
</script>

<template>
  <canvas ref="canvas" :class="{ empty: !bitmap }" width="1" height="1" aria-hidden="true" />
</template>

<style scoped>
canvas {
  width: 100%;
  height: 100%;
  transition: opacity var(--dur) var(--ease);
}
.empty {
  opacity: 0;
}
</style>
