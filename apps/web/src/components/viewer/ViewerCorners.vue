<script setup lang="ts">
/** What floats in the corners of the picture: what is being looked at on the left, where and how bright on the right. */
import { useI18n } from 'vue-i18n'
import type { PreviewView } from '@bromsilber/engine/contracts'
import type { FilmStock } from '@bromsilber/engine/types/film'
import type { Lanes } from './crystals.ts'
import Locator from './Locator.vue'
import MicroscopeBar from './MicroscopeBar.vue'
import type { Histogram } from './useLayers.ts'
import ViewerHistogram from './ViewerHistogram.vue'

defineProps<{
  /** A small stage: the microscope's controls go to the bottom. */
  compact: boolean
  /** How far the microscope field has opened, 0..1. */
  reveal: number
  /** Set when the microscope's controls belong on screen. */
  film?: FilmStock
  count: number
  medianUm?: number
  drawing: boolean
  where?: { width: number; height: number; box: { x: number; y: number; width: number; height: number } }
  histogramOn: boolean
  histogram?: Histogram
}>()
const mode = defineModel<PreviewView>('mode', { required: true })
const show = defineModel<'crystals' | 'clouds'>('show', { required: true })
const lanes = defineModel<Lanes>('lanes', { required: true })
defineEmits<{ fit: [] }>()
const { t } = useI18n()
</script>

<template>
  <div class="corner left" :class="{ low: compact }">
    <div v-if="mode !== 'final'" class="card" data-viewer-own>
      <strong>{{ t(`viewer.view.${mode}`) }}</strong>
      <p>{{ t(`viewer.view.about.${mode}`) }}</p>
      <button type="button" class="back" @click="mode = 'final'">{{ t('viewer.view.back') }}</button>
    </div>
    <MicroscopeBar
      v-if="film && reveal > 0.35" v-model:show="show" v-model:lanes="lanes" data-viewer-own :style="{ opacity: Math.min(1, reveal * 1.5) }"
      :compact="compact" :film="film" :count="count" :median-um="medianUm" :drawing="drawing"
    />
  </div>
  <div v-if="where || histogramOn" class="corner right" :class="{ row: compact }" data-viewer-own>
    <ViewerHistogram v-if="histogramOn" :data="histogram" :compact="compact" />
    <Locator v-if="where" v-bind="where" @fit="$emit('fit')" />
  </div>
</template>

<style scoped>
.corner {
  position: absolute;
  top: var(--s3);
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  max-width: calc(100% - 2 * var(--s3));
  max-height: calc(100% - 2 * var(--s3));
  overflow-y: auto;
  cursor: auto;
}
.corner.left {
  left: var(--s3);
  align-items: flex-start;
}
.corner.right {
  right: var(--s3);
  align-items: flex-end;
}
/* On a phone the microscope's controls sit under the thumb and leave the middle of the picture free. */
.corner.left.low {
  top: auto;
  bottom: var(--s2);
  left: var(--s2);
  right: var(--s2);
  max-width: none;
  align-items: stretch;
}
.corner.left.low > .card {
  width: auto;
  max-width: 440px;
}
.corner.right.row {
  top: var(--s2);
  right: var(--s2);
  flex-direction: row;
  align-items: flex-start;
}
.card {
  display: grid;
  justify-items: start;
  gap: var(--s1);
  width: 264px;
  max-width: 100%;
  padding: var(--s3);
  border-radius: var(--radius);
  background: var(--panel-raised);
}
.card p {
  font-size: var(--text-12);
}
.back {
  min-height: var(--target);
  padding: 0;
  border: 0;
  background: none;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 0.2em;
}
</style>
