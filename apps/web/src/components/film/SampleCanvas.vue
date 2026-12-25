<script setup lang="ts">
/** A test picture, or the quiet frame that stands in for it while it is being made. */
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Sample } from './useSamples.ts'

const props = defineProps<{ sample?: Sample }>()
const { t } = useI18n()
const canvas = ref<HTMLCanvasElement>()

watch(
  [() => props.sample, canvas],
  ([sample, element]) => {
    if (!element || !sample || sample === 'failed') return
    element.width = sample.width
    element.height = sample.height
    element.getContext('2d')?.drawImage(sample, 0, 0)
  },
  { flush: 'post' },
)
</script>

<template>
  <span class="sample">
    <span v-if="sample === 'failed'" class="note">{{ t('film.try.failed') }}</span>
    <canvas v-else-if="sample" ref="canvas" aria-hidden="true" />
    <span v-else class="note">{{ t('film.try.rendering') }}</span>
  </span>
</template>

<style scoped>
.sample {
  display: grid;
  place-items: center;
  overflow: hidden;
  background: var(--card);
}

canvas {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.note {
  padding: var(--s1);
  font-size: var(--text-12);
  text-align: center;
}
</style>
