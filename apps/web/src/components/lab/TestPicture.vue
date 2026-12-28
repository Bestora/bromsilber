<script setup lang="ts">
/** A picture taken on the film on the bench, so every change can be seen. */
import { computed, ref, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilmStock } from '@bromsilber/engine/types/film'
import UiIcon from '@/components/ui/UiIcon.vue'
import type { LabServices, Scene } from './services.ts'
import { useLatest } from './useLatest.ts'

const props = defineProps<{
  film: FilmStock
  services: LabServices
  /** Why the film could not exist like this. The picture of such a film may be blank or wrong, so it says why. */
  problem?: string
}>()
const scene = defineModel<Scene>('scene', { required: true })
const { t } = useI18n()

const WIDTH = 480, HEIGHT = 320
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const shown = ref(false)
/** Everything that changes the picture; name and box do not. */
const key = computed(() => {
  const { name: _n, packaging: _p, description: _d, maker: _m, provenance: _v, id: _i, ...physics } = props.film
  return JSON.stringify([physics, scene.value])
})
const { value: bitmap, busy, error } = useLatest(key, () => props.services.sample(props.film, { scene: scene.value, width: WIDTH, height: HEIGHT }), 90)

watch(
  bitmap,
  image => {
    const el = canvas.value
    if (!image || !el) return
    el.width = image.width
    el.height = image.height
    el.getContext('2d')?.drawImage(image, 0, 0)
    image.close()
    shown.value = true
  },
  { flush: 'post' },
)

const scenes = computed<Scene[]>(() => ['portrait', 'night', 'landscape', 'chart', ...(props.services.hasPhoto() ? (['current'] as const) : [])])
</script>

<template>
  <figure class="test">
    <div class="frame" :class="{ waiting: !shown }">
      <canvas ref="canvas" role="img" :aria-label="t('lab.picture.alt', { film: film.name, scene: t(`lab.scene.${scene}`) })" />
      <p v-if="problem" class="error"><UiIcon name="warning" />{{ t('lab.picture.impossible', { reason: problem }) }}</p>
      <p v-else-if="error" class="error" role="alert"><UiIcon name="warning" />{{ t('lab.picture.failed', { reason: error }) }}</p>
      <span v-else class="busy" role="status">{{ busy ? t('lab.picture.developing') : '' }}</span>
    </div>
    <div class="scenes" role="group" :aria-label="t('lab.picture.scene')">
      <button v-for="s in scenes" :key="s" type="button" :aria-pressed="scene === s" @click="scene = s">{{ t(`lab.scene.${s}`) }}</button>
    </div>
  </figure>
</template>

<style scoped>
.test {
  min-width: 0;
  container-type: inline-size;
}
.frame {
  position: relative;
  aspect-ratio: 3 / 2;
  background: var(--card);
}
canvas {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.waiting canvas {
  visibility: hidden;
}
.busy,
.error {
  position: absolute;
  left: var(--s2);
  bottom: var(--s2);
  max-width: calc(100% - var(--s4));
  padding: 2px var(--s2);
  border-radius: var(--radius);
  background: var(--panel-raised);
  font-size: var(--text-12);
}
.busy:empty {
  display: none;
}
.error {
  display: flex;
  gap: var(--s2);
}
.scenes {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  margin-top: 2px;
}
.scenes button {
  flex: 1 1 auto;
  min-height: var(--target);
  padding: 0 var(--s2);
  border: 0;
  border-radius: var(--radius);
  background: var(--panel);
  font-stretch: var(--condensed);
  font-weight: 500;
}
/* Four words in a row need room; narrow columns take two by two. */
@container (max-width: 270px) {
  .scenes button {
    flex-basis: 45%;
  }
}
.scenes button[aria-pressed='true'] {
  background: var(--ink);
  color: var(--ink-inverse);
  font-weight: 700;
}
</style>
