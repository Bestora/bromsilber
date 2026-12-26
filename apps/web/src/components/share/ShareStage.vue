<script setup lang="ts">
/** The picture area while sharing: the finished picture on the grey card. */
import { useI18n } from 'vue-i18n'
import { UiProgress } from '../ui/index.ts'
import { usePrintSource } from '../print/source.ts'
import { failed, picture } from './state.ts'

const { t } = useI18n()
const source = usePrintSource()
</script>

<template>
  <div class="stage" data-testid="share-stage">
    <img v-if="picture" :src="picture.url" :width="picture.width" :height="picture.height" :alt="t('share.preview', { width: picture.width, height: picture.height })" />
    <p v-else-if="!source.photo.value">{{ t('share.noPhoto') }}</p>
    <p v-else-if="failed" role="alert">{{ t('share.failed') }}</p>
    <UiProgress v-else class="waiting" :value="-1" :label="t('share.working')" />
  </div>
</template>

<style scoped>
.stage {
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
.waiting {
  width: min(260px, 80%);
}
</style>
