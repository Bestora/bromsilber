<script setup lang="ts">
import { computed, onMounted, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { formatUm } from '@/i18n.ts'
import { HALO_VIEW_UM, haloImage } from './halo.ts'
import { haloRadiusUm } from './numbers.ts'

const props = defineProps<{ film: FilmStock }>()
const { t } = useI18n()
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const SIZE = 110
const key = computed(() => JSON.stringify([props.film.halation, props.film.base.thicknessUm, props.film.base.refractiveIndex, props.film.kind, props.film.emulsions.map(e => [e.lane, e.sensitivity])]))

function paint() {
  canvas.value?.getContext('2d')?.putImageData(new ImageData(haloImage(props.film, SIZE), SIZE, SIZE), 0, 0)
}
onMounted(paint)
watch(key, paint)
</script>

<template>
  <figure class="halo">
    <canvas ref="canvas" :width="SIZE" :height="SIZE" role="img" :aria-label="t('lab.halo.picture', { um: formatUm(haloRadiusUm(film)) })" />
    <figcaption>
      <p>{{ t('lab.halo.lamp') }}</p>
      <p class="ring">{{ Math.max(...film.halation.gain) < 0.01 ? t('lab.halo.quiet') : t('lab.halo.ring', { um: formatUm(haloRadiusUm(film)) }) }}</p>
      <span class="scale"><i :style="{ width: `${(200 / HALO_VIEW_UM) * 100}%` }" />{{ formatUm(200) }}</span>
    </figcaption>
  </figure>
</template>

<style scoped>
.halo {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--s2);
}
canvas {
  width: 100%;
  aspect-ratio: 1;
  background: #000;
}
.ring {
  margin-top: var(--s1);
  font-weight: 700;
}
.scale {
  display: flex;
  align-items: center;
  gap: var(--s2);
  margin-top: var(--s2);
  font-size: var(--text-12);
}
.scale i {
  display: block;
  height: 6px;
  border: solid currentColor;
  border-width: 0 1px 1px;
}
</style>
